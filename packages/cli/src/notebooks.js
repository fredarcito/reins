// Progress notebooks, one per task: which task a session works on (shared by progress, resume and doctor) and
// the automatic cleanup that resume runs. Design: docs/proposals/multi-session-progress.md (phase 1).
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, readdirSync, rmdirSync } from 'node:fs';
import path from 'node:path';
import { branchFolder, cleanupPlan, parseNotebook, parseTriageLog, setHeader, setNext, summarizeNotebook, PROGRESS_DIR } from '@agentreins/core';
import { writeFileAtomic } from './local-state.js';
import { liveBranches, listNotebooks, readText } from './project.js';
import { TRIAGE_LOG, basePatchIds, hasLanded, recordClose, squashMerged, upstreamGone } from './triage-log.js';

/**
 * @typedef {import('./project.js').NotebookEntry & { summary: ReturnType<typeof summarizeNotebook> }} Task
 */

/**
 * The session running this command: the hook payload's id, else the id the agent's shell gets from its client
 * (`CLAUDE_CODE_SESSION_ID` in Claude Code, `CURSOR_CONVERSATION_ID` in Cursor: both equal the hooks' `session_id`,
 * VERIFIED P11 and P12; `CODEX_THREAD_ID` in Codex, from its source, not verified), else `REINS_SESSION` (any other agent). Null when none is known.
 * @param {NodeJS.ProcessEnv} env
 * @param {string | null} [hookSession]
 */
export const sessionId = (env, hookSession = null) =>
  hookSession || env.CLAUDE_CODE_SESSION_ID || env.CURSOR_CONVERSATION_ID || env.CODEX_THREAD_ID || env.REINS_SESSION || null;

/** The task asked for explicitly: `--task <name>` or `REINS_TASK`. */
export const explicitTask = (values, env) => values?.task || env.REINS_TASK || null;

/** Newest first by `updated:`, then by name. */
const byUpdated = (a, b) => (b.summary.updated ?? '').localeCompare(a.summary.updated ?? '') || a.file.localeCompare(b.file);

/**
 * Which task this session works on. The first rule that matches wins:
 * 1. the explicit task (`--task` or `REINS_TASK`), open or closed;
 * 2. the open notebook whose `session:` is this session (covers compaction and /clear);
 * 3. with no session id, the only open notebook (agents that have no session id work as before);
 * 4. the older one-per-branch notebook while it is open (no migration: it behaves as before until it is closed).
 * Otherwise none: the session has not chosen yet. Rules 3 and 4 are a guess, and resume says so.
 * @param {Task[]} tasks every notebook of the branch (`branchTasks`)
 * @param {{ task?: string | null, session?: string | null }} who
 * @returns {{ current: Task | null, guessed: boolean, missing: string | null, others: Task[], closed: Task[] }}
 *   `missing`: the explicit task, when it has no notebook; `others`: the other open tasks, newest first
 */
export function resolveTask(tasks, { task = null, session = null }) {
  const open = tasks.filter((t) => t.summary.status !== 'closed').sort(byUpdated);
  let current = null;
  let guessed = false;
  if (task) current = tasks.find((t) => t.task === task) ?? null;
  else {
    current = (session && open.find((t) => t.summary.session === session)) || null;
    if (!current && !session && open.length === 1) current = open[0];
    if (!current) current = open.find((t) => t.task === null) ?? null;
    guessed = Boolean(current && !(session && current.summary.session === session));
  }
  return {
    current,
    guessed,
    missing: task && !current ? task : null,
    others: open.filter((t) => t !== current),
    closed: tasks.filter((t) => t.summary.status === 'closed' && t !== current),
  };
}

/**
 * Every notebook of a branch, with its summary.
 * @returns {Task[]}
 */
export const branchTasks = (root, branch) => listNotebooks(root, branch).map((n) => ({ ...n, summary: summarizeNotebook(n.text) }));

/** How a task is named to the agent. */
export const taskName = (t) => t.task ?? `(no task name) ${t.file}`;

/**
 * The branch name a base ref stands for (`origin/main` → `main`), as `liveBranches` names it: a remote-tracking
 * ref loses `refs/remotes/<remote>/`, a local one `refs/heads/`. Looked up in git, never in `liveBranches`, which maps
 * `main` to the local ref when both exist (the base then read as `origin/main` and its tasks were not left out).
 * @param {string} root
 * @param {string} baseRef
 */
function baseBranchName(root, baseRef) {
  try {
    const full = execFileSync('git', ['rev-parse', '--symbolic-full-name', baseRef], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (full.startsWith('refs/remotes/')) return full.split('/').slice(3).join('/');
    if (full.startsWith('refs/heads/')) return full.slice('refs/heads/'.length);
  } catch {
    /* not a branch: used as written */
  }
  return baseRef;
}

/** Every item done or dropped, at least one. */
const allItemsDone = (items) => items.length > 0 && items.every((it) => ['x', 'X', '-'].includes(it.marker));

/** What resume and the notebook say for each way a merge is seen. */
const MERGE_EVIDENCE = {
  merged: (base) => `every commit of this task is in ${base} (merged)`,
  'remote-deleted': () => 'its remote branch was deleted (merged, as GitHub deletes it then, or removed) and every item is done',
  squashed: (base) => `the branch's whole change is one commit of ${base} (squash merged)`,
};

/**
 * Closes the open tasks whose work was merged, on a branch other than the base (never the base itself, where every
 * commit is "in the base" the moment it is made). Merged means the first of:
 * - the task's start commit (its first triage line with a commit) has commits after it, all in the base: the rule
 *   that drops landed triage lines (a merge commit or a rebase merge);
 * - the branch's remote branch is gone after `git fetch --prune` (`upstreamGone`) and every item of the task is done
 *   or dropped. GitHub deletes it when the pull request is merged, squash merges included, with "Automatically delete
 *   head branches" on; but a branch abandoned or renamed reads the same, so this weaker sign needs a finished task;
 * - the branch's whole change is one commit of the base (`squashMerged`): a squash merge.
 * The first and the last prove the work is in the base, so they close even with items left: the merge is done, whatever the
 * notebook still lists (the exception to `progress close`'s done steps, in the progress policy). A squash that changed
 * the content (conflicts, edits while merging) is not seen: resume names the task once it is finished and quiet
 * (`finishedTasks`). Each close is recorded like `progress close`: the triage line first, then the header, so a run
 * stopped between the two leaves a notebook that is still open and is closed again next time.
 * A notebook that fails is left open and returned in `failed`, with the error: resume says so and keeps the task's
 * triage lines, so the next run still has the evidence to close it.
 * Run by resume at session start, before the triage log drops the lines it reads.
 * @param {string} root
 * @param {string | null} baseRef
 * @param {string} today YYYY-MM-DD
 * @returns {{ closed: { task: string, branch: string, how: string, evidence: string }[], failed: { task: string, branch: string, error: string }[] }}
 */
export function closeLandedTasks(root, baseRef, today) {
  const text = baseRef ? readText(root, TRIAGE_LOG) : null;
  if (!text) return { closed: [], failed: [] };
  const entries = parseTriageLog(text).entries;
  const live = liveBranches(root);
  const base = baseBranchName(root, baseRef);
  // the base's patch ids, computed once per run and only when a task gets that far (the costliest check)
  let baseIds = null;
  const basePatchIdsOnce = () => (baseIds ??= basePatchIds(root, baseRef));
  const closed = [];
  const failed = [];
  const notebooks = listNotebooks(root);
  // tasks per branch and session: with two, the session's unnamed lines could be either's, so neither uses them
  const tasksOfSession = new Map();
  for (const n of notebooks) {
    const { branch, session } = parseNotebook(n.text).header ?? {};
    if (branch && session) tasksOfSession.set(`${branch}\0${session}`, (tasksOfSession.get(`${branch}\0${session}`) ?? 0) + 1);
  }
  for (const n of notebooks) {
    // one notebook that fails stays open for the next run; the others are still closed and reported
    try {
      const done = closeIfLanded(n);
      if (done) closed.push(done);
    } catch (error) {
      failed.push({ task: /** @type {string} */ (n.task), branch: parseNotebook(n.text).header?.branch ?? '', error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { closed, failed };

  /** @param {ReturnType<typeof listNotebooks>[number]} n */
  function closeIfLanded(n) {
    const notebook = parseNotebook(n.text);
    const branch = notebook.header?.branch;
    if (!n.task || notebook.header?.status !== 'open' || !branch || branch === base || !live.has(branch)) return null;
    const tip = /** @type {string} */ (live.get(branch));
    // its lines: those named after it, and the session's unnamed ones (triage runs before `progress new` names the task)
    // when it is the session's only task on the branch
    const session = notebook.header?.session ?? null;
    const soleTaskOfSession = Boolean(session) && tasksOfSession.get(`${branch}\0${session}`) === 1;
    const isOwn = (e) => e.task === n.task || (soleTaskOfSession && !e.task && e.session === session);
    // its start: its first line after the last close on the branch, of any task, before its latest open line. An
    // earlier task of this session or of the same name ends at its close; a close this run wrote before its notebook
    // write failed comes after the start and does not count
    const branchLines = entries.filter((e) => e.branch === branch);
    const latestOpen = branchLines.findLastIndex((e) => isOwn(e) && !e.closed && e.commit);
    const closeBefore = branchLines.slice(0, Math.max(latestOpen, 0)).findLastIndex((e) => e.closed);
    const start = latestOpen < 0 ? undefined : branchLines.slice(closeBefore + 1).find((e) => isOwn(e) && e.commit);
    // the first sign that holds, cheapest first
    const signs = [
      ['merged', () => Boolean(start && hasLanded(root, tip, start.commit, baseRef))],
      ['remote-deleted', () => allItemsDone(notebook.items) && upstreamGone(root, branch)],
      ['squashed', () => Boolean(start && squashMerged(root, tip, baseRef, basePatchIdsOnce(), start.commit))],
    ];
    const how = signs.find(([, holds]) => holds())?.[0];
    if (!how) return null;
    // a task closed while the git checks ran is left alone
    const abs = path.join(root, n.file);
    if (parseNotebook(readFileSync(abs, 'utf8')).header?.status !== 'open') return null;
    recordClose(root, branch, n.task, { session, date: today, why: `${how}, ${base}` });
    // read again after recordClose (it may wait for the triage lock) and write right away: a progress edit is kept,
    // and a task the person closed meanwhile keeps their Next step
    const current = readFileSync(abs, 'utf8');
    if (parseNotebook(current).header?.status !== 'open') return null;
    writeFileAtomic(abs, setHeader(setNext(current, `Closed by reins: ${MERGE_EVIDENCE[how](base)}.`, today), { status: 'closed' }, today));
    return { task: n.task, branch, how, evidence: MERGE_EVIDENCE[how](base) };
  }
}

/** Days a finished task stays quiet before resume names it. */
const FINISHED_QUIET_DAYS = 7;

/**
 * The open tasks of a branch that look finished: every item done or dropped (at least one), and the notebook
 * unchanged for `FINISHED_QUIET_DAYS`. reins never closes them itself (only the person knows it is done); resume
 * names them so the agent asks.
 * @param {Task[]} tasks the branch's notebooks (`branchTasks`)
 * @param {string} today YYYY-MM-DD
 */
export function finishedTasks(tasks, today) {
  const quietSince = new Date(Date.parse(today) - FINISHED_QUIET_DAYS * 86_400_000).toISOString().slice(0, 10);
  return tasks.filter((t) => {
    if (t.summary.status === 'closed' || t.changed > quietSince) return false;
    return allItemsDone(parseNotebook(t.text).items);
  });
}

/**
 * Deletes the notebooks that no longer describe work (closed more than 7 days ago, or of a deleted branch; open
 * ones only when their branch is gone and they have not changed for 7 days), with their task folder. A branch folder
 * left empty goes too. Run by resume at session start.
 * @param {string} root
 * @param {string} today YYYY-MM-DD
 * @returns {{ task: string, branch: string }[]} the open tasks removed (closed ones are removed silently)
 */
export function cleanNotebooks(root, today) {
  const all = listNotebooks(root);
  if (!all.length) return [];
  const live = new Set([...liveBranches(root).keys()].map((b) => branchFolder(b).slice(PROGRESS_DIR.length + 1)));
  const headers = all.map((n) => parseNotebook(n.text).header);
  const plan = cleanupPlan(all.map((n, i) => ({ folder: n.folder, status: headers[i]?.status ?? null, updated: headers[i]?.updated ?? null, changed: n.changed })), live, today);
  const removedOpen = [];
  for (const i of plan) {
    const n = all[i];
    if (n.task) rmSync(path.join(root, /** @type {string} */ (n.dir)), { recursive: true, force: true });
    else {
      rmSync(path.join(root, n.file), { force: true });
      // the older notebook's cold files: the plain files of its branch folder (task folders stay)
      if (n.dir) {
        for (const e of readdirSync(path.join(root, n.dir), { withFileTypes: true })) if (e.isFile()) rmSync(path.join(root, n.dir, e.name), { force: true });
      }
    }
    if (headers[i]?.status !== 'closed') removedOpen.push({ task: taskName(n), branch: headers[i]?.branch ?? n.folder });
  }
  for (const folder of new Set(plan.map((i) => all[i].folder))) {
    try {
      rmdirSync(path.join(root, PROGRESS_DIR, folder)); // only when empty
    } catch {
      /* still has tasks or files */
    }
  }
  return removedOpen;
}

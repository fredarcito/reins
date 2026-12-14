// Progress notebooks, one per task: which task a session works on (shared by progress, resume and doctor) and
// the automatic cleanup that resume runs. Design: docs/proposals/multi-session-progress.md (phase 1).
import { rmSync, readdirSync, rmdirSync } from 'node:fs';
import path from 'node:path';
import { branchFolder, cleanupPlan, parseNotebook, parseTriageLog, setHeader, setNext, summarizeNotebook, PROGRESS_DIR } from '@agentreins/core';
import { writeFileAtomic } from './local-state.js';
import { liveBranches, listNotebooks, readText } from './project.js';
import { TRIAGE_LOG, hasLanded, recordClose, squashMerged, upstreamGone } from './triage-log.js';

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
 * The branch name a base ref stands for (`origin/main` → `main`), as `liveBranches` names it.
 * @param {Map<string, string>} live
 * @param {string} baseRef
 */
const baseBranchName = (live, baseRef) => [...live].find(([, ref]) => ref === `refs/remotes/${baseRef}`)?.[0] ?? baseRef;

/** What resume and the notebook say for each way a merge is seen. */
const MERGE_EVIDENCE = {
  merged: (base) => `every commit of this task is in ${base} (merged)`,
  'remote-deleted': () => 'its remote branch was deleted, as GitHub does when the pull request is merged',
  squashed: (base) => `the branch's whole change is one commit of ${base} (squash merged)`,
};

/**
 * Closes the open tasks whose work was merged, on a branch other than the base (never the base itself, where every
 * commit is "in the base" the moment it is made). Merged means the first of:
 * - the task's start commit (its first triage line with a commit) has commits after it, all in the base: the rule
 *   that drops landed triage lines (a merge commit or a rebase merge);
 * - the branch's remote branch is gone after `git fetch --prune` (`upstreamGone`): GitHub deletes it when the pull
 *   request is merged, squash merges included, with "Automatically delete head branches" on;
 * - the branch's whole change is one commit of the base (`squashMerged`), when the remote branch was kept.
 * A squash that changed the content (conflicts, edits while merging) is not seen: resume names the task once it is
 * finished and quiet (`finishedTasks`). Each close is recorded like `progress close` (header and triage line).
 * Run by resume at session start, before the triage log drops the lines it reads.
 * @param {string} root
 * @param {string | null} baseRef
 * @param {string} today YYYY-MM-DD
 * @returns {{ task: string, branch: string, how: string, evidence: string }[]} the tasks closed
 */
export function closeLandedTasks(root, baseRef, today) {
  const text = baseRef ? readText(root, TRIAGE_LOG) : null;
  if (!text) return [];
  const entries = parseTriageLog(text).entries;
  const live = liveBranches(root);
  const base = baseBranchName(live, baseRef);
  const closed = [];
  for (const n of listNotebooks(root)) {
    const header = parseNotebook(n.text).header;
    const branch = header?.branch;
    if (!n.task || header?.status !== 'open' || !branch || branch === base || !live.has(branch)) continue;
    const tip = /** @type {string} */ (live.get(branch));
    const start = entries.find((e) => e.branch === branch && e.task === n.task && e.commit);
    // the first signal that holds, cheapest first: a squash merge leaves no commit of the branch in the base
    const signals = [
      ['merged', () => Boolean(start && hasLanded(root, tip, start.commit, baseRef))],
      ['remote-deleted', () => upstreamGone(root, branch)],
      ['squashed', () => squashMerged(root, tip, baseRef)],
    ];
    const how = signals.find(([, holds]) => holds())?.[0];
    if (!how) continue;
    const next = setNext(n.text, `Closed by reins: ${MERGE_EVIDENCE[how](base)}.`, today);
    writeFileAtomic(path.join(root, n.file), setHeader(next, { status: 'closed' }, today));
    recordClose(root, branch, n.task, { session: null, date: today, why: `${how}, ${base}` });
    closed.push({ task: n.task, branch, how, evidence: MERGE_EVIDENCE[how](base) });
  }
  return closed;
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
    const items = parseNotebook(t.text).items;
    return items.length > 0 && items.every((it) => ['x', 'X', '-'].includes(it.marker));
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

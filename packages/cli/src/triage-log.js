// The triage log (.reins/progress/triage.log) as doctor, resume and `reins triage` use it: which lines still
// matter, the current task's diff (since the commit it started from) and the automatic cleanup that resume runs.
/** @typedef {import('./base.js').baseBranch} baseBranch */
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { formatTriageLine, parseTriageLog, taskAnchor, taskState } from '@agentreins/core';
import { REINS_DIR, isGitRepo } from './context.js';
import { comparison } from './base.js';
import { withFileLock, writeFileAtomic } from './local-state.js';
import { changedFiles, liveBranches, readText } from './project.js';

export const TRIAGE_LOG = `${REINS_DIR}/progress/triage.log`;

const run = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const ok = (root, args) => {
  try {
    run(root, args);
    return true;
  } catch {
    return false;
  }
};
const count = (root, args) => {
  try {
    return Number(run(root, ['rev-list', '--count', ...args]));
  } catch {
    return null;
  }
};

/** Whether `commit` is `ref` or one of its ancestors. False when either is unknown. */
export const isAncestor = (root, commit, ref) => ok(root, ['merge-base', '--is-ancestor', commit, ref]);

/**
 * Whether the work started at `commit` on a branch has landed: the branch has commits since it and all of them are
 * already in the base. False with no commit since (every task on main, or right after branching, starts so), with a
 * rebased commit (no longer an ancestor of the tip) and without a base.
 * @param {string} root
 * @param {string} tip the branch's ref (from `liveBranches`)
 * @param {string} commit
 * @param {string | null} baseRef
 */
export function hasLanded(root, tip, commit, baseRef) {
  if (!baseRef) return false;
  const since = isAncestor(root, commit, tip) ? count(root, [`${commit}..${tip}`]) : null;
  return Boolean(since && count(root, [`${commit}..${tip}`, '--not', baseRef]) === 0);
}

/**
 * Whether the branch's remote branch was deleted: it had an upstream and a `git fetch --prune` found it gone. With
 * GitHub's "Automatically delete head branches" (or GitLab's equivalent), that happens when its pull request is
 * merged, squash merges included, which leave no trace in git. A remote branch deleted by hand reads the same.
 */
export const upstreamGone = (root, branch) => {
  try {
    return run(root, ['for-each-ref', '--format=%(upstream:track)', `refs/heads/${branch}`]) === '[gone]';
  } catch {
    return false;
  }
};

/** Commits of the base searched for a squash of the branch. */
const SQUASH_SEARCH = 200;

// diffs can be large: a buffer well over the default 1 MB, so a big change is compared, not skipped
const bigGit = (root, args, input) => execFileSync('git', args, { cwd: root, input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['pipe', 'pipe', 'ignore'] });
// `git patch-id` prints "<patch id> <commit>" per commit of the input
const patchIdPairs = (root, diff) => (diff ? bigGit(root, ['patch-id', '--stable'], diff) : '').split('\n').filter(Boolean).map((line) => line.split(' '));

/**
 * The `git patch-id --stable` of the base's last commits (merges left out), each with the commits that carry it: what
 * `squashMerged` looks a branch up in. Computed once per run, for every task (`git log -p` is the costly part). Empty
 * when git fails.
 * @param {string} root
 * @param {string | null} baseRef
 * @returns {Map<string, string[]>} patch id → commits
 */
export function basePatchIds(root, baseRef) {
  /** @type {Map<string, string[]>} */
  const ids = new Map();
  if (!baseRef) return ids;
  try {
    for (const [id, commit] of patchIdPairs(root, bigGit(root, ['log', '-p', '--no-color', '--no-merges', `-${SQUASH_SEARCH}`, baseRef]))) {
      ids.set(id, [...(ids.get(id) ?? []), commit]);
    }
  } catch {
    ids.clear();
  }
  return ids;
}

/**
 * Whether the branch's whole change (from where it left the base to its tip) is in the base as one commit: a squash
 * merge. Compared by `git patch-id --stable`, which ignores line numbers and whitespace, with the base's last commits
 * (`basePatchIds`). A squash that resolved conflicts, or a change edited while merging, differs and is not found.
 * Only evidence of this task counts: the task has commits since `since` (a new task on a branch squashed before
 * has none; after a rebase `since` is no longer on the branch, and the commits since the fork count instead), and the matching commit came after the fork (the same change made, reverted and made again on the base
 * before the branch started is not its squash).
 * @param {string} root
 * @param {string} tip the branch's ref
 * @param {string | null} baseRef
 * @param {Map<string, string[]>} baseIds from `basePatchIds`
 * @param {string} since the task's start commit
 */
export function squashMerged(root, tip, baseRef, baseIds, since) {
  if (!baseRef || !baseIds.size) return false;
  try {
    if (isAncestor(root, since, tip) && count(root, [`${since}..${tip}`]) === 0) return false;
    const fork = run(root, ['merge-base', baseRef, tip]);
    if (count(root, [`${fork}..${tip}`]) === 0) return false;
    const [[branchId] = []] = patchIdPairs(root, bigGit(root, ['diff', '--no-color', fork, tip]));
    return (baseIds.get(branchId) ?? []).some((commit) => !isAncestor(root, commit, fork));
  } catch {
    return false;
  }
}

/**
 * Lines that no longer describe work in progress:
 * - their branch is gone (no local branch, no remote-tracking ref);
 * - or the task's work has landed: there are commits on the branch since the line's commit and all of them are
 *   already in the base. A task that has no commits yet is kept, even when its commit is in the base: that is
 *   where every task on main, or right after branching, starts.
 * A line without a commit is dropped with its branch, or when a later line of its branch landed. A rebased commit
 * (no longer an ancestor) is kept.
 * @param {string} root
 * @param {{ line: number, branch: string, commit: string | null }[]} entries parsed triage.log lines
 * @param {string | null} baseRef
 * @returns {Set<number>} line numbers to drop
 */
export function staleLines(root, entries, baseRef) {
  const live = liveBranches(root);
  const landed = new Map();
  const isLanded = (branch, commit) => {
    const key = `${branch}\0${commit}`;
    if (!landed.has(key)) landed.set(key, hasLanded(root, /** @type {string} */ (live.get(branch)), commit, baseRef));
    return landed.get(key);
  };
  const drop = new Set();
  /** @type {Map<string, number>} branch → last line of a landed task */
  const lastLanded = new Map();
  for (const e of entries) {
    if (!live.has(e.branch)) drop.add(e.line);
    else if (e.commit && baseRef && isLanded(e.branch, e.commit)) {
      drop.add(e.line);
      lastLanded.set(e.branch, Math.max(lastLanded.get(e.branch) ?? 0, e.line));
    }
  }
  // a line without a commit (older reins) written before a task that landed is finished too: kept, it would read
  // as the branch's open task once the newer lines are gone
  for (const e of entries) if (!e.commit && e.line < (lastLanded.get(e.branch) ?? 0)) drop.add(e.line);
  return drop;
}

/**
 * The triage log with the stale lines left out (see `staleLines`).
 * @param {string} root
 * @param {string | null} baseRef
 * @returns {{ text: string | null, log: ReturnType<typeof parseTriageLog> | null, stale: Set<number> }} `stale` is empty outside git
 */
export function readTriage(root, baseRef) {
  const text = readText(root, TRIAGE_LOG);
  if (text === null) return { text, log: null, stale: new Set() };
  const parsed = parseTriageLog(text);
  const stale = isGitRepo(root) ? staleLines(root, parsed.entries, baseRef) : new Set();
  return { text, log: { entries: parsed.entries.filter((e) => !stale.has(e.line)), malformed: parsed.malformed }, stale };
}

/** Appends one line to triage.log, under the lock other sessions' writes take. */
export function appendTriageLine(root, line) {
  const file = path.join(root, TRIAGE_LOG);
  withFileLock(file, () => {
    mkdirSync(path.dirname(file), { recursive: true });
    const current = readText(root, TRIAGE_LOG);
    appendFileSync(file, `${current && !current.endsWith('\n') ? '\n' : ''}${line}\n`);
  });
}

/**
 * The task's state from triage.log: the lines with its name; else this session's (for a named task, only the
 * unnamed ones: triage runs before `progress new` names the task, and another task's lines are not its); else the
 * branch's. Null without a line.
 * @param {string | null} task
 */
export function triageState(root, branch, task, session = null) {
  const text = readText(root, TRIAGE_LOG);
  if (!text) return null;
  const entries = parseTriageLog(text).entries.filter((e) => e.branch === branch);
  const named = task ? entries.filter((e) => e.task === task) : [];
  const bySession = entries.filter((e) => session && e.session === session && (!task || !e.task));
  return taskState(named.length ? named : bySession.length ? bySession : entries, branch);
}

/**
 * Appends the `status:closed` line, so "open" and "closed" are states reins can read with or without a notebook
 * (resume stops asking for triage, check and doctor stop proposing the close). Skipped when nothing was measured.
 * @param {{ session: string | null, date: string, reason?: string, why?: string }} opts `reason`: the person's, for
 *   notes left unchanged; `why`: who closed it, when it was not the person (`closed (<why>)`)
 */
export function recordClose(root, branch, task, { session, date, reason, why }) {
  const state = triageState(root, branch, task, session);
  if (!state || state.closed) return;
  appendTriageLine(root, formatTriageLine({
    date, branch, level: state.level, reason: reason ? `closed (notes unchanged: ${reason})` : why ? `closed (${why})` : 'closed',
    commit: state.commit, task: task ?? state.task, session, closed: true,
  }));
}

/**
 * Removes the stale lines from triage.log (comments and unreadable lines stay). Run by resume at session start.
 * @param {string} root
 * @param {string | null} baseRef
 * @param {{ branch: string, task: string }[]} [keep] tasks whose lines stay even when stale: the ones resume could not
 *   close this run (`closeLandedTasks`), which need them to close next time
 * @returns {number} lines removed
 */
export function cleanTriageLog(root, baseRef, keep = []) {
  const file = path.join(root, TRIAGE_LOG);
  return withFileLock(file, () => {
    const { text, stale } = readTriage(root, baseRef);
    if (text && keep.length) {
      for (const e of parseTriageLog(text).entries) {
        if (keep.some((k) => k.branch === e.branch && k.task === e.task)) stale.delete(e.line);
      }
    }
    if (!text || !stale.size) return 0;
    writeFileAtomic(file, text.split('\n').filter((_, i) => !stale.has(i + 1)).join('\n'));
    return stale.size;
  });
}

/**
 * The files of the current task (plus uncommitted changes) and what they were compared with, in the order of
 * `comparison` (base.js): `--base`; the commit on the branch's latest triage line while it is an ancestor of HEAD;
 * the branch start; the merge base with the base branch.
 * @param {string} root
 * @param {ReturnType<typeof parseTriageLog> | null} log live lines (from `readTriage`)
 * @param {string} branch
 * @param {{ explicit?: string, env?: NodeJS.ProcessEnv, base: ReturnType<typeof baseBranch> }} opts `base`: the one
 *   `readTriage` used, so it is resolved once
 * @returns {{ files: string[], anchor: string | null, since: string | null, label: string, warnings: string[] }}
 *   `anchor`: the triage commit when that line decided; `since`: the commit compared with (null: only uncommitted changes)
 */
export function taskFiles(root, log, branch, { explicit, env, base }) {
  const cmp = comparison(root, { explicit, env, base, anchor: taskAnchor(log?.entries ?? [], branch) });
  return {
    files: changedFiles(root, { since: cmp.commit ?? 'HEAD' }),
    anchor: cmp.mark === 'task' ? cmp.commit : null,
    since: cmp.commit,
    label: cmp.label,
    warnings: cmp.warnings,
  };
}

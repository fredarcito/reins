// What `check` caught on this machine, in .reins/progress/caught.log: the evidence of whether reins is worth having.
// Nothing else keeps it: a violation fixed before the commit leaves no trace in git. One line per violation and branch,
// the first time it is found: `date | commit or check | branch | rule | file → file` (a cycle, by its first import).
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { comparison } from './base.js';
import { REINS_DIR, mainCheckout } from './context.js';
import { withFileLock } from './local-state.js';
import { changedFiles, readText } from './project.js';

export const CAUGHT_LOG = `${REINS_DIR}/progress/caught.log`;

const SEPARATOR = ' | ';
const ENTRY = /^\d{4}-\d\d-\d\d \| (?:commit|check) \| /;
const linesOf = (root) => (readText(root, CAUGHT_LOG) ?? '').split('\n').filter((line) => ENTRY.test(line));
/** A line without its date and who found it: the same violation on the same branch is written once. */
const identityOf = (line) => line.split(SEPARATOR).slice(2).join(SEPARATOR);

const currentBranch = (root) => {
  try {
    return execFileSync('git', ['symbolic-ref', '--short', '-q', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'HEAD'; // a rebase, or a commit checked out by its id
  }
};

/** The violations with a file this work changed. A new rule in the plan finds the others in old code: nobody was stopped. */
function ofThisWork(root, violations, env) {
  const changed = new Set(changedFiles(root, { since: comparison(root, { env }).commit ?? 'HEAD' }));
  return violations.filter(({ from, to, files = [] }) => [from, to, ...files].some((file) => changed.has(file)));
}

/**
 * Writes down the errors a check has just found. Never in CI, where the pull request shows them, and never fails: what
 * matters is the check's answer.
 * @param {string} root
 * @param {{ rule: string, from: string, to?: string, files?: string[] }[]} errors
 * @param {{ inCommit: boolean, date: string, env: NodeJS.ProcessEnv }} opts `inCommit`: they are in what is staged
 */
export function recordCaught(root, errors, { inCommit, date, env }) {
  if (!errors.length || env.CI) return;
  try {
    const branch = currentBranch(root);
    const lines = (inCommit ? errors : ofThisWork(root, errors, env)).map(({ rule, from, to }) =>
      [date, inCommit ? 'commit' : 'check', branch, rule, to ? `${from} → ${to}` : from].join(SEPARATOR).replace(/[\r\n]+/g, ' '));
    const main = mainCheckout(root); // an agent's git worktree is deleted when it ends
    const file = path.join(main, CAUGHT_LOG);
    withFileLock(file, () => {
      const known = new Set(linesOf(main).map(identityOf));
      const added = lines.filter((line) => !known.has(identityOf(line)));
      if (!added.length) return;
      mkdirSync(path.dirname(file), { recursive: true });
      appendFileSync(file, `${added.join('\n')}\n`);
    });
  } catch {
    // a read-only checkout, for example
  }
}

/**
 * What to tell the person, or null when nothing was caught yet.
 * @param {string} root
 */
export function caughtSummary(root) {
  const entries = linesOf(mainCheckout(root)).map((line) => line.split(SEPARATOR));
  if (!entries.length) return null;
  const inCommits = entries.filter(([, foundBy]) => foundBy === 'commit').length;
  return `Since ${entries[0][0]} reins has caught ${entries.length} violation${entries.length === 1 ? '' : 's'} on this machine${inCommits ? `, ${inCommits} of them in a commit it stopped` : ''}. Nothing to do; the list is in ${CAUGHT_LOG}.`;
}

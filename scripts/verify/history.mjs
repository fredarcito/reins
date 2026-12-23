#!/usr/bin/env node
// Does reins hold in a repo? Runs this checkout's `check` on every change merged to the main branch, oldest first, always
// with today's plan and no baseline, and counts the changes that brought a violation, before and after the repo had reins.
//
// Usage: node scripts/verify/history.mjs <repo> <first day> <day reins arrived> [branch]     (days: YYYY-MM-DD)
// The repo is only read: the work is done in clones in the temp folder. About a minute for 180 changes of a 700-file app.
import { execFile, execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const WORKERS = 5;
const PLAN = '.reins/architecture.yml';
const [repoArgument, firstDay, reinsDay, branch = 'origin/main'] = process.argv.slice(2);
if (!reinsDay) {
  console.error('Usage: node scripts/verify/history.mjs <repo> <first day> <day reins arrived> [branch]');
  process.exit(2);
}
const repo = path.resolve(repoArgument);
const cli = fileURLToPath(new URL('../../packages/cli/src/main.js', import.meta.url));
const monorepo = fileURLToPath(new URL('../..', import.meta.url));
const execute = promisify(execFile);
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 }).trim();

/** Run in a process of its own: the adapters keep what they read of a folder. */
const CHECK = `
const { run } = await import(${JSON.stringify(cli)});
const lines = [];
const code = await run(['check', '--json'], { cwd: process.argv[1], env: { PATH: process.env.PATH }, adapterSearchPaths: [${JSON.stringify(monorepo)}], out: (text) => lines.push(text), err: (text) => lines.push(text) });
process.stdout.write(code === 2 ? 'null' : lines.join('\\n'));`;

/** @returns {Promise<Set<string> | null>} the violations of a commit, or null when check could not run */
async function violationsOf(folder, commit, planFile) {
  git(folder, 'checkout', '-q', '-f', '--detach', commit);
  mkdirSync(path.join(folder, '.reins'), { recursive: true });
  copyFileSync(planFile, path.join(folder, PLAN));
  rmSync(path.join(folder, '.reins/baseline.json'), { force: true });
  const { stdout } = await execute('node', ['--input-type=module', '-e', CHECK, folder], { maxBuffer: 1 << 28 });
  const report = JSON.parse(stdout);
  return report && new Set(report.violations.filter(({ rule }) => rule !== 'integrity').map(({ key }) => key));
}

/** How often chance alone would leave `after` or fewer of all the violations in the last changes. */
function chanceOf(before, after) {
  const changes = before.changes + after.changes;
  const violations = before.violations + after.violations;
  const ways = (total, chosen) => Array.from({ length: chosen }, (_, index) => (total - index) / (index + 1)).reduce((product, part) => product * part, 1);
  let chance = 0;
  for (let late = 0; late <= after.violations; late += 1) chance += (ways(after.changes, late) * ways(before.changes, violations - late)) / ways(changes, violations);
  return chance;
}

const merged = git(repo, 'log', branch, '--first-parent', '--reverse', `--since=${firstDay} 00:00`, '--format=%H %cs').split('\n').map((line) => line.split(' '));
const commits = [[git(repo, 'rev-parse', `${merged[0][0]}^1`), ''], ...merged];
const work = mkdtempSync(path.join(tmpdir(), 'reins-history-'));
const planFile = path.join(work, 'plan.yml');
const found = new Array(commits.length);
try {
  writeFileSync(planFile, `${git(repo, 'show', `${branch}:${PLAN}`)}\n`);
  let next = 0;
  await Promise.all(Array.from({ length: WORKERS }, async (_, number) => {
    const folder = path.join(work, `clone${number}`);
    git(work, 'clone', '-q', '--shared', '--no-checkout', repo, folder);
    while (next < commits.length) {
      const index = next++;
      found[index] = await violationsOf(folder, commits[index][0], planFile);
    }
  }));
} finally {
  rmSync(work, { recursive: true, force: true });
}

const before = { changes: 0, violations: 0 };
const after = { changes: 0, violations: 0 };
let known = found[0] ?? new Set();
for (const [index, [commit, day]] of commits.entries()) {
  if (index === 0) continue;
  const now = found[index];
  if (!now) {
    console.log(`${day} ${commit.slice(0, 7)}: check could not run`);
    continue;
  }
  const brought = [...now].filter((key) => !known.has(key));
  const period = day < reinsDay ? before : after;
  period.changes += 1;
  period.violations += brought.length;
  for (const key of brought) console.log(`${day} ${commit.slice(0, 7)}: ${key}`);
  known = now;
}
console.log(`before reins: ${before.violations} violations in ${before.changes} changes`);
console.log(`with reins:   ${after.violations} violations in ${after.changes} changes`);
console.log(`by chance alone, ${Math.round(chanceOf(before, after) * 100)} times in 100`);

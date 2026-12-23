#!/usr/bin/env node
// Does `reins triage "<reason>"` suggest the right notes? For each change merged to a repo's main branch, asks this
// checkout's triage with the change's title, in the repo as it was just before it, and compares the notes it suggests with
// the notes of the files that the change touched. Changes to files without a note don't count.
//
// Usage: node scripts/verify/triage-quality.mjs <repo> [how many changes, newest first: 70] [branch]
// The repo is only read: the work is done in the temp folder. No model is used.
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { loadNotes } from '../../packages/cli/src/project.js';
import { notesFor } from '../../packages/core/src/index.js';

const WORKERS = 5;
const [repoArgument, wanted = '70', branch = 'origin/main'] = process.argv.slice(2);
if (!repoArgument) {
  console.error('Usage: node scripts/verify/triage-quality.mjs <repo> [changes] [branch]');
  process.exit(2);
}
const repo = path.resolve(repoArgument);
const reins = fileURLToPath(new URL('../../packages/cli/src/bin.js', import.meta.url));
const execute = promisify(execFile);
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28 }).trim();

/** What a person would say: the title without its type (`feat(cart):`), ticket or pull request number. */
const reasonOf = (title) => title.replace(/\(#\d+\)/g, '').replace(/^\w+(\([^)]*\))?!?:\s*/, '').replace(/\b[A-Z]{2,5}-\d+\b:?/g, '').trim();

/** @returns {Promise<{ right: string[], suggested: string[] } | null>} null when no changed file has a note */
async function compare(folder, commit, title) {
  const changed = git('diff-tree', '-m', '--first-parent', '--no-commit-id', '--name-only', '-r', commit).split('\n').filter(Boolean);
  mkdirSync(folder);
  try {
    await execute('sh', ['-c', 'git -C "$1" archive "$2^" | tar -x -C "$3" && git -C "$3" init -q && git -C "$3" add -A', 'sh', repo, commit, folder], { maxBuffer: 1 << 28 });
    const { notes } = loadNotes(folder);
    const right = [...new Set(changed.flatMap((file) => notesFor(file, notes).map((note) => note.file)))];
    if (!right.length) return null;
    const { stdout } = await execute('node', [reins, 'triage', reasonOf(title)], { cwd: folder, env: { PATH: process.env.PATH }, maxBuffer: 1 << 28 });
    return { right, suggested: [...new Set([...stdout.matchAll(/^\s+(\.reins\/notes\/\S+\.md)/gm)].map((match) => match[1]))] };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const queue = git('log', branch, '--first-parent', `-${wanted}`, '--format=%H%x09%s').split('\n').map((line) => line.split('\t'));
const work = mkdtempSync(path.join(tmpdir(), 'reins-triage-'));
const answers = [];
try {
  await Promise.all(Array.from({ length: WORKERS }, async () => {
    while (queue.length) {
      const [commit, title] = queue.shift();
      const answer = await compare(path.join(work, commit), commit, title);
      if (answer) answers.push(answer);
    }
  }));
} finally {
  rmSync(work, { recursive: true, force: true });
}

const hitsOf = ({ right, suggested }) => right.filter((file) => suggested.includes(file)).length;
const sum = (value) => answers.reduce((total, answer) => total + value(answer), 0);
const timesUsed = new Map();
for (const file of answers.flatMap(({ right }) => right)) timesUsed.set(file, (timesUsed.get(file) ?? 0) + 1);
console.log(`${answers.length} changes to files that have a note`);
console.log(`at least one right note suggested: ${sum((answer) => Number(hitsOf(answer) > 0))}; the first one is right: ${sum(({ right, suggested }) => Number(right.includes(suggested[0])))}; nothing suggested: ${sum(({ suggested }) => Number(!suggested.length))}`);
console.log(`always suggesting the most used note would be right ${Math.max(0, ...timesUsed.values())} times`);
console.log(`notes: ${sum(({ suggested }) => suggested.length)} suggested, ${sum(hitsOf)} right, ${sum(({ right }) => right.length)} to find`);

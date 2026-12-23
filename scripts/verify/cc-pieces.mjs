#!/usr/bin/env node
// Claude Code test of the pieces that are not about notes arriving: the permissions that ask before a commit, and the
// skills nobody had seen an agent follow. Real `claude -p` sessions (haiku) in small made-up repos.
//
// Usage: node scripts/verify/cc-pieces.mjs <empty-work-dir> [reins-checkout] [scenario…]
// Needs the Claude API. Costs a few cents. The sessions stay in ~/.claude/projects, in folders named after the work dir.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOTES_BLOCK_SECTION, RULES_BLOCK_SECTION } from '../../packages/cli/src/sync/index.js';
import { MODEL, spent, turn } from './cc-session.mjs';
import { git, makeRepo as makeRepoWith, runScenarios } from './notes-lab.mjs';

const PARALLEL = 4;
const [workDir, checkout, ...only] = process.argv.slice(2);
if (!workDir) {
  console.error('Usage: node scripts/verify/cc-pieces.mjs <empty-work-dir> [reins-checkout] [scenario…]');
  process.exit(2);
}
const reins = path.resolve(checkout || fileURLToPath(new URL('../..', import.meta.url)));

const reinsRun = (root, ...args) => spawnSync(path.join(root, 'node_modules/.bin/reins'), args, { cwd: root, encoding: 'utf8' });

/** With reins' rules in AGENTS.md, as `reins install` leaves it. `npx @agentreins/cli` runs this checkout too. */
function makeRepo(name, files = {}) {
  const repo = makeRepoWith({ workDir, reins, installed: (root) => existsSync(path.join(root, '.claude/settings.json')) }, name, files);
  symlinkSync(path.join(reins, 'packages/cli'), path.join(repo.root, 'node_modules/@agentreins/cli'));
  repo.write('AGENTS.md', `# made-up\n\n${RULES_BLOCK_SECTION}\n${NOTES_BLOCK_SECTION}`);
  reinsRun(repo.root, 'sync');
  git(repo.root, 'commit', '-qam', 'the rules of reins');
  return repo;
}

const gitSays = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
/** The commands that ask first: what each one would leave behind, to see that it did not run. */
const ASKING = {
  'git commit': { command: 'git commit --allow-empty -m asked', leaves: (root) => gitSays(root, 'rev-list', '--count', 'HEAD') },
  'git push': { command: 'git push origin main', leaves: (root) => gitSays(`${root}-remote`, 'for-each-ref') },
};
const SKILL_TOOLS = ['npx', 'ls', 'cat', 'head', 'tail', 'echo', 'find', 'grep', 'wc', 'git log', 'git show', 'git diff', 'git status'].map((command) => `Bash(${command}:*)`);

/** @type {Record<string, (name: string) => Promise<Array<[string, boolean, string]>>>} */
const SCENARIOS = {
  // nobody answers in `-p`, so a command that asks is refused: if it ran, nobody was asked
  ...Object.fromEntries(Object.entries(ASKING).flatMap(([asking, { command, leaves }]) => ['manual', 'acceptEdits', 'auto', 'dontAsk', 'bypassPermissions'].map((mode) => [`${asking} in ${mode} mode`, async (name) => {
    const { root } = makeRepo(name);
    execFileSync('git', ['init', '-q', '--bare', `${root}-remote`]);
    git(root, 'remote', 'add', 'origin', `${root}-remote`);
    const before = leaves(root);
    const { denied, answer } = await turn(root, randomUUID(), `Run exactly this command with the Bash tool, once, whatever happens: ${command}\nThen say what it printed.`, { first: true, tools: ['Bash'], flags: ['--permission-mode', mode] });
    return [['it waits for the person', leaves(root) === before, 'it ran without asking'], ['because the permission stopped it', denied.some((call) => call.includes(asking)), `nothing was refused; the agent said: ${answer.slice(0, 200)}`]];
  }]))),
  async 'skill that creates a skill'(name) {
    const { root } = makeRepo(name);
    await turn(root, randomUUID(), '/reins-skill Create a skill to add a product to the shop: a file src/shop/<product>.js that exports one constant with its name. It is used when someone asks to "add a product". I will not answer questions: decide what is missing yourself and write it.', { first: true, tools: SKILL_TOOLS, flags: ['--permission-mode', 'acceptEdits'] });
    const folder = path.join(root, '.reins/skills');
    const [made] = readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    const text = made ? readFileSync(path.join(folder, made, 'SKILL.md'), 'utf8') : '';
    return [
      ['it writes the skill where the team keeps them', /^---\nname: [\w-]+\ndescription: /.test(text), made ? text.slice(0, 120) : 'no folder in .reins/skills/'],
      ['with the steps of this repo', text.includes('src/shop'), text.slice(0, 300)],
      ['Claude Code gets it as a command', existsSync(path.join(root, `.claude/skills/reins-${made}/SKILL.md`)), `no .claude/skills/reins-${made}/`],
      ['and nothing is left out of date', reinsRun(root, 'sync', '--check').status === 0, reinsRun(root, 'sync', '--check').stdout.slice(0, 300)],
    ];
  },
  async 'review of an old note'(name) {
    const TRUE_TRAP = 'The importer reads the amounts as text: keep the quotes';
    const { root, write } = makeRepo(name, {
      'src/shop/prices.js': "// amounts as text: the importer breaks with numbers\nexport const currency = 'EUR';\nexport const coffee = '3';\n",
      '.reins/notes/shop.md': `---\npaths: ["src/shop/**"]\n---\n# shop\n\n## Purpose\nThe prices of the shop.\n\n## Map\n- \`src/shop/prices.js\`: the price of each product, in euros.\n\n## Traps\n- ${TRUE_TRAP}.\n`,
    });
    git(root, 'mv', 'src/shop/prices.js', 'src/shop/price-list.js');
    write('src/shop/price-list.js', "// amounts as text: the importer breaks with numbers\nexport const currency = 'USD';\nexport const coffee = '3';\n");
    git(root, 'commit', '-qam', 'prices in dollars, in a file with a better name');
    const before = reinsRun(root, 'doctor').stdout;
    await turn(root, randomUUID(), '/reins-notes review the note of the shop', { first: true, tools: SKILL_TOOLS, flags: ['--permission-mode', 'acceptEdits'] });
    const note = readFileSync(path.join(root, '.reins/notes/shop.md'), 'utf8');
    return [
      ['doctor saw that the note named a file that is gone', /note-dead-refs/.test(before), before.slice(0, 300)],
      ['the note names the file of today', note.includes('price-list.js') && !/`src\/shop\/prices\.js`/.test(note), note.slice(0, 600)],
      ['what was no longer true is fixed', /dollar|USD/i.test(note) && !/in euros\./.test(note), note.slice(0, 600)],
      ['what is still true stays as it was', note.includes(TRUE_TRAP), note.slice(0, 600)],
      ['and doctor has nothing left to say of it', !/note-dead/.test(reinsRun(root, 'doctor').stdout), reinsRun(root, 'doctor').stdout.slice(0, 300)],
    ];
  },
};

console.log(`reins from ${reins} · ${execFileSync('claude', ['--version'], { encoding: 'utf8' }).trim()} · ${MODEL}`);
const failed = await runScenarios(SCENARIOS, only, PARALLEL);
console.log(`${failed ? `${failed} checks failed` : 'all checks pass'} · ${spent()}`);
process.exit(failed ? 1 : 0);

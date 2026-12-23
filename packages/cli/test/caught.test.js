// What `check` writes down when it finds new errors (.reins/progress/caught.log), and how the person sees it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { cli, git, tempDir } from './helpers.js';

const LOG = '.reins/progress/caught.log';
const ALLOWED = 'export const value = 1;\n';
const FORBIDDEN = "import { Page } from '../ui/Page.js';\nexport const value = Page;\n"; // data is below ui
const plan = (extra = '') => `version: 1\nadapters: [js]\nlayers:\n  - { name: ui, paths: ["src/ui/**"] }\n  - { name: data, paths: ["src/data/**"] }\n${extra}`;

const write = (dir, file, text) => {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
};
const logOf = (dir) => (existsSync(path.join(dir, LOG)) ? readFileSync(path.join(dir, LOG), 'utf8').trimEnd().split('\n') : []);

function repo(files = {}) {
  const dir = tempDir({
    '.gitignore': 'node_modules\n.reins/progress/\n',
    'package.json': { name: 'app', type: 'module' },
    'src/ui/Page.js': 'export const Page = () => null;\n',
    'src/data/rows.js': ALLOWED,
    '.reins/architecture.yml': plan(),
    '.reins/baseline.json': '{ "version": 1, "violations": [] }\n',
    ...files,
  });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@t');
  git(dir, 'config', 'user.name', 't');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'init');
  return dir;
}

test('a stopped commit is written once per branch, and the doctor says how many there are', async () => {
  const dir = repo();
  assert.doesNotMatch((await cli(dir, ['doctor'])).stdout, /caught/);
  write(dir, 'src/data/Botón.js', FORBIDDEN);
  git(dir, 'add', '-A');
  for (const today of ['2026-12-01', '2026-12-02']) assert.equal((await cli(dir, ['check', '--staged'], { today })).code, 1);
  assert.deepEqual(logOf(dir), ['2026-12-01 | commit | main | layer-direction | src/data/Botón.js → src/ui/Page.js']);

  // the whole project finds the same one: nothing new to say
  assert.equal((await cli(dir, ['check', '--json'])).code, 1);
  assert.equal(logOf(dir).length, 1);

  git(dir, 'switch', '-qc', 'feat/other');
  write(dir, 'src/data/rows.js', FORBIDDEN);
  await cli(dir, ['check'], { today: '2026-12-03' });
  assert.deepEqual(logOf(dir).slice(1).sort(), [
    '2026-12-03 | check | feat/other | layer-direction | src/data/Botón.js → src/ui/Page.js',
    '2026-12-03 | check | feat/other | layer-direction | src/data/rows.js → src/ui/Page.js',
  ]);

  const { stdout, code } = await cli(dir, ['doctor']);
  assert.equal(code, 0);
  assert.match(stdout, /^Since 2026-12-01 reins has caught 3 violations on this machine, 1 of them in a commit it stopped\. Nothing to do; the list is in \.reins\/progress\/caught\.log\.$/m);
});

test('a commit with nothing wrong writes nothing', async () => {
  const dir = repo();
  write(dir, 'src/data/more.js', ALLOWED);
  git(dir, 'add', '-A');
  assert.equal((await cli(dir, ['check', '--staged'])).code, 0);
  assert.equal((await cli(dir, ['check'])).code, 0);
  assert.equal(existsSync(path.join(dir, '.reins/progress')), false);
});

test('a new rule that finds old code stopped nobody', async () => {
  const dir = repo({ '.reins/architecture.yml': plan('rules:\n  layer-direction: off\n'), 'src/data/rows.js': FORBIDDEN, 'src/data/other.js': FORBIDDEN });
  write(dir, '.reins/architecture.yml', plan());
  write(dir, 'src/data/other.js', `${FORBIDDEN}\n`);
  const { code, stdout } = await cli(dir, ['check', '--json']);
  assert.equal(code, 1);
  assert.equal(JSON.parse(stdout).summary.newErrors, 2);
  assert.deepEqual(logOf(dir), ['2026-11-04 | check | main | layer-direction | src/data/other.js → src/ui/Page.js']);
});

test('CI, and a repo without a baseline yet, write nothing', async () => {
  const dir = repo();
  write(dir, 'src/data/rows.js', FORBIDDEN);
  git(dir, 'add', '-A');
  assert.equal((await cli(dir, ['check'], { env: { CI: 'true' } })).code, 1);
  assert.deepEqual(logOf(dir), []);

  const young = repo({ '.reins/baseline.json': '' });
  git(young, 'rm', '-qf', '.reins/baseline.json');
  write(young, 'src/data/rows.js', FORBIDDEN);
  git(young, 'add', '-A');
  assert.equal((await cli(young, ['check', '--staged'])).code, 1);
  assert.deepEqual(logOf(young), []);
});

test('what an agent finds in its git worktree is kept in the main checkout', async () => {
  const dir = repo();
  const worktree = path.join(dir, '.claude/worktrees/agent-1');
  git(dir, 'worktree', 'add', '-qb', 'agent-1', worktree);
  write(worktree, 'src/data/rows.js', FORBIDDEN);
  git(worktree, 'add', '-A');
  assert.equal((await cli(worktree, ['check', '--staged'])).code, 1);
  assert.deepEqual(logOf(worktree), []);
  assert.deepEqual(logOf(dir), ['2026-11-04 | commit | agent-1 | layer-direction | src/data/rows.js → src/ui/Page.js']);
});

test('a cycle is one line, also while it grows, and a commit out of any branch has one', async () => {
  const dir = repo();
  git(dir, 'checkout', '-q', '--detach');
  write(dir, 'src/data/a.js', "import './b.js';\n");
  write(dir, 'src/data/b.js', "import './a.js';\n");
  await cli(dir, ['check']);
  write(dir, 'src/data/b.js', "import './a.js';\nimport './c.js';\n");
  write(dir, 'src/data/c.js', "import './a.js';\n");
  await cli(dir, ['check']);
  assert.deepEqual(logOf(dir), ['2026-11-04 | check | HEAD | no-cycles | src/data/a.js → src/data/b.js']);
});

test('a file name with a line break is still one line', { skip: process.platform === 'win32' }, async () => {
  const dir = repo();
  write(dir, 'src/data/line\nbreak.js', FORBIDDEN);
  git(dir, 'add', '-A');
  await cli(dir, ['check', '--staged']);
  await cli(dir, ['check', '--staged']);
  assert.deepEqual(logOf(dir), ['2026-11-04 | commit | main | layer-direction | src/data/line break.js → src/ui/Page.js']);
});

test('a line that reins did not write is not a violation', async () => {
  const dir = repo();
  write(dir, 'src/data/rows.js', FORBIDDEN);
  git(dir, 'add', '-A');
  await cli(dir, ['check', '--staged']);
  const [line] = logOf(dir);
  write(dir, '.reins/progress/caught.log', `<<<<<<< HEAD\nnotes of mine | about this\n${line}\n`);
  assert.match((await cli(dir, ['doctor'])).stdout, /Since 2026-11-04 reins has caught 1 violation on this machine/);
});

test('the answer of check does not change when the line cannot be written', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const dir = repo();
  mkdirSync(path.join(dir, '.reins/progress'));
  chmodSync(path.join(dir, '.reins/progress'), 0o500);
  write(dir, 'src/data/rows.js', FORBIDDEN);
  git(dir, 'add', '-A');
  const { code, stdout, stderr } = await cli(dir, ['check', '--staged']);
  chmodSync(path.join(dir, '.reins/progress'), 0o700);
  assert.equal(code, 1);
  assert.match(stdout, /Result: FAIL/);
  assert.equal(stderr, '');
});

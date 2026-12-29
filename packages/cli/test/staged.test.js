// `reins check --staged`, what the pre-commit hook runs: it answers for what `git commit` is about to record, whatever
// the disk has. The last tests make real commits through the hook.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleaningUp } from '../src/cleanup.js';
import { cli, cliDir, git, tempDir } from './helpers.js';

const ALLOWED = 'export const value = 1;\n';
const FORBIDDEN = "import { Page } from '../ui/Page.js';\nexport const value = Page;\n"; // data is below ui
const PLAN = 'version: 1\nadapters: [js]\nlayers:\n  - { name: ui, paths: ["src/ui/**"] }\n  - { name: generated, paths: ["src/generated/**"] }\n  - { name: data, paths: ["src/data/**"] }\n';
const FILES = {
  '.gitignore': 'node_modules\nsrc/generated/\n.generated/\n.reins/progress/\n', // the last one, as `reins install` writes it
  'package.json': { name: 'app', type: 'module' },
  'README.md': 'one\n',
  'src/ui/Page.js': 'export const Page = () => null;\n',
  'src/data/rows.js': ALLOWED,
  'src/data/other.js': ALLOWED,
  '.reins/architecture.yml': PLAN,
  '.reins/baseline.json': '{ "version": 1, "violations": [] }\n',
};

const write = (dir, file, text) => {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
};

function repo(files = {}, { commit = true } = {}) {
  const dir = tempDir({ ...FILES, ...files });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@t');
  git(dir, 'config', 'user.name', 't');
  if (commit) {
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'init');
  }
  return dir;
}

/** Runs `use` with another folder for temporary files. */
async function withTempFolder(folder, use) {
  const names = ['TMPDIR', 'TEMP', 'TMP'];
  const before = names.map((name) => process.env[name]);
  for (const name of names) process.env[name] = folder;
  try {
    return await use();
  } finally {
    names.forEach((name, index) => { if (before[index] === undefined) delete process.env[name]; else process.env[name] = before[index]; });
  }
}

/** The violations of `check --staged`, as `from → to`, and its warnings. */
async function staged(dir) {
  const { code, stdout, stderr } = await cli(dir, ['check', '--staged', '--json']);
  assert.ok(code < 2, stderr);
  const { violations, warnings } = JSON.parse(stdout);
  return { code, found: violations.map(({ from, to }) => `${from} → ${to}`), warnings };
}

test('names with accents, commas, quotes, spaces or line breaks are checked', async () => {
  const dir = repo();
  const names = ['Botón.js', 'a,b.js', 'año 2026, niño.js', "it's.js", 'quote".js', 'back`tick.js', '日本.js', '*.js', '[id].js', '-dash.js', 'line\nbreak.js'];
  for (const name of names) write(dir, `src/data/${name}`, FORBIDDEN);
  git(dir, 'add', '-A');
  const { code, found } = await staged(dir);
  assert.equal(code, 1);
  assert.deepEqual(found.sort(), names.map((name) => `src/data/${name} → src/ui/Page.js`).sort());
});

test('what is staged decides, not the disk', async () => {
  const dir = repo();
  write(dir, 'src/data/rows.js', FORBIDDEN);
  git(dir, 'add', 'src');
  const asStaged = await cli(dir, ['check', '--staged']);
  assert.equal(asStaged.code, 1);
  assert.match(asStaged.stdout, /\(staged files only\)\n/);
  assert.doesNotMatch(asStaged.stdout, /Already fixed on disk/);

  write(dir, 'src/data/rows.js', ALLOWED);
  const onlyOnDisk = await cli(dir, ['check', '--staged']);
  assert.equal(onlyOnDisk.code, 1, 'a fix nobody staged is not in the commit');
  assert.match(onlyOnDisk.stdout, /\(staged files only, as they are staged: some are different on disk\)[\s\S]*Already fixed on disk\? Stage the fix with `git add` and commit again\./);

  git(dir, 'add', 'src');
  write(dir, 'src/ui/Page.js', 'export const Page = () => 1;\n');
  git(dir, 'add', 'src');
  write(dir, 'src/data/rows.js', FORBIDDEN);
  write(dir, 'src/data/draft.js', FORBIDDEN);
  assert.deepEqual((await staged(dir)).found, [], 'unfinished work on disk is not in the commit either');
});

test('a file moved to where its imports are not allowed is checked', async () => {
  const dir = repo({ 'src/ui/Widget.js': FORBIDDEN }); // allowed there: ui imports ui
  git(dir, 'mv', 'src/ui/Widget.js', 'src/data/Widget.js');
  assert.deepEqual((await staged(dir)).found, ['src/data/Widget.js → src/ui/Page.js']);
});

test('a file deleted or renamed only on disk is still in the commit', async () => {
  const dir = repo();
  write(dir, 'src/data/rows.js', FORBIDDEN);
  git(dir, 'add', 'src');
  rmSync(path.join(dir, 'src/ui/Page.js'));
  assert.deepEqual((await staged(dir)).found, ['src/data/rows.js → src/ui/Page.js']);
  renameSync(path.join(dir, 'src/data/rows.js'), path.join(dir, 'src/data/moved.js'));
  assert.deepEqual((await staged(dir)).found, ['src/data/rows.js → src/ui/Page.js']);
});

test('a file git was told not to look at is judged by what is staged too', async () => {
  for (const mark of ['assume-unchanged', 'skip-worktree']) {
    const dir = repo();
    write(dir, 'src/data/rows.js', FORBIDDEN);
    git(dir, 'add', 'src');
    git(dir, 'update-index', `--${mark}`, 'src/data/rows.js');
    write(dir, 'src/data/rows.js', ALLOWED);
    assert.deepEqual((await staged(dir)).found, ['src/data/rows.js → src/ui/Page.js'], `${mark}: right only on disk`);

    const local = repo();
    git(local, 'update-index', `--${mark}`, 'src/data/rows.js');
    write(local, 'src/data/rows.js', FORBIDDEN);
    write(local, 'src/data/other.js', "import './rows.js';\n");
    write(local, 'src/ui/Page.js', "import '../data/rows.js';\nexport const Page = () => 1;\n");
    git(local, 'add', 'src/ui', 'src/data/other.js');
    assert.deepEqual(await staged(local), { code: 0, found: [], warnings: (await staged(repo())).warnings }, `${mark}: a change of this machine is not in the commit, and the file is`);
  }
});

test('in a sparse checkout the files left out are not seen, with or without the copy', async () => {
  const dir = repo({ 'src/far/away.js': ALLOWED });
  git(dir, 'sparse-checkout', 'set', '--cone', 'src/ui', 'src/data', '.reins');
  write(dir, 'src/data/rows.js', `import '../far/away.js';\n${FORBIDDEN}`);
  git(dir, 'add', 'src/data');
  const onDisk = await staged(dir);
  assert.deepEqual(onDisk.found, ['src/data/rows.js → src/ui/Page.js']);
  assert.match(onDisk.warnings.join('\n'), /could not be resolved, so they are not checked: '\.\.\/far\/away\.js'/);
  write(dir, 'README.md', 'two\n');
  assert.deepEqual(await staged(dir), onDisk);
});

test('a link that git keeps leads to the same place from the copy, also outside the repo', async () => {
  const outside = tempDir({ 'tool.js': ALLOWED, 'deep/single.js': ALLOWED });
  const dir = repo();
  const link = (target, name) => symlinkSync(path.relative(path.dirname(path.join(dir, name)), target), path.join(dir, name));
  link(outside, 'src/ui/shared');
  link(path.join(outside, 'deep/single.js'), 'src/ui/Single.js');
  link(path.join(dir, 'src/ui'), 'src/same');
  write(dir, 'src/data/rows.js', "import '../ui/shared/tool.js';\nimport '../ui/Single.js';\nimport '../same/Page.js';\n");
  git(dir, 'add', 'src');
  const onDisk = await staged(dir);
  assert.deepEqual(onDisk.found.sort(), ['src/ui/Page.js', 'src/ui/Single.js', 'src/ui/shared/tool.js'].map((to) => `src/data/rows.js → ${to}`));
  write(dir, 'README.md', 'two\n');
  // the copy goes one level deeper than the repo: next to it, the same relative path would lead there by chance
  const deeper = path.join(tempDir({ 'copies/README.md': '' }), 'copies');
  assert.deepEqual(await withTempFolder(deeper, () => staged(dir)), onDisk);
});

test('the plan and the baseline are the staged ones; one that git does not have yet is read from disk', async () => {
  const dir = repo();
  write(dir, 'src/data/rows.js', FORBIDDEN);
  git(dir, 'add', 'src');
  write(dir, '.reins/architecture.yml', 'version: 1\nadapters: [js]\nlayers: []\n');
  assert.equal((await staged(dir)).code, 1, 'the plan on disk has no layers, but nobody staged it');

  write(dir, '.reins/architecture.yml', PLAN);
  write(dir, '.reins/baseline.json', '{ "version": 1, "violations": [{ "key": "layer-direction|src/data/rows.js|src/ui/Page.js", "rule": "layer-direction", "from": "src/data/rows.js", "to": "src/ui/Page.js" }] }\n');
  assert.equal((await staged(dir)).code, 1, 'a violation frozen only on disk is new in the commit');
  git(dir, 'add', '.reins');
  write(dir, '.reins/baseline.json', '{ "version": 1, "violations": [] }\n');
  assert.equal((await staged(dir)).code, 0, 'and one frozen in the commit is not');

  const adopting = tempDir(FILES);
  rmSync(path.join(adopting, '.reins'), { recursive: true });
  git(adopting, 'init', '-q');
  write(adopting, 'src/data/rows.js', FORBIDDEN);
  git(adopting, 'add', '-A');
  write(adopting, '.reins/architecture.yml', PLAN);
  write(adopting, 'README.md', 'two\n');
  const first = await staged(adopting);
  assert.deepEqual(first.found, ['src/data/rows.js → src/ui/Page.js']);
  assert.match(first.warnings.join('\n'), /baseline\.json not found/);
});

test('the answer is the same with and without the copy: it also sees what the index does not have', async () => {
  const library = repo({ 'index.js': ALLOWED });
  const outside = tempDir({ 'package.json': { name: 'linked', main: 'index.js' }, 'index.js': ALLOWED });
  const dir = repo({ 'jsconfig.json': '{ "extends": "./.generated/jsconfig.json" }\n', 'src/ui/kit/package.json': { name: 'kit', main: 'index.js' }, 'src/ui/kit/index.js': ALLOWED });
  git(dir, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', library, 'src/ui/library');
  write(dir, '.generated/jsconfig.json', '{ "compilerOptions": { "paths": { "@/*": ["../src/*"] } } }\n');
  write(dir, 'src/generated/client.js', "import { value } from '../data/rows.js';\nexport const client = value;\n");
  write(dir, 'src/ui/New.js', 'export const New = 1;\n');
  mkdirSync(path.join(dir, 'node_modules'));
  symlinkSync(outside, path.join(dir, 'node_modules/linked'), 'junction');
  symlinkSync('../src/ui/kit', path.join(dir, 'node_modules/kit'));
  write(dir, 'src/data/rows.js', [
    "import '../generated/client.js';", // code git ignores
    "import '@/ui/Page.js';", // an alias from a file git ignores
    "import '../ui/New.js';", // a file nobody staged
    "import '../ui/library/index.js';", // a submodule
    "import 'linked';", // a package linked from outside the repo
    "import 'kit';", // a package of this repo, as a workspace links it
    ALLOWED,
  ].join('\n'));
  git(dir, 'add', 'src/data');

  const onDisk = await staged(dir);
  assert.deepEqual(onDisk.found.sort(), ['src/generated/client.js', 'src/ui/New.js', 'src/ui/Page.js', 'src/ui/kit/index.js', 'src/ui/library/index.js'].map((to) => `src/data/rows.js → ${to}`));
  assert.deepEqual(onDisk.warnings, [], 'a layer of ignored code is not an empty layer');
  write(dir, 'README.md', 'two\n');
  assert.deepEqual(await staged(dir), onDisk);
});

test('a package of the repo that leads to its build is followed to its source, in the copy too, built or not', async () => {
  const plan = 'version: 1\nadapters: [js]\nlayers:\n  - { name: app, paths: ["packages/app/**"] }\n  - { name: shared, paths: ["packages/ui/**", "packages/old/**"] }\n';
  const dir = repo({
    '.gitignore': 'node_modules\ndist/\nlib/\nbuild/\n',
    '.reins/architecture.yml': plan,
    'packages/app/package.json': { name: '@acme/app', main: 'dist/index.js', imports: { '#src/*': './build/*' } },
    'packages/app/src/index.js': ALLOWED,
    'packages/ui/package.json': { name: '@acme/ui', exports: './dist/index.js', imports: { '#src/*': './build/*' } },
    'packages/ui/src/index.js': ALLOWED,
    'packages/old/package.json': { name: '@acme/old', main: 'lib/index.js' },
    'packages/old/src/index.js': ALLOWED,
  });
  for (const name of ['app', 'ui', 'old']) {
    mkdirSync(path.join(dir, 'node_modules/@acme'), { recursive: true });
    symlinkSync(`../../packages/${name}`, path.join(dir, 'node_modules/@acme', name), 'junction');
  }
  write(dir, 'packages/ui/src/index.js', "import '@acme/app';\nimport '#src/part.js';\n");
  write(dir, 'packages/ui/src/part.js', "import '@acme/app';\nimport '@acme/old';\n");
  write(dir, 'packages/old/src/index.js', "import '@acme/app';\n");
  git(dir, 'add', 'packages');
  const expected = ['old/src/index.js', 'ui/src/index.js', 'ui/src/part.js'].map((from) => `packages/${from} → packages/app/src/index.js`);
  const answer = async (when) => {
    const { found, warnings } = await staged(dir);
    assert.deepEqual({ found: found.sort(), warnings }, { found: expected, warnings: [] }, when);
  };
  await answer('not built, on disk');
  for (const file of ['app/dist/index.js', 'ui/dist/index.js', 'ui/build/part.js', 'old/lib/index.js']) write(dir, `packages/${file}`, ALLOWED);
  await answer('built, on disk');
  write(dir, 'README.md', 'two\n'); // another change on disk: what is staged is read in a copy
  await answer('built, in the copy');
  for (const folder of ['app/dist', 'ui/dist', 'ui/build', 'old/lib']) rmSync(path.join(dir, 'packages', folder), { recursive: true });
  await answer('not built, in the copy');
});

test('taking a file out of a frozen cycle: the commit passes, the PR map shows nothing new, and the baseline can be updated', async () => {
  const cycle = (next) => `import './${next}.js';\n`;
  const dir = repo({ '.reins/architecture.yml': `${PLAN}rules:\n  - { id: no-cycles, severity: error }\n  - { id: integrity, severity: error }\n`, 'src/ui/a.js': cycle('b'), 'src/ui/b.js': cycle('c'), 'src/ui/c.js': cycle('d'), 'src/ui/d.js': cycle('a') });
  await cli(dir, ['check', '--update-baseline']);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'freeze');
  git(dir, 'checkout', '-qb', 'better');
  write(dir, 'src/ui/c.js', cycle('a'));
  git(dir, 'add', 'src');
  assert.equal((await staged(dir)).code, 0);
  git(dir, 'commit', '-qm', 'd is out of the cycle');
  const map = await cli(dir, ['review', '--map', '--base', 'main']);
  assert.equal(map.code, 0, map.stderr);
  assert.doesNotMatch(map.stdout, /Import cycle/);
  const updated = await cli(dir, ['check', '--update-baseline']);
  assert.match(updated.stdout, /updated: 1 violation\(s\) \(\+0 frozen/);
  const after = await cli(dir, ['check', '--base', 'main']);
  assert.equal(after.code, 0, after.stdout);
  write(dir, 'src/ui/c.js', cycle('d'));
  assert.equal((await cli(dir, ['check', '--base', 'main'])).code, 1, 'once updated, the file can not come back');
});

const STRICT_PLAN = `${PLAN}rules:\n  - { id: integrity, severity: error }\n`;

test('generated files are judged as the commit will have them', async () => {
  const dir = repo({ '.gitignore': 'node_modules\n', '.reins/architecture.yml': STRICT_PLAN });
  await cli(dir, ['sync']);
  const findings = async () => JSON.parse((await cli(dir, ['check', '--staged', '--json'])).stdout).violations.map(({ message }) => message);
  write(dir, 'src/data/other.js', 'export const value = 2;\n');
  git(dir, 'add', 'src');
  assert.deepEqual(await findings(), [], 'nobody has added what sync wrote to git yet: it is not for this commit');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'adopt reins');
  const rules = readFileSync(path.join(dir, '.reins/core/rules.md'), 'utf8');

  write(dir, 'src/data/rows.js', 'export const value = 2;\n');
  git(dir, 'add', 'src');
  write(dir, '.reins/core/rules.md', 'edited\n');
  write(dir, '.reins/notes/data.md', '---\npaths: ["src/data/**"]\n---\n# data\n\n## Purpose\nRows.\n');
  assert.deepEqual(await findings(), [], 'an edit and a note nobody staged are not in the commit');

  git(dir, 'add', '.reins');
  write(dir, '.reins/core/rules.md', rules);
  await cli(dir, ['sync']);
  const [edited, index, ...others] = (await findings()).sort();
  assert.match(index, /AGENTS\.md: notes index out of date/, 'right on disk, not in the commit');
  assert.match(edited, /\.reins\/core\/rules\.md: edited by hand/);
  assert.deepEqual(others, []);
  git(dir, 'add', 'AGENTS.md', '.reins');
  assert.deepEqual(await findings(), []);

  write(dir, '.reins/skills/deploy/SKILL.md', '---\nname: deploy\ndescription: Deploy it.\n---\n# Deploy\n');
  await cli(dir, ['sync']);
  git(dir, 'add', '.reins');
  assert.match((await findings()).join('\n'), /^Generated file out of sync: \.claude\/skills\/reins-deploy\/SKILL\.md: missing/, 'made on disk, left out of the commit');
});

test('generated files that git ignores are not in a commit: the hook says nothing about them', async () => {
  const dir = repo({ '.gitignore': 'node_modules\n.claude/\n', '.reins/architecture.yml': STRICT_PLAN });
  await cli(dir, ['sync']);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'adopt reins');
  rmSync(path.join(dir, '.claude'), { recursive: true });
  write(dir, 'src/data/rows.js', 'export const value = 2;\n');
  git(dir, 'add', 'src');
  const { code, stdout } = await cli(dir, ['check', '--staged']);
  assert.equal(code, 0);
  assert.doesNotMatch(stdout, /warning|integrity/);
});

test('nothing of the person changes: index, files, node_modules and ignored files; and no copy is left', async () => {
  const dir = repo();
  write(dir, 'node_modules/plain/index.js', ALLOWED);
  write(dir, 'src/generated/client.js', ALLOWED);
  write(dir, 'src/data/rows.js', FORBIDDEN);
  git(dir, 'add', 'src');
  write(dir, 'src/data/rows.js', ALLOWED);
  const status = git(dir, 'status', '--porcelain');
  utimesSync(path.join(dir, 'README.md'), 1, 1); // the same content with another date: git would write that in the index
  const index = readFileSync(path.join(dir, '.git/index'));
  const temporary = tempDir();
  assert.equal((await withTempFolder(temporary, () => staged(dir))).code, 1);
  assert.deepEqual(readdirSync(temporary), []);
  assert.deepEqual(readFileSync(path.join(dir, '.git/index')), index);
  assert.equal(git(dir, 'status', '--porcelain'), status);
  for (const [file, text] of [['node_modules/plain/index.js', ALLOWED], ['src/generated/client.js', ALLOWED], ['src/data/rows.js', ALLOWED]]) assert.equal(readFileSync(path.join(dir, file), 'utf8'), text);
});

test('when the copy cannot be written, the files on disk are checked and it says so', async () => {
  const dir = repo();
  write(dir, 'src/data/rows.js', FORBIDDEN);
  git(dir, 'add', 'src');
  write(dir, 'README.md', 'two\n');
  const { code, found, warnings } = await withTempFolder(path.join(dir, 'missing'), () => staged(dir));
  assert.equal(code, 1);
  assert.deepEqual(found, ['src/data/rows.js → src/ui/Page.js']);
  assert.match(warnings[0], /^What is staged could not be copied \(.*ENOENT.*\), so the files on disk were checked, and some are different\.$/);
});

test('a plan without layers or domains: a commit says it in its last line, the whole check says what to do', async () => {
  const dir = repo({ '.reins/architecture.yml': 'version: 1\nadapters: [js]\n' });
  write(dir, 'src/data/rows.js', 'export const value = 2;\n');
  git(dir, 'add', 'src');
  assert.equal((await cli(dir, ['check', '--staged'])).stdout, 'reins check: no new violations · 0 in baseline (staged files only)\nResult: pass, but nothing was compared with the plan: no file is in a layer or a domain\n');
  assert.match((await cli(dir, ['check'])).stdout, /has no layers and no domains, so layer-direction and domain-boundary checked nothing/);
});

test('nothing staged, no git, or together with an option that looks elsewhere', async () => {
  const dir = repo();
  write(dir, 'src/data/rows.js', FORBIDDEN);
  const nothing = await cli(dir, ['check', '--staged']);
  assert.equal(nothing.code, 0);
  assert.equal(nothing.stdout, 'reins check: nothing staged to check.\n');
  assert.deepEqual((await staged(dir)).found, []);
  for (const other of [['--files', 'a.js'], ['--update-baseline'], ['--coverage']]) {
    const both = await cli(dir, ['check', '--staged', ...other]);
    assert.equal(both.code, 2);
    assert.match(both.stderr, new RegExp(`Use either --staged or ${other[0]}, not both\\.`));
  }
  const withoutGit = await cli(tempDir(FILES), ['check', '--staged']);
  assert.equal(withoutGit.code, 2);
  assert.match(withoutGit.stderr, /--staged needs a git repository/);
});

test('cleaningUp: removes after an error and after a signal, and leaves no listener', async () => {
  let removed = 0;
  const listeners = process.listenerCount('SIGTERM');
  await assert.rejects(cleaningUp(() => { removed += 1; }, () => { throw new Error('broken'); }), /broken/);
  assert.equal(removed, 1);
  assert.equal(process.listenerCount('SIGTERM'), listeners);

  const folder = mkdtempSync(path.join(tmpdir(), 'reins-cleanup-'));
  const script = `import { rmSync } from 'node:fs'; import { cleaningUp } from ${JSON.stringify(new URL('../src/cleanup.js', import.meta.url).href)};
    await cleaningUp(() => rmSync(${JSON.stringify(folder)}, { recursive: true }), () => new Promise((resolve) => { console.log('ready'); setTimeout(resolve, 60000); }));`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  const ended = new Promise((resolve) => { child.on('exit', (code, signal) => resolve(signal)); });
  child.stdout.once('data', () => child.kill('SIGTERM'));
  assert.equal(await ended, 'SIGTERM', 'whoever sent the signal sees that it was obeyed');
  assert.equal(existsSync(folder), false);
});

/** A repo with the packages and the hook in place: `git commit` runs it. */
function repoWithHook(options) {
  const script = (name) => readFileSync(new URL(`../../../templates/.reins/hooks/${name}`, import.meta.url), 'utf8');
  const dir = repo({ '.reins/hooks/run.sh': script('run.sh') }, options);
  link(dir);
  write(dir, '.git/hooks/pre-commit', script('pre-commit.sh'));
  chmodSync(path.join(dir, '.git/hooks/pre-commit'), 0o755);
  return dir;
}
function link(dir) {
  const packages = path.join(cliDir, '..');
  mkdirSync(path.join(dir, 'node_modules/@agentreins'), { recursive: true });
  mkdirSync(path.join(dir, 'node_modules/.bin'));
  for (const [name, folder] of [['core', 'core'], ['adapter-js', 'adapters/js']]) symlinkSync(path.join(packages, folder), path.join(dir, 'node_modules/@agentreins', name), 'junction');
  symlinkSync(path.join(cliDir, 'src/bin.js'), path.join(dir, 'node_modules/.bin/reins'));
}
const commit = (dir, ...args) => {
  const { status, stdout, stderr } = spawnSync('git', ['commit', '-m', 'x', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, CI: '' } });
  return { done: status === 0, text: stdout + stderr };
};
const assertBlocked = ({ done, text }, message) => {
  assert.equal(done, false, message);
  assert.match(text, /layer-direction {2}src\/data\/\S+ → src\/ui\/Page\.js/);
};

test('git commit, -a and <path>: the hook reads the index of that commit', () => {
  const dir = repoWithHook();
  write(dir, 'src/data/rows.js', FORBIDDEN);
  assertBlocked(commit(dir, '-a'), 'commit -a stages it in a temporary index');
  assertBlocked(commit(dir, '--', 'src/data/rows.js'), 'and so does commit <path>');

  git(dir, 'add', 'src');
  write(dir, 'src/data/other.js', 'export const value = 2;\n');
  const other = commit(dir, '--', 'src/data/other.js');
  assert.ok(other.done, other.text);
  assert.equal(git(dir, 'diff', '--cached', '--name-only'), 'src/data/rows.js\n', 'what was staged stays staged');
  assertBlocked(commit(dir), 'and is checked when its turn comes');
});

test('git commit: the first one of a repo, one in a worktree, one that only deletes', () => {
  const first = repoWithHook({ commit: false });
  write(first, 'src/data/rows.js', FORBIDDEN);
  git(first, 'add', '-A');
  assertBlocked(commit(first), 'nothing to compare with');

  const dir = repoWithHook();
  const tree = `${dir}-tree`;
  git(dir, 'worktree', 'add', '-q', tree, '-b', 'other');
  link(tree);
  write(tree, 'src/data/rows.js', FORBIDDEN);
  git(tree, 'add', 'src');
  write(tree, 'src/data/rows.js', ALLOWED);
  assertBlocked(commit(tree), 'the index of the worktree, not the one of the main checkout');

  git(dir, 'rm', '-q', 'src/data/other.js');
  const deleting = commit(dir);
  assert.ok(deleting.done, deleting.text);
  assert.doesNotMatch(deleting.text, /reins/, 'nothing to check, nothing to say');
});

/**
 * Changes what `link` made for what pnpm makes: each package is a folder in the store, with its dependencies next to it, and
 * only its real path leads to them. reins itself is inside the repo too: Node then has the repo's folders in its cache of
 * real paths, and that is where a pipe did harm.
 */
function asPnpm(dir) {
  rmSync(path.join(dir, 'node_modules'), { recursive: true });
  const store = (name) => path.join(dir, 'node_modules/.pnpm', name, 'node_modules');
  for (const [name, source] of [['adapter-js', path.join(cliDir, '../adapters/js')], ['cli', cliDir]]) {
    cpSync(source, path.join(store(name), '@agentreins', name), { recursive: true, filter: (file) => !/[\\/](?:node_modules|test|templates)$/.test(file) });
    for (const dependency of readdirSync(path.join(source, 'node_modules')).filter((entry) => !/^[.@]/.test(entry))) symlinkSync(realpathSync(path.join(source, 'node_modules', dependency)), path.join(store(name), dependency), 'junction');
    symlinkSync(path.join(cliDir, '../core'), path.join(store(name), '@agentreins/core'), 'junction');
    mkdirSync(path.join(dir, 'node_modules/@agentreins'), { recursive: true });
    symlinkSync(`../.pnpm/${name}/node_modules/@agentreins/${name}`, path.join(dir, 'node_modules/@agentreins', name), 'junction');
  }
  cpSync(path.join(cliDir, '../../templates'), path.join(store('cli'), '@agentreins/cli/templates'), { recursive: true });
  mkdirSync(path.join(dir, 'node_modules/.bin'));
  symlinkSync('../@agentreins/cli/src/bin.js', path.join(dir, 'node_modules/.bin/reins'));
}

test('check and check --staged give the same answer to a pipe, a socket and a file, with the links pnpm makes', { skip: process.platform === 'win32' && 'it needs sh' }, () => {
  const dir = repoWithHook();
  asPnpm(dir);
  write(dir, 'src/data/other.js', 'export const value = 2;\n');
  git(dir, 'add', 'src');
  const run = (command, stdio) => spawnSync('sh', ['-c', command], { cwd: dir, encoding: 'utf8', stdio, env: { ...process.env, CI: '' } });
  for (const args of ['check', 'check --staged', 'impact src/data/other.js']) {
    const reins = `node_modules/.bin/reins ${args}`;
    const piped = run(`{ ${reins}; echo "exit $?"; } 2>&1 | cat`); // the shell's pipe: a FIFO
    assert.match(piped.stdout, /exit 0\n$/, `${args}: ${piped.stdout}`);
    const spawned = run(reins, 'pipe'); // Node's: a socket, like a git app that reads the hook
    assert.equal(spawned.status, 0, `${args}: ${spawned.stderr}`);
    assert.equal(run(`${reins} > out.txt 2>&1`, 'ignore').status, 0, args);
    assert.equal(piped.stdout, `${readFileSync(path.join(dir, 'out.txt'), 'utf8')}exit 0\n`);
  }
});

test('git commit in a worktree without packages: the aliases a tool generated there win over the main checkout\'s', () => {
  const dir = repoWithHook();
  write(dir, '.gitignore', 'node_modules\n.nuxt\n');
  write(dir, 'tsconfig.json', '{ "extends": "./.nuxt/tsconfig.json" }');
  const generated = (target) => JSON.stringify({ compilerOptions: { paths: { '#kit/*': [`../src/${target}/*`] } } });
  write(dir, '.nuxt/tsconfig.json', generated('data'));
  git(dir, 'add', '-A');
  assert.ok(commit(dir).done);
  const tree = `${dir}-aliases`;
  git(dir, 'worktree', 'add', '-q', tree, '-b', 'aliases');
  write(tree, '.nuxt/tsconfig.json', generated('ui'));
  write(tree, 'src/data/rows.js', "import '#kit/Page.js';\n");
  git(tree, 'add', 'src');
  assertBlocked(commit(tree));
});

test('git commit in a worktree where nobody installed the packages: the hook uses the ones of the main checkout, wherever it is', () => {
  const dir = repoWithHook();
  asPnpm(dir);
  write(dir, '.reins/architecture.yml', 'version: 1\nadapters: [js]\nlayers:\n  - { name: ui, paths: ["src/ui/**", "packages/ui/**"] }\n  - { name: data, paths: ["src/data/**"] }\n');
  write(dir, 'packages/ui/package.json', '{ "name": "kit", "main": "index.js" }');
  write(dir, 'packages/ui/index.js', ALLOWED);
  symlinkSync('../packages/ui', path.join(dir, 'node_modules/kit'), 'junction');
  git(dir, 'add', '-A');
  assert.ok(commit(dir).done);
  for (const [name, tree] of [['inside', path.join(dir, '.claude/worktrees/agent')], ['beside', `${dir}-beside`]]) {
    git(dir, 'worktree', 'add', '-q', tree, '-b', name);
    write(tree, 'src/data/rows.js', FORBIDDEN);
    git(tree, 'add', 'src');
    assertBlocked(commit(tree), name);
    write(tree, 'src/data/rows.js', "import 'kit';\n"); // a package of the repo: only the packages of the main checkout lead to it
    git(tree, 'add', 'src');
    const workspace = commit(tree);
    assert.equal(workspace.done, false, name);
    assert.match(workspace.text, /src\/data\/rows\.js → packages\/ui\/index\.js/, 'to this worktree\'s own code');
    write(tree, 'src/data/rows.js', 'export const value = 3;\n');
    git(tree, 'add', 'src');
    const allowed = commit(tree);
    assert.ok(allowed.done, allowed.text);
    assert.equal(existsSync(path.join(tree, 'node_modules')), false, 'and nothing is left in it');
  }
});

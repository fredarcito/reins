import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { addHookLine, endsBeforeReins, moveHookLine } from '../src/git-hook.js';
import { cli, exampleRepo, git, tempDir } from './helpers.js';

const read = (dir, f) => readFileSync(path.join(dir, f), 'utf8');
const write = (dir, f, text) => {
  mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
  writeFileSync(path.join(dir, f), text);
};
const pkg = (dir, extra) => write(dir, 'package.json', JSON.stringify({ name: 'app', private: true, scripts: { dev: 'vite', test: 'vitest' }, ...extra }, null, 2) + '\n');

function huskyRepo() {
  const dir = exampleRepo('vite-react', { keepReins: false }); // a repo before adopting reins
  pkg(dir, { devDependencies: { husky: '^9.1.7', '@agentreins/cli': '^0.1.0' } });
  mkdirSync(path.join(dir, '.husky'));
  return dir;
}

const RUNNER = readFileSync(fileURLToPath(new URL('../../../templates/.reins/hooks/run.sh', import.meta.url)), 'utf8');

test('pre-commit hook: runs the installed copy and never npx; without an install it stops and says what to do', () => {
  const dir = huskyRepo();
  const executable = (file, text) => {
    write(dir, file, `#!/bin/sh\n${text}\n`);
    chmodSync(path.join(dir, file), 0o755);
  };
  executable('fake-bin/npx', 'echo "npx was called: $*"; exit 9');
  const script = fileURLToPath(new URL('../../../templates/.reins/hooks/pre-commit.sh', import.meta.url));
  const commit = () => spawnSync('sh', [script], { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${path.join(dir, 'fake-bin')}:${process.env.PATH}` } });
  assert.equal(commit().status, 0, 'nothing staged, nothing to check');

  write(dir, 'src/new.js', 'export const a = 1;\n');
  git(dir, 'add', 'src/new.js');
  const withoutRunner = commit();
  assert.equal(withoutRunner.status, 1);
  assert.match(withoutRunner.stderr, /^\.reins\/hooks\/run\.sh is missing, so the staged files were not checked\./);
  write(dir, '.reins/hooks/run.sh', RUNNER);

  const missing = commit();
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, '');
  assert.match(missing.stderr, /^reins is not installed here, so the staged files were not checked\.\nFix: install the repo's dependencies/);

  const unreadable = spawnSync('sh', [script], { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_INDEX_FILE: path.join(dir, 'src') } });
  assert.equal(unreadable.status, 1, 'git fails: nothing is let through as "nothing staged"');
  assert.match(unreadable.stderr, /git could not list the staged files, so they were not checked\./);

  executable('node_modules/.bin/reins', 'echo "installed copy: $*"; exit 1');
  const installed = commit();
  assert.equal(installed.status, 1, 'the result of the check is the result of the hook');
  assert.equal(installed.stdout, 'installed copy: check --staged\n');

  executable('node_modules/.bin/reins', 'exit 0');
  assert.deepEqual([commit().status, commit().stderr], [0, '']);
  executable('node_modules/.bin/reins', 'case "$*" in *--help*) echo "  --files <a,b>"; exit 0;; *) echo "Unknown option" >&2; exit 2;; esac');
  const older = commit();
  assert.equal(older.status, 2);
  assert.match(older.stderr, /The reins installed here is older than this repo's hook, so the staged files were not checked\.\nFix: install the repo's dependencies/);
  executable('node_modules/.bin/reins', 'case "$*" in *--help*) echo "  --staged"; exit 0;; *) echo "bad plan" >&2; exit 2;; esac');
  assert.equal(commit().stderr, 'bad plan\n', 'any other problem is explained by reins itself');
});

test('run.sh with Yarn Plug\'n\'Play: Node finds reins through .pnp.cjs, also from a git worktree', { skip: process.platform === 'win32' && 'the script is for sh' }, () => {
  const main = path.join(tempDir(), 'my repo');
  write(main, '.reins/hooks/run.sh', RUNNER);
  git(main, 'init', '-q', '-b', 'main');
  git(main, 'add', '-A');
  git(main, 'commit', '-qm', 'start');
  const apart = path.join(tempDir(), 'apart');
  git(main, 'worktree', 'add', '-q', '-b', 'apart', apart);
  const run = (folder) => {
    const { status, stdout } = spawnSync('sh', [path.join(folder, '.reins/hooks/run.sh'), 'notes', '--hook'], { cwd: folder, encoding: 'utf8', input: 'the call' });
    return [status, stdout];
  };
  assert.deepEqual(run(main), [127, '']);
  // what Yarn's file does, for one package: its folder is nowhere Node would look
  const pnp = (folder) => `const Module = require('node:module');
const usual = Module._resolveFilename;
Module._resolveFilename = (name, ...rest) => (name.startsWith('@agentreins/cli/') ? name.replace('@agentreins/cli', ${JSON.stringify(folder)}) : usual(name, ...rest));\n`;
  write(main, '.yarn/cli/src/bin.js', "import { readFileSync } from 'node:fs';\nconsole.log(process.argv.slice(2).join(' '), readFileSync(0, 'utf8'));\nprocess.exitCode = 3;\n");
  write(main, '.yarn/cli/package.json', '{ "type": "module" }');
  write(main, '.pnp.cjs', pnp(path.join(main, '.yarn/cli')));
  for (const folder of [main, apart]) assert.deepEqual(run(folder), [3, 'notes --hook the call\n'], folder);
  write(apart, '.pnp.cjs', pnp('/moved'));
  assert.deepEqual(run(apart), [3, 'notes --hook the call\n'], 'one that leads nowhere: the main checkout\'s');
  rmSync(path.join(main, '.pnp.cjs'));
  assert.deepEqual(run(apart), [127, '']);
});

test('pre-commit hook: a git app without Node in its PATH: finds an installed one, 22 or later, or says what to do', () => {
  const dir = huskyRepo();
  write(dir, 'src/new.js', 'export const a = 1;\n');
  git(dir, 'add', 'src/new.js');
  const executable = (file, text) => {
    write(dir, file, text);
    chmodSync(path.join(dir, file), 0o755);
  };
  executable('node_modules/.bin/reins', '#!/usr/bin/env node\nconsole.log(`checked with ${process.execPath}`);\n');
  // only git, sh and the basic tools: no Node, wherever this machine has it
  mkdirSync(path.join(dir, 'tools'));
  for (const tool of ['sh', 'git', 'env', 'grep']) symlinkSync(spawnSync('sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim(), path.join(dir, 'tools', tool));
  const script = readFileSync(fileURLToPath(new URL('../../../templates/.reins/hooks/pre-commit.sh', import.meta.url)), 'utf8').replace(' /opt/homebrew/bin /usr/local/bin', '');
  write(dir, 'hook.sh', script);
  write(dir, '.reins/hooks/run.sh', RUNNER);
  const commit = (env = {}) => spawnSync('/bin/sh', ['hook.sh'], { cwd: dir, encoding: 'utf8', env: { HOME: path.join(dir, 'home'), PATH: path.join(dir, 'tools'), ...env } });

  const missing = commit();
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, '');
  assert.match(missing.stderr, /^This git app can't find Node 22 or later, so the staged files were not checked\.\nFix: commit from a terminal, or add Node's folder to the PATH .+\n$/, 'and nothing else, like the shell naming the folders it tried');

  const nodeAt = (folder) => {
    mkdirSync(path.join(dir, folder), { recursive: true });
    symlinkSync(process.execPath, path.join(dir, folder, 'node'));
  };
  for (const version of ['18.20.0', '21.7.3']) { // runs the code it is given as if it had that version
    executable(`home/.nvm/versions/node/v${version}/bin/node`, `#!/bin/sh\nexec '${process.execPath}' -e 'eval(process.argv[1].replaceAll("process.versions.node", "\\"${version}\\""))' "$2"\n`);
    assert.equal(commit().status, 1, 'an older Node does not count');
  }
  nodeAt('home/.nvm/versions/node/v22.4.0/bin');
  assert.deepEqual([commit().status, commit().stdout], [0, `checked with ${process.execPath}\n`]);
  nodeAt('elsewhere/versions/node/v24.0.0/bin');
  rmSync(path.join(dir, 'home'), { recursive: true });
  assert.equal(commit({ NVM_DIR: path.join(dir, 'elsewhere') }).status, 0);
  nodeAt('home/Library/Application Support/fnm/aliases/default/bin');
  assert.equal(commit().status, 0, 'a folder with a space');
});

test('husky: reins\' line goes where it runs, and a line that never ran is moved', () => {
  const line = 'sh .reins/hooks/pre-commit.sh';
  const stops = `${line} || exit $?`;
  const added = {
    'npm test\n': `npm test\n${line}\n`,
    'npm test': `npm test\n${line}\n`,
    '': `${line}\n`,
    '\n\n': `${line}\n`,
    'npm test\nexit 0\n': `npm test\n${stops}\nexit 0\n`,
    '#!/bin/sh\nexec npx lint-staged\n# the end\n\n': `#!/bin/sh\n${stops}\nexec npx lint-staged\n# the end\n\n`,
    'exec >&2\n': `exec >&2\n${line}\n`, // only redirects: what follows still runs
    'exec 1>&2\n': `exec 1>&2\n${line}\n`,
    'if [ "$CI" ]; then\n  exit 0\nfi\nnpm test\n': `if [ "$CI" ]; then\n  exit 0\nfi\nnpm test\n${line}\n`,
    'npm run exit-interview\n': `npm run exit-interview\n${line}\n`,
    'npm test\n  exit 0\n': `npm test\n${stops}\n  exit 0\n`,
    'npm test || \\\n  exit 1\n': `npm test || \\\n  exit 1\n${line}\n`, // one command in two lines
    'npm test ||\n  # give up\n  exit 1\n': `npm test ||\n  # give up\n  exit 1\n${line}\n`,
    'npm test\nexit $?\n': `npm test\n[ $? = 0 ] && ${line}\nexit $?\n`,
    'npm test\nexit # the result of the tests\n': `npm test\n[ $? = 0 ] && ${line}\nexit # the result of the tests\n`,
    'npm test\ncode=$?\nexit $code\n': `npm test\ncode=$?\n${stops}\nexit $code\n`,
  };
  for (const [hook, expected] of Object.entries(added)) {
    assert.equal(addHookLine(hook), expected, JSON.stringify(hook));
    assert.equal(endsBeforeReins(expected), false, JSON.stringify(expected));
  }
  const dead = { [`npm test\nexit 0\n${line}\n`]: `npm test\n${stops}\nexit 0\n`, [`exec npx lint-staged\n\n# reins\n${line}\n`]: `${stops}\nexec npx lint-staged\n\n# reins\n` };
  for (const [hook, expected] of Object.entries(dead)) {
    assert.equal(endsBeforeReins(hook), true, JSON.stringify(hook));
    assert.equal(moveHookLine(hook), expected);
  }
});

test('husky: what fails stops the commit, reins or the team\'s own command, also without Husky\'s `sh -e`', () => {
  const dir = tempDir();
  const run = (options) => spawnSync('sh', [...options, 'hook'], { cwd: dir, encoding: 'utf8' });
  const results = (team, reins) => {
    write(dir, 'team.sh', `exit ${team}\n`);
    write(dir, '.reins/hooks/pre-commit.sh', `echo checked; exit ${reins}\n`);
  };
  for (const hook of ['sh team.sh\n', 'sh team.sh || \\\n  exit 1\n', 'sh team.sh\nexit $?\n', 'sh team.sh\nexit\n', 'sh team.sh\ncode=$?\nexit $code\n', 'sh team.sh || exit 1\nexit 0\n', 'sh team.sh || exit 1\nexec true\n']) {
    for (const [options, husky] of [[['-e'], true], [[], false]]) {
      write(dir, 'hook', addHookLine(hook, { husky }));
      const name = `${JSON.stringify(hook)} with sh ${options.join(' ')}`;
      results(0, 0);
      assert.deepEqual([run(options).status, run(options).stdout], [0, 'checked\n'], name);
      results(0, 1);
      assert.notEqual(run(options).status, 0, `${name}: reins fails`);
      results(1, 0);
      assert.notEqual(run(options).status, 0, `${name}: the team's command fails`);
    }
  }
});

test('install on a Husky hook that ends with exit: adds the line above it, or moves the one an older reins wrote below', async () => {
  const line = 'sh .reins/hooks/pre-commit.sh';
  const dir = huskyRepo();
  write(dir, '.husky/pre-commit', 'npm test\nexit 0\n');
  const first = await cli(dir, ['install']);
  assert.match(first.stdout, /pre-commit hook: added to \.husky\/pre-commit \(Husky\)/);
  assert.equal(read(dir, '.husky/pre-commit'), `npm test\n${line} || exit $?\nexit 0\n`);
  assert.match((await cli(dir, ['install'])).stdout, /\.husky\/pre-commit already runs reins/);

  write(dir, '.husky/pre-commit', `npm test\nexit 0\n${line}\n`);
  const repaired = await cli(dir, ['install']);
  assert.match(repaired.stdout, /pre-commit hook: moved reins' line in \.husky\/pre-commit above the one that ends the hook, where it never ran/);
  assert.equal(read(dir, '.husky/pre-commit'), `npm test\n${line} || exit $?\nexit 0\n`);
});

test('husky repo: sources, .gitignore, script, hook, CI workflow and sync, in one go', async () => {
  const dir = huskyRepo();
  const r = await cli(dir, ['install']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /\.reins\/ sources: 3 file\(s\) added/);
  for (const f of ['.reins/core/policies/triage.md', '.reins/core/skills/audit/SKILL.md', '.reins/core/agents/reviewer.md', '.reins/doctor.yml', 'AGENTS.md', 'CLAUDE.md', '.claude/settings.json', '.reins/.generated.json']) {
    assert.ok(existsSync(path.join(dir, f)), f);
  }
  assert.ok(statSync(path.join(dir, '.reins/hooks/pre-commit.sh')).mode & 0o100, 'hook script is executable');
  assert.match(read(dir, '.gitignore'), /# reins: local state \(not shared\)\n\.reins\/backlog\/\n\.reins\/progress\/\n\.reins\/tmp\/\n\.reins\/init-report\.md\n$/);
  assert.equal(JSON.parse(read(dir, 'package.json')).scripts['reins:check'], 'reins check');
  assert.equal(read(dir, '.husky/pre-commit'), 'sh .reins/hooks/pre-commit.sh\n');
  assert.ok(statSync(path.join(dir, '.husky/pre-commit')).mode & 0o100);

  const wf = parse(read(dir, '.github/workflows/reins.yml'));
  assert.deepEqual(wf.on, { pull_request: { types: ['opened', 'synchronize', 'reopened', 'ready_for_review'] }, push: { branches: ['main'] } });
  const runs = wf.jobs.reins.steps.map((s) => s.run ?? s.uses);
  assert.deepEqual(runs.slice(0, 4), ['actions/checkout@v7', 'actions/setup-node@v7', 'npm ci', 'npx @agentreins/cli check']);
  assert.deepEqual(wf.permissions, { contents: 'read', 'pull-requests': 'write', issues: 'write' });
  const map = wf.jobs.reins.steps.find((s) => s.name === 'Architecture map comment');
  assert.equal(map.name, 'Architecture map comment');
  assert.equal(map['continue-on-error'], true);
  assert.match(map.if, /reins:no-map/);
  assert.match(map.run, /npx @agentreins\/cli review --map --base "origin\/\$BASE_REF" > "\$RUNNER_TEMP\/pr-map\.md"/);
  assert.equal(map.env.BASE_REF, '${{ github.base_ref }}', 'untrusted values go through env, never into the script');
  assert.doesNotMatch(map.run, /\$\{\{/);
  assert.match(map.if, /!cancelled\(\)/);
  assert.doesNotMatch(map.if, /always\(\)/);
  assert.match(wf.concurrency.group, /pull_request\.number/);
  const aiReview = wf.jobs.reins.steps.at(-2);
  assert.equal(aiReview.name, 'AI review');
  assert.equal(aiReview['continue-on-error'], true);
  assert.match(aiReview.if, /hashFiles\('\.reins\/review\/config\.yml'\) != ''/);
  assert.match(aiReview.if, /!github\.event\.pull_request\.draft/);
  assert.match(aiReview.if, /reins:skip-review/);
  assert.equal(aiReview.env.REINS_REVIEW, '${{ vars.REINS_REVIEW }}', 'a repository variable pauses the review on every PR');
  assert.match(aiReview.run, /^case "\$\(printf %s "\$REINS_REVIEW" .*\)" in off\|false\|no\|disabled\|paused\)/, 'paused: the step stops before anything else');
  const tools = wf.jobs.reins.steps.find((s) => s.name === 'AI review tools');
  assert.equal(tools.env.REINS_REVIEW, '${{ vars.REINS_REVIEW }}');
  assert.match(tools.run, /^case "\$\(printf %s "\$REINS_REVIEW" .*\)" in off\|false\|no\|disabled\|paused\)/, 'paused: nothing to install');
  assert.match(aiReview.run, /npx @agentreins\/cli review "\$@"/);
  assert.match(aiReview.run, /git checkout -q "\$HEAD_SHA"/, 'inline comments use the PR head lines');
  assert.doesNotMatch(aiReview.run, /resolveReviewThread/, 'this job runs the PR code: it never gets the token that resolves');
  assert.match(aiReview.run, /echo "resolve=\$threads" >> "\$GITHUB_OUTPUT"/);
  assert.equal(aiReview.id, 'ai-review');
  assert.equal(wf.jobs.reins.outputs.resolve, '${{ steps.ai-review.outputs.resolve }}');
  const resolver = wf.jobs['reins-resolve'];
  assert.equal(resolver.needs, 'reins');
  assert.deepEqual(resolver.permissions, { contents: 'write', 'pull-requests': 'write' }, 'resolving a conversation needs contents: write');
  assert.ok(resolver.steps.every((s) => !s.uses), 'no checkout, no PR code: only API calls');
  assert.match(resolver.steps[0].run, /resolveReviewThread/);
  assert.equal(resolver.steps[0].env.THREADS, '${{ needs.reins.outputs.resolve }}');
  assert.doesNotMatch(resolver.steps[0].run, /\$\{\{/);
  assert.match(aiReview.run, /resolvedBy \{ login \}/, 'reads who resolved each thread');
  assert.match(aiReview.run, /select\(\.resolvedBy\.login \/\/ "" \| workflow \| not\)/, 'threads the workflow resolved are not dismissals (review-workflow.test.js runs it)');
  assert.equal(aiReview.env.HEAD_SHA, '${{ github.event.pull_request.head.sha }}');
  assert.equal(aiReview.env.GH_TOKEN, '${{ github.token }}');
  assert.doesNotMatch(aiReview.run, /\$\{\{/, 'untrusted values go through env');
  assert.equal(wf.jobs.reins.steps[0].with['fetch-depth'], 0);

  assert.match(r.stdout, /No \.reins\/architecture\.yml yet: run `npx @agentreins\/cli init`/);
  assert.match(r.stdout, /protect the main branch/);
  assert.doesNotMatch(r.stdout, /@agentreins\/cli is not in package\.json: install it/);
});

test('install --skip-claude wires the provider-neutral core without Claude Code files', async () => {
  const dir = huskyRepo();
  const result = await cli(dir, ['install', '--skip-claude']);
  assert.equal(result.code, 0, result.stderr);
  assert.ok(existsSync(path.join(dir, '.reins/core/rules.md')));
  assert.match(read(dir, 'AGENTS.md'), /<!-- reins:rules:start/);
  assert.equal(existsSync(path.join(dir, '.claude')), false);
  assert.equal(existsSync(path.join(dir, 'CLAUDE.md')), false);
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0, 'install persists the provider-neutral setting');
});

test('install rejects conflicting Claude adapter options before making changes', async () => {
  const dir = huskyRepo();
  const result = await cli(dir, ['install', '--claude', '--skip-claude']);
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /Use either --claude or --skip-claude/);
  assert.equal(existsSync(path.join(dir, '.reins')), false);
});

test('install is idempotent and never overwrites existing files', async () => {
  const dir = huskyRepo();
  write(dir, '.reins/policies/triage.md', 'our own policy\n');
  write(dir, '.husky/pre-commit', 'npm test');
  write(dir, '.gitignore', 'node_modules\n.reins/progress/\n');
  await cli(dir, ['install']);
  assert.equal(read(dir, '.reins/policies/triage.md'), 'our own policy\n');
  assert.equal(read(dir, '.husky/pre-commit'), 'npm test\nsh .reins/hooks/pre-commit.sh\n');
  assert.equal(read(dir, '.gitignore'), 'node_modules\n.reins/progress/\n\n# reins: local state (not shared)\n.reins/backlog/\n.reins/tmp/\n.reins/init-report.md\n');

  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'install');
  const again = await cli(dir, ['install']);
  assert.match(again.stdout, /0 file\(s\) added, 3 already there \(kept\)/);
  assert.match(again.stdout, /already ignores the local reins folders/);
  assert.match(again.stdout, /script "reins:check" already exists \(kept\)/);
  assert.match(again.stdout, /\.husky\/pre-commit already runs reins/);
  assert.match(again.stdout, /reins\.yml already exists \(kept; --force to overwrite\)/);
  assert.equal(git(dir, 'status', '--porcelain'), '', 'nothing changed');
});

test('lefthook: adds the command to lefthook.yml keeping comments and other commands', async () => {
  const dir = exampleRepo('vite-react');
  pkg(dir, { devDependencies: { lefthook: '^2.0.0' } });
  write(dir, 'lefthook.yml', '# our hooks\npre-commit:\n  commands:\n    lint:\n      run: npx eslint {staged_files} # keep me\n');
  await cli(dir, ['install', '--skip-ci']);
  const text = read(dir, 'lefthook.yml');
  assert.match(text, /# our hooks/);
  assert.match(text, /# keep me/);
  assert.deepEqual(parse(text)['pre-commit'].commands, { lint: { run: 'npx eslint {staged_files}' }, reins: { run: 'sh .reins/hooks/pre-commit.sh' } });
  assert.equal(existsSync(path.join(dir, '.github/workflows/reins.yml')), false, '--skip-ci');
  assert.match((await cli(dir, ['install'])).stdout, /lefthook\.yml already runs reins/);
});

test('overcommit: adds a Reins PreCommit hook keeping the team\'s hooks, and says to sign it', async () => {
  const dir = exampleRepo('vite-react');
  pkg(dir);
  const config = "# our hooks\nPreCommit:\n  RuboCop:\n    enabled: true\n    command: ['bundle', 'exec', 'rubocop'] # keep me\n";
  write(dir, '.overcommit.yml', config);
  const first = await cli(dir, ['install', '--skip-ci']);
  const text = read(dir, '.overcommit.yml');
  assert.match(text, /# our hooks/);
  assert.match(text, /# keep me/);
  assert.match(text, /Reins:\n {4}enabled: true\n {4}command: \[ sh, \.reins\/hooks\/pre-commit\.sh \]/);
  assert.deepEqual(parse(text).PreCommit.Reins, { enabled: true, command: ['sh', '.reins/hooks/pre-commit.sh'] });
  assert.deepEqual(parse(text).PreCommit.RuboCop.command, ['bundle', 'exec', 'rubocop']);
  assert.match(first.stdout, /added "Reins" to \.overcommit\.yml/);
  assert.match(first.stdout, /run `overcommit --sign && overcommit --sign pre-commit` once after `overcommit --install`, and each teammate runs it once after pulling/);

  write(dir, '.git/hooks/pre-commit', '#!/usr/bin/env ruby\n# overcommit hook\n');
  write(dir, '.overcommit.yml', config);
  assert.match((await cli(dir, ['install', '--skip-ci'])).stdout, /run `overcommit --sign && overcommit --sign pre-commit` once here/, 'overcommit already installed in this clone');
  assert.match((await cli(dir, ['install', '--skip-ci'])).stdout, /\.overcommit\.yml already runs reins/);
  write(dir, 'Gemfile', "gem 'overcommit', require: false\n");
  write(dir, '.overcommit.yml', config);
  assert.match((await cli(dir, ['install', '--skip-ci'])).stdout, /run `bundle exec overcommit --sign && bundle exec overcommit --sign pre-commit` once here/, 'overcommit in the Gemfile');
  rmSync(path.join(dir, '.git/hooks/pre-commit'));
  write(dir, '.overcommit.yml', config);
  assert.match((await cli(dir, ['install', '--skip-ci'])).stdout, /once after `bundle exec overcommit --install`/, 'install agrees with sign');
});

test('no hook manager: explains what to do, installs nothing', async () => {
  const dir = exampleRepo('vite-react');
  pkg(dir, {});
  const r = await cli(dir, ['install']);
  assert.match(r.stdout, /No Husky, lefthook or overcommit found, so no git hook was added/);
  assert.match(r.stdout, /@agentreins\/cli is not in package\.json: install it/);
  assert.equal(existsSync(path.join(dir, '.husky')), false);
  assert.equal(existsSync(path.join(dir, 'node_modules')), false);
});

test('CI workflow follows the package manager: pnpm with and without packageManager', async () => {
  const dir = huskyRepo();
  write(dir, 'pnpm-lock.yaml', 'lockfileVersion: 9.0\n');
  await cli(dir, ['install']);
  const steps = parse(read(dir, '.github/workflows/reins.yml')).jobs.reins.steps;
  assert.equal(steps[1].uses, 'pnpm/action-setup@v6');
  assert.match(String(steps[1].with.version), /^\d+$/);
  assert.equal(steps[2].with.cache, 'pnpm');
  assert.equal(steps[3].run, 'pnpm install --frozen-lockfile');

  pkg(dir, { packageManager: 'pnpm@10.12.1', devDependencies: { husky: '^9' } });
  await cli(dir, ['install', '--force']);
  const forced = parse(read(dir, '.github/workflows/reins.yml')).jobs.reins.steps;
  assert.equal(forced[1].with, undefined, 'version comes from packageManager');
});

test('--dry-run writes nothing; no package.json is an error', async () => {
  const dir = huskyRepo();
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  const r = await cli(dir, ['install', '--dry-run']);
  assert.match(r.stdout, /dry run, nothing written/);
  assert.match(r.stdout, /3 file\(s\) added/);
  assert.equal(git(dir, 'status', '--porcelain'), '');

  const empty = exampleRepo('vite-react');
  writeFileSync(path.join(empty, 'package.json'), '{ broken');
  assert.match((await cli(empty, ['install'])).stderr, /package\.json is not valid JSON/);
});

test('an AGENTS.md the repo already had keeps its content and gets the notes index block appended once', async () => {
  const dir = huskyRepo();
  write(dir, 'AGENTS.md', '# shop\nOur own rules.');
  write(dir, '.reins/notes/cart.md', '---\npaths: ["src/features/cart/**"]\n---\n## Purpose\nThe cart.\n');
  const dry = await cli(dir, ['install', '--dry-run']);
  assert.match(dry.stdout, /AGENTS\.md: appended the reins rules block/);
  assert.match(dry.stdout, /AGENTS\.md: appended the module notes index block/);
  assert.equal(read(dir, 'AGENTS.md'), '# shop\nOur own rules.', 'dry run writes nothing');

  const r = await cli(dir, ['install']);
  assert.match(r.stdout, /AGENTS\.md: appended the reins rules block \(kept everything else\)/);
  assert.match(r.stdout, /AGENTS\.md: appended the module notes index block \(kept everything else\)/);
  const agents = read(dir, 'AGENTS.md');
  assert.match(agents, /^# shop\nOur own rules\.\n\n<!-- reins:rules:start/);
  assert.match(agents, /<!-- reins:rules:end -->\n\n## Module notes/);
  assert.match(agents, /<!-- reins:notes:start/);
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0);
  const again = await cli(dir, ['install']);
  assert.doesNotMatch(again.stdout, /AGENTS\.md: appended/);
});

test('install on a repo with rules from an older reins does not append a second copy', async () => {
  const dir = huskyRepo();
  write(dir, 'AGENTS.md', readFileSync(new URL('./fixtures/reins-0.7.0/AGENTS.txt', import.meta.url), 'utf8'));
  const r = await cli(dir, ['install']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /rules from an older reins found/);
  const agents = read(dir, 'AGENTS.md');
  assert.equal(agents.match(/^## Always$/gm).length, 1);
  assert.match(agents, /<!-- reins:rules:start/);
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0);
});

test('the rules block goes above an existing "## Module notes" heading', async () => {
  const dir = huskyRepo();
  write(dir, 'AGENTS.md', '# shop\nOur own rules.\n\n## Module notes\n<!-- reins:notes:start (generated by reins sync) -->\n<!-- reins:notes:end -->\n');
  await cli(dir, ['install']);
  assert.match(read(dir, 'AGENTS.md'), /^# shop\nOur own rules\.\n\n<!-- reins:rules:start[^>]*-->\n[\s\S]*<!-- reins:rules:end -->\n\n## Module notes\n<!-- reins:notes:start/);
});

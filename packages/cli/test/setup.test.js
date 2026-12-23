import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pkg as cliPkg } from '../src/scope.js';
import { planSetup } from '../src/commands/setup.js';
import { cli, git, tempDir } from './helpers.js';

const VERSION = `@^${cliPkg.version}`;

/** A git repo with these files. */
function repo(files) {
  const dir = tempDir(files);
  git(dir, 'init', '-q');
  return dir;
}

/**
 * Runs setup with every command recorded instead of run, and scripted answers to the pickers: an answer left out
 * (or undefined) takes what is already selected, like pressing Enter.
 */
async function runSetup(dir, args, { answers = [] } = {}) {
  const commands = [];
  const questions = [];
  const offered = {};
  const result = await cli(dir, ['setup', ...args], {
    exec: (command, commandArgs) => commands.push(`${command} ${commandArgs.join(' ')}`),
    choose: async (question, choices, { multiple = false } = {}) => {
      questions.push(question);
      offered[question] = choices;
      const answer = answers.shift();
      if (answer !== undefined) return answer;
      const selected = choices.filter((choice) => choice.selected).map((choice) => choice.value);
      return multiple ? selected : selected[0];
    },
  });
  return { ...result, commands, questions, offered };
}

const QUESTIONS = ['Which languages does this repo use?', 'Which package manager?', 'Install a git hook tool, so the check runs before each commit?', 'Review every pull request with AI?', 'Go ahead?'];

test('plan: a Vite app with npm gets adapter-js, husky offered; TypeScript added when tsconfig has no package', () => {
  const plan = planSetup(repo({ 'package.json': { name: 'app' }, 'vite.config.ts': '', 'tsconfig.json': '{}' }));
  assert.equal(plan.packageManager, 'npm');
  assert.deepEqual(plan.adapters, ['js']);
  assert.deepEqual(plan.packages, [`@agentreins/cli${VERSION}`, `@agentreins/core${VERSION}`, `@agentreins/adapter-js${VERSION}`, 'typescript']);
  assert.equal(plan.addHookManager, 'husky');
  assert.equal(plan.createPackageJson, false);
});

test('plan: Tauri is js + rust and gets husky (it has JavaScript code); Rust alone gets lefthook', () => {
  const tauri = planSetup(repo({ 'package.json': { name: 'app' }, 'src-tauri/Cargo.toml': '' }));
  assert.deepEqual(tauri.adapters, ['js', 'rust']);
  assert.equal(tauri.addHookManager, 'husky');
  assert.equal(planSetup(repo({ 'Cargo.toml': '' })).addHookManager, 'lefthook');
  const rust = planSetup(repo({ 'Cargo.toml': '' }));
  assert.deepEqual(rust.adapters, ['rust']);
  assert.equal(rust.createPackageJson, true);
});

test('plan: Rails keeps adapter-js only when Vite builds a frontend', () => {
  const rails = { Gemfile: '', 'config/application.rb': '', 'package.json': { name: 'app', devDependencies: { prettier: '3' } } };
  assert.deepEqual(planSetup(repo(rails)).adapters, ['rails']);
  assert.deepEqual(planSetup(repo({ ...rails, 'vite.config.ts': '' })).adapters, ['rails', 'js']);
  const noNode = planSetup(repo({ Gemfile: '', 'config/application.rb': '' }));
  assert.deepEqual(noNode.adapters, ['rails']);
  assert.equal(noNode.createPackageJson, true);
});

test('plan: an existing hook manager is used, not replaced; overcommit gets a note', async () => {
  assert.equal(planSetup(repo({ 'package.json': { name: 'app', devDependencies: { husky: '9' } } })).addHookManager, null);
  assert.equal(planSetup(repo({ 'package.json': { name: 'app' }, 'lefthook.yml': '' })).addHookManager, null);
  const overcommit = await runSetup(repo({ Gemfile: '', 'config/application.rb': '', '.overcommit.yml': '' }), ['--dry-run']);
  assert.match(overcommit.stdout, /Git hooks: overcommit, already in the repo\. reins install adds a "Reins" PreCommit hook/);
  assert.doesNotMatch(overcommit.stdout, /setup signs it here/, 'overcommit not installed in this clone');
});

test('--dry-run shows the plan with the real command and changes nothing', async () => {
  const dir = repo({ 'package.json': { name: 'app' }, 'pnpm-lock.yaml': '', 'pnpm-workspace.yaml': '' });
  const result = await runSetup(dir, ['--dry-run']);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /package manager: pnpm/);
  assert.ok(result.stdout.includes(`install: pnpm add -D -w @agentreins/cli${VERSION} @agentreins/core${VERSION} @agentreins/adapter-js${VERSION}`), result.stdout);
  assert.deepEqual(result.commands, []);
  assert.deepEqual(result.questions, []);
});

test('without a terminal and without --yes it refuses, so an agent shows the plan first', async () => {
  const dir = repo({ 'package.json': { name: 'app' } });
  const commands = [];
  const result = await cli(dir, ['setup'], { exec: (command) => commands.push(command) });
  assert.equal(result.code, 2);
  assert.match(result.stderr, /Nothing changed: there is no terminal to ask in\. Run it again with --yes/);
  assert.deepEqual(commands, []);
});

test('asks with what it found already selected; "no" at the end changes nothing', async () => {
  const dir = repo({ 'package.json': { name: 'app' }, 'src-tauri/Cargo.toml': '', 'pnpm-lock.yaml': '', 'package-lock.json': '{}' });
  const result = await runSetup(dir, [], { answers: [undefined, undefined, undefined, undefined, 'no'] });
  assert.equal(result.code, 0);
  const plain = result.stdout.replace(/\x1b\[[0-9;]*m/g, '');
  assert.match(plain, /╭─+╮\n {2}│ +│\n {2}│ +reins setup +│\n {2}│ +Hold the reins of your coding agents\. +│/, 'the header box');
  assert.deepEqual(result.questions, QUESTIONS);
  const languages = result.offered[QUESTIONS[0]];
  assert.deepEqual(languages.filter((choice) => choice.selected).map((choice) => choice.value), ['js', 'rust']);
  assert.equal(languages.find((choice) => choice.value === 'rust').hint, 'src-tauri/Cargo.toml');
  const managers = result.offered[QUESTIONS[1]];
  assert.deepEqual(managers.find((choice) => choice.selected), { value: 'pnpm', label: 'pnpm', hint: 'pnpm-lock.yaml', selected: true });
  assert.equal(managers.find((choice) => choice.value === 'npm').hint, 'package-lock.json is here too');
  assert.deepEqual(result.offered[QUESTIONS[2]].map((choice) => choice.value), ['husky', 'lefthook', 'none']);
  assert.match(result.stdout, /reins setup will:\n {2}- install: pnpm add -D .*husky\n {2}- turn the husky hooks on/);
  assert.match(result.stdout, /Nothing changed\./);
  assert.deepEqual(result.commands, []);
});

test('changing the answers changes the plan: languages, package manager and hook tool', async () => {
  const dir = repo({ 'package.json': { name: 'app' }, 'src-tauri/Cargo.toml': '', 'pnpm-lock.yaml': '' });
  const result = await runSetup(dir, [], { answers: [['js'], 'npm', 'husky'] });
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.commands, [
    `npm install -D @agentreins/cli${VERSION} @agentreins/core${VERSION} @agentreins/adapter-js${VERSION} husky`,
    'npm exec -- husky',
    'npm exec -- reins install',
    'npm exec -- reins init',
  ]);
});

test('--adapters and --package-manager skip their questions; cancelling changes nothing', async () => {
  const dir = repo({ 'package.json': { name: 'app' } });
  const named = await runSetup(dir, ['--adapters', 'js', '--package-manager', 'yarn', '--skip-hook-tool', '--review', 'groq'], { answers: ['no'] });
  assert.deepEqual(named.questions, ['Go ahead?']);
  const cancelled = await runSetup(dir, [], { answers: [null] });
  assert.equal(cancelled.code, 0);
  assert.deepEqual(cancelled.questions, [QUESTIONS[0]]);
  assert.match(cancelled.stdout, /Nothing changed\./);
  assert.deepEqual(cancelled.commands, []);
});

test('Enter to everything: installs with husky, turns the hooks on, then reins install and init, in order', async () => {
  const dir = repo({ 'package.json': { name: 'app', scripts: { prepare: 'patch-package' } } });
  const result = await runSetup(dir, []);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.questions, QUESTIONS);
  assert.deepEqual(result.commands, [
    `npm install -D @agentreins/cli${VERSION} @agentreins/core${VERSION} @agentreins/adapter-js${VERSION} husky`,
    'npm exec -- husky',
    'npm exec -- reins install',
    'npm exec -- reins init',
  ]);
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts.prepare, 'husky && patch-package');
  const plain = result.stdout.replace(/\x1b\[[0-9;]*m/g, '');
  assert.match(plain, /✔ reins is set up\. Nothing is committed yet\.\n\nNext, open your coding agent in this repo and do these in order/);
  assert.match(plain, / {2}1 {2}Run \/reins-arch in Claude Code\n {5}Reviews the architecture plan.*\n {5}Other agents, ask: "Review \.reins\/init-report\.md/);
  assert.match(plain, / {2}2 {2}Run \/reins-notes in Claude Code\n {5}Fills in the knowledge of each area/);
  assert.doesNotMatch(plain, / {2}4 {2}Run gh/, 'no review, no key step');
});

test('Rails without package.json, --yes: creates one, installs lefthook, turns it on after reins install', async () => {
  const dir = repo({ Gemfile: '', 'config/application.rb': '' });
  const result = await runSetup(dir, ['--yes']);
  assert.equal(result.code, 0, result.stderr);
  assert.ok(existsSync(path.join(dir, 'package.json')));
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).private, true);
  assert.deepEqual(result.commands, [
    `npm install -D @agentreins/cli${VERSION} @agentreins/core${VERSION} @agentreins/adapter-rails${VERSION} lefthook`,
    'npm exec -- reins install',
    'npm exec -- lefthook install',
    'npm exec -- reins init',
  ]);
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts.prepare, 'lefthook install', 'every clone turns the hooks on');
  assert.deepEqual(result.questions, [], '--yes asks nothing');
  assert.doesNotMatch(result.stdout, /╭/, 'no header box for agents and scripts');
});

test('declining the hook manager still sets reins up, checked in CI only', async () => {
  const dir = repo({ 'package.json': { name: 'app' }, 'yarn.lock': '' });
  const result = await runSetup(dir, [], { answers: [undefined, undefined, 'none'] });
  assert.deepEqual(result.commands, [`yarn add -D @agentreins/cli${VERSION} @agentreins/core${VERSION} @agentreins/adapter-js${VERSION}`, 'yarn run reins install', 'yarn run reins init']);
});

test('--yes --skip-hook-tool installs no hook tool and asks nothing', async () => {
  const result = await runSetup(repo({ 'package.json': { name: 'app' } }), ['--yes', '--skip-hook-tool']);
  assert.deepEqual(result.commands, [`npm install -D @agentreins/cli${VERSION} @agentreins/core${VERSION} @agentreins/adapter-js${VERSION}`, 'npm exec -- reins install', 'npm exec -- reins init']);
  assert.deepEqual(result.questions, []);
});

test('refuses outside git, when reins is already set up, and when no language is found', async () => {
  const notGit = await runSetup(tempDir({ 'package.json': { name: 'app' } }), ['--dry-run']);
  assert.match(notGit.stderr, /needs a git repository/);
  const installed = await runSetup(repo({ 'package.json': { name: 'app' }, '.reins/architecture.yml': 'version: 1\n' }), ['--dry-run']);
  assert.match(installed.stderr, /already set up here.+npx @agentreins\/cli update/);
  const nothing = await runSetup(repo({ 'README.md': '# hi' }), ['--dry-run']);
  assert.match(nothing.stderr, /No supported language found here/);
});

test('a failing step stops setup and says what it was doing', async () => {
  const dir = repo({ 'package.json': { name: 'app' }, '.husky/pre-commit': '' });
  const result = await cli(dir, ['setup', '--yes'], {
    exec: (command, args) => {
      if (args.includes('init')) throw new Error('exit 1');
    },
  });
  assert.equal(result.code, 2);
  assert.match(result.stderr, /stopped while running reins init: exit 1\nFix the problem and run setup again/);
});

test('a package.json that only runs reins is not JavaScript code: Rails stays rails alone', async () => {
  const { guessAdapterNames } = await import('../src/adapter.js');
  const tooling = { name: 'app', private: true, devDependencies: { '@agentreins/cli': '^1', '@agentreins/adapter-rails': '^1', lefthook: '^2' } };
  assert.deepEqual(guessAdapterNames(repo({ Gemfile: '', 'config/application.rb': '', 'package.json': tooling })), ['rails']);
  assert.deepEqual(guessAdapterNames(repo({ Gemfile: '', 'config/application.rb': '', 'package.json': { ...tooling, dependencies: { react: '19' } } })), ['rails', 'js']);
  assert.deepEqual(guessAdapterNames(repo({ 'package.json': tooling })), ['js'], 'a JavaScript-only repo keeps js');
});

test('the plan says which files it found each language and the package manager in', async () => {
  const dir = repo({ 'package.json': { name: 'app' }, 'src-tauri/Cargo.toml': '[package]\nname = "app"\n', 'pnpm-lock.yaml': '' });
  const result = await runSetup(dir, ['--dry-run']);
  assert.match(result.stdout, /JavaScript\/TypeScript\s+\(package\.json\)/);
  assert.match(result.stdout, /Rust\s+\(src-tauri\/Cargo\.toml\)/);
  assert.match(result.stdout, /package manager: pnpm\s+\(pnpm-lock\.yaml\)/);
  assert.doesNotMatch(result.stdout, /also has/);
});

test('several lockfiles: the packageManager field wins, else the first lockfile, and the plan warns', async () => {
  const both = repo({ 'package.json': { name: 'app' }, 'pnpm-lock.yaml': '', 'package-lock.json': '{}' });
  const warned = await runSetup(both, ['--dry-run']);
  assert.match(warned.stdout, /package manager: pnpm/);
  assert.match(warned.stdout, /also has package-lock\.json: using pnpm\. .*--package-manager/);

  const declared = repo({ 'package.json': { name: 'app', packageManager: 'yarn@4.5.0' }, 'yarn.lock': '', 'package-lock.json': '{}' });
  const plan = planSetup(declared);
  assert.equal(plan.packageManager, 'yarn');
  assert.equal(plan.packageManagerSource, 'package.json "packageManager"');
  assert.deepEqual(plan.lockfileConflicts, ['package-lock.json']);
});

test('--adapters and --package-manager correct what setup found', async () => {
  const dir = repo({ 'package.json': { name: 'app' }, 'Cargo.toml': '[package]\nname = "tool"\n', 'pnpm-lock.yaml': '', 'package-lock.json': '{}' });
  const result = await runSetup(dir, ['--yes', '--skip-hook-tool', '--adapters', 'js', '--package-manager', 'npm']);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /JavaScript\/TypeScript\s+\(chosen with --adapters\)/);
  assert.doesNotMatch(result.stdout, /also has/);
  assert.match(result.commands[0], /^npm install -D .*@agentreins\/adapter-js@/);
  assert.doesNotMatch(result.commands[0], /adapter-rust/);
});

test('--adapters and --package-manager refuse names setup does not know', async () => {
  const dir = repo({ 'package.json': { name: 'app' } });
  const adapters = await runSetup(dir, ['--dry-run', '--adapters', 'js,python']);
  assert.equal(adapters.code, 2);
  assert.match(adapters.stderr, /unknown: python/);
  const manager = await runSetup(dir, ['--dry-run', '--package-manager', 'deno']);
  assert.equal(manager.code, 2);
  assert.match(manager.stderr, /npm, pnpm, yarn, bun/);
});

test('"no" says how to name the stack and skip the questions', async () => {
  const dir = repo({ 'package.json': { name: 'app' } });
  const result = await runSetup(dir, [], { answers: [undefined, undefined, undefined, undefined, 'no'] });
  assert.match(result.stdout, /--adapters js,rust .*--package-manager pnpm .*--yes/);
});

test('overcommit installed in this clone: setup signs the changed config after reins install, through bundler when the Gemfile has it', async () => {
  const dir = repo({ Gemfile: "gem 'rails'\ngem 'overcommit', require: false\n", 'config/application.rb': '', '.overcommit.yml': 'PreCommit: {}\n', '.git/hooks/pre-commit': '# overcommit\n' });
  const result = await runSetup(dir, ['--yes']);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /\(setup signs it here\)/);
  assert.deepEqual(result.commands, [
    `npm install -D @agentreins/cli${VERSION} @agentreins/core${VERSION} @agentreins/adapter-rails${VERSION}`,
    'npm exec -- reins install',
    'bundle exec overcommit --sign',
    'bundle exec overcommit --sign pre-commit',
    'npm exec -- reins init',
  ]);
});

test('a failed overcommit --sign does not stop setup: it says to sign by hand', async () => {
  const dir = repo({ Gemfile: '', 'config/application.rb': '', '.overcommit.yml': 'PreCommit: {}\n', '.git/hooks/pre-commit': '# overcommit\n' });
  const result = await cli(dir, ['setup', '--yes'], {
    exec: (command) => {
      if (command === 'overcommit') throw new Error('command not found');
    },
  });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Could not sign for overcommit \(command not found\): run `overcommit --sign && overcommit --sign pre-commit` yourself/);
});

test('AI review: "Not now" comes selected; Enter leaves it off and says nothing about keys', async () => {
  const result = await runSetup(repo({ 'package.json': { name: 'app' } }), []);
  const offered = result.offered['Review every pull request with AI?'];
  assert.deepEqual(offered.find((choice) => choice.selected).value, 'none');
  assert.deepEqual(offered.map((choice) => choice.value), ['none', 'anthropic', 'openrouter', 'openai', 'google', 'groq']);
  assert.match(offered.find((choice) => choice.value === 'anthropic').hint, /about \$0\.03 per push · needs ANTHROPIC_API_KEY/);
  assert.ok(!result.commands.some((command) => command.includes('--review')));
  assert.doesNotMatch(result.stdout, /API_KEY/);
});

test('AI review chosen: turned on after reins install, then the key offered through gh secret set', async () => {
  const dir = repo({ 'package.json': { name: 'app' } });
  const result = await runSetup(dir, [], { answers: [undefined, undefined, undefined, 'anthropic'] });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /- turn on the AI review of pull requests with Anthropic/);
  assert.deepEqual(result.commands.slice(-4), ['npm exec -- reins install', 'npm exec -- reins install --review --provider anthropic', 'npm exec -- reins init', 'gh secret set ANTHROPIC_API_KEY']);
  assert.equal(result.questions.at(-1), 'Add ANTHROPIC_API_KEY to this repo\'s GitHub secrets now? gh asks for it, hidden');
  assert.doesNotMatch(result.stdout.replace(/\x1b\[[0-9;]*m/g, ''), /Run gh secret set ANTHROPIC_API_KEY for the AI review/, 'added, so no step left');
});

test('AI review: "Later", a failing gh, or --yes leave the key as the last next step', async () => {
  const later = await runSetup(repo({ 'package.json': { name: 'app' } }), [], { answers: [undefined, undefined, undefined, 'openai', undefined, 'later'] });
  assert.ok(!later.commands.some((command) => command.startsWith('gh ')));
  assert.match(later.stdout.replace(/\x1b\[[0-9;]*m/g, ''), / {2}4 {2}Run gh secret set OPENAI_API_KEY for the AI review\n {5}gh asks for the key, hidden/);

  const noGh = await cli(repo({ 'package.json': { name: 'app' } }), ['setup', '--yes', '--review', 'anthropic'], {
    exec: (command) => {
      if (command === 'gh') throw new Error('gh: command not found');
    },
  });
  assert.equal(noGh.code, 0, noGh.stderr);
  assert.match(noGh.stdout.replace(/\x1b\[[0-9;]*m/g, ''), /Run gh secret set ANTHROPIC_API_KEY for the AI review/, '--yes never runs gh: the person types the key, not the agent');
});

test('--review refuses a provider it does not know', async () => {
  const result = await runSetup(repo({ 'package.json': { name: 'app' } }), ['--dry-run', '--review', 'acme']);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /--review takes anthropic, openrouter, openai, google, groq/);
});

test('the commit step says who runs the check: the hook, CI only, or CI until overcommit is on here', async () => {
  const strip = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');
  const commitStep = (stdout) => /3 {2}Commit on a branch\n {5}(.*)/.exec(strip(stdout))?.[1];

  const declined = await runSetup(repo({ 'package.json': { name: 'app' } }), [], { answers: [undefined, undefined, 'none'] });
  assert.equal(commitStep(declined.stdout), 'No git hook here, so CI runs reins check on the pull request.');
  const skipped = await runSetup(repo({ 'package.json': { name: 'app' } }), ['--yes', '--skip-hook-tool']);
  assert.equal(commitStep(skipped.stdout), 'No git hook here, so CI runs reins check on the pull request.');

  const installed = await runSetup(repo({ 'package.json': { name: 'app' } }), []);
  assert.equal(commitStep(installed.stdout), 'The pre-commit hook runs reins check; CI runs it again on the pull request.');
  const existing = await runSetup(repo({ 'package.json': { name: 'app', devDependencies: { husky: '9' } } }), ['--yes']);
  assert.equal(commitStep(existing.stdout), 'The pre-commit hook runs reins check; CI runs it again on the pull request.', 'a hook tool the repo already had');

  const rails = { Gemfile: "gem 'rails'\n", 'config/application.rb': '', '.overcommit.yml': 'PreCommit: {}\n' };
  const off = await runSetup(repo(rails), ['--yes']);
  assert.equal(commitStep(off.stdout), 'CI runs reins check on the pull request. For the pre-commit hook too: overcommit --install, then overcommit --sign && overcommit --sign pre-commit.');
  const on = await runSetup(repo({ ...rails, '.git/hooks/pre-commit': '# overcommit\n' }), ['--yes']);
  assert.equal(commitStep(on.stdout), 'The pre-commit hook runs reins check; CI runs it again on the pull request.');
});

test('overcommit in the Gemfile: every sign command shown goes through bundle exec', async () => {
  const dir = repo({ Gemfile: "group :development do\n  gem 'overcommit', require: false\nend\n", 'config/application.rb': '', '.overcommit.yml': 'PreCommit: {}\n' });
  const plan = await runSetup(dir, ['--dry-run']);
  assert.match(plan.stdout, /each teammate runs `bundle exec overcommit --sign && bundle exec overcommit --sign pre-commit` once/);
  const done = await runSetup(dir, ['--yes']);
  assert.match(done.stdout.replace(/\x1b\[[0-9;]*m/g, ''), /For the pre-commit hook too: bundle exec overcommit --install, then bundle exec overcommit --sign && bundle exec overcommit --sign pre-commit\./, 'install and sign agree');
  const commented = repo({ Gemfile: "# gem 'overcommit'\n", 'config/application.rb': '', '.overcommit.yml': 'PreCommit: {}\n' });
  assert.match((await runSetup(commented, ['--dry-run'])).stdout, /runs `overcommit --sign && overcommit --sign pre-commit`/, 'a commented gem line is not bundler');
});

test('a package.json that declares adapter-js keeps js, even with only reins packages in it', async () => {
  const { guessAdapterNames } = await import('../src/adapter.js');
  const chosen = { name: 'app', devDependencies: { '@agentreins/cli': '^1', '@agentreins/core': '^1', '@agentreins/adapter-js': '^1', '@agentreins/adapter-rust': '^1', husky: '^9' } };
  assert.deepEqual(guessAdapterNames(repo({ 'package.json': chosen, 'Cargo.toml': '' })), ['rust', 'js']);
  const railsOnly = { name: 'app', devDependencies: { '@agentreins/cli': '^1', '@agentreins/core': '^1', '@agentreins/adapter-rails': '^1', lefthook: '^2' } };
  assert.deepEqual(guessAdapterNames(repo({ Gemfile: '', 'config/application.rb': '', 'package.json': railsOnly })), ['rails'], 'what setup writes for Rails still drops js');
});

test('a Yarn 1 repo is installed with Yarn 1 itself, whatever yarn the machine has, and its binaries run from node_modules', async () => {
  const v1 = '# THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.\n# yarn lockfile v1\n\n\n';
  const classic = await runSetup(repo({ 'package.json': { name: 'app', devDependencies: { husky: '7' } }, 'yarn.lock': v1 }), ['--yes']);
  assert.equal(classic.code, 0, classic.stderr);
  assert.deepEqual(classic.commands, [
    `npx --yes yarn@1 add -D @agentreins/cli${VERSION} @agentreins/core${VERSION} @agentreins/adapter-js${VERSION}`,
    'npm exec -- reins install',
    'npm exec -- reins init',
  ]);

  for (const [why, files] of [
    ['packageManager asks for Yarn 4', { 'package.json': { name: 'app', packageManager: 'yarn@4.9.2', devDependencies: { husky: '9' } }, 'yarn.lock': v1 }],
    ['a .yarnrc.yml means Yarn 2 or later', { 'package.json': { name: 'app', devDependencies: { husky: '9' } }, 'yarn.lock': v1, '.yarnrc.yml': 'nodeLinker: node-modules\n' }],
    ['a Yarn 2+ lockfile', { 'package.json': { name: 'app', devDependencies: { husky: '9' } }, 'yarn.lock': '__metadata:\n  version: 8\n' }],
  ]) {
    const modern = await runSetup(repo(files), ['--yes']);
    assert.match(modern.commands[0], /^yarn add -D /, why);
    assert.equal(modern.commands[1], 'yarn run reins install', why);
  }
  const declaredClassic = await runSetup(repo({ 'package.json': { name: 'app', packageManager: 'yarn@1.22.22', devDependencies: { husky: '9' } }, 'yarn.lock': v1 }), ['--yes']);
  assert.match(declaredClassic.commands[0], /^npx --yes yarn@1 add -D /, 'packageManager yarn@1');
});

test('REINS_PACKAGES_FROM installs pnpm pack tarballs instead of npm versions', async () => {
  const dir = repo({ 'package.json': { name: 'app', devDependencies: { husky: '9' } } });
  const result = await cli(dir, ['setup', '--yes'], { env: { REINS_PACKAGES_FROM: '/tmp/packs' }, exec: () => {} });
  const install = /install: (.*)/.exec(result.stdout)?.[1];
  assert.equal(install, `npm install -D file:/tmp/packs/agentreins-cli-${cliPkg.version}.tgz file:/tmp/packs/agentreins-core-${cliPkg.version}.tgz file:/tmp/packs/agentreins-adapter-js-${cliPkg.version}.tgz`);
});

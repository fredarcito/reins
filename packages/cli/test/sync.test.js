import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cli, exampleRepo, git, tempDir } from './helpers.js';
import { isFormerScript, scriptHash } from '../src/git-hook.js';
import { CODEX_HOOKS, CURSOR_HOOKS, fitNotesIndex, mergeCodexHooks, installScript, PREPARE_STEP, withLocalSync, mergeCursorHooks, mergeSettings, migrateAdapterKey, NOT_RUNNING, renderNotesIndex, RUN_FILE, SETTINGS } from '../src/sync/index.js';

const HOW = '- Before reading or searching the code of an area, get its notes: `npx @agentreins/cli triage "<reason>"` finds them from the task, `npx @agentreins/cli notes <path…>` from a path (the hook brings them when you read, search or edit, shell commands included)';
const templates = fileURLToPath(new URL('../../../templates/', import.meta.url));
const read = (dir, f) => readFileSync(path.join(dir, f), 'utf8');
const write = (dir, f, text) => {
  mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
  writeFileSync(path.join(dir, f), text);
};

/** Example repo with the .reins/ sources from templates/ (what `reins install` will copy) and one note. */
function repo({ keepAgentsMd = false } = {}) {
  const dir = exampleRepo('vite-react');
  cpSync(path.join(templates, '.reins'), path.join(dir, '.reins'), { recursive: true });
  write(dir, '.reins/notes/cart.md', '---\npaths: ["src/features/cart/**"]\n---\n- 2026-11-01: totals are integer cents.\n');
  if (keepAgentsMd) write(dir, 'AGENTS.md', '# mine\n');
  return dir;
}

const GENERATED = [
  '.reins/core/rules.md',
  '.reins/core/skills/audit/SKILL.md',
  '.reins/core/agents/reviewer.md',
  '.reins/skills/README.md', '.reins/agents/README.md', '.reins/policies/README.md', '.reins/review/README.md',
  '.claude/skills/reins-audit/SKILL.md', '.claude/skills/reins-done/SKILL.md', '.claude/skills/reins-notes/SKILL.md', '.claude/skills/reins-arch/SKILL.md', '.claude/skills/reins-agent/SKILL.md', '.claude/skills/reins-skill/SKILL.md', '.claude/skills/reins-backlog/SKILL.md',
  '.claude/agents/reins-reviewer.md', '.claude/agents/reins-explorer.md',
  '.claude/settings.json', '.cursor/hooks.json', 'AGENTS.md', 'CLAUDE.md', '.reins/.generated.json',
];

test('first sync generates everything; a second sync does nothing; --check passes', async () => {
  const dir = repo();
  const first = await cli(dir, ['sync']);
  assert.equal(first.code, 0);
  for (const f of GENERATED) assert.ok(existsSync(path.join(dir, f)), f);
  const snapshot = GENERATED.map((f) => read(dir, f));

  const second = await cli(dir, ['sync']);
  assert.match(second.stdout, /nothing to do/);
  assert.deepEqual(GENERATED.map((f) => read(dir, f)), snapshot, 'idempotent');
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0);
});

test('sync migrates `adapter: js` (reins <= 0.11.0) to `adapters: [js]` and touches nothing else in the plan', async () => {
  assert.equal(migrateAdapterKey('version: 1\nadapter: "js"   # the graph\nlayers: []\n'), 'version: 1\nadapters: [js]   # the graph\nlayers: []\n');
  assert.equal(migrateAdapterKey('version: 1\nadapters: [js]\n'), null);
  assert.equal(migrateAdapterKey('version: 1\nadapter:\n  - js\n'), null); // not a form sync rewrites; check explains
  const dir = repo();
  const file = path.join(dir, '.reins/architecture.yml');
  const before = read(dir, '.reins/architecture.yml');
  writeFileSync(file, before.replace(/^adapters: \[js\]$/m, 'adapter: js'));
  assert.equal((await cli(dir, ['check'])).code, 2);
  assert.equal((await cli(dir, ['sync', '--check'])).code, 1);
  const r = await cli(dir, ['sync']);
  assert.match(r.stdout, /migrated \.reins\/architecture\.yml/);
  assert.equal(read(dir, '.reins/architecture.yml'), before);
});

test('--skip-claude syncs the provider-neutral core without creating Claude files', async () => {
  const dir = repo();
  const first = await cli(dir, ['sync', '--skip-claude']);
  assert.equal(first.code, 0, first.stderr);
  assert.ok(existsSync(path.join(dir, '.reins/core/rules.md')));
  assert.match(read(dir, 'AGENTS.md'), /<!-- reins:rules:start/);
  assert.equal(existsSync(path.join(dir, '.claude')), false);
  assert.equal(existsSync(path.join(dir, 'CLAUDE.md')), false);
  assert.equal((await cli(dir, ['sync', '--check', '--skip-claude'])).code, 0);
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0, 'the adapter preference persists for CI checks');
  assert.match((await cli(dir, ['sync', '--skip-claude'])).stdout, /nothing to do/);
});

test('--claude re-enables the optional adapter after a provider-neutral sync', async () => {
  const dir = repo();
  await cli(dir, ['sync', '--skip-claude']);
  const enabled = await cli(dir, ['sync', '--claude']);
  assert.equal(enabled.code, 0, enabled.stderr);
  assert.ok(existsSync(path.join(dir, 'CLAUDE.md')));
  assert.ok(existsSync(path.join(dir, '.claude/settings.json')));
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0);
});

test('sync rejects conflicting Claude adapter options before writing files', async () => {
  const dir = repo();
  const result = await cli(dir, ['sync', '--claude', '--skip-claude']);
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /Use either --claude or --skip-claude/);
  assert.equal(existsSync(path.join(dir, '.reins/.generated.json')), false);
});

test('--skip-claude leaves an existing Claude Code adapter untouched and managed', async () => {
  const dir = repo();
  await cli(dir, ['sync']);
  write(dir, '.claude/skills/reins-audit/SKILL.md', 'manual Claude adapter change\n');
  write(dir, '.claude/settings.json', '{"manual":true}\n');
  write(dir, '.cursor/hooks.json', '{"manual":true}\n');

  const skipped = await cli(dir, ['sync', '--skip-claude']);
  assert.match(skipped.stdout, /1 change\(s\):\n {2}- updated \.reins\/\.generated\.json/, 'only the choice is saved');
  assert.equal(read(dir, '.claude/skills/reins-audit/SKILL.md'), 'manual Claude adapter change\n');
  assert.equal(read(dir, '.claude/settings.json'), '{"manual":true}\n');
  assert.equal(read(dir, '.cursor/hooks.json'), '{"manual":true}\n', 'the Cursor trigger belongs to the Claude Code adapter');
  assert.equal((await cli(dir, ['sync', '--check', '--skip-claude'])).code, 0);
});

test('generated content: prefixed names, Claude frontmatter, notes index, CLAUDE.md, settings', async () => {
  const dir = repo();
  await cli(dir, ['sync']);
  assert.match(read(dir, '.claude/skills/reins-audit/SKILL.md'), /^---\nname: reins-audit\ndescription: .+\n---\n<!-- Generated by reins sync from \.reins\/core\/skills\/audit\/SKILL\.md/);
  assert.match(read(dir, '.claude/agents/reins-explorer.md'), /^---\nname: reins-explorer\ndescription: .+\ntools: Read, Grep, Glob\n---\n/);
  assert.match(read(dir, 'AGENTS.md'), /^# example-vite-react\nCommands: `npm run dev` · `npm run build` · `npx @agentreins\/cli check`/);
  assert.match(read(dir, 'AGENTS.md'), /<!-- reins:rules:start[^>]*-->\n## Always/);
  assert.match(read(dir, 'AGENTS.md'), /<!-- reins:notes:start[^>]*-->\n- Before reading or searching the code of an area, get its notes: .+ By path:\n- `src\/features\/cart\/\*\*` → `\.reins\/notes\/cart\.md`\n<!-- reins:notes:end -->/);
  assert.ok(read(dir, 'AGENTS.md').split('\n').length <= 31);
  assert.equal(read(dir, 'CLAUDE.md'), '@AGENTS.md\n');
  const settings = JSON.parse(read(dir, '.claude/settings.json'));
  assert.equal(settings.permissions.deny, undefined, 'no deny list when nothing is denied');
  assert.deepEqual(settings.permissions.ask, SETTINGS.ask);
  assert.equal(settings.hooks.PreToolUse[0].matcher, 'Read|Edit|Write|MultiEdit|Grep|Glob|Bash|Shell');
  assert.match(settings.hooks.PreToolUse[0].hooks[0].command, /run\.sh" notes --hook/);
  assert.equal(settings.hooks.SessionStart[0].matcher, 'startup|compact|clear');
  assert.match(settings.hooks.SessionStart[0].hooks[0].command, /run\.sh" resume --hook; \} \|\| echo "/);
});

test('unchanged legacy skill copies do not shadow the core source or break idempotence', async () => {
  const dir = repo();
  cpSync(path.join(templates, '.reins/core/skills/audit'), path.join(dir, '.reins/skills/audit'), { recursive: true });

  const first = await cli(dir, ['sync']);
  assert.equal(first.code, 0, first.stderr);
  assert.match(read(dir, '.claude/skills/reins-audit/SKILL.md'), /Generated by reins sync from \.reins\/core\/skills\/audit\/SKILL\.md/);
  assert.match((await cli(dir, ['sync'])).stdout, /nothing to do/);
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0);
});

test('never touches third-party skills, agents or settings, and keeps the order of existing settings', async () => {
  const dir = repo();
  write(dir, '.claude/skills/impeccable/SKILL.md', '---\nname: impeccable\ndescription: third party\n---\nkeep me\n');
  write(dir, '.claude/agents/mine.md', 'mine\n');
  const own = { permissions: { allow: ['Bash(npm test)'], deny: ['Read(.env)', 'Bash(git push:*)'] }, hooks: { PostToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'impeccable detect' }] }] }, model: 'x' };
  write(dir, '.claude/settings.json', JSON.stringify(own, null, 2));
  await cli(dir, ['sync']);
  assert.equal(read(dir, '.claude/skills/impeccable/SKILL.md'), '---\nname: impeccable\ndescription: third party\n---\nkeep me\n');
  assert.equal(read(dir, '.claude/agents/mine.md'), 'mine\n');
  const s = JSON.parse(read(dir, '.claude/settings.json'));
  assert.deepEqual(s.permissions.deny, ['Read(.env)', 'Bash(git push:*)'], "the team's own deny stays");
  assert.deepEqual(s.permissions.ask, ['Bash(git commit:*)', 'Bash(git push:*)']);
  assert.deepEqual(s.permissions.allow, ['Bash(npm test)']);
  assert.deepEqual(s.hooks.PostToolUse, own.hooks.PostToolUse);
  assert.equal(s.model, 'x');
  const manifest = JSON.parse(read(dir, '.reins/.generated.json'));
  assert.deepEqual(manifest.settings.deny, [], 'a deny entry the team wrote is not owned');
  assert.deepEqual(manifest.settings.ask, ['Bash(git commit:*)', 'Bash(git push:*)']);
  assert.ok(!Object.keys(manifest.files).some((f) => f.includes('impeccable') || f.includes('mine.md')));
});

test('a file with a generated name that reins did not create is never overwritten', async () => {
  const dir = repo();
  write(dir, '.claude/skills/reins-audit/SKILL.md', 'written by a person\n');
  const r = await cli(dir, ['sync']);
  assert.match(r.stdout, /reins-audit\/SKILL\.md exists and was not generated by reins; not touched/);
  assert.equal(read(dir, '.claude/skills/reins-audit/SKILL.md'), 'written by a person\n');
  assert.equal((await cli(dir, ['sync', '--check'])).code, 1);
});

test('existing AGENTS.md and CLAUDE.md belong to the repo: only the notes block is managed', async () => {
  const dir = repo({ keepAgentsMd: true });
  write(dir, 'CLAUDE.md', 'my own CLAUDE.md\n');
  const r = await cli(dir, ['sync']);
  assert.match(r.stdout, /AGENTS\.md has no notes index markers/);
  assert.equal(read(dir, 'AGENTS.md'), '# mine\n');
  assert.equal(read(dir, 'CLAUDE.md'), 'my own CLAUDE.md\n');
  write(dir, 'AGENTS.md', '# mine\n<!-- reins:notes:start -->\nstale\n<!-- reins:notes:end -->\nafter\n');
  await cli(dir, ['sync']);
  assert.equal(read(dir, 'AGENTS.md'), '# mine\n<!-- reins:notes:start -->\n- Before reading or searching the code of an area, get its notes: `npx @agentreins/cli triage "<reason>"` finds them from the task, `npx @agentreins/cli notes <path…>` from a path (the hook brings them when you read, search or edit, shell commands included). By path:\n- `src/features/cart/**` → `.reins/notes/cart.md`\n<!-- reins:notes:end -->\nafter\n');
});

test('--check detects hand edits, stale sources, new notes and removed settings; sync repairs them', async () => {
  const dir = repo();
  await cli(dir, ['sync']);
  write(dir, '.claude/agents/reins-reviewer.md', 'edited\n');
  write(dir, '.reins/skills/done/SKILL.md', read(dir, '.reins/core/skills/done/SKILL.md') + '\n6. New step.\n');
  write(dir, '.reins/notes/catalog.md', '---\npaths: ["src/features/catalog/**"]\n---\n- note\n');
  const s = JSON.parse(read(dir, '.claude/settings.json'));
  s.permissions.ask = [];
  write(dir, '.claude/settings.json', JSON.stringify(s));

  const r = await cli(dir, ['sync', '--check']);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /reins-reviewer\.md: edited by hand/);
  assert.match(r.stdout, /reins-done\/SKILL\.md: out of date with \.reins\/skills\/done\/SKILL\.md/);
  assert.match(r.stdout, /AGENTS\.md: notes index out of date/);
  assert.match(r.stdout, /settings\.json: reins permissions or hook missing/);
  assert.match(read(dir, '.claude/agents/reins-reviewer.md'), /^edited/, '--check writes nothing');

  const fix = await cli(dir, ['sync']);
  assert.match(fix.stdout, /overwrote \.claude\/agents\/reins-reviewer\.md/);
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0);
});

test('overwriting a file that ships with reins never points to a path inside the package', async () => {
  const dir = repo();
  await cli(dir, ['sync']);
  write(dir, '.reins/core/skills/audit/SKILL.md', 'edited\n');
  write(dir, '.reins/core/policies/triage.md', 'edited\n');
  write(dir, '.reins/skills/README.md', 'edited\n');
  write(dir, '.claude/agents/reins-reviewer.md', 'edited\n');

  const r = await cli(dir, ['sync']);
  assert.doesNotMatch(r.stdout, /templates\//);
  assert.match(r.stdout, /overwrote \.reins\/core\/skills\/audit\/SKILL\.md \(.*copy it to \.reins\/skills\/audit\/SKILL\.md/);
  assert.match(r.stdout, /overwrote \.reins\/core\/policies\/triage\.md \(it had manual changes; reins rewrites it on every sync\)/);
  assert.match(r.stdout, /overwrote \.reins\/skills\/README\.md \(it had manual changes; reins rewrites it on every sync\)/);
  assert.match(r.stdout, /overwrote \.claude\/agents\/reins-reviewer\.md \(.*copy it to \.reins\/agents\/reviewer\.md/);

  write(dir, '.reins/agents/reviewer.md', read(dir, '.reins/core/agents/reviewer.md') + '\nOurs.\n');
  await cli(dir, ['sync']);
  write(dir, '.claude/agents/reins-reviewer.md', 'edited\n');
  const own = await cli(dir, ['sync']);
  assert.match(own.stdout, /overwrote \.claude\/agents\/reins-reviewer\.md \(it had manual changes; edit \.reins\/agents\/reviewer\.md instead\)/);
});

test('removing a source removes its generated files (unless edited by hand)', async () => {
  const dir = repo();
  write(dir, '.reins/skills/custom/SKILL.md', '---\nname: custom\ndescription: custom skill\n---\nbody\n');
  write(dir, '.reins/agents/tester.md', '---\nname: tester\ndescription: tester agent\n---\nbody\n');
  await cli(dir, ['sync']);
  assert.ok(existsSync(path.join(dir, '.claude/skills/reins-custom/SKILL.md')));
  assert.ok(existsSync(path.join(dir, '.claude/agents/reins-tester.md')));

  rmSync(path.join(dir, '.reins/skills/custom'), { recursive: true });
  write(dir, '.claude/agents/reins-tester.md', 'my changes\n');
  rmSync(path.join(dir, '.reins/agents/tester.md'));

  const r = await cli(dir, ['sync']);
  assert.match(r.stdout, /removed \.claude\/skills\/reins-custom\/SKILL\.md \(source deleted\)/);
  assert.equal(existsSync(path.join(dir, '.claude/skills/reins-custom')), false, 'empty folder pruned');
  assert.match(r.stdout, /reins-tester\.md: its source is gone but it has manual changes; kept/);
  assert.equal(read(dir, '.claude/agents/reins-tester.md'), 'my changes\n');
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0);
});

test('invalid settings.json and invalid sources are reported, not touched', async () => {
  const dir = repo();
  write(dir, '.claude/settings.json', '{ nope');
  write(dir, '.reins/skills/broken/SKILL.md', '---\nname: broken\n---\nno description\n');
  const r = await cli(dir, ['sync']);
  assert.match(r.stdout, /settings\.json is not valid JSON .+; not touched/);
  assert.match(r.stdout, /skills\/broken\/SKILL\.md: frontmatter needs a "description"/);
  assert.equal(read(dir, '.claude/settings.json'), '{ nope');
  assert.equal(existsSync(path.join(dir, '.claude/skills/reins-broken')), false);
});

test('reins check reports generated files out of sync under integrity, once sync was adopted', async () => {
  const dir = repo();
  await cli(dir, ['check', '--update-baseline']);
  assert.doesNotMatch((await cli(dir, ['check'])).stdout, /Generated file/, 'no manifest yet: nothing to compare');
  await cli(dir, ['sync']);
  write(dir, '.reins/notes/catalog.md', '---\npaths: ["src/features/catalog/**"]\n---\n- note\n');
  const r = await cli(dir, ['check']);
  assert.equal(r.code, 0, 'integrity is warn by default');
  assert.match(r.stdout, /! warn {2}integrity {2}\.reins\/\.generated\.json\n {4}Why: Generated file out of sync: AGENTS\.md: notes index out of date/);
});

test('mergeSettings: removes entries reins no longer wants (the old commit/push deny), keeps everything else in place', () => {
  const previous = { deny: ['Bash(git commit:*)', 'Bash(old:*)'], hooks: [{ event: 'PreToolUse', matcher: 'Edit', command: 'old hook' }] };
  const current = JSON.stringify({ permissions: { deny: ['A', 'Bash(old:*)', 'Bash(git commit:*)', 'B'] }, hooks: { PreToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'old hook' }] }, { matcher: 'X', hooks: [] }] } });
  const r = mergeSettings(current, previous);
  const s = JSON.parse(r.text);
  assert.deepEqual(s.permissions.deny, ['A', 'B'], 'the deny reins owned is gone, the rest stays in order');
  assert.deepEqual(s.permissions.ask, ['Bash(git commit:*)', 'Bash(git push:*)'], 'commit and push ask the person instead');
  assert.deepEqual(s.hooks.PreToolUse.map((e) => e.matcher), ['X', 'Read|Edit|Write|MultiEdit|Grep|Glob|Bash|Shell']);
  assert.deepEqual(r.owned.deny, []);
  assert.deepEqual(r.owned.ask, SETTINGS.ask);
  const onlyOwned = mergeSettings(JSON.stringify({ permissions: { deny: ['Bash(git commit:*)', 'Bash(git push:*)'] } }), { deny: ['Bash(git commit:*)', 'Bash(git push:*)'], hooks: [] });
  assert.equal(JSON.parse(onlyOwned.text ?? '{}').permissions.deny, undefined, 'an emptied deny list is removed, not left as []');
  assert.equal(mergeSettings(r.text, r.owned).changed, false);
});

test('mergeCursorHooks: adds the session start trigger next to the team\'s hooks, removes what reins no longer wants', () => {
  const created = mergeCursorHooks(null, { hooks: [] });
  assert.deepEqual(JSON.parse(created.text ?? ''), { version: 1, hooks: { sessionStart: [{ command: CURSOR_HOOKS[0].command }] } });
  assert.match(CURSOR_HOOKS[0].command, /^echo '\{\}' # reins: /, 'a no-op that prints valid JSON and says why it is there');

  const previous = { hooks: [{ event: 'stop', command: 'old reins hook' }] };
  const team = JSON.stringify({ version: 1, hooks: { sessionStart: [{ command: 'team.sh' }], stop: [{ command: 'old reins hook' }], afterFileEdit: [{ command: 'fmt.sh' }] } });
  const r = mergeCursorHooks(team, previous);
  assert.deepEqual(JSON.parse(r.text ?? ''), { version: 1, hooks: { sessionStart: [{ command: 'team.sh' }, { command: CURSOR_HOOKS[0].command }], afterFileEdit: [{ command: 'fmt.sh' }] } });
  assert.deepEqual(r.owned.hooks, [...CURSOR_HOOKS]);
  assert.equal(mergeCursorHooks(r.text, r.owned).changed, false);
  assert.match(mergeCursorHooks('{ nope', { hooks: [] }).problem ?? '', /\.cursor\/hooks\.json is not valid JSON.*not touched/);
});

test('codex: hooks in .codex/hooks.json when the repo has a .codex/ folder; --skip-codex turns them off and is saved', async () => {
  const plain = repo();
  await cli(plain, ['sync']);
  assert.equal(existsSync(path.join(plain, '.codex/hooks.json')), false, 'no .codex/ folder: no Codex hooks');

  const dir = repo();
  write(dir, '.codex/hooks.json', JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'mine' }] }] } }));
  git(dir, 'add', '.codex');
  const first = await cli(dir, ['sync']);
  assert.match(first.stdout, /updated \.codex\/hooks\.json \(notes hook and session start for Codex; trust them once in Codex with \/hooks\)/);
  const hooks = JSON.parse(read(dir, '.codex/hooks.json')).hooks;
  assert.deepEqual(Object.keys(hooks), ['Stop', 'PreToolUse', 'SessionStart'], "the team's hooks stay first");
  assert.equal(hooks.PreToolUse[0].matcher, 'Bash|apply_patch');
  assert.equal(hooks.PreToolUse[0].hooks[0].command, CODEX_HOOKS[0].command);
  assert.match((await cli(dir, ['sync'])).stdout, /nothing to do/);
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0);

  write(dir, '.codex/hooks.json', JSON.stringify({ hooks: { Stop: hooks.Stop } }));
  assert.match((await cli(dir, ['sync', '--check'])).stdout, /\.codex\/hooks\.json: reins hooks missing or out of date/);

  await cli(dir, ['sync', '--skip-codex']);
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0, 'off, and the choice is saved');
  await cli(dir, ['sync']);
  assert.deepEqual(Object.keys(JSON.parse(read(dir, '.codex/hooks.json')).hooks), ['Stop'], 'a later sync respects it');
  await cli(plain, ['sync', '--codex']);
  assert.ok(existsSync(path.join(plain, '.codex/hooks.json')), '--codex turns them on without the folder');
  rmSync(path.join(plain, '.codex'), { recursive: true });
  assert.match((await cli(plain, ['sync', '--check'])).stdout, /\.codex\/hooks\.json: reins hooks missing/, 'and that choice is saved too');
  assert.match((await cli(plain, ['sync', '--codex', '--skip-codex'])).stderr, /Use either --codex or --skip-codex/);
});

test('codex: a .codex/ folder that comes after the first sync turns the hooks on; the "no Codex" of an older reins stays, and sync says it', async () => {
  const dir = repo();
  await cli(dir, ['sync']);
  assert.equal('codex' in JSON.parse(read(dir, '.reins/.generated.json')).adapters, false, 'nobody chose: nothing to save');
  write(dir, '.codex/config.toml', '');
  git(dir, 'add', '.codex');
  assert.match((await cli(dir, ['sync', '--check'])).stdout, /\.codex\/hooks\.json: reins hooks missing/);
  await cli(dir, ['sync']);
  assert.ok(existsSync(path.join(dir, '.codex/hooks.json')));

  const old = repo();
  await cli(old, ['sync']);
  const manifest = JSON.parse(read(old, '.reins/.generated.json'));
  write(old, '.reins/.generated.json', JSON.stringify({ ...manifest, adapters: { claude: true, codex: false } }));
  const saved = () => JSON.parse(read(old, '.reins/.generated.json'));
  assert.match((await cli(old, ['sync'])).stdout, /nothing to do/);
  assert.equal(saved().adapters.codex, false, 'without a .codex/ folder there is nothing to ask');
  write(old, '.codex/config.toml', '');
  git(old, 'add', '.codex');
  assert.match((await cli(old, ['sync'])).stdout, /The Codex hooks are off because an older reins saved it.*sync --codex.*--skip-codex/);
  assert.equal(existsSync(path.join(old, '.codex/hooks.json')), false);
  assert.equal((await cli(old, ['sync', '--check'])).code, 0);
  await cli(old, ['sync', '--codex']);
  assert.ok(existsSync(path.join(old, '.codex/hooks.json')));
  assert.equal(saved().adapters.codex, 'on');
});

test('codex: a .codex/ folder that git does not have is of one person: sync changes nothing in it, nor in what the team shares', async () => {
  for (const adapters of [{ claude: true, codex: false }, { claude: true }]) {
    for (const ignored of [false, true]) {
      const dir = repo();
      if (ignored) write(dir, '.gitignore', '.codex/\n');
      await cli(dir, ['sync']);
      write(dir, '.reins/.generated.json', JSON.stringify({ ...JSON.parse(read(dir, '.reins/.generated.json')), adapters }, null, 2));
      await cli(dir, ['sync']);
      const shared = read(dir, '.reins/.generated.json');
      const mine = JSON.stringify({ hooks: { Stop: [] } });
      write(dir, '.codex/hooks.json', mine);
      const { stdout } = await cli(dir, ['sync']);
      assert.match(stdout, /nothing to do/);
      assert.equal(/\.codex\/ is only on this machine/.test(stdout), !('codex' in adapters), 'said once nobody has chosen');
      assert.equal(read(dir, '.reins/.generated.json'), shared);
      assert.equal(read(dir, '.codex/hooks.json'), mine);
      assert.equal((await cli(dir, ['sync', '--check'])).code, 0);

      // what 0.32 did: the hooks of that folder in everybody's manifest
      write(dir, '.reins/.generated.json', JSON.stringify({ ...JSON.parse(shared), codex: { hooks: CODEX_HOOKS } }, null, 2));
      assert.match((await cli(dir, ['sync'])).stdout, /updated \.reins\/\.generated\.json/);
      assert.deepEqual(JSON.parse(read(dir, '.reins/.generated.json')).codex.hooks, []);
    }
  }
});

test('codex: --skip-codex takes out what reins wrote, there and in the manifest, and says so', async () => {
  const dir = repo();
  const theirs = { matcher: 'Bash', hooks: [{ type: 'command', command: 'format' }] };
  write(dir, '.codex/hooks.json', JSON.stringify({ hooks: { PreToolUse: [theirs] } }));
  await cli(dir, ['sync', '--codex']);
  const off = await cli(dir, ['sync', '--skip-codex']);
  assert.match(off.stdout, /removed the reins hooks from \.codex\/hooks\.json/);
  assert.deepEqual(JSON.parse(read(dir, '.codex/hooks.json')), { hooks: { PreToolUse: [theirs] } });
  const manifest = JSON.parse(read(dir, '.reins/.generated.json'));
  assert.deepEqual([manifest.adapters.codex, manifest.codex.hooks], ['off', []]);
  assert.match((await cli(dir, ['sync'])).stdout, /nothing to do/);

  const only = repo();
  assert.match((await cli(only, ['sync', '--skip-codex'])).stdout, /created/);
  await cli(only, ['sync', '--codex']);
  await cli(only, ['sync', '--skip-codex']);
  assert.equal(existsSync(path.join(only, '.codex')), false, 'a file and a folder with nothing else go');

  const plain = repo();
  await cli(plain, ['sync']);
  assert.match((await cli(plain, ['sync', '--skip-codex'])).stdout, /1 change\(s\):\n {2}- updated \.reins\/\.generated\.json/, 'only the choice is saved, and it says it');

  // a machine that did not run it still has the hooks: the team's check does not fail for them, and its next sync cleans
  write(plain, '.codex/hooks.json', JSON.stringify({ hooks: { PreToolUse: [{ matcher: CODEX_HOOKS[0].matcher, hooks: [{ type: 'command', command: CODEX_HOOKS[0].command }] }] } }));
  assert.equal((await cli(plain, ['sync', '--check'])).code, 0, 'the file is not in git');
  git(plain, 'add', '.codex');
  assert.match((await cli(plain, ['sync', '--check'])).stdout, /\.codex\/hooks\.json: has reins hooks, and they are turned off/);
  await cli(plain, ['sync']);
  assert.equal(existsSync(path.join(plain, '.codex')), false);
  write(plain, '.codex/hooks.json', '{');
  assert.match((await cli(plain, ['sync'])).stdout, /\.codex\/hooks\.json is not valid JSON/);
});

test('mergeCodexHooks: replaces the Claude Code hooks of reins that the ChatGPT app copied, whichever version wrote them, and keeps the rest', () => {
  const copied = (command) => ({ type: 'command', command });
  const theirs = copied('echo "$CLAUDE_PROJECT_DIR"');
  const versions = [
    ['"$CLAUDE_PROJECT_DIR"/node_modules/.bin/reins notes --hook', '"$CLAUDE_PROJECT_DIR"/node_modules/.bin/reins resume --hook'],
    ['"${CLAUDE_PROJECT_DIR%%/.claude/worktrees/*}"/node_modules/.bin/reins notes --hook', '"${CLAUDE_PROJECT_DIR%%/.claude/worktrees/*}"/node_modules/.bin/reins resume --hook'],
    SETTINGS.hooks.map((hook) => hook.command),
  ];
  for (const [notesHook, resumeHook] of versions) {
    const imported = JSON.stringify({
      description: 'imported',
      hooks: {
        PreToolUse: [{ matcher: 'Read|Bash', hooks: [copied(notesHook)] }, { matcher: 'Bash', hooks: [theirs, copied(notesHook)] }],
        SessionStart: [{ matcher: 'startup', hooks: [copied(resumeHook)] }],
        Stop: [{ hooks: [theirs] }],
        Odd: 'not a list',
      },
    });
    const merged = mergeCodexHooks(imported, { hooks: [] });
    const { description, hooks } = JSON.parse(merged.text ?? '{}');
    assert.equal(description, 'imported');
    assert.deepEqual(hooks.PreToolUse, [{ matcher: 'Bash', hooks: [theirs] }, { matcher: CODEX_HOOKS[0].matcher, hooks: [{ type: 'command', command: CODEX_HOOKS[0].command }] }]);
    assert.deepEqual(hooks.SessionStart, [{ matcher: CODEX_HOOKS[1].matcher, hooks: [{ type: 'command', command: CODEX_HOOKS[1].command }] }]);
    assert.deepEqual([hooks.Stop, hooks.Odd], [[{ hooks: [theirs] }], 'not a list']);
    assert.equal(mergeCodexHooks(merged.text, merged.owned).changed, false, 'and a second sync has nothing to do');
  }
});

test('mergeCodexHooks: a hook of an older reins goes also when the manifest does not list it', () => {
  const older = (command) => ({ matcher: 'Bash|apply_patch', hooks: [{ type: 'command', command: `"$(git rev-parse --show-toplevel)"/node_modules/.bin/reins ${command}` }] });
  const theirs = { matcher: 'Bash', hooks: [{ type: 'command', command: 'format' }] };
  const { text, changed } = mergeCodexHooks(JSON.stringify({ hooks: { PreToolUse: [older('notes --hook'), theirs] } }), { hooks: [...CODEX_HOOKS] });
  assert.ok(changed);
  assert.deepEqual(JSON.parse(text ?? '{}').hooks.PreToolUse, [theirs, { matcher: CODEX_HOOKS[0].matcher, hooks: [{ type: 'command', command: CODEX_HOOKS[0].command }] }]);
});

test('mergeCodexHooks: invalid JSON is reported and not touched; an older matcher is upgraded in place', () => {
  assert.match(mergeCodexHooks('{', { hooks: [] }).problem ?? '', /\.codex\/hooks\.json is not valid JSON/);
  const [notesHook] = CODEX_HOOKS;
  const older = { ...notesHook, matcher: 'Bash' };
  const current = JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: notesHook.command }] }, { matcher: 'Mine', hooks: [] }] } });
  const merged = mergeCodexHooks(current, { hooks: [older] });
  assert.deepEqual(JSON.parse(merged.text ?? '{}').hooks.PreToolUse.map((entry) => entry.matcher), ['Bash|apply_patch', 'Mine']);
});

test('notes index: parts of a module go on its line, so AGENTS.md does not grow a line per part', () => {
  const n = (file, ...paths) => ({ file: `.reins/notes/${file}.md`, paths });
  const block = renderNotesIndex([
    n('companies', 'src/app/(companies)/**'),
    n('companies/reviews', 'src/app/(companies)/companies/[slug]/reviews/**'),
    n('companies/salaries', 'src/app/(companies)/companies/[slug]/salaries/**'),
    n('jobs', 'src/app/jobs/**'),
    n('orphan/part', 'src/x/**'),
  ]);
  assert.equal(block, [
    '- `src/app/(companies)/**` → `.reins/notes/companies.md`; parts in `.reins/notes/companies/`: reviews, salaries\n',
    '- `src/app/jobs/**` → `.reins/notes/jobs.md`\n',
    '- `src/x/**` → `.reins/notes/orphan/part.md`\n',
  ].join(''));
});

test('notes index: at most two paths per note, so a big module does not flood AGENTS.md', () => {
  const block = renderNotesIndex([{ file: '.reins/notes/companies.md', paths: ['src/app/(companies)/companies/**', 'src/components/pages/companies/**', 'src/components/a.js', 'src/components/b.js'] }]);
  assert.equal(block, '- `src/app/(companies)/companies/**`, `src/components/pages/companies/**` (+2 more) → `.reins/notes/companies.md`\n');
});

test('notes block: always says how to get the notes; only the count when the index would break the AGENTS.md limit', () => {
  const n = (file, ...paths) => ({ file: `.reins/notes/${file}.md`, paths });
  const notes = [n('a', 'src/a/**'), n('a/x', 'src/a/x/**'), n('b', 'src/b/**'), n('c', 'src/c/**')];
  const full = fitNotesIndex(notes, 4);
  assert.equal(full.compact, false);
  assert.equal(full.block, `${HOW}. By path:\n${renderNotesIndex(notes)}`);
  const fit = fitNotesIndex(notes, 3);
  assert.equal(fit.compact, true);
  assert.equal(fit.block, `${HOW}. 4 notes in \`.reins/notes/\`, too many to list here.\n`);
  assert.deepEqual(fitNotesIndex([], 0), { block: '', compact: false });
});

test('notes index: each line ends with the first sentence of the note\'s Purpose, when there is one', () => {
  const index = renderNotesIndex([
    { file: '.reins/notes/a.md', paths: ['src/a/**'], body: '# a\n\n## Purpose\nSource Talent and Job Matches: search and filters. More detail.\n\n## Map\n- x' },
    { file: '.reins/notes/b.md', paths: ['src/b/**'], body: '# b\n\n## Purpose\nTODO: what this module is for.\n' },
    { file: '.reins/notes/c.md', paths: ['src/c/**'], body: '- a bare note' },
  ]);
  assert.equal(index, [
    '- `src/a/**` → `.reins/notes/a.md` — Source Talent and Job Matches: search and filters.',
    '- `src/b/**` → `.reins/notes/b.md`',
    '- `src/c/**` → `.reins/notes/c.md`',
    '',
  ].join('\n'));
});

test('upgrading: the notes hook installed by an older reins (Read|Edit|Write|MultiEdit) is replaced, not duplicated', () => {
  const command = SETTINGS.hooks.find((h) => h.event === 'PreToolUse')?.command ?? '';
  const old = { event: 'PreToolUse', matcher: 'Read|Edit|Write|MultiEdit', command };
  const current2 = JSON.stringify({ hooks: { PreToolUse: [{ matcher: old.matcher, hooks: [{ type: 'command', command }] }, { matcher: 'Mine', hooks: [] }], SessionStart: [] } });
  const r = mergeSettings(current2, { deny: [], hooks: [old] });
  const s = JSON.parse(r.text ?? '{}');
  assert.deepEqual(Object.keys(s.hooks), ['PreToolUse', 'SessionStart'], 'events keep their order');
  assert.deepEqual(s.hooks.PreToolUse.map((e) => e.matcher), ['Read|Edit|Write|MultiEdit|Grep|Glob|Bash|Shell', 'Mine'], 'changed in place, not moved to the end');
  assert.ok(r.owned.hooks.some((h) => h.matcher === 'Read|Edit|Write|MultiEdit|Grep|Glob|Bash|Shell'), 'still owned by reins');
  assert.equal(mergeSettings(r.text, r.owned).changed, false);
});

test('sync never writes an AGENTS.md that doctor rejects: 40 notes still fit in the limit', async () => {
  const dir = repo();
  for (let i = 0; i < 40; i++) write(dir, `.reins/notes/m${i}.md`, `---\npaths: ["src/m${i}/**"]\n---\nok\n`);
  const r = await cli(dir, ['sync']);
  assert.match(r.stdout + r.stderr, /only says how to get the notes/);
  assert.match(read(dir, 'AGENTS.md'), /npx @agentreins\/cli notes <path…>.+41 notes in/);
  assert.ok(read(dir, 'AGENTS.md').replace(/\s+$/, '').split('\n').length <= 45);
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0);
  const doctor = await cli(dir, ['doctor', '--json'], { env: {} });
  assert.ok(!doctor.stdout.includes('agents-size'), doctor.stdout);

  write(dir, '.reins/doctor.yml', 'agents_md: { max_lines: 80 }\n');
  await cli(dir, ['sync']);
  assert.match(read(dir, 'AGENTS.md'), /By path:\n(.+\n)*- `src\/m0\/\*\*` → `\.reins\/notes\/m0\.md`/, 'a higher limit gets the full index back');
});

/** Example repo as reins 0.7.0 left it: rules written into AGENTS.md and defaults copied into .reins/. */
function legacyRepo() {
  const dir = exampleRepo('vite-react');
  const fixture = fileURLToPath(new URL('./fixtures/reins-0.7.0/', import.meta.url));
  cpSync(path.join(fixture, '.reins'), path.join(dir, '.reins'), { recursive: true });
  write(dir, 'AGENTS.md', read(fixture, 'AGENTS.txt'));
  return dir;
}

test('upgrading from reins 0.7: old rules move into the rules block and unmodified default copies are removed', async () => {
  const dir = legacyRepo();
  write(dir, '.reins/skills/done/SKILL.md', '---\ndescription: our own close\n---\nOur steps.\n'); // edited by hand: an override

  const check = await cli(dir, ['sync', '--check']);
  assert.equal(check.code, 1);
  assert.match(check.stdout, /\.reins\/skills\/audit\/SKILL\.md: unmodified copy of a reins default/);
  assert.match(check.stdout, /AGENTS\.md: rules written by an older reins/);

  const r = await cli(dir, ['sync']);
  assert.equal(r.code, 0, r.stderr);
  for (const f of ['.reins/skills/audit/SKILL.md', '.reins/agents/reviewer.md', '.reins/policies/triage.md']) {
    assert.equal(existsSync(path.join(dir, f)), false, `${f} removed`);
  }
  assert.deepEqual(readdirSync(path.join(dir, '.reins/policies')), ['README.md'], 'old copies gone, the folder stays with its README');
  assert.match(read(dir, '.reins/skills/done/SKILL.md'), /Our steps/, 'hand-edited copies stay as overrides');
  assert.match(read(dir, '.claude/skills/reins-done/SKILL.md'), /Generated by reins sync from \.reins\/skills\/done\/SKILL\.md/);
  assert.match(read(dir, '.claude/skills/reins-audit/SKILL.md'), /Generated by reins sync from \.reins\/core\/skills\/audit\/SKILL\.md/);

  const agents = read(dir, 'AGENTS.md');
  assert.equal(agents.match(/^## Always$/gm).length, 1, 'rules are not duplicated');
  assert.match(agents, /^# example-vite-react\nCommands: `npm run dev` · `npx reins check`\n\n<!-- reins:rules:start[^>]*-->\n## Always/, 'the lines outside the block are the repo\'s own, old command included');
  assert.match(agents, /`npx @agentreins\/cli triage "<reason>"`/, 'the rules in the block are the new ones');
  assert.match(agents, /\.reins\/core\/policies\/triage\.md/);
  assert.match((await cli(dir, ['sync'])).stdout, /nothing to do/);
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0);
});

test('hand-edited rules in an AGENTS.md without markers are left alone with a warning', async () => {
  const dir = legacyRepo();
  write(dir, 'AGENTS.md', read(dir, 'AGENTS.md').replace('- Never use `--no-verify`.\n', '- Never use `--no-verify`.\n- Our own rule.\n'));
  const before = read(dir, 'AGENTS.md');
  const r = await cli(dir, ['sync']);
  assert.match(r.stdout, /AGENTS\.md has no reins rules markers/);
  assert.doesNotMatch(read(dir, 'AGENTS.md'), /reins:rules:start/);
  assert.equal(read(dir, 'AGENTS.md').split('<!-- reins:notes:start')[0], before.split('<!-- reins:notes:start')[0]);
});

const HOOK_SCRIPT = '.reins/hooks/pre-commit.sh';
/** The pre-commit script of reins 0.1.0 to 0.30.0, word for word. */
const PUBLISHED_SCRIPT = `#!/bin/sh
# reins: check the architecture of the staged files. Called by .husky/pre-commit or lefthook.
# Bypassable with --no-verify; CI is the real guarantee.
files=$(git diff --cached --name-only --diff-filter=ACMR | tr '\\n' ',' | sed 's/,$//')
[ -z "$files" ] && exit 0
exec npx reins check --files "$files"
`;

test('pre-commit script: every one that reins shipped is known, so a repo that never edited it gets the new one', () => {
  const current = read(templates, HOOK_SCRIPT);
  assert.equal(isFormerScript(current), false, 'the current one is not a former one');
  assert.equal(isFormerScript(PUBLISHED_SCRIPT), true);
  assert.equal(isFormerScript(PUBLISHED_SCRIPT.replace(/\n/g, '\r\n')), true, 'a checkout with Windows line breaks');
  assert.equal(isFormerScript(`${PUBLISHED_SCRIPT}npm test\n`), false);
  assert.equal(scriptHash(current), '53ea2094b868dd78a4eb7328b8d439cef24ecef1073ddc5ea68c5d45f507d2d2',
    'the template changed: if a version with the old text was published, add its hash to FORMER_SCRIPTS (src/git-hook.js); then write the new hash here');
});

test('upgrading: sync replaces the pre-commit script while nobody edited it, and keeps an edited one with a warning', async () => {
  const dir = repo();
  await cli(dir, ['sync']);
  write(dir, HOOK_SCRIPT, PUBLISHED_SCRIPT);
  chmodSync(path.join(dir, HOOK_SCRIPT), 0o755);
  const checked = await cli(dir, ['sync', '--check']);
  assert.equal(checked.code, 1);
  assert.match(checked.stdout, /\.reins\/hooks\/pre-commit\.sh: from an older reins/);
  assert.equal(read(dir, HOOK_SCRIPT), PUBLISHED_SCRIPT, '--check writes nothing');
  await cli(dir, ['sync', '--local']);
  assert.equal(read(dir, HOOK_SCRIPT), PUBLISHED_SCRIPT, 'nor does --local: the script is committed, not of this machine');

  const updated = await cli(dir, ['sync']);
  assert.match(updated.stdout, /updated \.reins\/hooks\/pre-commit\.sh/);
  assert.equal(read(dir, HOOK_SCRIPT), read(templates, HOOK_SCRIPT));
  assert.ok(statSync(path.join(dir, HOOK_SCRIPT)).mode & 0o100, 'still executable');
  assert.match((await cli(dir, ['sync'])).stdout, /nothing to do/);

  const edited = PUBLISHED_SCRIPT.replace('exec npx', 'npm run lint\nexec npx');
  write(dir, HOOK_SCRIPT, edited);
  const kept = await cli(dir, ['sync']);
  assert.match(kept.stdout + kept.stderr, /\.reins\/hooks\/pre-commit\.sh has changes of this repo, so it was kept\. It checks the files on disk, not what is staged, and misses names with accents or commas: end it with `exec node_modules\/\.bin\/reins check --staged`\./);
  assert.equal(read(dir, HOOK_SCRIPT), edited);
  write(dir, HOOK_SCRIPT, 'npm run lint\nexec node_modules/.bin/reins check --staged\n');
  assert.doesNotMatch((await cli(dir, ['sync'])).stdout, /pre-commit/, 'an edited one that checks what is staged needs nothing');
});

test('sync says when Husky\'s hook ends before it reaches reins, and does not touch it', async () => {
  const dir = repo();
  const hook = 'npm test\nexit 0\nsh .reins/hooks/pre-commit.sh\n';
  write(dir, '.husky/pre-commit', hook);
  const result = await cli(dir, ['sync']);
  assert.match(result.stdout + result.stderr, /\.husky\/pre-commit ends before it reaches reins' line, so commits are not checked\. Run `npx @agentreins\/cli install` to move it\./);
  assert.equal(read(dir, '.husky/pre-commit'), hook);
  write(dir, '.husky/pre-commit', 'npm test\nsh .reins/hooks/pre-commit.sh\n');
  assert.doesNotMatch((await cli(dir, ['sync'])).stdout, /husky/);
});

/** A synced repo that commits everything except .claude/, which it gitignores (repvue-employer). */
async function ignoredClaudeRepo() {
  const dir = repo();
  assert.equal((await cli(dir, ['sync'])).code, 0);
  write(dir, '.gitignore', `${existsSync(path.join(dir, '.gitignore')) ? read(dir, '.gitignore') : ''}\n.claude\n`);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'reins');
  return dir;
}

test('the prepare step is appended once, after the repo\'s own steps', () => {
  assert.equal(withLocalSync(undefined), PREPARE_STEP);
  assert.equal(withLocalSync('  '), PREPARE_STEP);
  assert.equal(withLocalSync('husky'), `husky && ${PREPARE_STEP}`);
  assert.equal(withLocalSync(`husky && ${PREPARE_STEP}`), null);
});

test('yarn runs postinstall on install, not prepare: the local sync goes there', () => {
  const dir = repo();
  assert.equal(installScript(dir, {}), 'prepare');
  assert.equal(installScript(dir, { packageManager: 'yarn@4.9.2' }), 'postinstall');
  write(dir, 'yarn.lock', '');
  assert.equal(installScript(dir, {}), 'postinstall');
});

test('gitignored generated files: never an integrity finding; sync adds prepare; --local regenerates only them', async () => {
  const dir = await ignoredClaudeRepo();
  // package.json is committed: its missing prepare step is a normal divergence, the .claude/ files are not
  const before = await cli(dir, ['sync', '--check']);
  assert.equal(before.code, 1);
  assert.match(before.stdout, /package\.json: "prepare" does not run `reins sync --local`/);
  assert.doesNotMatch(before.stdout, /\.claude\//);

  const r = await cli(dir, ['sync']);
  assert.match(r.stdout, /package\.json: "prepare" now also runs/);
  assert.equal(JSON.parse(read(dir, 'package.json')).scripts.prepare, withLocalSync(undefined));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'prepare');

  // a fresh clone: no .claude/ at all
  rmSync(path.join(dir, '.claude'), { recursive: true });
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0, 'nothing to commit, nothing to report');
  const check = await cli(dir, ['check']);
  assert.doesNotMatch(check.stdout, /Generated file out of sync/);
  assert.match(check.stdout, /generated file\(s\) the repo gitignores are missing or out of date on this machine.*npx @agentreins\/cli sync --local/);
  assert.doesNotMatch((await cli(dir, ['check'], { env: { CI: 'true' } })).stdout, /gitignores/, 'CI has no .claude/ and no use for it');

  // --local: the .claude/ files come back; committed files stay as they are, even when out of date
  write(dir, '.reins/notes/cart.md', '---\npaths: ["src/features/cart/**", "src/lib/cart/**"]\n---\n- 2026-11-01: totals are integer cents.\n');
  const agents = read(dir, 'AGENTS.md');
  const manifest = read(dir, '.reins/.generated.json');
  const local = await cli(dir, ['sync', '--local']);
  assert.equal(local.code, 0, local.stderr);
  assert.match(local.stdout, /gitignored generated file\(s\) written for this machine/);
  for (const f of ['.claude/settings.json', '.claude/skills/reins-done/SKILL.md', '.claude/agents/reins-explorer.md']) assert.ok(existsSync(path.join(dir, f)), f);
  assert.equal(read(dir, 'AGENTS.md'), agents, 'committed: left to reins sync');
  assert.equal(read(dir, '.reins/.generated.json'), manifest);
  assert.equal((await cli(dir, ['sync', '--local'])).stdout, '', 'silent when nothing changes');
  assert.doesNotMatch((await cli(dir, ['check'])).stdout, /gitignores/);
});

test("sync --local after somebody else updated reins: git brings the new manifest, and this machine's old hooks go, not stay next to the new ones", async () => {
  const dir = await ignoredClaudeRepo();
  await cli(dir, ['sync']);
  const settings = JSON.parse(read(dir, '.claude/settings.json'));
  const command = (text) => ({ type: 'command', command: `"$CLAUDE_PROJECT_DIR"/node_modules/.bin/reins ${text}` });
  const format = { type: 'command', command: 'format' };
  const ofAnMcpServer = { matcher: 'Read|mcp__files__read', hooks: [command('notes --hook')] };
  settings.hooks = {
    PreToolUse: [{ matcher: 'Read|Edit|Write|MultiEdit', hooks: [command('notes --hook')] }, { matcher: 'Edit|Write', hooks: [format, command('notes --hook')] }, ofAnMcpServer],
    SessionStart: [{ matcher: 'startup|compact|clear', hooks: [command('resume --hook')] }],
  };
  write(dir, '.claude/settings.json', JSON.stringify(settings));
  await cli(dir, ['sync', '--local']);
  const [notesHook, resumeHook] = SETTINGS.hooks.map((hook) => ({ matcher: hook.matcher, hooks: [{ type: 'command', command: hook.command }] }));
  assert.deepEqual(JSON.parse(read(dir, '.claude/settings.json')).hooks, {
    PreToolUse: [{ matcher: 'Edit|Write', hooks: [format] }, ofAnMcpServer, notesHook], // a group with a tool reins does not ask for is the person's
    SessionStart: [resumeHook],
  });
  assert.equal((await cli(dir, ['sync', '--local'])).stdout, '', 'and there is nothing left to do');

  const both = JSON.parse(read(dir, '.claude/settings.json')); // where an earlier update left the two
  both.hooks.SessionStart.unshift({ matcher: 'startup|compact|clear', hooks: [command('resume --hook')] });
  write(dir, '.claude/settings.json', JSON.stringify(both));
  await cli(dir, ['sync', '--local']);
  assert.deepEqual(JSON.parse(read(dir, '.claude/settings.json')).hooks.SessionStart, [resumeHook]);
});

test('sync --local does nothing before the repo adopted sync, and goes alone', async () => {
  const dir = repo();
  const r = await cli(dir, ['sync', '--local']);
  assert.equal(r.code, 0);
  assert.equal(r.stdout, '');
  assert.equal(existsSync(path.join(dir, '.claude')), false);
  assert.equal((await cli(dir, ['sync', '--local', '--check'])).code, 2);
});

/** What the hooks of both agents call. */
const RUN_SCRIPT = readFileSync(new URL('../../../templates/.reins/hooks/run.sh', import.meta.url), 'utf8');

test('the Codex hooks run the installed reins: this checkout\'s, else the main one\'s (a git worktree has nothing installed)', { skip: process.platform === 'win32' && 'the command is for sh' }, () => {
  const install = (folder, name) => {
    write(folder, 'node_modules/.bin/reins', `#!/bin/sh\necho "${name} $@"\n`);
    chmodSync(path.join(folder, 'node_modules/.bin/reins'), 0o755);
  };
  const main = path.join(tempDir(), "it's a repo");
  write(main, 'src/a.js', '');
  write(main, RUN_FILE, RUN_SCRIPT);
  git(main, 'init', '-q', '-b', 'main');
  git(main, 'add', '-A');
  git(main, 'commit', '-qm', 'start');
  const apart = path.join(tempDir(), 'apart');
  git(main, 'worktree', 'add', '-q', '-b', 'apart', apart);
  const run = (cwd) => CODEX_HOOKS.map(({ command }) => spawnSync(command, { cwd, shell: true, encoding: 'utf8' }));
  const [notes, resume] = run(main);
  assert.deepEqual([notes.status, notes.stdout, notes.stderr], [0, '', ''], 'nothing installed: no error on every call');
  assert.deepEqual([resume.status, resume.stdout], [0, `${NOT_RUNNING}\n`], 'and the session starts knowing it');
  install(main, 'main');
  for (const cwd of [main, path.join(main, 'src'), apart, path.join(apart, 'src')]) assert.deepEqual(run(cwd).map(({ stdout }) => stdout.trim()), ['main notes --hook', 'main resume --hook'], cwd);
  install(apart, 'apart');
  assert.deepEqual(run(apart).map(({ stdout }) => stdout.trim()), ['apart notes --hook', 'apart resume --hook']);
  rmSync(path.join(main, '.reins'), { recursive: true });
  const silent = [[0, '', ''], [0, '', '']];
  assert.deepEqual(run(main).map(({ status, stdout, stderr }) => [status, stdout, stderr]), silent, 'a branch without reins: not a word, though it is installed');

  const withoutGit = tempDir({ 'src/a.js': '' });
  install(withoutGit, 'no git');
  assert.deepEqual(run(withoutGit).map(({ status, stdout, stderr }) => [status, stdout, stderr]), silent, 'no git and no reins: not a word of git either');
  write(withoutGit, RUN_FILE, RUN_SCRIPT);
  assert.deepEqual(run(withoutGit).map(({ stdout, stderr }) => [stdout.trim(), stderr]), [['no git notes --hook', ''], ['no git resume --hook', '']]);
});

/** Runs both Claude Code hooks as Claude Code does, for a project folder; or as a tool that copied them and does not set the variable. */
const runClaudeHooks = (project, { variable = true } = {}) => SETTINGS.hooks.map(({ command }) => spawnSync('sh', ['-c', command], { cwd: variable ? undefined : project, env: { ...process.env, CLAUDE_PROJECT_DIR: variable ? project : undefined }, encoding: 'utf8' }));

test('the hooks run the installed reins, also from a git worktree, which has no node_modules', { skip: process.platform === 'win32' && 'the command is for sh' }, () => {
  const root = path.join(realpathSync(tempDir({ 'my repo/node_modules/.bin/reins': '#!/bin/sh\necho "$0 $*"\n' })), 'my repo');
  const installed = path.join(root, 'node_modules/.bin/reins');
  chmodSync(installed, 0o755);
  write(root, RUN_FILE, RUN_SCRIPT);
  git(root, 'init', '-q');
  git(root, 'add', '.reins');
  git(root, 'commit', '-qm', 'start');
  const apart = ['.claude/worktrees/fix-1', '.claude/worktrees/fix-1/.claude/worktrees/two', '../next to it'].map((folder) => path.join(root, folder));
  apart.forEach((folder, index) => git(root, 'worktree', 'add', '-q', '-b', `apart-${index}`, folder));
  for (const project of [root, ...apart]) {
    assert.deepEqual(runClaudeHooks(project).map(({ stdout }) => stdout), [`${installed} notes --hook\n`, `${installed} resume --hook\n`], project);
    assert.deepEqual(runClaudeHooks(project, { variable: false }).map(({ stdout }) => stdout.replace(/^.*(?=my repo\/node_modules)/, '')), ['my repo/node_modules/.bin/reins notes --hook\n', 'my repo/node_modules/.bin/reins resume --hook\n'], `${project}, without CLAUDE_PROJECT_DIR`);
  }
});

test('the hooks in a branch without reins say nothing, installed or not: git ignores .claude/ there, so they stay when the person changes branch', { skip: process.platform === 'win32' && 'the command is for sh' }, () => {
  const root = tempDir({ 'src/a.js': '' });
  const silent = [[0, '', ''], [0, '', '']];
  const results = () => runClaudeHooks(root).map(({ status, stdout, stderr }) => [status, stdout, stderr]);
  assert.deepEqual(results(), silent);
  write(root, 'node_modules/.bin/reins', '#!/bin/sh\necho left from the other branch\n');
  chmodSync(path.join(root, 'node_modules/.bin/reins'), 0o755);
  assert.deepEqual(results(), silent);
});

test('the hooks where reins cannot run (nothing installed, or it breaks at start): the session starts knowing that no note will come', { skip: process.platform === 'win32' && 'the command is for sh' }, () => {
  const root = tempDir({ '.reins/architecture.yml': '' });
  const check = (situation, { fails }) => {
    const [notes, resume] = runClaudeHooks(root);
    assert.deepEqual([notes.status !== 0, notes.stdout, notes.stderr], [fails, '', ''], situation);
    assert.deepEqual([resume.status, resume.stdout], [0, `${NOT_RUNNING}\n`], situation);
  };
  check('a branch with an older reins, without run.sh', { fails: false });
  write(root, RUN_FILE, RUN_SCRIPT);
  check('nothing installed', { fails: false }); // it would say it again on every call
  write(root, 'node_modules/.bin/reins', '#!/bin/sh\nexit 1\n');
  chmodSync(path.join(root, 'node_modules/.bin/reins'), 0o755);
  check('it breaks at start', { fails: true });
  assert.doesNotMatch(NOT_RUNNING, /['"`$\\!]/, 'it goes between quotes in both commands');
});

test('sync replaces the hook command an older reins wrote, and keeps the hooks that are not its own', async () => {
  const dir = repo();
  await cli(dir, ['sync']);
  const old = (command) => `"$CLAUDE_PROJECT_DIR"/node_modules/.bin/reins ${/(?:notes|resume) --hook/.exec(command)?.[0]}`;
  for (const file of ['.claude/settings.json', '.reins/.generated.json']) {
    const json = JSON.parse(read(dir, file), (_, value) => (typeof value === 'string' && value.includes('CLAUDE_PROJECT_DIR') ? old(value) : value));
    if (json.hooks) json.hooks.PreToolUse.unshift({ matcher: 'Bash', hooks: [{ type: 'command', command: 'theirs' }] });
    write(dir, file, JSON.stringify(json));
  }
  assert.equal((await cli(dir, ['sync', '--check'])).code, 1);
  await cli(dir, ['sync']);
  const { hooks } = JSON.parse(read(dir, '.claude/settings.json'));
  const commands = (event) => hooks[event].flatMap((entry) => entry.hooks.map((hook) => hook.command));
  assert.deepEqual(commands('PreToolUse'), ['theirs', SETTINGS.hooks[0].command]);
  assert.deepEqual(commands('SessionStart'), [SETTINGS.hooks[1].command]);
  assert.equal((await cli(dir, ['sync', '--check'])).code, 0);
});

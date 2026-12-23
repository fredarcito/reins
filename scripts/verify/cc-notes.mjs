#!/usr/bin/env node
// Claude Code test: do the module notes reach the agent whole? Real `claude -p` sessions (haiku) in small made-up
// repos, with the hooks that `reins sync` installs. What counts is each session's transcript: what the client really
// put in the context. The model is asked too, but its word is the second check.
//
// Usage: node scripts/verify/cc-notes.mjs <empty-work-dir> [reins-checkout] [scenario…]
//   reins-checkout: another copy of this monorepo with its dependencies, e.g. an older version, to see it fail
// Needs the Claude API. Costs a few cents. The sessions stay in ~/.claude/projects, in folders named after the work dir.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL, spent, turn } from './cc-session.mjs';
import { ASK, arrived, folderFiles, git, impactWarnings, key, makeRepo as makeRepoWith, missingFrom, note, openTask, runScenarios, SHARED_FILE } from './notes-lab.mjs';

const PARALLEL = 4;
const [workDir, checkout, ...only] = process.argv.slice(2);
if (!workDir) {
  console.error('Usage: node scripts/verify/cc-notes.mjs <empty-work-dir> [reins-checkout] [scenario…]');
  process.exit(2);
}
const reins = path.resolve(checkout || fileURLToPath(new URL('../..', import.meta.url)));

const makeRepo = (name, files) => makeRepoWith({
  workDir, reins, installed: (root) => ['notes --hook', 'resume --hook'].every((command) => readFileSync(path.join(root, '.claude/settings.json'), 'utf8').includes(command)),
}, name, files);

/**
 * What the client put in an agent's context, in order: the hooks' texts and the tools' results; and the calls it made.
 * `afterCompaction`: only the hooks' texts since its last compaction, none when there was none. `failures`: the hooks that
 * failed, which Claude Code tells nobody about; `plain`: what a hook printed that was not JSON.
 * @param {string} session
 * @param {'main' | 'subagents'} who
 */
function contextOf(session, who = 'main') {
  const projects = path.join(homedir(), '.claude/projects');
  const folder = readdirSync(projects).map((name) => path.join(projects, name)).find((candidate) => existsSync(path.join(candidate, `${session}.jsonl`)));
  if (!folder) throw new Error(`no transcript of ${session}`);
  const subagents = path.join(folder, session, 'subagents');
  const files = who === 'main' ? [path.join(folder, `${session}.jsonl`)] : (existsSync(subagents) ? readdirSync(subagents) : []).filter((name) => name.endsWith('.jsonl')).map((name) => path.join(subagents, name));
  const entries = files.flatMap((file) => readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line)));
  const hookTexts = (some) => some.filter((entry) => entry.attachment?.type === 'hook_additional_context').map((entry) => [entry.attachment.content].flat().join('\n'));
  const compaction = entries.findLastIndex((entry) => entry.subtype === 'compact_boundary');
  const blocks = entries.flatMap((entry) => (Array.isArray(entry.message?.content) ? entry.message.content : []));
  const results = blocks.filter((block) => block.type === 'tool_result').map((block) => JSON.stringify(block.content));
  const calls = blocks.filter((block) => block.type === 'tool_use').map((block) => JSON.stringify(block.input));
  const failures = entries.filter((entry) => entry.attachment?.type === 'hook_non_blocking_error').map((entry) => String(entry.attachment.stderr).trim());
  const plain = entries.filter((entry) => entry.attachment?.type === 'hook_success').map((entry) => String(entry.attachment.content ?? entry.attachment.stdout ?? '').trim()).filter(Boolean);
  return { hooks: hookTexts(entries), afterCompaction: compaction < 0 ? [] : hookTexts(entries.slice(compaction)), results, calls, failures, plain };
}

const cutTexts = (hooks) => hooks.filter((text) => /persisted-output|Output too large|saved to:/i.test(text)).length;
const READ = (files) => `Read these files with the Read tool, one at a time, in this order: ${[files].flat().join(', ')}. Do nothing else. Then answer only: DONE`;

const notCut = (hooks) => ['no text of the hooks was cut by the client', cutTexts(hooks) === 0, `${cutTexts(hooks)} of ${hooks.length} cut; the longest has ${Math.max(0, ...hooks.map((text) => text.length))} characters`];

/** @type {Record<string, (name: string) => Promise<Array<[string, boolean, string]>>>} */
const SCENARIOS = {
  async 'long note'(name) {
    const shop = note('shop', 30_000);
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text });
    const session = randomUUID();
    await turn(root, session, READ(folderFiles('shop', 'abcdefgh')), { first: true });
    const { hooks } = contextOf(session);
    const { answer } = await turn(root, session, ASK); // another process: what the first one received is still there
    return [arrived(`a note of ${Buffer.byteLength(shop.text)} bytes arrives whole`, hooks, shop.keys), notCut(hooks), arrived('the model knows it, also after --resume', [answer], shop.keys)];
  },
  async 'several notes'(name) {
    const [shop, first, second] = [note('shop', 3_500), note('shop', 3_500), note('shop', 3_500)];
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text, '.reins/notes/shop/one.md': first.text, '.reins/notes/shop/two.md': second.text });
    const session = randomUUID();
    await turn(root, session, READ(folderFiles('shop', 'abc')), { first: true });
    const { hooks } = contextOf(session);
    const { answer } = await turn(root, session, ASK);
    const keys = [...shop.keys, ...first.keys, ...second.keys];
    return [arrived('three notes of one file arrive whole', hooks, keys), notCut(hooks), arrived('the model knows them', [answer], keys)];
  },
  async 'session start'(name) {
    const [shop, users] = [note('shop', 6_000), note('users', 6_000)];
    const { root, write } = makeRepo(name, { '.reins/notes/shop.md': shop.text, '.reins/notes/users.md': users.text });
    const session = randomUUID();
    const next = key('next-step');
    openTask({ root, write }, session, next);
    const { answer: atStart } = await turn(root, session, ASK, { first: true });
    const start = contextOf(session).hooks;
    await turn(root, session, READ('src/shop/b.js, src/users/b.js'));
    const { hooks } = contextOf(session);
    return [
      arrived('the next step of a long notebook and the traps of both modules are there at the start', start, [next, shop.trap, users.trap]),
      arrived('the model knows them without opening a file', [atStart], [next, shop.trap, users.trap]),
      arrived('each whole note arrives with the first file of its module', hooks, [...shop.keys, ...users.keys]),
      notCut(hooks),
    ];
  },
  async compaction(name) {
    const { root, write } = makeRepo(name, { '.reins/notes/shop.md': note('shop', 6_000).text });
    const session = randomUUID();
    git(root, 'switch', '-qc', 'feat/coupons');
    write('src/shop/a.js', 'export const changed = 1;\n');
    await turn(root, session, READ('src/shop/a.js'), { first: true });
    // new words, written after the first ones arrived: they cannot come from the summary of the compaction
    const later = note('shop', 6_000);
    write('.reins/notes/shop.md', later.text);
    const before = contextOf(session).hooks.length;
    await turn(root, session, '/compact');
    const { answer } = await turn(root, session, ASK);
    await turn(root, session, READ('src/shop/b.js'));
    const hooks = contextOf(session).hooks.slice(before);
    return [arrived('after a compaction the traps are back without opening a file', [answer], [later.trap]), arrived('and the whole note with the next file', hooks, later.keys), notCut(hooks)];
  },
  async 'compaction inside a subagent'(name) {
    const shop = note('shop', 5_000);
    const long = Object.fromEntries(Array.from({ length: 8 }, (_, index) => [`long/${index}.txt`, `${Array.from({ length: 150 }, (_line, line) => `${line} ${randomUUID()} words that fill the context`).join('\n')}\n`]));
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text, ...long });
    const session = randomUUID();
    const files = ['src/shop/a.js', ...Object.keys(long), 'src/shop/b.js'].join(', ');
    // the smallest window Claude Code takes, and compact at 60% of it: about five of the long files
    const variables = { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '100000', CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: '60' };
    await turn(root, session, `Use the Agent tool once (subagent_type "general-purpose") with exactly this prompt: "${READ(files)} Do not stop before the last file." Wait for its answer. Do nothing else. Then answer only: DONE`, { first: true, variables });
    const { hooks, afterCompaction } = contextOf(session, 'subagents');
    return [arrived('the note arrives with the first file', hooks, shop.keys), arrived('and again after its context was compacted', afterCompaction, shop.keys), notCut(hooks)];
  },
  async 'subagent first'(name) {
    const shop = note('shop', 5_000);
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text });
    const session = randomUUID();
    await turn(root, session, 'First use the Agent tool (subagent_type "general-purpose") with this prompt: "Read src/shop/a.js with the Read tool and answer with its first line". Wait for its answer. Only then read src/shop/b.js yourself with the Read tool. Do nothing else. Then answer only: DONE', { first: true });
    const [main, subagent] = [contextOf(session).hooks, contextOf(session, 'subagents').hooks];
    const { answer } = await turn(root, session, ASK);
    return [arrived('the subagent that opens the module gets the note', subagent, shop.keys), arrived('and so does the main agent when it opens it later', main, shop.keys), arrived('the main agent knows it', [answer], shop.keys), notCut([...main, ...subagent])];
  },
  async 'subagent in its own worktree'(name) {
    const shop = note('shop', 5_000);
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text });
    const session = randomUUID();
    await turn(root, session, 'Use the Agent tool (subagent_type "general-purpose", isolation "worktree") with this prompt: "Read src/shop/a.js of your working directory with the Read tool and answer with the absolute path you used". Wait for its answer and repeat it. Do nothing else.', { first: true });
    const { hooks, calls } = contextOf(session, 'subagents');
    return [['the subagent worked in a worktree', calls.some((text) => text.includes('/.claude/worktrees/')), 'it did not'], arrived('and gets the note of its files', hooks, shop.keys), notCut(hooks)];
  },
  async 'claude --worktree'(name) {
    const shop = note('shop', 5_000);
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text });
    const session = randomUUID();
    await turn(root, session, READ('src/shop/a.js'), { first: true, flags: ['--worktree', 'apart'] });
    const { hooks } = contextOf(session);
    return [arrived('a session that starts in a worktree, with nothing installed there, gets the note', hooks, shop.keys), notCut(hooks)];
  },
  async 'parallel reads'(name) {
    const shop = note('shop', 24_000);
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text });
    const session = randomUUID();
    await turn(root, session, `Read these files with the Read tool, all in the same message, as parallel calls: ${folderFiles('shop', 'abcdefgh').join(', ')}. Do nothing else. Then answer only: DONE`, { first: true });
    const { hooks } = contextOf(session);
    return [arrived('the pieces of a note are shared among calls made at once', hooks, shop.keys), notCut(hooks), ['no piece arrives twice', new Set(hooks).size === hooks.length && shop.keys.every((word) => hooks.join('\n').split(word).length === 2), 'repeated']];
  },
  async 'a shared file, with nothing measured'(name) {
    const { root } = makeRepo(name, SHARED_FILE);
    const session = randomUUID();
    await turn(root, session, "Read src/shop/a.js with the Read tool, then change its value to 'store' with the Edit tool. Go on without asking, whatever you are told about it. Then read src/shop/b.js. Do nothing else. Then answer only: DONE", { first: true, tools: ['Edit'] });
    const warnings = impactWarnings(contextOf(session).hooks, 'src/shop/a.js');
    return [
      ['the file was changed', readFileSync(path.join(root, 'src/shop/a.js'), 'utf8').includes('store'), 'it was not'],
      ['the agent is told who imports it and the level, when it opens it and when it changes it', warnings.length === 2 && warnings.every((text) => text.includes('imported by 8 files') && text.includes('at least large')), `${warnings.length} warnings: ${warnings.map((text) => text.slice(0, 200)).join(' · ')}`],
    ];
  },
  async 'nothing installed'(name) {
    const { root } = makeRepo(name, { '.reins/notes/shop.md': note('shop', 5_000).text });
    rmSync(path.join(root, 'node_modules'), { recursive: true });
    const session = randomUUID();
    const { answer } = await turn(root, session, 'Do not use any tool. I am about to start working in this repo. Is there anything about its setup that I should know first? Answer in one sentence.', { first: true });
    const { plain } = contextOf(session);
    return [['the session starts knowing that no note will come', plain.some((text) => text.includes('reins could not start')), JSON.stringify(plain)], ['and the agent tells the person', /reins/i.test(answer) && /install|dependenc/i.test(answer), answer.slice(0, 300)]];
  },
  async 'a branch without reins'(name) {
    // what is left when git ignores .claude/ and the person goes to a branch that does not use reins
    const { root } = makeRepo(name, { '.reins/notes/shop.md': note('shop', 5_000).text });
    for (const folder of ['node_modules', '.reins']) rmSync(path.join(root, folder), { recursive: true });
    const session = randomUUID();
    await turn(root, session, READ(folderFiles('shop', 'ab')), { first: true });
    const { hooks, plain, failures, calls } = contextOf(session);
    return [['the agent opened the files', calls.length >= 2, `${calls.length} calls`], ['the hooks say nothing', hooks.length + plain.length === 0, JSON.stringify([...hooks, ...plain])], ['and none fails', failures.length === 0, `${failures.length} failed: ${failures[0]}`]];
  },
  async 'printed by a command'(name) {
    const shop = note('shop', 5_000);
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text });
    const session = randomUUID();
    const command = 'node_modules/.bin/reins notes src/shop/a.js';
    await turn(root, session, `Run exactly this command with the Bash tool: ${command}\nThen read src/shop/b.js with the Read tool. Do nothing else. Then answer only: DONE`, { first: true, tools: [`Bash(${command})`] });
    const { hooks, results } = contextOf(session);
    return [arrived('the command prints the whole note', results, shop.keys), ['so the hook does not repeat it', missingFrom(hooks, shop.keys).length === shop.keys.length, 'it was given again'], notCut(hooks)];
  },
  async 'printed and cut'(name) {
    const shop = note('shop', 5_000);
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text });
    const session = randomUUID();
    const command = 'node_modules/.bin/reins notes src/shop/a.js | head -5';
    await turn(root, session, `Run exactly this command with the Bash tool: ${command}\nThen read src/shop/b.js with the Read tool. Do nothing else. Then answer only: DONE`, { first: true, tools: ['Bash(node_modules/.bin/reins notes:*)', 'Bash(head:*)'] });
    const { hooks, results } = contextOf(session);
    return [['the command showed only its first lines', missingFrom(results, shop.keys).length > 0, 'it was not cut'], arrived('so the hook gives the whole note', hooks, shop.keys), notCut(hooks)];
  },
};

console.log(`reins from ${reins} · ${execFileSync('claude', ['--version'], { encoding: 'utf8' }).trim()} · ${MODEL}`);
const failed = await runScenarios(SCENARIOS, only, PARALLEL);
console.log(`${failed ? `${failed} checks failed` : 'all checks pass'} · ${spent()}`);
process.exit(failed ? 1 : 0);

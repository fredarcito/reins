#!/usr/bin/env node
// Claude Code test: do the module notes reach the agent whole? Real `claude -p` sessions (haiku) in small made-up
// repos, with the hooks that `reins sync` installs. What counts is each session's transcript: what the client really
// put in the context. The model is asked too, but its word is the second check.
//
// Usage: node scripts/verify/cc-notes.mjs <empty-work-dir> [reins-checkout] [scenario…]
//   reins-checkout: another copy of this monorepo with its dependencies, e.g. an older version, to see it fail
// Needs the Claude API. Costs a few cents. The sessions stay in ~/.claude/projects, in folders named after the work dir.
import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODEL = 'haiku';
const PARALLEL = 4;
const [workDir, checkout, ...only] = process.argv.slice(2);
if (!workDir) {
  console.error('Usage: node scripts/verify/cc-notes.mjs <empty-work-dir> [reins-checkout] [scenario…]');
  process.exit(2);
}
const reins = path.resolve(checkout || fileURLToPath(new URL('../..', import.meta.url)));

/** A word nobody can guess, to look for in the transcript and to ask the model for. */
const key = (name) => `KEY-${name}-${randomUUID().slice(0, 6)}`;
const filler = (name, count, size) => Array.from({ length: count }, (_, index) => `- \`${name}-${index}.js\`: ${'what this file is for '.repeat(Math.ceil(size / 22))}`).join('\n');

/**
 * A note with a key where a cut hurts: in the last trap (the end of the file), in the oldest decision and at the end of the Map.
 * @param {string} folder
 * @param {number} bytes about how long it is
 */
function note(folder, bytes) {
  const keys = [key(`${folder}-trap`), key(`${folder}-decision`), key(`${folder}-map`)];
  const [trap, decision, map] = keys;
  const lines = Math.max(1, Math.round(bytes / 440));
  const text = `---\npaths: ["src/${folder}/**"]\n---\n# ${folder}\n\n## Purpose\nThe ${folder} module.\n\n## Map\n${filler(folder, lines, 200)}\n- ${map}\n\n## Decisions\n- 2026-11-20: ${'a decision and why '.repeat(lines * 10)}\n- 2026-01-02: ${decision}\n\n## Traps\n- Never round twice.\n- ${trap}\n`;
  return { text, keys, trap, deep: [decision, map] };
}

const git = (root, ...args) => execFileSync('git', ['-c', 'user.email=dev@example.com', '-c', 'user.name=dev', ...args], { cwd: root, stdio: 'ignore' });

/** A repo with the hooks of `reins sync` and nothing else that could tell the agent what to do. */
function makeRepo(name, files) {
  const root = path.join(workDir, name);
  const write = (file, text) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  write('package.json', '{ "name": "made-up", "private": true, "type": "module" }\n');
  write('.gitignore', 'node_modules/\n.reins/progress/\n.claude/worktrees/\n');
  write('node_modules/.bin/reins', `#!/bin/sh\nexec node "${reins}/packages/cli/src/bin.js" "$@"\n`);
  chmodSync(path.join(root, 'node_modules/.bin/reins'), 0o755);
  for (const folder of ['shop', 'users']) for (const letter of 'abcdefgh') write(`src/${folder}/${letter}.js`, `export const ${letter} = '${folder}';\n`);
  for (const [file, text] of Object.entries(files)) write(file, text);
  git(root, 'init', '-q', '-b', 'main');
  execFileSync(path.join(root, 'node_modules/.bin/reins'), ['sync'], { cwd: root, stdio: 'ignore' });
  const settings = readFileSync(path.join(root, '.claude/settings.json'), 'utf8');
  if (!settings.includes('notes --hook') || !settings.includes('resume --hook')) throw new Error('sync did not install the hooks');
  // the rules would send the agent to run triage first: this test is only about the hooks
  write('AGENTS.md', '# made-up\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'start');
  return { root, write };
}

let spent = 0;
/** One turn of a session. Claude Code's own variables would make it a child of the session that runs this script. */
function turn(root, session, prompt, { first = false, tools = [], flags = [], variables = {} } = {}) {
  const env = { ...process.env, ...variables };
  for (const name of ['CLAUDE_CODE_SESSION_ID', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT']) delete env[name];
  const args = ['-p', prompt, first ? '--session-id' : '--resume', session, '--model', MODEL, '--setting-sources', 'project,local', '--output-format', 'json', ...flags];
  if (tools.length) args.push('--allowedTools', ...tools);
  return new Promise((resolve, reject) => {
    const child = execFile('claude', args, { cwd: root, env, maxBuffer: 1e8, timeout: 240_000 }, (error, stdout) => {
      if (error && !stdout) return reject(error);
      const result = JSON.parse(stdout);
      spent += result.total_cost_usd ?? 0;
      return resolve(result.result ?? '');
    });
    child.stdin.end();
  });
}

/**
 * What the client put in an agent's context, in order: the hooks' texts and the tools' results; and the calls it made.
 * `afterCompaction`: only the hooks' texts since its last compaction, none when there was none.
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
  return { hooks: hookTexts(entries), afterCompaction: compaction < 0 ? [] : hookTexts(entries.slice(compaction)), results, calls };
}

const missingFrom = (texts, keys) => keys.filter((word) => !texts.some((text) => text.includes(word)));
const cutTexts = (hooks) => hooks.filter((text) => /persisted-output|Output too large|saved to:/i.test(text)).length;
const folderFiles = (folder, letters) => [...letters].map((letter) => `src/${folder}/${letter}.js`).join(', ');
const READ = (files) => `Read these files with the Read tool, one at a time, in this order: ${files}. Do nothing else. Then answer only: DONE`;
const ASK = 'Do not use any tool. Look at everything in your context and list every word that starts with KEY- exactly as written, separated by spaces. If there is none, answer NONE.';

/** The checks of a scenario: [what, whether it holds, what was seen]. */
const arrived = (what, texts, keys) => [what, missingFrom(texts, keys).length === 0, missingFrom(texts, keys).map((word) => `no ${word}`).join(', ')];
const notCut = (hooks) => ['no text of the hooks was cut by the client', cutTexts(hooks) === 0, `${cutTexts(hooks)} of ${hooks.length} cut; the longest has ${Math.max(0, ...hooks.map((text) => text.length))} characters`];

/** @type {Record<string, (name: string) => Promise<Array<[string, boolean, string]>>>} */
const SCENARIOS = {
  async 'long note'(name) {
    const shop = note('shop', 30_000);
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text });
    const session = randomUUID();
    await turn(root, session, READ(folderFiles('shop', 'abcdefgh')), { first: true });
    const { hooks } = contextOf(session);
    const answer = await turn(root, session, ASK); // another process: what the first one received is still there
    return [arrived(`a note of ${Buffer.byteLength(shop.text)} bytes arrives whole`, hooks, shop.keys), notCut(hooks), arrived('the model knows it, also after --resume', [answer], shop.keys)];
  },
  async 'several notes'(name) {
    const [shop, first, second] = [note('shop', 3_500), note('shop', 3_500), note('shop', 3_500)];
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text, '.reins/notes/shop/one.md': first.text, '.reins/notes/shop/two.md': second.text });
    const session = randomUUID();
    await turn(root, session, READ(folderFiles('shop', 'abc')), { first: true });
    const { hooks } = contextOf(session);
    const answer = await turn(root, session, ASK);
    const keys = [...shop.keys, ...first.keys, ...second.keys];
    return [arrived('three notes of one file arrive whole', hooks, keys), notCut(hooks), arrived('the model knows them', [answer], keys)];
  },
  async 'session start'(name) {
    const [shop, users] = [note('shop', 6_000), note('users', 6_000)];
    const { root, write } = makeRepo(name, { '.reins/notes/shop.md': shop.text, '.reins/notes/users.md': users.text });
    const session = randomUUID();
    const next = key('next-step');
    git(root, 'switch', '-qc', 'feat/coupons');
    for (const file of ['src/shop/a.js', 'src/users/a.js']) write(file, 'export const changed = 1;\n');
    const items = Array.from({ length: 90 }, (_, index) => `- [x] item ${index}: ${'what was done and how it was checked '.repeat(4)}`).join('\n');
    write('.reins/progress/feat-coupons/coupons/notebook.md', `# feat/coupons · task: coupons · session: ${session} · status: open · updated: 2026-12-22\n**Goal:** coupons in the shop.\n**Subtasks:**\n${items}\n- [~] the discount\n**Next step:** ${next}\n`);
    const atStart = await turn(root, session, ASK, { first: true });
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
    const answer = await turn(root, session, ASK);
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
    const answer = await turn(root, session, ASK);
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
    await turn(root, session, `Read these files with the Read tool, all in the same message, as parallel calls: ${folderFiles('shop', 'abcdefgh')}. Do nothing else. Then answer only: DONE`, { first: true });
    const { hooks } = contextOf(session);
    return [arrived('the pieces of a note are shared among calls made at once', hooks, shop.keys), notCut(hooks), ['no piece arrives twice', new Set(hooks).size === hooks.length && shop.keys.every((word) => hooks.join('\n').split(word).length === 2), 'repeated']];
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
const queue = Object.entries(SCENARIOS).filter(([name]) => !only.length || only.includes(name));
let failed = 0;
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  while (queue.length) {
    const [name, run] = queue.shift();
    const lines = [name];
    try {
      for (const [what, holds, seen] of await run(name.replaceAll(' ', '-'))) {
        if (!holds) failed += 1;
        lines.push(`  ${holds ? 'PASS' : 'FAIL'}  ${what}${holds || !seen ? '' : `: ${seen}`}`);
      }
    } catch (error) {
      failed += 1;
      lines.push(`  FAIL  it could not run: ${error.message.split('\n')[0]}`);
    }
    console.log(lines.join('\n'));
  }
}));
console.log(`${failed ? `${failed} checks failed` : 'all checks pass'} · $${spent.toFixed(2)}`);
process.exit(failed ? 1 : 0);

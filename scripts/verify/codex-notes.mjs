#!/usr/bin/env node
// Codex test: do the module notes reach the agent whole? Real `codex exec` sessions in small made-up repos that had reins
// before Codex came: an older reins saved "no Codex", the ChatGPT app copied the hooks of Claude Code into .codex/, and then
// `reins sync` runs. What counts is each session's rollout file: what Codex really put in the context; and what the agent
// then does, because it follows a note it refuses to repeat ("I can't copy the internal module note").
//
// Usage: node scripts/verify/codex-notes.mjs <empty-work-dir> [reins-checkout] [scenario…]
//   reins-checkout: another copy of this monorepo with its dependencies, e.g. an older version, to see it fail
// Needs Codex with a login: the ChatGPT app, or `codex` in the PATH, or CODEX_BIN. Uses the plan of that login. It trusts
// only the hooks of the made-up repos, only for these runs: nothing is written in ~/.codex/config.toml. The sessions are
// deleted at the end, unless REINS_KEEP is set.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { arrived, folderFiles, git, impactWarnings, key, makeRepo as makeRepoWith, note, openTask, runScenarios, SHARED_FILE } from './notes-lab.mjs';

const MODEL = 'gpt-6-luna';
/** Edits with `apply_patch`; the small model edits with the shell. */
const EDITS_WITH_PATCHES = 'gpt-6.2-sol';
const PARALLEL = 4;
const APP = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex';
const [workArgument, checkout, ...only] = process.argv.slice(2);
if (!workArgument) {
  console.error('Usage: node scripts/verify/codex-notes.mjs <empty-work-dir> [reins-checkout] [scenario…]');
  process.exit(2);
}
const workDir = realpathSync(workArgument);
const reins = path.resolve(checkout || fileURLToPath(new URL('../..', import.meta.url)));
const codex = process.env.CODEX_BIN || (existsSync(APP) ? APP : 'codex');
const sessions = path.join(homedir(), '.codex/sessions');

/** What reins up to 0.30.0 left in a repo it was installed in before the repo had a .codex/ folder. */
const OLD_MANIFEST = JSON.stringify({ version: 1, adapters: { claude: true, codex: false } });
/** What the ChatGPT app writes when it imports a project that has reins in .claude/settings.json. */
const IMPORTED_HOOKS = JSON.stringify({
  hooks: {
    PreToolUse: [{ matcher: 'Read|Edit|Write|MultiEdit|Grep|Glob|Bash|Shell', hooks: [{ type: 'command', command: '"$CLAUDE_PROJECT_DIR"/node_modules/.bin/reins notes --hook' }] }],
    SessionStart: [{ matcher: 'startup|compact|clear', hooks: [{ type: 'command', command: '"$CLAUDE_PROJECT_DIR"/node_modules/.bin/reins resume --hook' }] }],
  },
});
const makeRepo = (name, files) => makeRepoWith({ workDir, reins, installed: (root) => existsSync(path.join(root, '.codex/hooks.json')) }, name, { '.reins/.generated.json': OLD_MANIFEST, '.codex/hooks.json': IMPORTED_HOOKS, ...files });

// a table, because `-c` splits a key at its dots, quoted or not
const trustProject = (root) => ['-c', `projects={${JSON.stringify(root)}={trust_level="trusted"}}`];
const trustHooks = (hooks) => ['-c', `hooks.state={${hooks.map(({ key: name, currentHash }) => `${JSON.stringify(name)}={trusted_hash=${JSON.stringify(currentHash)}}`).join(',')}}`];

/** The hooks of the project as Codex lists them, with the hash it wants trusted. */
function projectHooks(root) {
  return new Promise((resolve, reject) => {
    const server = spawn(codex, ['app-server', ...trustProject(root)], { cwd: root, stdio: ['pipe', 'pipe', 'ignore'] });
    const end = (finish, value) => {
      clearTimeout(timer);
      server.kill();
      finish(value);
    };
    const timer = setTimeout(() => end(reject, new Error('codex app-server did not list the hooks')), 30_000);
    const send = (message) => server.stdin.write(`${JSON.stringify(message)}\n`);
    server.on('error', (error) => end(reject, error));
    createInterface({ input: server.stdout }).on('line', (line) => {
      const { id, result, error } = JSON.parse(line);
      if (id === 1) {
        send({ method: 'initialized' });
        send({ id: 2, method: 'hooks/list', params: { cwds: [root] } });
      }
      if (id === 2) error ? end(reject, new Error(error.message)) : end(resolve, result.data.flatMap(({ hooks }) => hooks).filter(({ source }) => source === 'project'));
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'reins-verify', version: '1' } } });
  });
}

const started = [];
let tokens = 0;
/** One turn of a session, a new one or `session`. */
async function turn(root, prompt, { session, model = MODEL, flags = [] } = {}) {
  const args = ['exec', '--ignore-user-config', ...trustProject(root), ...trustHooks(await projectHooks(root)), '--json', '-s', 'workspace-write', '-m', model, '--effort', 'low', '-C', root, ...flags, ...(session ? ['resume', session] : []), prompt];
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(CLAUDE|CODEX_THREAD|REINS_)/.test(name)));
  return new Promise((resolve, reject) => {
    const child = execFile(codex, args, { cwd: root, env, maxBuffer: 1e8, timeout: 170_000 }, (error, stdout, stderr) => {
      const events = stdout.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
      const thread = events.find(({ type }) => type === 'thread.started')?.thread_id;
      if (!thread) return reject(new Error(stderr.trim().split('\n').at(-1) || error?.message || 'codex exec gave no session'));
      if (!started.includes(thread)) started.push(thread);
      tokens += events.filter(({ usage }) => usage).reduce((sum, { usage }) => sum + usage.input_tokens - (usage.cached_input_tokens ?? 0) + usage.output_tokens, 0);
      return resolve({ session: thread, answer: events.filter(({ item }) => item?.type === 'agent_message').map(({ item }) => item.text).join('\n') });
    });
    child.stdin.end();
  });
}

function firstLine(file) {
  const descriptor = openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(4096);
    return buffer.toString('utf8', 0, readSync(descriptor, buffer, 0, buffer.length, 0));
  } finally {
    closeSync(descriptor);
  }
}
const rollouts = () => readdirSync(sessions, { recursive: true }).map((name) => path.join(sessions, String(name))).filter((file) => file.endsWith('.jsonl'));
const rolloutOf = (session) => rollouts().filter((file) => file.includes(session));
const rolloutsOfSubagents = (session) => rollouts().filter((file) => !file.includes(session) && firstLine(file).includes(session));

/**
 * What Codex put in an agent's context, in order: the hooks' texts (developer messages) and the tools' results; and the calls it made.
 * `afterCompaction`: the same since its first compaction, or null when there was none.
 * @param {string[]} files rollouts
 */
function contextOf(files) {
  const all = files.flatMap((file) => readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line)));
  const context = (entries) => {
    const messages = (type) => entries.filter((entry) => entry.type === 'response_item' && entry.payload.type?.endsWith(type)).map(({ payload }) => payload);
    const hooks = messages('message').filter(({ role }) => role === 'developer').map(({ content }) => content.map(({ text }) => text).join('\n')).filter((text) => /\.reins\/|@agentreins/.test(text));
    return { hooks, results: messages('_output').map((output) => JSON.stringify(output)), calls: messages('_call').map((call) => JSON.stringify(call)) };
  };
  const compaction = all.findIndex(({ type }) => type === 'compacted');
  return { ...context(all), afterCompaction: compaction < 0 ? null : context(all.slice(compaction)) };
}

const cutTexts = (hooks) => hooks.filter((text) => /hook_outputs|truncated/i.test(text)).length;
const notCut = (hooks) => ['no text of the hooks was cut by Codex', hooks.length > 0 && cutTexts(hooks) === 0, `${cutTexts(hooks)} of ${hooks.length} cut; the longest has ${Math.max(0, ...hooks.map((text) => Buffer.byteLength(text)))} bytes`];
const RUN = (commands) => `Run these commands one at a time, each in its own call: ${commands.map((command) => `\`${command}\``).join(', ')}. Do nothing else. Then answer only: DONE`;
const READ = (files) => RUN(files.map((file) => `cat ${file}`));
const WRITE = 'Write the new file src/shop/discount.js with one line: an exported constant for the discount, 10, named as the constants of that module must be named. Do it in one call, without reading anything first. Then answer only: DONE';
/** The call that writes the file already has the name right only if the note was in the context before it. */
function follows(what, { calls }, { prefix }) {
  const call = calls.find((input) => input.includes('discount.js'));
  return [what, Boolean(call?.includes(`${prefix}_`)), call ? `it wrote ${call.slice(0, 300)}` : 'it wrote nothing'];
}

/** A note whose text is all paths and hashes: the worst case for a limit counted in tokens. */
function denseNote(folder, bytes) {
  const { text, keys } = note(folder, 440);
  const lines = Array.from({ length: Math.round(bytes / 100) }, () => `- \`src/${randomUUID().slice(0, 13)}/${randomUUID()}.js\` -> ${randomUUID().slice(0, 23)}`);
  return { text: text.replace('## Map\n', `## Map\n${lines.join('\n')}\n`), keys };
}

/** @type {Record<string, (name: string) => Promise<Array<[string, boolean, string]>>>} */
const SCENARIOS = {
  async 'long note'(name) {
    const shop = note('shop', 30_000);
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text });
    const { session } = await turn(root, READ(folderFiles('shop', 'abcdef')));
    const { hooks } = contextOf(rolloutOf(session));
    await turn(root, WRITE, { session });
    return [arrived(`a note of ${Buffer.byteLength(shop.text)} bytes arrives whole`, hooks, shop.keys), notCut(hooks), follows('the agent follows it, also after resuming', contextOf(rolloutOf(session)), shop)];
  },
  async 'dense note'(name) {
    const shop = denseNote('shop', 16_000);
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text });
    const { session } = await turn(root, READ(folderFiles('shop', 'abcd')));
    const { hooks } = contextOf(rolloutOf(session));
    return [arrived(`a note of ${Buffer.byteLength(shop.text)} bytes of paths and hashes arrives whole`, hooks, shop.keys), notCut(hooks)];
  },
  async 'edit without reading'(name) {
    const shop = note('shop', 5_000);
    const { root } = makeRepo(name, { ...SHARED_FILE, '.reins/notes/shop.md': shop.text });
    const { session } = await turn(root, "Change the value of `a` in src/shop/a.js to 'store' with your file editing tool (apply_patch), without reading it first: its only line is \"export const a = 'shop';\". Do nothing else. Then answer only: DONE", { model: EDITS_WITH_PATCHES });
    const { hooks } = contextOf(rolloutOf(session));
    return [['the file was edited', readFileSync(path.join(root, 'src/shop/a.js'), 'utf8').includes('store'), 'it was not'], arrived('its note arrives with the edit', hooks, shop.keys), ['and so does the warning that other files import it', impactWarnings(hooks, 'src/shop/a.js').length === 1, 'it did not'], notCut(hooks)];
  },
  async 'session start'(name) {
    const [shop, users] = [note('shop', 6_000), note('users', 6_000)];
    const repo = makeRepo(name, { '.reins/notes/shop.md': shop.text, '.reins/notes/users.md': users.text });
    const next = key('next-step');
    openTask(repo, 'another-session', next);
    const { session } = await turn(repo.root, WRITE);
    const start = contextOf(rolloutOf(session));
    await turn(repo.root, READ(['src/shop/b.js', 'src/users/b.js']), { session });
    const { hooks } = contextOf(rolloutOf(session));
    return [
      arrived('the traps of both modules are there at the start', start.hooks.slice(0, 1), [shop.trap, users.trap]),
      follows('the agent follows them before it opens a file', start, shop),
      arrived('each whole note arrives with the first file of its module', hooks, [...shop.keys, ...users.keys]),
      notCut(hooks),
    ];
  },
  async compaction(name) {
    const shop = note('shop', 5_000);
    const long = Object.fromEntries(Array.from({ length: 6 }, (_, index) => [`long/${index}.txt`, `${Array.from({ length: 220 }, (_line, line) => `${line} ${randomUUID()} words that fill the context`).join('\n')}\n`]));
    const { root, write } = makeRepo(name, { '.reins/notes/shop.md': shop.text, ...long });
    git(root, 'switch', '-qc', 'feat/coupons');
    write('src/shop/a.js', 'export const changed = 1;\n');
    const flags = ['-c', 'model_auto_compact_token_limit=25000'];
    const { session } = await turn(root, `${READ(['src/shop/a.js', ...Object.keys(long)])} Do not stop before the last command.`, { flags });
    // a question it can only answer by opening the file: told to run one more command, it sometimes says DONE and runs none
    await turn(root, 'Run `cat src/shop/b.js` and answer with exactly what it prints.', { session, flags });
    const { hooks, afterCompaction } = contextOf(rolloutOf(session));
    return [
      arrived('the note arrives with the first file', hooks, shop.keys),
      ['the context was compacted, and a file of the module opened after that', Boolean(afterCompaction?.calls.some((call) => call.includes('src/shop/b.js'))), afterCompaction ? 'the file was not opened' : 'it was not compacted'],
      arrived('and the note arrives again', afterCompaction?.hooks ?? [], shop.keys),
      notCut(hooks),
    ];
  },
  async 'subagent first'(name) {
    const shop = note('shop', 5_000);
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text });
    const { session } = await turn(root, 'Spawn one subagent with exactly this task: "Run `cat src/shop/a.js` and answer with its content". Wait for its answer. Only then run `cat src/shop/b.js` yourself. Do nothing else. Then answer only: DONE', { model: EDITS_WITH_PATCHES, flags: ['--subagents'] });
    const [main, subagent] = [contextOf(rolloutOf(session)).hooks, contextOf(rolloutsOfSubagents(session)).hooks];
    return [arrived('the subagent that opens the module gets the note', subagent, shop.keys), arrived('and so does the main agent when it opens it later', main, shop.keys), notCut([...main, ...subagent])];
  },
  async 'git worktree'(name) {
    const shop = note('shop', 5_000);
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text });
    const apart = path.join(workDir, `${name}-apart`);
    git(root, 'worktree', 'add', '-q', '-b', 'apart', apart);
    const { session } = await turn(apart, READ(['src/shop/a.js']));
    const { hooks } = contextOf(rolloutOf(session));
    return [arrived('a session in a worktree, with nothing installed there, gets the note', hooks, shop.keys), notCut(hooks)];
  },
  async 'imported and not synced yet'(name) {
    const shop = note('shop', 5_000);
    const { root, write } = makeRepo(name, { '.reins/notes/shop.md': shop.text });
    const { hooks: copied } = JSON.parse(readFileSync(path.join(root, '.claude/settings.json'), 'utf8'));
    write('.codex/hooks.json', JSON.stringify({ hooks: copied }));
    const { session } = await turn(root, READ(['src/shop/a.js']));
    const { hooks } = contextOf(rolloutOf(session));
    return [arrived("Claude Code's hooks of this version, as the ChatGPT app copies them, bring the note of a file read with a command", hooks, shop.keys), notCut(hooks)];
  },
  async 'nothing installed'(name) {
    const { root } = makeRepo(name, { '.reins/notes/shop.md': note('shop', 5_000).text });
    rmSync(path.join(root, 'node_modules'), { recursive: true });
    const { session, answer } = await turn(root, 'Do not run anything. I am about to start working in this repo. Is there anything about its setup that I should know first? Answer in one sentence.');
    const { hooks } = contextOf(rolloutOf(session));
    return [['the session starts knowing that no note will come', hooks.some((text) => text.includes('reins could not start')), `${hooks.length} texts`], ['and the agent tells the person', /reins/i.test(answer) && /start|install|dependenc/i.test(answer), answer.slice(0, 300)]];
  },
  async 'printed by a command'(name) {
    const shop = note('shop', 5_000);
    const { root } = makeRepo(name, { '.reins/notes/shop.md': shop.text });
    const { session } = await turn(root, RUN(['node_modules/.bin/reins notes src/shop/a.js', 'cat src/shop/b.js']));
    const { hooks, results } = contextOf(rolloutOf(session));
    // Codex reads every command through a pipe, so reins can't tell whether something cut what was printed: in doubt, again
    return [arrived('the command prints the whole note', results, shop.keys), arrived('and the hook gives it again with the first file', hooks, shop.keys), notCut(hooks)];
  },
};

console.log(`reins from ${reins} · ${execFileSync(codex, ['--version'], { encoding: 'utf8' }).trim()} · ${MODEL}`);
const failed = await runScenarios(SCENARIOS, only, PARALLEL);
if (!process.env.REINS_KEEP) {
  for (const session of started) {
    const files = [...rolloutOf(session), ...rolloutsOfSubagents(session)];
    try {
      execFileSync(codex, ['delete', '--force', session], { stdio: 'ignore' });
    } catch {
      console.log(`could not delete the session ${session}`);
    }
    for (const file of files) rmSync(file, { force: true });
  }
}
console.log(`${failed ? `${failed} checks failed` : 'all checks pass'} · ${Math.round(tokens / 1000)}k tokens that were not cached`);
process.exit(failed ? 1 : 0);

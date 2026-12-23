// The promise of the notes: they reach the agent whole. No answer is ever longer than what a client lets through, and a
// note counts as received only when all of it surely arrived. notes-promise.test.js attacks the same with random agents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { hookResponse } from '../src/commands/notes.js';
import { hookResponse as resumeHook } from '../src/commands/resume.js';
import { HOOK_LIMIT, COMMAND_LIMIT, hookAnswer, listed } from '../src/notes-delivery.js';
import { SEEN_FILE, seenBy } from '../src/notes-seen.js';
import { cli, git, tempDir } from './helpers.js';

const CLAUDE_CODE_LIMIT = 10_000;
const NOTE = '.reins/notes/shop.md';

const noteText = (globs, body) => `---\npaths: ${JSON.stringify(globs)}\n---\n${body}\n`;
/** Lines that can be told apart, so a test knows which ones arrived: `[[trap-3]]`. */
const lines = (name, count, size = 100) => Array.from({ length: count }, (_, index) => `- [[${name}-${index}]] ${'word '.repeat(Math.ceil(size / 5))}`).join('\n');
const marksIn = (text) => text.match(/\[\[[\w-]+\]\]/g) ?? [];

/** A note like the real one that was cut: 37,000 bytes, most of them in its Map. */
const HUGE = `# shop\n\n## Purpose\nThe shop.\n\n## Map\n${lines('map', 66, 400)}\n\n## How it works\n${lines('how', 6)}\n\n## Decisions\n${lines('decision', 40, 200)}\n\n## Traps\n${lines('trap', 12, 140)}`;

function repo(notes = { 'shop.md': noteText(['src/shop/**'], HUGE) }) {
  return tempDir({
    'src/shop/cart.js': 'export const cart = 1;\n',
    'src/shop/price.js': 'export const price = 1;\n',
    'src/users/user.js': 'export const user = 1;\n',
    'big.log': 'x'.repeat(40_000),
    ...Object.fromEntries(Object.entries(notes).map(([name, text]) => [`.reins/notes/${name}`, text])),
  });
}

/** One tool call: what the hook adds to the agent's context, '' when nothing. Every answer is measured. */
function call(root, tool_input, { tool = 'Read', session = 's1', agent, event = 'PreToolUse', cwd = root } = {}) {
  const response = hookResponse(root, { session_id: session, ...(agent ? { agent_id: agent } : {}), hook_event_name: event, tool_name: tool, cwd, tool_input });
  const text = response ? JSON.parse(response).hookSpecificOutput.additionalContext : '';
  assert.ok(Buffer.byteLength(text) <= HOOK_LIMIT && text.length < CLAUDE_CODE_LIMIT, `an answer of ${Buffer.byteLength(text)} bytes would be cut`);
  return text;
}
const read = (root, file, options) => call(root, { file_path: path.join(root, file) }, options);
const bash = (root, command, options) => call(root, { command }, { ...options, tool: 'Bash' });
const record = (root) => JSON.parse(readFileSync(path.join(root, SEEN_FILE), 'utf8'));

test('a note of 37,000 bytes arrives whole: in pieces, traps first, one per call, and only then counts as received', () => {
  const root = repo();
  assert.ok(Buffer.byteLength(HUGE) > 37_000);
  const answers = [];
  for (let text = read(root, 'src/shop/cart.js'); text; text = read(root, 'src/shop/cart.js')) {
    answers.push(text);
    assert.ok(answers.length < 12, 'it ends');
  }
  const total = answers.length;
  assert.match(answers[0], new RegExp(`^Module notes for src/shop/cart\\.js \\(from \\.reins/notes; [^\\n]+\\):\\n\\nNote \\.reins/notes/shop\\.md, piece 1 of ${total} \\(applies to src/shop/\\*\\*\\) for src/shop/cart\\.js:\\n# shop\\n\\n## Purpose\\nThe shop\\.\\n\\n## Traps\\n- \\[\\[trap-0\\]\\]`));
  assert.match(answers[0], /\n\nStill to come, with your next calls on these files: the rest of \.reins\/notes\/shop\.md\.$/);
  assert.doesNotMatch(answers[total - 1], /Still to come/);
  assert.equal(marksIn(answers[0]).filter((mark) => mark.startsWith('[[trap')).length, 12, 'every trap is in the first piece');
  const arrived = answers.flatMap(marksIn);
  assert.deepEqual([...arrived].sort(), [...marksIn(HUGE)].sort(), 'every line, once');
  assert.deepEqual(record(root), { s1: [NOTE] }, 'the pieces are not kept once the note is complete');
});

test('a note half delivered does not count as received, for the hooks or for doctor', () => {
  const root = repo();
  read(root, 'src/shop/cart.js');
  assert.ok(!seenBy(root, 's1').includes(NOTE));
  assert.match(record(root).s1[0], /^\.reins\/notes\/shop\.md#[0-9a-f]{8}:1$/);
  assert.match(read(root, 'src/shop/price.js'), /piece 2 of/, 'another file of the module brings the next piece');
});

test('a note that changes half way starts again', () => {
  const root = repo();
  read(root, 'src/shop/cart.js');
  writeFileSync(path.join(root, NOTE), noteText(['src/shop/**'], HUGE.replaceAll('[[trap', '[[newtrap')));
  const first = read(root, 'src/shop/cart.js');
  assert.match(first, /piece 1 of/);
  assert.match(first, /\[\[newtrap-0\]\]/);
});

test('several notes for one file: the ones that fit arrive together, the others with the next call, and they are named', () => {
  const body = (name) => `## Purpose\n${name}.\n\n## Traps\n${lines(name, 42, 100)}`;
  const root = repo({ 'shop.md': noteText(['src/**'], body('all')), 'shop/cart.md': noteText(['src/shop/**'], body('cart')), 'shop/small.md': noteText(['src/shop/cart.js'], '- [[small-0]] tiny') });
  const first = read(root, 'src/shop/cart.js');
  assert.deepEqual(first.match(/^Note \S+/gm), ['Note .reins/notes/shop.md', 'Note .reins/notes/shop/small.md']);
  assert.match(first, /Still to come, with your next calls on these files: \.reins\/notes\/shop\/cart\.md\.$/);
  assert.deepEqual(record(root).s1, ['.reins/notes/shop.md', '.reins/notes/shop/small.md']);
  assert.match(read(root, 'src/shop/cart.js'), /^Module notes for src\/shop\/cart\.js [^\n]+\n\nNote \.reins\/notes\/shop\/cart\.md \(applies/);
  assert.equal(read(root, 'src/shop/cart.js'), '');
});

test('a subagent has its own record, whoever opens the module first', () => {
  const root = repo({ 'shop.md': noteText(['src/shop/**'], '- [[one]] small') });
  const whole = /\[\[one\]\] small/;
  assert.match(read(root, 'src/shop/cart.js', { agent: 'explorer' }), whole);
  assert.match(read(root, 'src/shop/cart.js'), whole, 'the main agent never saw what its subagent got');
  assert.match(read(root, 'src/shop/cart.js', { agent: 'other' }), whole);
  assert.match(read(root, 'src/shop/cart.js', { session: 's2' }), whole);
  for (const who of [{}, { agent: 'explorer' }, { agent: 'other' }, { session: 's2' }]) assert.equal(read(root, 'src/shop/cart.js', who), '', 'once each');
  assert.deepEqual(Object.keys(record(root)), ['s1/explorer', 's1', 's1/other', 's2']);
});

test('the reminder to triage always has room, next to the longest note; a hint that has none waits for the next call', () => {
  const root = repo({ 'shop.md': noteText(['src/shop/**'], `## Traps\n${lines('trap', 58)}`), 'shop/cart.md': noteText(['src/shop/cart.js'], `- ${'x'.repeat(1080)}`) });
  const edit = () => call(root, { file_path: path.join(root, 'src/shop/cart.js') }, { tool: 'Edit' });
  const first = edit();
  assert.ok(Buffer.byteLength(first) > 8200, `the notes fill the answer (${Buffer.byteLength(first)})`);
  assert.match(first, /^No level is measured for this task yet[^\n]+\n\nModule notes for src\/shop\/cart\.js/);
  assert.equal(edit(), '', 'both were recorded');

  const entries = [{ note: { file: NOTE, paths: ['src/shop/**'], body: lines('trap', 60) }, targets: ['src/shop/cart.js'] }];
  const long = { key: 'impact:src/shop/cart.js', text: `Impact of changing it: ${'domain, '.repeat(250)}` };
  const answer = hookAnswer(entries, [long], new Set());
  assert.match(answer.text, /^Module notes for/);
  assert.deepEqual(answer.taken.includes(long.key), false, 'not given, so not recorded');
  assert.equal(hookAnswer(entries, [long], new Set(answer.taken)).text, long.text);
});

test('reading the note itself counts only when all of it was shown', () => {
  const small = noteText(['src/shop/**'], `## Traps\n${lines('trap', 30, 60)}`);
  const file = (root) => path.join(root, NOTE);
  /** @type {Record<string, [(root: string) => void, boolean]>} */
  const cases = {
    'Read whole': [(root) => read(root, NOTE), true],
    'Read with a range that covers it': [(root) => call(root, { file_path: file(root), offset: 1, limit: 2000 }), true],
    'Read from line 10': [(root) => call(root, { file_path: file(root), offset: 10 }), false],
    'Read 10 lines': [(root) => call(root, { file_path: file(root), limit: 10 }), false],
    'Write it': [(root) => call(root, { file_path: file(root) }, { tool: 'Write' }), true],
    'Edit it': [(root) => call(root, { file_path: file(root) }, { tool: 'Edit' }), false],
    'Grep in it': [(root) => call(root, { pattern: 'x', path: file(root) }, { tool: 'Grep' }), false],
    'cat, which a wrapper may shorten': [(root) => bash(root, `cat ${NOTE}`), false],
    'cat with a long file, which hides it': [(root) => bash(root, `cat ${NOTE} big.log`), false],
    head: [(root) => bash(root, `head -5 ${NOTE}`), false],
    grep: [(root) => bash(root, `grep -n trap ${NOTE}`), false],
  };
  for (const [name, [act, counts]] of Object.entries(cases)) {
    const root = repo({ 'shop.md': small });
    act(root);
    assert.equal(read(root, 'src/shop/cart.js') === '', counts, name);
  }
  /** @type {Record<string, string>} what Read may not show whole */
  const cut = {
    'over 25,000 tokens': lines('line', 700),
    'over 2,000 lines': '- short\n'.repeat(2100),
    'a line over 2,000 characters': `- ${'word '.repeat(500)}`,
  };
  for (const [name, body] of Object.entries(cut)) {
    const root = repo({ 'shop.md': noteText(['src/shop/**'], body) });
    read(root, NOTE);
    assert.notEqual(read(root, 'src/shop/cart.js'), '', name);
  }
});

const SMALL = noteText(['src/shop/**'], '## Purpose\nThe shop cart.\n\n## Traps\n- [[one]] cents.');
/** A reins command in an agent's shell: the hook sees it first, then it runs. */
async function reins(root, command, args, { session = 's1', agent, piped = false, background = false } = {}) {
  const added = call(root, { command, ...(background ? { run_in_background: true } : {}) }, { tool: 'Bash', session, agent });
  const { stdout } = await cli(root, args, { env: { CLAUDE_CODE_SESSION_ID: session }, piped });
  return { added, stdout };
}

test('a note printed by a command counts for the agent that ran it, when nothing could cut it', async () => {
  const notes = ['notes', 'src/shop/cart.js'];
  const text = 'npx @agentreins/cli notes src/shop/cart.js';
  /** @type {Record<string, [string, object, boolean]>} the command line, how it runs, and whether the note counts */
  const cases = {
    alone: [text, {}, true],
    'errors joined': [`${text} 2>&1`, {}, true],
    'errors dropped': [`${text} 2>/dev/null`, {}, true],
    'after cd': [`cd . && ${text}`, {}, true],
    'in two lines': [`${text.replace(' src', ' \\\n  src')}\n`, {}, true],
    'the installed copy': ['node_modules/.bin/reins notes src/shop/cart.js', {}, true],
    'a version of it, with flags and variables': ['CI=1 npx --yes @agentreins/cli@0.31.0 notes src/shop/cart.js', {}, true],
    'cut by head': [`${text} | head -5`, { piped: true }, false],
    'a wrapper that shortens it': [text, { piped: true }, false],
    'next to a long output': [`${text}; cat big.log`, {}, false],
    'to a file': [`${text} > notes.txt`, {}, false],
    'in the background': [`${text} & cat big.log`, {}, false],
    'inside another program': [`timeout 60 ${text}`, {}, false],
    'as a background task, whose output the agent may never read': [text, { background: true }, false],
  };
  for (const [name, [command, how, counts]] of Object.entries(cases)) {
    const root = repo({ 'shop.md': SMALL });
    const { added, stdout } = await reins(root, command, notes, how);
    const given = name === 'inside another program'; // not seen as a reins command: its paths bring the note
    assert.equal(added.includes('[[one]]'), given, `${name}: the command prints it, the hook does not repeat it`);
    assert.match(stdout, /\[\[one\]\]/, name);
    assert.equal(read(root, 'src/shop/cart.js') === '', counts || given, name);
    assert.ok(seenBy(root, 's1').includes(NOTE), `${name}: doctor does not ask for a note this session had printed`);
  }
});

test('a note printed for a subagent is not taken as received by the main agent, and the other way round', async () => {
  for (const [agent, other] of [['explorer', undefined], [undefined, 'explorer']]) {
    const root = repo({ 'shop.md': SMALL });
    await reins(root, 'npx @agentreins/cli triage "shop cart"', ['triage', 'shop cart'], { agent });
    assert.equal(read(root, 'src/shop/cart.js', { agent }), '', 'who ran it has it');
    assert.match(read(root, 'src/shop/cart.js', { agent: other }), /\[\[one\]\]/, 'who did not, gets it');
  }
});

test('two agents running commands at once: each note counts for its own agent', async () => {
  const root = repo({ 'shop.md': SMALL, 'users.md': noteText(['src/users/**'], '- [[two]] users.') });
  const env = { env: { CLAUDE_CODE_SESSION_ID: 's1' }, piped: false };
  bash(root, 'npx @agentreins/cli notes src/shop/cart.js', { agent: 'one' });
  bash(root, 'npx @agentreins/cli notes src/users/user.js', { agent: 'two' });
  await cli(root, ['notes', 'src/users/user.js'], env);
  await cli(root, ['notes', 'src/shop/cart.js'], env);
  assert.equal(read(root, 'src/shop/cart.js', { agent: 'one' }), '');
  assert.equal(read(root, 'src/users/user.js', { agent: 'two' }), '');
  assert.match(read(root, 'src/users/user.js', { agent: 'one' }), /\[\[two\]\]/);
  assert.match(read(root, 'src/shop/cart.js'), /\[\[one\]\]/);
});

test('a command that was denied vouches for nothing later', async () => {
  const args = ['notes', 'src/shop/cart.js'];
  const command = `npx @agentreins/cli ${args.join(' ')}`;
  const one = repo({ 'shop.md': SMALL });
  bash(one, command); // the person said no: it never ran
  await reins(one, `${command}; cat big.log`, args);
  assert.match(read(one, 'src/shop/cart.js'), /\[\[one\]\]/);

  const two = repo({ 'shop.md': SMALL });
  bash(two, command);
  bash(two, 'pnpm test'); // any other command of that agent clears it
  await cli(two, args, { env: { CLAUDE_CODE_SESSION_ID: 's1' } }); // a script the hook did not see
  assert.match(read(two, 'src/shop/cart.js'), /\[\[one\]\]/);
});

test('when two agents may be running the same command, its note counts for neither', async () => {
  const args = ['notes', 'src/shop/cart.js'];
  const command = `npx @agentreins/cli ${args.join(' ')}`;
  /** @type {Array<[string, string]>} what each of the two runs; only the second one gets to run */
  const cases = [[command, command], [command, `${command}; cat big.log`], [command, `timeout 60 ${command}`], [`${command} | head -3`, command]];
  for (const [denied, ran] of cases) {
    for (const [first, second] of [['main', 'explorer'], ['explorer', 'main']]) {
      const root = repo({ 'shop.md': SMALL, 'users.md': noteText(['src/users/**'], '- [[two]] users.') });
      const who = (name) => (name === 'main' ? {} : { agent: name });
      bash(root, denied, who(first));
      bash(root, ran, who(second));
      await cli(root, args, { env: { CLAUDE_CODE_SESSION_ID: 's1' } });
      assert.match(read(root, 'src/shop/cart.js', who(first)), /\[\[one\]\]/, `${first} was denied "${denied}" while ${second} ran "${ran}"`);
      assert.doesNotMatch(readFileSync(path.join(root, SEEN_FILE), 'utf8'), /running:|mixed:/, 'and no announcement is left behind');
    }
  }
  // what happens before the subagent's command runs (calls made at once, a compaction of the main agent) does not hide
  // that it is one of the two
  /** @type {Record<string, (root: string) => void>} */
  const meanwhile = {
    'another command': (root) => bash(root, 'ls', { agent: 'explorer' }),
    'another reins command': (root) => bash(root, 'npx @agentreins/cli resume', { agent: 'explorer' }),
    'a compaction': (root) => resumeHook(root, { session_id: 's1', source: 'compact' }, {}, '2026-12-22'),
  };
  for (const [name, happens] of Object.entries(meanwhile)) {
    const root = repo({ 'shop.md': SMALL });
    bash(root, command, { agent: 'explorer' });
    happens(root);
    bash(root, command); // the main agent's own is denied: the one that runs is the subagent's
    await cli(root, args, { env: { CLAUDE_CODE_SESSION_ID: 's1' } });
    assert.match(read(root, 'src/shop/cart.js'), /\[\[one\]\]/, name);
  }
});

test('the record stays small, whatever the agent writes in its commands', async () => {
  const root = repo({ 'shop.md': SMALL });
  const script = `cat > docs.md <<'EOF'\n${'Run npx @agentreins/cli triage first.\n'.repeat(2000)}EOF`;
  for (let times = 0; times < 30; times += 1) bash(root, script);
  assert.ok(readFileSync(path.join(root, SEEN_FILE), 'utf8').length < 25_000);
  const files = Array.from({ length: 100 }, (_, index) => `src/shop/a-file-with-a-long-name-${index}.js`);
  await reins(root, `npx @agentreins/cli notes src/shop/cart.js ${files.join(' ')}`, ['notes', 'src/shop/cart.js', ...files]);
  assert.match(read(root, 'src/shop/cart.js'), /\[\[one\]\]/, 'too long to be known when it runs: given again');
});

test('a record that something broke is started again: the notes keep coming, and are recorded', () => {
  for (const broken of ['', 'not json', 'null', '5', '"text"', '[]', '{"s1":null}', '{"s1":5}', '{"s1":"abc"}', '{"s1":{"a":1}}', '{"s1":[1,null]}', '{"s1":[{}],"s2":["x"]}']) {
    const root = repo({ 'shop.md': SMALL });
    mkdirSync(path.join(root, path.dirname(SEEN_FILE)), { recursive: true });
    writeFileSync(path.join(root, SEEN_FILE), broken);
    assert.match(read(root, 'src/shop/cart.js'), /\[\[one\]\]/, broken);
    assert.equal(read(root, 'src/shop/cart.js'), '', `${broken}: once`);
    assert.deepEqual(record(root).s1, [NOTE], broken);
  }
});

test('an agent in a git worktree gets the notes of its branch, and what it received goes with it between checkouts', async () => {
  const folder = tempDir({ 'the repo/src/shop/cart.js': '1\n', 'the repo/src/shop/price.js': '1\n', [`the repo/${NOTE}`]: SMALL, 'the repo/.gitignore': '.reins/progress/\n.claude/worktrees/\n' });
  const main = path.join(folder, 'the repo');
  git(main, 'init', '-q', '-b', 'main');
  git(main, 'add', '-A');
  git(main, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'start');
  const inside = path.join(main, '.claude/worktrees/agent-1'); // where Claude Code makes them
  const beside = path.join(folder, 'beside');
  for (const worktree of [inside, beside]) git(main, 'worktree', 'add', '-q', worktree);
  const cart = (checkout) => ({ file_path: path.join(checkout, 'src/shop/cart.js') });

  // the project of the session, the checkout its agent works in, and another one it goes to
  for (const [index, [project, first, second]] of [[main, inside, main], [main, beside, inside], [inside, inside, main], [inside, main, beside], [beside, inside, main]].entries()) {
    for (const agent of [undefined, 'worker']) {
      const who = { session: `s${index}`, agent };
      assert.match(call(project, cart(first), who), /^Module notes for src\/shop\/cart\.js [^]*\[\[one\]\]/, `project ${project}, file of ${first}`);
      assert.equal(call(project, cart(second), who), '', 'once, whatever the checkout');
      assert.match(call(project, { command: 'sed -i s/1/2/ src/shop/price.js' }, { ...who, session: `shell-${index}`, tool: 'Bash', cwd: first }), /\[\[one\]\]/, 'and from its shell');
    }
  }
  assert.deepEqual([main, inside, beside].map((checkout) => existsSync(path.join(checkout, SEEN_FILE))), [true, false, false], 'one record');

  writeFileSync(path.join(inside, NOTE), SMALL.replace('[[one]]', '[[branch]]'));
  assert.match(call(main, cart(inside), { session: 'other' }), /\[\[branch\]\]/, 'the note as it is in the checkout of the file');

  // a command it runs there counts for it, and a compaction makes it forget
  const command = 'npx @agentreins/cli notes src/shop/cart.js';
  call(main, { command }, { tool: 'Bash', session: 'runs', agent: 'worker', cwd: inside });
  await cli(inside, ['notes', 'src/shop/cart.js'], { env: { CLAUDE_CODE_SESSION_ID: 'runs' } });
  assert.equal(call(main, cart(inside), { session: 'runs', agent: 'worker' }), '');
  assert.match(call(main, cart(inside), { session: 'runs' }), /\[\[branch\]\]/);
  resumeHook(main, { session_id: 'runs', source: 'compact', cwd: inside }, {}, '2026-12-22');
  assert.match(call(main, cart(inside), { session: 'runs' }), /\[\[branch\]\]/);
});

test('a branch that brings reins to a repo keeps its record in its own worktree', () => {
  const main = tempDir({ 'readme.md': 'no reins here yet\n' });
  git(main, 'init', '-q');
  git(main, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'start');
  const worktree = path.join(main, '.claude/worktrees/setup');
  git(main, 'worktree', 'add', '-q', worktree);
  mkdirSync(path.join(worktree, '.reins/notes'), { recursive: true });
  writeFileSync(path.join(worktree, NOTE), SMALL);
  assert.match(read(worktree, 'src/shop/cart.js'), /\[\[one\]\]/);
  assert.equal(read(worktree, 'src/shop/cart.js'), '');
  assert.deepEqual([main, worktree].map((checkout) => existsSync(path.join(checkout, '.reins'))), [false, true]);
});

test('another repo inside this one is part of it; one outside is not', () => {
  const root = repo({ 'vendor.md': noteText(['vendor/**'], '- [[one]] forked.') });
  const identity = ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'protocol.file.allow=always'];
  const outside = tempDir({ 'vendor/lib.js': '1\n', '.reins/notes/vendor.md': noteText(['vendor/**'], '- [[two]] theirs.') });
  for (const folder of [outside, root]) {
    git(folder, 'init', '-q');
    if (folder === root) git(root, ...identity, 'submodule', '--quiet', 'add', outside, 'vendor/submodule');
    git(folder, 'add', '-A');
    git(folder, ...identity, 'commit', '-qm', 'start');
  }
  const worktree = path.join(root, '.claude/worktrees/apart');
  git(root, 'worktree', 'add', '-q', worktree);
  git(worktree, ...identity, 'submodule', '--quiet', 'update', '--init');
  mkdirSync(path.join(root, 'vendor/clone'), { recursive: true });
  git(path.join(root, 'vendor/clone'), 'init', '-q');

  for (const file of ['vendor/clone/index.js', 'vendor/submodule/vendor/lib.js', '.claude/worktrees/apart/vendor/submodule/vendor/lib.js']) {
    assert.match(read(root, file, { session: file }), /\[\[one\]\]/, file);
  }
  assert.equal(call(root, { file_path: path.join(outside, 'vendor/lib.js') }), '');
});

test('without hooks, commands print each note once per session and doctor knows it', async () => {
  const root = repo({ 'shop.md': SMALL });
  const env = { env: { CODEX_THREAD_ID: 't1' }, piped: true };
  assert.match((await cli(root, ['triage', 'shop cart'], env)).stdout, /\[\[one\]\]/);
  assert.match((await cli(root, ['triage', 'the shop cart again'], env)).stdout, /Already given in this session: \.reins\/notes\/shop\.md\./);
  assert.match((await cli(root, ['notes', 'src/shop/cart.js'], env)).stdout, /\[\[one\]\]/, 'asked for by name: always');
  assert.deepEqual(seenBy(root, 't1'), [NOTE]);
});

test('a note almost as long as what a command may print is printed too, whole or its first pieces', async () => {
  for (const count of [100, 130, 150, 170, 200]) {
    const root = repo({ 'shop.md': noteText(['src/shop/**'], `## Purpose\nThe shop cart.\n\n## Traps\n${lines('trap', count, 100)}`) });
    git(root, 'init', '-q');
    for (const args of [['triage', 'the shop cart'], ['triage', 'the shop cart', '--files', 'src/shop/cart.js'], ['notes', 'src/shop/cart.js']]) {
      const { stdout } = await cli(root, args, { env: { CLAUDE_CODE_SESSION_ID: args.join(' ') } });
      assert.ok(marksIn(stdout).length > 50, `${count} lines, ${args.join(' ')}: ${marksIn(stdout).length} arrived`);
    }
  }
});

test('a command never prints more than a client shows; a person in a terminal gets everything', async () => {
  const names = Array.from({ length: 9 }, (_, index) => `area${index}`);
  const root = tempDir(Object.fromEntries(names.flatMap((name) => [
    [`src/${name}/a.js`, '1\n'],
    [`.reins/notes/${name}.md`, noteText([`src/${name}/**`], `## Purpose\nThe area.\n\n## Traps\n${lines(name, 45, 100)}`)],
  ])));
  git(root, 'init', '-q');
  const files = names.map((name) => `src/${name}/a.js`);
  for (const args of [['notes', ...files], ['triage', 'the area', '--files', ...files], ['triage', 'the area']]) {
    const { code, stdout } = await cli(root, args, { env: { CLAUDE_CODE_SESSION_ID: args.join(' ') } });
    assert.equal(code, 0);
    assert.ok(marksIn(stdout).length >= 45, args.join(' '));
    assert.ok(Buffer.byteLength(stdout) <= COMMAND_LIMIT, `${args.join(' ')}: ${Buffer.byteLength(stdout)}`);
  }
  const { stdout } = await cli(root, ['notes', ...files], { env: { CLAUDE_CODE_SESSION_ID: 's2' } });
  assert.match(stdout, /Too long to print here: \.reins\/notes\/area\d\.md, .*\. Open those files to read them\./);
  const person = await cli(root, ['notes', ...files]);
  assert.equal(new Set(marksIn(person.stdout)).size, 45 * 9);

  const huge = repo();
  const printed = await cli(huge, ['notes', 'src/shop/cart.js', 'src/shop/price.js'], { env: { CLAUDE_CODE_SESSION_ID: 's1' } });
  assert.ok(Buffer.byteLength(printed.stdout) <= COMMAND_LIMIT);
  assert.match(printed.stdout, /^Note \.reins\/notes\/shop\.md, piece 1 of \d \(applies to src\/shop\/\*\*\) for src\/shop\/cart\.js, src\/shop\/price\.js:\n# shop\n\n## Purpose/);
  assert.match(printed.stdout, /Too long to print here: the rest of \.reins\/notes\/shop\.md\. Open those files to read them\.\n$/);
  assert.deepEqual(seenBy(huge, 's1'), [], 'only a part: it does not count');
});

/** Hook processes that start at the same moment, as Claude Code runs them for parallel tool calls. */
function parallelCalls(root, count) {
  const module = pathToFileURL(path.join(import.meta.dirname, '../src/commands/notes.js')).href;
  const input = { session_id: 's1', hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: path.join(root, 'src/shop/cart.js') } };
  const script = `import { hookResponse } from ${JSON.stringify(module)};
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, ${Date.now() + 1500} - Date.now()));
process.stdout.write(hookResponse(${JSON.stringify(root)}, ${JSON.stringify(input)}) ?? '');`;
  return Promise.all(Array.from({ length: count }, () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script]);
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.on('error', reject);
    child.on('close', () => resolve(out ? JSON.parse(out).hookSpecificOutput.additionalContext : ''));
  })));
}

test('parallel tool calls share the pieces of a long note: none lost, none twice', async () => {
  const root = repo();
  const answers = await parallelCalls(root, 8);
  const arrived = answers.flatMap(marksIn);
  assert.deepEqual([...arrived].sort(), [...marksIn(HUGE)].sort());
  assert.deepEqual(record(root), { s1: [NOTE] });
});

test('whatever the sizes and the names, no answer passes the limit and each one brings something new', () => {
  let state = 7; // a fixed seed: the same cases in every run
  const random = (max) => (state = (state * 48271) % 2147483647) % max;
  const names = (count) => Array.from({ length: count }, (_, index) => `src/${'folder/'.repeat(random(30))}file-${index}.js`);
  let largest = 0;
  for (let round = 0; round < 400; round += 1) {
    const entries = Array.from({ length: 1 + random(8) }, (_, index) => ({
      note: { file: `.reins/notes/${'long-module-name-'.repeat(random(6))}${index}.md`, paths: names(1 + random(12)), body: `## Traps\n${'á trap to know. '.repeat(1 + random(700))}` },
      targets: names(1 + random(8)),
    }));
    const hints = [{ key: 'untriaged:edit', text: 'h'.repeat(100 + random(900)) }];
    const received = new Set();
    for (let calls = 0; entries.some(({ note }) => !received.has(note.file)); calls += 1) {
      const { text, taken } = hookAnswer(entries, hints, received);
      largest = Math.max(largest, Buffer.byteLength(text));
      assert.ok(Buffer.byteLength(text) <= HOOK_LIMIT, `round ${round}: ${Buffer.byteLength(text)} bytes`);
      assert.ok(taken.length && calls < 40, `round ${round}: it ends`);
      for (const key of taken) received.add(key);
    }
  }
  assert.ok(largest > HOOK_LIMIT - 200, `the cases get close to the limit (${largest})`);
});

test('listed: names in one line within its size, however long they are', () => {
  assert.equal(listed(['a', 'b']), 'a, b');
  assert.equal(listed(['a', 'b', 'c'], 5), 'a, +2 more');
  const line = listed(Array.from({ length: 500 }, (_, index) => `${'ñ'.repeat(300)}${index}`));
  assert.ok(Buffer.byteLength(line) < 330, line);
});

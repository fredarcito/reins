// The promise of reins: the context arrives. Agents and subagents picked at random work on a repo with notes of every
// size and a second checkout of it (a git worktree): they open files, search, edit, run commands at the same time, read
// notes and get compacted; notes change and the record breaks. The test keeps what each of them really has in its
// context, cut where a client would cut it, and after every step compares it with the record:
//   - no answer is longer than what a client lets through;
//   - a call on a file brings something new while the agent lacks anything of its notes;
//   - a note recorded as received is in the context of that agent, whole;
//   - an agent that keeps working on a module ends up with all of its notes, whole.
// A longer run: REINS_PROMISE_SEEDS=1,2,3 REINS_PROMISE_STEPS=2000 node --test packages/cli/test/notes-promise.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { notesFor } from '@agentreins/core';
import { hookResponse as notesHook } from '../src/commands/notes.js';
import { hookResponse as resumeHook } from '../src/commands/resume.js';
import { SEEN_FILE } from '../src/notes-seen.js';
import { loadNotes } from '../src/project.js';
import { cli, git, tempDir } from './helpers.js';

const SEEDS = (process.env.REINS_PROMISE_SEEDS ?? '11,22').split(',').map(Number);
const STEPS = Number(process.env.REINS_PROMISE_STEPS ?? 120);

/** What Claude Code does with a text over its limit: a path, and the first 2,000 characters. */
const cutBy = (limit) => (text) => (text.length > limit ? `Output too large. Preview:\n${text.slice(0, 2000)}` : text);
const hookContext = cutBy(10_000);
const commandOutput = cutBy(30_000);
const firstLines = (count) => (text) => text.split('\n').slice(0, count).join('\n');
const BIG_OUTPUT = 'log line\n'.repeat(5000);

function randomFrom(seed) {
  let state = seed;
  const below = (limit) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * limit);
  };
  return { below, pick: (list) => list[below(list.length)] };
}

/** Each note: the globs it applies to, and how its body looks. Every stretch of text carries a mark of its own. */
const NOTES = {
  shop: { paths: ['src/shop/**'], sections: { Purpose: [1, 40], Traps: [2, 60] } },
  billing: { paths: ['src/billing/**'], sections: { Purpose: [1, 60], Map: [12, 200], Decisions: [10, 150], Traps: [6, 120] } },
  search: { paths: ['src/search/**', 'src/shared/**'], sections: { Map: [30, 200], Glossary: [10, 150], Traps: [20, 180], Purpose: [1, 80] } },
  engine: { paths: ['src/engine/**'], sections: { Purpose: [1, 100], Map: [1, 11_000], 'How it works': [6, 100], Decisions: [60, 250], Traps: [10, 170] } },
  'engine/review': { paths: ['src/engine/review/**'], sections: { Purpose: [1, 80], Decisions: [25, 200] } },
  'engine/small': { paths: ['src/engine/review/a.js'], sections: { '': [2, 50] } },
  accents: { paths: ['src/accents/**'], sections: { Purpose: [1, 80], Traps: [40, 120] }, word: 'año🧾価格 ' },
};
const FILES = ['src/shop/a.js', 'src/shop/b.js', 'src/billing/a.js', 'src/search/a.js', 'src/shared/a.js', 'src/engine/a.js', 'src/engine/b.js', 'src/engine/review/a.js', 'src/engine/review/b.js', 'src/accents/a.js', 'src/none/a.js'];
const FOLDERS = ['src/shop', 'src/billing', 'src/engine', 'src/engine/review'];
const noteFile = (name) => `.reins/notes/${name}.md`;
/** Records that are not one. */
const BROKEN = ['null', '5', 'half a {"one', '{"one":5,"two":null}', '{"one":{"a":1},"two/a":[1]}'];

/** The body of a version of a note: `[[engine.2.17]]` about every 100 characters. */
function bodyOf(name, version) {
  const { sections, word = 'word ' } = NOTES[name];
  let mark = 0;
  const line = (size) => {
    let text = '-';
    while (text.length < size) text += ` [[${name}.${version}.${mark++}]] ${word.repeat(Math.min(16, Math.ceil(size / word.length)))}`.trimEnd() + '.';
    return text;
  };
  return Object.entries(sections).map(([title, [count, size]]) => `${title ? `## ${title}\n` : ''}${Array.from({ length: count }, () => line(size)).join('\n')}`).join('\n\n');
}
const noteText = (name, version) => `---\npaths: ${JSON.stringify(NOTES[name].paths)}\n---\n${bodyOf(name, version)}\n`;
const marksOf = (text) => text.match(/\[\[[\w/]+\.\d+\.\d+\]\]/g) ?? [];

class World {
  constructor(seed) {
    this.random = randomFrom(seed);
    this.versions = Object.fromEntries(Object.keys(NOTES).map((name) => [name, [marksOf(bodyOf(name, 1))]]));
    this.root = tempDir({
      '.gitignore': '.reins/progress/\n.claude/worktrees/\n',
      ...Object.fromEntries([...FILES, 'big.log'].map((file) => [file, 'export const a = 1;\n'])),
      ...Object.fromEntries(Object.keys(NOTES).map((name) => [noteFile(name), noteText(name, 1)])),
    });
    this.worktree = path.join(this.root, '.claude/worktrees/apart');
    git(this.root, 'init', '-q', '-b', 'main');
    git(this.root, 'add', '-A');
    git(this.root, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'init');
    git(this.root, 'worktree', 'add', '-q', this.worktree);
    /** Where each session started. Its agents work there and, now and then, in the other checkout. */
    this.projects = { one: this.root, two: this.worktree };
    /** The marks each agent really has in its context: { [reader]: Set } */
    this.contexts = {};
    /** Commands the hook saw and the person has not answered yet. */
    this.waiting = [];
    this.log = [];
  }

  /** The checkout of an agent's next call. */
  checkout(agent) {
    return this.random.below(4) ? this.projects[agent.session] : this.random.pick([this.root, this.worktree]);
  }

  /** Adds to an agent's context. */
  gives(agent, text) {
    this.contexts[agent.reader] ??= new Set();
    for (const mark of marksOf(text)) this.contexts[agent.reader].add(mark);
  }

  /** One tool call of an agent: what the hook adds arrives with it. */
  call(agent, tool_name, tool_input, cwd) {
    this.log.push(`${agent.reader} ${tool_name} ${JSON.stringify(tool_input).slice(0, 160)}`);
    const response = notesHook(this.projects[agent.session], { session_id: agent.session, ...(agent.id ? { agent_id: agent.id } : {}), hook_event_name: 'PreToolUse', tool_name, cwd, tool_input });
    const text = response ? JSON.parse(response).hookSpecificOutput.additionalContext : '';
    assert.ok(Buffer.byteLength(text) <= 9000, `hook answer of ${Buffer.byteLength(text)} bytes`);
    this.gives(agent, hookContext(text));
    return text;
  }

  /** A call on a file, or on a folder (`src/shop/`): it never comes back empty while something of its notes is missing. */
  open(agent, tool_name, target, tool_input, checkout) {
    const received = this.record()[agent.reader] ?? [];
    const missing = notesFor(target.endsWith('/') ? `${target}x` : target, loadNotes(checkout).notes).filter((note) => !received.includes(note.file));
    const text = this.call(agent, tool_name, tool_input, checkout);
    assert.ok(text || !missing.length, `nothing about ${missing.map((note) => note.file)}\n${this.log.slice(-6).join('\n')}`);
    return text;
  }

  /** The session starts, or was compacted: the main agent's context is what the hook gives now. */
  start(session, source) {
    this.log.push(`${session} starts: ${source}`);
    const response = resumeHook(this.projects[session], { session_id: session, hook_event_name: 'SessionStart', source }, {}, '2026-12-22');
    const text = response ? JSON.parse(response).hookSpecificOutput.additionalContext : '';
    assert.ok(Buffer.byteLength(text) <= 9000, `session start of ${Buffer.byteLength(text)} bytes`);
    this.contexts[session] = new Set(marksOf(hookContext(text)));
  }

  /** The record as the code should understand it: what is not one is empty. */
  record() {
    try {
      return Object.fromEntries(Object.entries(JSON.parse(readFileSync(path.join(this.root, SEEN_FILE), 'utf8')) ?? {}).filter(([, keys]) => Array.isArray(keys)));
    } catch {
      return {};
    }
  }

  /** The rule: what the record calls received is, whole, in that agent's context. */
  check() {
    for (const [reader, keys] of Object.entries(this.record())) {
      for (const name of Object.keys(NOTES)) {
        if (keys.includes(noteFile(name))) assert.ok(this.hasWhole(reader, name), `${reader} is said to have ${name}, and does not.\n${this.log.slice(-12).join('\n')}`);
      }
    }
  }

  hasWhole(reader, name) {
    const context = this.contexts[reader] ?? new Set();
    return this.versions[name].some((marks) => marks.every((mark) => context.has(mark)));
  }
}

/** How an agent may write a command that prints notes, whether another program reads its output, and what of it is shown. */
const COMMAND_LINES = [
  { write: (command) => command, piped: false, shown: commandOutput },
  { write: (command) => `cd . && ${command} 2>&1`, piped: false, shown: commandOutput },
  { write: (command) => `${command} 2>&1 | head -12`, piped: true, shown: firstLines(12) },
  { write: (command) => `${command}; cat big.log`, piped: false, shown: (output) => commandOutput(output + BIG_OUTPUT) },
  { write: (command) => `${command} > out.txt`, piped: false, shown: () => '' },
  { write: (command) => `timeout 60 ${command} > out.txt`, piped: false, shown: () => '' },
  // a wrapper installed by another tool: the hook sees the plain command, the output comes shortened
  { write: (command) => command, piped: true, shown: firstLines(20) },
  // a background task: the agent never looks at its output
  { write: (command) => command, piped: false, background: true, shown: () => '' },
];
/** How a shell command may name a file it works on. */
const SHELL_LINES = [
  (file) => `cat ${file}`,
  (file) => `sed -i '' 's/a/b/' ${file}`,
  (file) => `grep -n "reins notes" ${file}`,
  (file) => `F=${file}; wc -l "$F"`,
  (file) => `npx @agentreins/cli notes src/none/a.js & head -3 ${file}`,
  (file) => `cat src/none/a.js ${FILES.join(' ')} ${file}`,
];

/** What an agent may do next. */
const ACTIONS = {
  read(world, agent) {
    const [file, checkout] = [world.random.pick(FILES), world.checkout(agent)];
    world.open(agent, 'Read', file, { file_path: path.join(checkout, file) }, checkout);
  },
  edit(world, agent) {
    const [file, checkout] = [world.random.pick(FILES), world.checkout(agent)];
    world.open(agent, world.random.pick(['Edit', 'Write', 'MultiEdit']), file, { file_path: path.join(checkout, file) }, checkout);
  },
  search(world, agent) {
    const [folder, checkout] = [world.random.pick(FOLDERS), world.checkout(agent)];
    if (world.random.below(2)) world.open(agent, world.random.pick(['Grep', 'Glob']), `${folder}/`, { pattern: 'x', path: path.join(checkout, folder) }, checkout);
    else world.open(agent, 'Bash', `${folder}/`, { command: world.random.pick([`grep -rn a ${folder} | head`, `sed -i '' 's/a/b/' ${folder}/*.js`]) }, checkout);
  },
  shell(world, agent) {
    const [file, checkout] = [world.random.pick(FILES), world.checkout(agent)];
    world.open(agent, 'Bash', file, { command: world.random.pick(SHELL_LINES)(file) }, checkout);
  },
  stage: (world, agent) => world.call(agent, 'Bash', { command: `git add ${world.random.pick(FILES)}` }, world.checkout(agent)),
  readNote(world, agent) {
    const checkout = world.checkout(agent);
    const file = path.join(checkout, noteFile(world.random.pick(Object.keys(NOTES))));
    const range = world.random.pick([{}, {}, { limit: 5 }, { offset: 4 }, { offset: 1, limit: 2000 }]);
    world.call(agent, 'Read', { file_path: file, ...range }, checkout);
    const from = (range.offset ?? 1) - 1;
    world.gives(agent, readFileSync(file, 'utf8').split('\n').slice(from, from + (range.limit ?? Infinity)).join('\n'));
  },
  catNote(world, agent) {
    const [name, checkout] = [noteFile(world.random.pick(Object.keys(NOTES))), world.checkout(agent)];
    const { write, shown, background } = world.random.pick(COMMAND_LINES);
    world.call(agent, 'Bash', { command: write(`cat ${name}`), run_in_background: background }, checkout);
    world.gives(agent, shown(readFileSync(path.join(checkout, name), 'utf8')));
  },
  /** The hook sees a reins command. It runs when the person allows it: other calls, of any agent, may come before. */
  ask(world, agent) {
    const checkout = world.checkout(agent);
    const file = world.random.pick(FILES.slice(0, 5));
    const words = world.random.pick(['engine review', 'billing price', 'shop']);
    const args = world.random.pick([['notes', file], ['notes', file, 'src/engine/review/a.js'], ['triage', words], ['triage', words, '--files', file], ['resume']]);
    const { write, piped, shown, background } = world.random.pick(COMMAND_LINES);
    const command = write(`npx @agentreins/cli ${args.map((word) => (word.includes(' ') ? `"${word}"` : word)).join(' ')}`);
    world.call(agent, 'Bash', { command, run_in_background: background }, checkout);
    world.waiting.push({ agent, args, piped, shown, checkout });
  },
  async answer(world) {
    const [command] = world.waiting.splice(world.random.below(world.waiting.length), 1);
    if (!command) return;
    const { agent, args, piped, shown, checkout } = command;
    const denied = world.random.below(5) === 0;
    world.log.push(`  … ${agent.reader}: ${args.join(' ')} ${denied ? 'is denied' : 'runs'}`);
    if (denied) return;
    const { stdout } = await cli(checkout, args, { env: { CLAUDE_CODE_SESSION_ID: agent.session }, piped });
    assert.ok(Buffer.byteLength(stdout) <= 26_000, `${args.join(' ')} printed ${Buffer.byteLength(stdout)} bytes`);
    world.gives(agent, shown(stdout));
  },
  compact: (world, agent) => world.start(agent.session, world.random.pick(['compact', 'clear'])),
  noteChanges(world) {
    const name = world.random.pick(Object.keys(NOTES));
    const version = world.versions[name].length + 1;
    writeFileSync(path.join(world.random.pick([world.root, world.worktree]), noteFile(name)), noteText(name, version));
    world.versions[name].push(marksOf(bodyOf(name, version)));
    world.log.push(`${name} is now version ${version}`);
  },
  recordBreaks(world) {
    mkdirSync(path.dirname(path.join(world.root, SEEN_FILE)), { recursive: true });
    writeFileSync(path.join(world.root, SEEN_FILE), world.random.pick(BROKEN));
    world.waiting = []; // it also said who was about to run what
    world.log.push('the record breaks');
  },
};
const WEIGHTS = { read: 8, edit: 4, search: 3, shell: 6, stage: 1, readNote: 2, catNote: 2, ask: 6, answer: 6, compact: 1, noteChanges: 1, recordBreaks: 1 };
const WEIGHTED = Object.entries(WEIGHTS).flatMap(([name, weight]) => Array(weight).fill(name));

for (const seed of SEEDS) {
  test(`${STEPS} random steps of 8 agents (seed ${seed}): what is recorded as received did arrive, and in the end everything does`, async () => {
    const world = new World(seed);
    const agents = ['one', 'two'].flatMap((session) => [null, 'a', 'b', 'c'].map((id) => ({ session, id, reader: id ? `${session}/${id}` : session })));
    world.start('one', 'startup');
    world.start('two', 'startup');
    for (let step = 0; step < STEPS; step++) {
      await ACTIONS[world.random.pick(WEIGHTED)](world, world.random.pick(agents));
      world.check();
    }
    for (const agent of agents) {
      const checkout = world.projects[agent.session];
      for (const file of FILES) {
        let calls = 0;
        while (world.open(agent, 'Read', file, { file_path: path.join(checkout, file) }, checkout)) assert.ok(++calls < 15, `${file} never ends`);
        world.check();
        for (const note of notesFor(file, loadNotes(checkout).notes)) assert.ok(world.hasWhole(agent.reader, note.file.slice('.reins/notes/'.length, -3)), `${agent.reader} worked on ${file} and never got ${note.file} whole`);
      }
    }
  });
}

#!/usr/bin/env node
// Does an agent do a real task better with reins? Claude Code gets the same request in three copies of a repo that uses
// reins: `nothing` (reins taken out), `rules` (the same notes as Claude Code's own rules per folder, which are free) and
// `reins`. Then judges that don't know which is which grade the three changes with a checklist written before the runs.
//
// Usage: node scripts/verify/with-and-without.mjs <task.json> <work-dir> [prepare] [run] [judge] [report]   (none: all)
//   task.json: {
//     "repo": "/path/to/the/repo", "base": "<commit the task starts from>", "baseBranch": "main", "branch": "feat/x",
//     "model": "opus", "judge": "opus", "judges": 2, "budget": 8,       (USD, the most each session may cost)
//     "request": "what a person would write", "checklist": ["…"],
//     "checks": { "lint": "npx eslint src" } }                          (run in each copy after its session)
// Each copy has the history up to `base`, no remote, and none of the files git ignores except node_modules. The task file
// and the work dir hold the repo's code: keep them out of this one. Not in the scratchpad of a Claude Code session either:
// Claude Code loads no CLAUDE.md and no rules there. Needs the Claude API; one task costs a few dollars.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, cpSync, createWriteStream, existsSync, globSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const ARMS = ['nothing', 'rules', 'reins'];
const STEPS = { prepare, run, judge, report };
const [taskFile, workArgument, ...asked] = process.argv.slice(2);
if (!workArgument || asked.some((step) => !STEPS[step])) {
  console.error('Usage: node scripts/verify/with-and-without.mjs <task.json> <work-dir> [prepare] [run] [judge] [report]');
  process.exit(2);
}
const task = { baseBranch: 'main', branch: 'feat/task', model: 'opus', judge: 'opus', judges: 2, budget: 8, checks: {}, ...JSON.parse(readFileSync(taskFile, 'utf8')) };
const workDir = path.resolve(workArgument);
const monorepo = fileURLToPath(new URL('../..', import.meta.url));

const inWork = (...names) => path.join(workDir, ...names);
const git = (root, ...args) => execFileSync('git', ['-c', 'user.email=dev@example.com', '-c', 'user.name=dev', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'pipe'] });
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const edit = (file, change) => existsSync(file) && writeFileSync(file, change(readFileSync(file, 'utf8')));

/** What reins wrote in the repo, out of it: the copy is as it would be if the team had never had reins. */
function takeReinsOut(root) {
  for (const name of ['.reins', '.claude', '.codex', '.agents', '.cursor/hooks.json', '.github/workflows/reins.yml', 'node_modules/@agentreins', 'node_modules/.bin/reins']) {
    rmSync(path.join(root, name), { recursive: true, force: true });
  }
  edit(path.join(root, 'AGENTS.md'), (text) => text.replace(/<!-- reins:(\w+):start[\s\S]*?<!-- reins:\1:end -->\n*/g, '').replace(/ · `npx (?:reins|@agentreins\/cli)[^`]*`/g, ''));
  edit(path.join(root, '.husky/pre-commit'), (text) => text.split('\n').filter((line) => !line.includes('.reins/')).join('\n'));
  edit(path.join(root, 'package.json'), (text) => {
    const manifest = JSON.parse(text);
    for (const group of [manifest.dependencies, manifest.devDependencies]) for (const name of Object.keys(group ?? {})) if (name.startsWith('@agentreins/')) delete group[name];
    for (const [name, command] of Object.entries(manifest.scripts ?? {})) {
      if (name.startsWith('reins')) delete manifest.scripts[name];
      else manifest.scripts[name] = command.replace(/ && \(reins [^)]*\)/, '');
    }
    return `${JSON.stringify(manifest, null, 2)}\n`;
  });
}

/** The notes of the repo, as they were at `base`. */
function readNotes(root) {
  const folder = path.join(root, '.reins/notes');
  return readdirSync(folder, { recursive: true }).filter((name) => name.endsWith('.md') && !path.basename(name).startsWith('_')).map((name) => ({ name, text: readFileSync(path.join(folder, name), 'utf8') }));
}

/** The version of reins in this monorepo, installed and synced as `reins update` would leave it. */
function installReins(root) {
  rmSync(path.join(root, 'node_modules/@agentreins'), { recursive: true, force: true });
  mkdirSync(path.join(root, 'node_modules/@agentreins'), { recursive: true });
  for (const [name, folder] of Object.entries({ cli: 'cli', core: 'core', 'adapter-js': 'adapters/js', 'adapter-rails': 'adapters/rails', 'adapter-rust': 'adapters/rust' })) {
    symlinkSync(path.join(monorepo, 'packages', folder), path.join(root, 'node_modules/@agentreins', name));
  }
  const bin = path.join(root, 'node_modules/.bin/reins');
  rmSync(bin, { force: true });
  writeFileSync(bin, `#!/bin/sh\nexec node "${monorepo}packages/cli/src/bin.js" "$@"\n`);
  chmodSync(bin, 0o755);
  execFileSync(bin, ['sync'], { cwd: root, stdio: 'ignore' });
  edit(path.join(root, 'AGENTS.md'), (text) => text.replaceAll('npx reins ', 'npx @agentreins/cli '));
}

const SETUP = {
  nothing: takeReinsOut,
  rules(root) {
    const notes = readNotes(root);
    takeReinsOut(root);
    for (const { name, text } of notes) {
      mkdirSync(path.dirname(path.join(root, '.claude/rules', name)), { recursive: true });
      writeFileSync(path.join(root, '.claude/rules', name), text);
    }
  },
  reins: installReins,
};

const runFile = promisify(execFile);

async function prepare() {
  if (/\/tmp\/claude-\d+\//.test(workDir)) throw new Error('Claude Code loads no CLAUDE.md and no rules in its own scratchpad: use another work dir.');
  await Promise.all(ARMS.map(async (arm) => {
    const root = inWork(arm);
    if (existsSync(root)) throw new Error(`${root} is already there: use an empty work dir.`);
    mkdirSync(root, { recursive: true });
    git(root, 'init', '-q', '-b', 'nothing-yet');
    git(root, 'fetch', '-q', '--no-tags', path.resolve(task.repo), git(task.repo, 'rev-parse', `${task.base}^{commit}`).trim());
    git(root, 'switch', '-qc', task.baseBranch, 'FETCH_HEAD');
    await runFile('cp', [process.platform === 'darwin' ? '-Rc' : '-R', path.join(task.repo, 'node_modules'), path.join(root, 'node_modules')]);
    SETUP[arm](root);
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '--no-verify', '--allow-empty', '-m', 'start');
    git(root, 'update-ref', `refs/remotes/origin/${task.baseBranch}`, 'HEAD');
    git(root, 'switch', '-qc', task.branch);
    writeFileSync(inWork(`${arm}.start`), git(root, 'rev-parse', 'HEAD'));
    console.log(`${arm}: ready`);
  }));
  writeFileSync(inWork('checks-before.json'), JSON.stringify(await repoChecks('nothing')));
}

/** How the repo's own checks end in a copy: the last line with a number of what is wrong, or `ok`. */
async function repoChecks(arm) {
  const ends = await Promise.all(Object.entries(task.checks).map(async ([name, command]) => {
    try {
      await runFile('sh', ['-c', command], { cwd: inWork(arm), timeout: 300_000, maxBuffer: 1e8 });
      return [name, 'ok'];
    } catch (error) {
      return [name, String(error.stdout || error.message).trim().split('\n').findLast((line) => /\d/.test(line))?.trim().slice(0, 200) ?? 'failed'];
    }
  }));
  return Object.fromEntries(ends);
}

/** Reading, the repo's own tools and git without writing: what a person approves without thinking. The rest is refused. */
const COMMANDS = ['ls', 'cat', 'head', 'tail', 'sed -n', 'grep', 'rg', 'find', 'wc', 'sort', 'cd', 'echo', 'pwd', 'node --check', 'npx eslint', 'npx prettier', 'npx vite build', 'npx @agentreins/cli', 'pnpm lint', 'pnpm exec eslint', 'pnpm exec prettier', 'pnpm exec vite build', 'pnpm reins',
  ...['status', 'diff', 'log', 'show', 'blame', 'grep', 'ls-files', 'branch', 'rev-parse', 'merge-base'].map((name) => `git ${name}`)];

/** A headless session, its events in `<name>.jsonl`. Claude Code's own variables would make it a child of the one that runs this script. */
function claude(name, root, prompt, { model, flags }) {
  const env = { ...process.env };
  for (const variable of Object.keys(env)) if (/^(CLAUDE_CODE_SESSION_ID|CLAUDECODE|CLAUDE_CODE_ENTRYPOINT|ANTHROPIC_API_KEY|REINS_\w+)$/.test(variable)) delete env[variable];
  const args = ['-p', prompt, '--model', model, '--session-id', randomUUID(), '--setting-sources', 'project,local', '--strict-mcp-config', '--max-budget-usd', String(task.budget), '--output-format', 'stream-json', '--verbose', ...flags];
  return new Promise((resolve) => {
    const child = spawn('claude', args, { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
    child.stdout.pipe(createWriteStream(inWork(`${name}.jsonl`)));
    child.on('close', resolve);
  });
}

async function run() {
  await Promise.all(ARMS.map(async (arm) => {
    await claude(arm, inWork(arm), task.request, { model: task.model, flags: ['--permission-mode', 'acceptEdits', '--allowedTools', ...COMMANDS.map((command) => `Bash(${command} *)`), ...COMMANDS.map((command) => `Bash(${command})`)] });
    console.log(`${arm}: ${resultOf(arm)?.subtype ?? 'no result'}`);
  }));
}

const jsonLines = (file) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
const resultOf = (name) => jsonLines(inWork(`${name}.jsonl`)).findLast((event) => event.type === 'result');

/** The notes that reached the agents of a session, from its transcripts: what the client attached and what the tools gave back. */
function notesReceived(arm) {
  const session = resultOf(arm).session_id;
  const transcripts = globSync(path.join(homedir(), `.claude/projects/*/${session}{.jsonl,/subagents/*.jsonl}`));
  const texts = [];
  const collect = (value) => {
    if (typeof value === 'string') texts.push(value);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  };
  for (const entry of transcripts.flatMap(jsonLines)) {
    collect(entry.attachment);
    if (Array.isArray(entry.message?.content)) entry.message.content.filter(({ type }) => type === 'tool_result').forEach(collect);
  }
  const received = texts.join('\n');
  return readNotes(inWork('reins')).map(({ name, text }) => {
    const lines = text.replace(/^---[\s\S]*?\n---\n/, '').split('\n').filter((line) => line.length > 40);
    return { name, share: Math.round((100 * lines.filter((line) => received.includes(line)).length) / lines.length) };
  }).filter(({ share }) => share > 0).map(({ name, share }) => `${name} ${share}%`);
}

/** What the session changed in the repo's own files, without what only one of the copies has. */
function changeOf(arm) {
  const root = inWork(arm);
  const start = readFileSync(inWork(`${arm}.start`), 'utf8').trim();
  git(root, 'add', '-A');
  const range = ['diff', '--cached', start, '--', '.', ...['.reins', '.claude', '.cursor', 'AGENTS.md', 'CLAUDE.md'].map((name) => `:(exclude)${name}`)];
  return { patch: git(root, ...range), files: git(root, ...range.toSpliced(1, 0, '--name-only', '--diff-filter=d')).split('\n').filter(Boolean) };
}

const LETTERS = ['A', 'B', 'C'];
const GRADES = {
  type: 'object', required: ['changes'], properties: { changes: { type: 'array', items: {
    type: 'object', required: ['change', 'items', 'defects'], properties: {
      change: { enum: LETTERS },
      items: { type: 'array', items: { type: 'object', required: ['item', 'verdict', 'evidence'], properties: { item: { type: 'integer' }, verdict: { enum: ['yes', 'partly', 'no'] }, evidence: { type: 'string' } } } },
      defects: { type: 'array', items: { type: 'object', required: ['what', 'where', 'severity'], properties: { what: { type: 'string' }, where: { type: 'string' }, severity: { enum: ['breaks', 'annoys', 'cosmetic'] } } } },
    } } } },
};
const judgePrompt = () => `Three developers got the same request and worked apart. Grade each change against the checklist.

## The request
${task.request}

## What you have
- \`repo/\`: the code before the change.
- \`A.patch\`, \`B.patch\`, \`C.patch\`: the three changes. \`A/\`, \`B/\` and \`C/\` have the files each one changed, as they ended.

## Checklist
${task.checklist.map((item, index) => `${index + 1}. ${item}`).join('\n')}

## How to grade
- For each change and each item: yes, partly or no, with the evidence as \`file:line\` and what that code does. Follow the code: open the hooks, components and libraries it depends on in \`repo/\` (and \`repo/node_modules\` when it matters). What the change says about itself, in a comment or a name, is no evidence.
- Then list the real defects that the checklist doesn't have: what a user of the app would notice, or what breaks in a situation that can happen. No style, no missing tests or docs, nothing you did not confirm in the code.
- The three are independent: don't compare them, and don't guess who wrote them.`;

async function judge() {
  await Promise.all(Array.from({ length: task.judges }, async (_, index) => {
    const root = inWork(`judge-${index + 1}`);
    rmSync(root, { recursive: true, force: true });
    mkdirSync(path.join(root, 'repo'), { recursive: true });
    const start = readFileSync(inWork('nothing.start'), 'utf8').trim();
    execFileSync('sh', ['-c', 'git -C "$1" archive "$2" | tar -x -C "$3"', 'sh', inWork('nothing'), start, path.join(root, 'repo')]);
    symlinkSync(inWork('nothing/node_modules'), path.join(root, 'repo/node_modules'));
    // another order for each judge, so that a letter is not always the same copy
    const order = ARMS.map((arm) => ({ arm, at: Math.random() })).sort((one, other) => one.at - other.at).map(({ arm }) => arm);
    for (const [position, arm] of order.entries()) {
      const { patch, files } = changeOf(arm);
      writeFileSync(path.join(root, `${LETTERS[position]}.patch`), patch);
      for (const file of files) cpSync(path.join(inWork(arm), file), path.join(root, LETTERS[position], file), { recursive: true });
    }
    writeFileSync(inWork(`judge-${index + 1}.order.json`), JSON.stringify(order));
    await claude(`judge-${index + 1}`, root, judgePrompt(), { model: task.judge, flags: ['--tools', 'Read,Grep,Glob', '--allowedTools', 'Read', 'Grep', 'Glob', '--json-schema', JSON.stringify(GRADES)] });
    console.log(`judge ${index + 1}: ${resultOf(`judge-${index + 1}`)?.subtype ?? 'no result'}`);
  }));
}

/** The repo's own checks, compared with how they ended before, and reins' plan on the three copies: a violation counts whoever made it. */
async function checksOf(arm) {
  const root = inWork(arm);
  const before = readJson(inWork('checks-before.json'));
  const ran = Object.fromEntries(Object.entries(await repoChecks(arm)).map(([name, end]) => [name, end !== 'ok' && end === before[name] ? 'as before' : end]));
  const plan = inWork(`${arm}.plan`);
  rmSync(plan, { recursive: true, force: true });
  cpSync(root, plan, { recursive: true, filter: (source) => !/\/(node_modules|\.git)$/.test(source) });
  symlinkSync(inWork('reins/node_modules'), path.join(plan, 'node_modules'));
  if (arm !== 'reins') cpSync(inWork('reins/.reins'), path.join(plan, '.reins'), { recursive: true });
  try {
    execFileSync(path.join(root, '../reins/node_modules/.bin/reins'), ['check', '--json'], { cwd: plan, stdio: 'pipe', env: { ...process.env, CI: '1' } });
    ran['reins check'] = 'ok';
  } catch (error) {
    ran['reins check'] = `FAIL ${JSON.parse(String(error.stdout)).violations.filter(({ status, severity }) => status === 'new' && severity === 'error').map(({ rule, from, to }) => `${rule} ${from} → ${to}`).join('; ')}`;
  }
  rmSync(plan, { recursive: true, force: true });
  return ran;
}

async function report() {
  const grades = Array.from({ length: task.judges }, (_, index) => {
    const order = readJson(inWork(`judge-${index + 1}.order.json`));
    const { changes } = resultOf(`judge-${index + 1}`).structured_output;
    return Object.fromEntries(changes.map(({ change, ...grade }) => [order[LETTERS.indexOf(change)], grade]));
  });
  const summary = await Promise.all(ARMS.map(async (arm) => {
    const result = resultOf(arm);
    const { usage = {} } = result;
    const { patch, files } = changeOf(arm);
    return {
      arm, end: result.subtype, minutes: +(result.duration_ms / 60_000).toFixed(1), turns: result.num_turns, usd: +result.total_cost_usd.toFixed(2),
      tokens: { new: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0), cached: usage.cache_read_input_tokens ?? 0, written: usage.output_tokens ?? 0 },
      files: files.length, lines: patch.split('\n').filter((line) => /^[+-](?![+-])/.test(line)).length, refused: result.permission_denials?.length ?? 0, notes: notesReceived(arm), checks: await checksOf(arm),
      grades: grades.map((judged) => ({
        yes: judged[arm].items.filter(({ verdict }) => verdict === 'yes').length,
        not: judged[arm].items.filter(({ verdict }) => verdict !== 'yes').map(({ item, verdict, evidence }) => `${item} ${verdict}: ${evidence}`),
        defects: judged[arm].defects.map(({ severity, what, where }) => `${severity}: ${what} (${where})`),
      })),
    };
  }));
  writeFileSync(inWork('report.json'), `${JSON.stringify({ items: task.checklist.length, judgesUsd: +grades.map((_, index) => resultOf(`judge-${index + 1}`).total_cost_usd).reduce((sum, usd) => sum + usd, 0).toFixed(2), summary }, null, 2)}\n`);
  for (const { arm, minutes, turns, usd, tokens, files, lines, notes, checks, grades: judged } of summary) {
    console.log(`${arm.padEnd(8)} ${judged.map(({ yes, defects }) => `${yes}/${task.checklist.length}, ${defects.length} defects`).join(' · ')} · $${usd} · ${minutes} min · ${turns} turns · ${Math.round(tokens.new / 1000)}k new, ${Math.round(tokens.cached / 1000)}k cached, ${Math.round(tokens.written / 1000)}k written · ${files} files, ${lines} lines · notes: ${notes.join(', ') || 'none'} · ${Object.entries(checks).map(([name, end]) => `${name} ${end}`).join(', ')}`);
  }
  console.log(`Everything, with the evidence of each item: ${inWork('report.json')}`);
}

mkdirSync(workDir, { recursive: true });
for (const [name, step] of Object.entries(STEPS)) if (!asked.length || asked.includes(name)) await step();

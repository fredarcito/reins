// reins resume: what an agent needs to pick a task up again (after a compaction, a /clear or a new session):
// this session's task notebook, short summaries of the other open tasks on the branch, the files of the current task
// (since the commit on its triage line, or the branch diff) and the module notes of those files. It also tidies
// .reins/progress/: stale triage.log lines and old notebooks (notebooks.js).
// --hook is the Claude Code SessionStart hook that reins sync installs (matcher startup|compact|clear). Its text has a
// limit, so of the notes it only gives the purpose and traps: each whole note arrives with the first file of its module.
import { execFileSync } from 'node:child_process';
import { clipText, fitNotebook, matchesAny, noteDigest, scopeSignals, suggestLevel, taskState, textSize } from '@agentreins/core';
import { baseBranch, refExists } from '../base.js';
import { ARCHITECTURE_FILE, CliError, hookEventName, isGitRepo } from '../context.js';
import { buildImpactMapInBackground, readImporters } from '../impact-map.js';
import { branchTasks, cleanNotebooks, closeLandedTasks, finishedTasks, resolveTask, sessionId, taskName } from '../notebooks.js';
import { COMMAND_LIMIT, HOOK_LIMIT, listed, printedNotes } from '../notes-delivery.js';
import { agentRunning, forget, readerOf } from '../notes-seen.js';
import { loadNotes, readDoctorConfig, readDomains } from '../project.js';
import { cleanTriageLog, readTriage, taskFiles } from '../triage-log.js';

const MAX_FILES = 30;
const MAX_NOTES = 6;
const MAX_OTHERS = 5;
/** Most of the text the notebook and the list of files may take, so there is room for the notes. */
const NOTEBOOK_SHARE = 0.55;
const LIST_SHARE = 0.18;
/** Another task's goal and item in progress: enough to tell whether it is the one being asked for. */
const SUMMARY_SIZE = 200;
/** Kept for the last lines: the notes given only by name, and what did not fit. */
const LAST_LINES = 500;

export const options = { hook: { type: 'boolean' }, json: { type: 'boolean' }, base: { type: 'string' } };

export const help = `Usage: reins resume [--json] [--base <ref>]
       reins resume --hook

Prints what is needed to resume this session's task on the current branch: its progress notebook, a short line for
each other open task on the branch, the files the task changed (since the commit on its triage.log line; since
where the branch started, or the base branch, when it has none), and the module notes of those files. --base compares
with that branch instead. Run it at the start of a session or after the
context was compacted. An agent gets at most 25,000 bytes, what its client surely shows. It also tidies .reins/progress/: it closes the open tasks of other branches once all their
commits are in the base branch (merged), names the open tasks of this branch that look finished (every item done,
unchanged for 7 days) so you ask the person, and removes triage.log lines of deleted branches and of merged tasks,
notebooks closed more than 7 days ago, and open notebooks of branches deleted more than 7 days ago.
--hook is for the Claude Code SessionStart hook that reins sync installs: the same arrives as context when a session
starts, after /clear and after a compaction (prints nothing when there is nothing to resume). It takes at most 9,000
bytes, because clients cut longer texts: of the module notes, only the purpose and traps of the modules with most
changes, and the names of the others. Each whole note arrives when the agent opens a file of its module.`;

const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const quietly = (fn, fallback) => {
  try {
    return fn();
  } catch {
    return fallback; // housekeeping never stops a resume
  }
};

/**
 * Everything resume knows, no formatting.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 * @param {{ session?: string | null, today?: string, base?: string }} [opts] `session`: the hook payload's session id;
 *   `base`: --base
 */
export function gather(root, env, { session = null, today = new Date().toISOString().slice(0, 10), base: explicit } = {}) {
  const empty = { branch: null, notebook: null, guessed: false, coldDir: null, others: [], closed: [], removed: [], merged: [], finished: [], files: [], anchor: null, compared: null, warnings: [], notes: [], task: null, measured: null };
  if (!isGitRepo(root)) return empty;
  const branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  // tasks whose commits were merged are closed first: the triage log drops the lines that tell (cleanTriageLog below)
  const base = quietly(() => baseBranch(root, explicit, env), null);
  const landed = quietly(() => closeLandedTasks(root, base?.ref ?? null, today), { closed: [], failed: [] });
  const merged = landed.closed;
  const removed = quietly(() => cleanNotebooks(root, today), []);
  const who = { session: sessionId(env, session) };
  const tasks = branchTasks(root, branch);
  const { current, guessed, others, closed } = resolveTask(tasks, who);
  const finished = finishedTasks(tasks, today).map(taskName);
  let files = [];
  let anchor = null;
  let compared = null;
  /** @type {ReturnType<typeof taskState>} */
  let task = null;
  /** @type {string[]} */
  let warnings = [];
  try {
    if (!base) throw new Error('no base');
    warnings = [
      ...base.warnings,
      ...landed.failed.map((f) => `could not close task ${f.task} of branch ${f.branch}, merged (${f.error}); resume tries again next session.`),
    ];
    quietly(() => cleanTriageLog(root, base.ref, landed.failed));
    const { log } = readTriage(root, base.ref);
    task = log ? taskState(log.entries, branch) : null;
    const changed = taskFiles(root, log, branch, { explicit, env, base });
    ({ files, anchor } = changed);
    compared = changed.label;
  } catch {
    /* no commits yet */
  }
  // the modules this task changed most, first: what does not fit is left for when the agent opens their files
  const notes = loadNotes(root).notes
    .map((note) => ({ note, changed: files.filter((file) => matchesAny(file, note.paths)).length }))
    .filter(({ changed }) => changed > 0)
    .sort((one, other) => other.changed - one.changed)
    .map(({ note }) => note);
  // measured, never assumed: an untriaged branch with 31 files must not read as "fine for a small task" (DEV-8914)
  const measured = files.length ? quietly(() => measure(root, files), null) : null;
  return {
    ...empty,
    branch,
    notebook: current && { file: current.file, task: current.task, text: current.text.trim() },
    guessed,
    coldDir: current?.dir ?? null,
    others: others.map((t) => ({ task: taskName(t), ...t.summary })),
    closed: closed.map(taskName),
    removed,
    merged,
    finished,
    files,
    anchor,
    compared,
    warnings,
    notes,
    task,
    measured,
  };
}

/** The level the files suggest, with doctor.yml's thresholds. Null when no file counts (docs, tests, reins' own). */
function measure(root, files) {
  const thresholds = readDoctorConfig(root).triage;
  const signals = scopeSignals(files, readDomains(root, []), ARCHITECTURE_FILE, thresholds.not_counted, readImporters(root));
  if (!signals.files && !signals.architecture) return null;
  return suggestLevel(signals, thresholds);
}

/**
 * What resume says about the task's state when this session has no notebook: the instruction, measured, not a
 * reassurance. Null when there is nothing to do.
 */
function taskLine(g) {
  const name = g.task?.task ? ` ${g.task.task}` : '';
  if (!g.task) {
    if (!g.measured) return null;
    const { level, reasons } = g.measured;
    const plan = level === 'small' ? '' : ` It is ${level}: read .reins/core/policies/progress.md and keep a notebook (\`npx @agentreins/cli progress new <task>${level === 'large' ? ' --hot' : ''}\`).`;
    return `## Task level: not measured\nThe changes on ${g.branch} look ${level} (${reasons.join('; ')}) and no task was measured on this branch. Before continuing, run \`npx @agentreins/cli triage "<reason>" --files <paths>\` and state the level.${plan}`;
  }
  if (g.task.closed) return `The last task on ${g.branch}${name} was closed on ${g.task.date}. A new request is a new task: measure it with \`npx @agentreins/cli triage "<reason>" --files <paths>\`.`;
  if (g.task.level === 'small' || !g.measured) return null; // no counted change: nothing open to act on
  return `Task${name} is open (${g.task.level}) and has no notebook: create it with \`npx @agentreins/cli progress new <task>${g.task.level === 'large' ? ' --hot' : ''}\` and write its done criteria before continuing.`;
}

/** One or two lines for another session's task. */
const summaryLine = (t, size) =>
  `- ${t.task}${t.goal ? ` — ${clipText(t.goal, size)}` : ''}${t.inProgress ? `\n  in progress: ${clipText(t.inProgress, size)}` : ''} (updated ${t.updated ?? '?'})`;

/** Lines while they fit; the last one says how many are missing. */
function fittingLines(lines, maxLines, maxBytes) {
  let size = 0;
  const shown = lines.slice(0, maxLines).filter((line) => (size += textSize(line) + 1) <= maxBytes);
  return [...shown, ...(shown.length < lines.length ? [`- … and ${lines.length - shown.length} more`] : [])].join('\n');
}

/** A text of at most `limit` bytes, part by part. What does not fit is left out whole, and said at the end. */
function page(limit) {
  const parts = [];
  let left = limit - LAST_LINES;
  let missing = false;
  return {
    left: () => left,
    add(text) {
      const size = textSize(text) + 2;
      if (size > left) missing = true;
      else {
        parts.push(text);
        left -= size;
      }
    },
    text: (last) => [...parts, last, missing && 'Some of this did not fit: run `npx @agentreins/cli resume` to see all of it.'].filter(Boolean).join('\n\n'),
  };
}

/** The purpose and traps of the notes that fit in `room`, and the names of the others. */
function digests(notes, room) {
  const title = '## Module notes for those files\nOnly their purpose and traps: each whole note arrives when you open a file of its module.';
  let left = room - textSize(title) - 2;
  const given = [];
  const named = [];
  for (const note of notes) {
    const digest = `### ${note.file} (applies to ${listed(note.paths)})\n${noteDigest(note.body)}`;
    const size = textSize(digest) + 2;
    if (size > left) named.push(note.file);
    else {
      left -= size;
      given.push(digest);
    }
  }
  return {
    text: given.length ? [title, ...given].join('\n\n') : '',
    rest: named.length ? `Module notes that arrive when you open a file of their module: ${listed(named)}.` : '',
  };
}

/**
 * The text an agent reads. Null when there is nothing to resume.
 * @param {ReturnType<typeof gather>} g
 * @param {{ limit?: number, agent?: ReturnType<typeof agentRunning> | null }} [options] `limit`: most bytes; `agent`:
 *   who runs the command and gets the notes whole, null for the hook
 */
export function render(g, { limit = Infinity, agent = null } = {}) {
  if (!g.branch || (!g.notebook && !g.files.length && !g.others.length && !g.removed.length && !g.merged.length && !g.finished.length && !g.warnings.length)) return null;
  const { add, left, text } = page(limit);
  /** A list of the page, shorter when there is little room left: a part of it says more than nothing. */
  const list = (names) => fittingLines(names.map((name) => `- ${name}`), MAX_FILES, Math.min(limit * LIST_SHARE, left() - LAST_LINES));
  add(`Context to resume the work on branch ${g.branch} (from reins resume). Read it before continuing.`);
  if (g.notebook) {
    const name = g.notebook.task ? `task ${g.notebook.task}` : 'notebook';
    const notebook = fitNotebook(g.notebook.text, limit * NOTEBOOK_SHARE);
    const cut = notebook.missing ? `\n\n(${notebook.missing} lines left out or cut to fit, finished items first. The whole notebook: ${g.notebook.file})` : '';
    add(`## Your ${name}: ${g.notebook.file}\nResume from its "Next step"; keep it updated with \`npx @agentreins/cli progress\`.\n\n${notebook.text}${cut}`);
    if (g.coldDir) add(`Decisions, verification and reports of this task: ${g.coldDir}/ (read them when needed).`);
    if (g.guessed) {
      add(`This session has not claimed this task: it was picked because it is the ${g.notebook.task ? 'only open task' : 'older one-per-branch notebook'}. If the request is a different task, create a new one with \`npx @agentreins/cli progress new <task>\`.`);
    }
  } else if (!g.others.length) {
    const line = taskLine(g);
    if (line) add(line);
  }
  if (g.others.length) {
    const shown = g.others.slice(0, MAX_OTHERS).map((t) => summaryLine(t, limit === Infinity ? Infinity : SUMMARY_SIZE));
    if (g.others.length > MAX_OTHERS) shown.push(`- … and ${g.others.length - MAX_OTHERS} more`);
    add(`## Other open tasks on this branch (other sessions' work: read them, never edit them)\n${shown.join('\n')}${g.closed.length ? `\nDone: ${listed(g.closed)}.` : ''}`);
    if (!g.notebook) {
      add('No task chosen for this session yet. If the request continues one of these tasks, continue it: pass `--task <name>` to `npx @agentreins/cli progress` (its first edit claims it; `show` only reads). If it is new, create one with `npx @agentreins/cli progress new <task>`. If it overlaps one of them, or it is unclear, ask the person first.');
    }
  }
  if (g.files.length) {
    const title = g.anchor ? `Files changed by the current task, since ${g.anchor.slice(0, 7)}` : 'Files changed on this branch';
    add(`## ${title} (${g.files.length})\n${list(g.files)}${!g.anchor && g.compared ? `\nCompared with ${g.compared}.` : ''}`);
  }
  for (const w of g.warnings) add(`Warning: ${w}`);
  if (g.finished.length) {
    add(`## Tasks that look finished\n${list(g.finished)}\nEvery item is done or dropped and the notebook has not changed for 7 days, but the task is still open. Ask the person whether it is done; if so, close it with \`npx @agentreins/cli progress close --task <name>\` (it checks the done steps).`);
  }
  for (const m of g.merged) add(`Closed task ${m.task} of branch ${m.branch}: ${m.evidence}. Nothing to do; reins deletes its notebook 7 days from now.`);
  for (const r of g.removed) add(`Removed the open notebook of task ${r.task}: branch ${r.branch} no longer exists and the notebook had not changed for 7 days.`);
  if (!g.notes.length) return text('');
  if (!agent) {
    const { text: given, rest } = digests(g.notes, left());
    if (given) add(given);
    return text(rest);
  }
  const whole = printedNotes(g.notes.slice(0, MAX_NOTES).map((note) => ({ note, targets: [] })), { ...agent, has: () => false }, left());
  if (whole.text) add(`## Module notes for those files (follow them)\n\n${whole.text}`);
  const others = g.notes.slice(MAX_NOTES).map((note) => note.file);
  return text(others.length ? `Also read: ${listed(others)}.` : '');
}

/**
 * The SessionStart hook. Exported for tests.
 * @param {string} root
 * @param {any} input hook JSON (session_id, source: startup | resume | clear | compact)
 * @param {NodeJS.ProcessEnv} env
 * @returns {string | null}
 */
export function hookResponse(root, input, env, today) {
  // first of all: after a compaction or a /clear the notes are no longer in the context, whatever fails below
  if (input?.source === 'compact' || input?.source === 'clear') forget(root, readerOf(input));
  const session = typeof input?.session_id === 'string' ? input.session_id : null;
  const text = render(gather(root, env, { session, today }), { limit: HOOK_LIMIT });
  if (!text) return null;
  return JSON.stringify({ hookSpecificOutput: { hookEventName: hookEventName(input?.hook_event_name, 'SessionStart'), additionalContext: text } });
}

async function readStdin() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

/** @param {{ root: string, values: Record<string, any>, out: (s: string) => void, env?: NodeJS.ProcessEnv, stdin?: string, today?: string }} ctx */
export async function resume(ctx) {
  const { root, values, out } = ctx;
  const env = ctx.env ?? process.env;
  if (values.hook) {
    try {
      const raw = ctx.stdin ?? (await readStdin());
      const hookRoot = env.CLAUDE_PROJECT_DIR || root;
      const input = JSON.parse(raw || '{}');
      // a fresh graph per session (not per compaction); only from Claude Code, which always sets CLAUDE_PROJECT_DIR
      if (env.CLAUDE_PROJECT_DIR && input?.source !== 'compact') buildImpactMapInBackground(hookRoot);
      const response = hookResponse(hookRoot, input, env, ctx.today);
      if (response) out(response);
    } catch {
      /* never break the session start */
    }
    return 0;
  }
  if (values.base && isGitRepo(root) && !refExists(root, values.base)) throw new CliError(`Base ref "${values.base}" not found.`);
  const g = gather(root, env, { today: ctx.today, base: values.base });
  if (values.json) {
    const { branch, notebook, guessed, coldDir, others, closed, removed, merged, finished, files, anchor, compared, warnings, notes, task, measured } = g;
    out(JSON.stringify({ branch, notebook, guessed, coldDir, others, closed, removed, merged, finished, files, anchor, compared, warnings, notes, task, measured }, null, 2));
    return 0;
  }
  const session = sessionId(env);
  const agent = agentRunning(root, { session, argv: ctx.argv, piped: ctx.piped });
  out(render(g, { limit: session ? COMMAND_LIMIT : Infinity, agent }) ?? `Nothing to resume${g.branch ? ` on ${g.branch}` : ''}: no progress notebook and no changes on this branch.`);
  return 0;
}

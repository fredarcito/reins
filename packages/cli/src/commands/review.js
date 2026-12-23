// reins review: collects the change (diff + checklist + notes) and hands it to an executor.
// "print" (default) prints a prompt any agent can use and calls nothing. "opencode" runs the AI review through
// opencode headless when .reins/review/config.yml exists (review/run.js); reins itself never calls a provider.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { notesFor } from '@agentreins/core';
import { CliError, isGitRepo, isOtherRepo } from '../context.js';
import { loadNotes, readText } from '../project.js';
import { readTemplate } from '../templates.js';
import { comparison } from '../base.js';
import { buildPrMap } from '../pr-map.js';
import { reviewWithOpencode } from '../review/run.js';
import { CONFIG_FILE } from '../review/config.js';
import { parseMarker, unquoteGitPath } from '../review/marker.js';

/** A name git still quotes with quotepath off (a `"`, a tab or a newline in it). */
const unquoted = (name) => (name.startsWith('"') && name.endsWith('"') ? unquoteGitPath(name.slice(1, -1)) : name);
import { renderFindingsList } from '../review/render.js';

export const CHECKLIST_FILE = '.reins/review/checklist.md';
export const CORE_CHECKLIST_FILE = '.reins/core/review/checklist.md';

/**
 * Items of the base checklist in a wording a published reins version shipped and a later one changed. A team copy made
 * from that version holds the old line; it is the base's item, not the team's. When an item of
 * templates/.reins/core/review/checklist.md is reworded after a release, add its old line here.
 */
export const FORMER_BASE_ITEMS = [];

/**
 * The review checklist: reins' base one, then the team's own items from .reins/review/checklist.md. The team's file adds
 * to the base instead of replacing it, so improvements to the base reach every repo; lines it copied from the base
 * (an older full copy, in the current or a former wording) are left out so nothing is listed twice.
 * @param {string} root
 * @param {string[]} [formerItems]
 */
export function reviewChecklist(root, formerItems = FORMER_BASE_ITEMS) {
  const base = readText(root, CORE_CHECKLIST_FILE) ?? readTemplate(CORE_CHECKLIST_FILE);
  const team = readText(root, CHECKLIST_FILE);
  if (!team?.trim()) return base;
  const baseLines = new Set([...base.split('\n'), ...formerItems].map((line) => line.trim()).filter(Boolean));
  const extra = team
    .split('\n')
    .filter((line) => !baseLines.has(line.trim()) && !/^#\s/.test(line.trim()))
    .join('\n')
    .replace(/^\n+|\s+$/g, ''); // blank lines around it, never the first item's indentation
  return extra ? `${base.trimEnd()}\n\n## This team's checklist\n\n${extra}\n` : base;
}
const DEFAULT_MAX_BYTES = 200_000;

/**
 * Executors receive the collected change and do something with it. Register new ones here.
 * @typedef {{ base: string, label: string, files: string[], diff: string, checklist: string,
 *   notes: { file: string, body: string, applies: string[] }[] }} Collected
 * @type {Record<string, { description: string, run: (collected: Collected, ctx: any) => Promise<number> | number }>}
 */
export const EXECUTORS = {
  print: {
    description: 'Print the prompt (default)',
    run: (c, { out, values }) => {
      const maxBytes = values['max-bytes'] === undefined ? DEFAULT_MAX_BYTES : Number(values['max-bytes']);
      out(buildReviewPrompt({ diff: c.diff, files: c.files, checklist: c.checklist, notes: c.notes, base: c.label, maxBytes }));
      return 0;
    },
  },
  opencode: { description: `AI review through opencode, two passes, incremental (needs ${CONFIG_FILE})`, run: (c, ctx) => reviewWithOpencode(ctx, c) },
};

export const options = {
  base: { type: 'string' },
  executor: { type: 'string' },
  'max-bytes': { type: 'string' },
  map: { type: 'boolean' },
  previous: { type: 'string' },
  full: { type: 'boolean' },
  json: { type: 'boolean' },
  findings: { type: 'string' },
  dismissed: { type: 'string' },
};

export const help = `Usage: reins review [--base <ref>] [--max-bytes <n>] [--executor print]
       reins review --executor opencode [--base <ref>] [--previous <file>] [--dismissed <file>] [--full] [--json]
       reins review --findings <file> [--json]
       reins review --map [--base <ref>]

Builds a review prompt with the diff of this branch (committed and uncommitted, untracked files included),
the review checklist (reins' base one plus the team's ${CHECKLIST_FILE}) and the module notes of the touched paths, and prints it. Paste it into any agent, or pipe it.
The default executor calls no API. Executors available: ${Object.keys(EXECUTORS).join(', ')}.

--executor opencode runs the AI review: opencode headless (read-only) with the models of ${CONFIG_FILE}, a find pass
and a verify pass, and prints the summary comment (Markdown, starting with its marker; --json for the findings and usage).
--previous <file> is the body of the last summary comment: only files whose diff changed since then are reviewed and the
findings still open are re-checked. --dismissed <file> (JSON: [{"id", "reason"}]) lists findings a person closed
(their thread resolved, with the reason): they leave the open list for good. --full reviews everything. Exit 2 when it is not configured, opencode is missing or
the review did not complete (the comment says why). With --json the output also carries the inline comments to post
(one GitHub review) and the ids of the findings whose threads can be resolved.

--findings <file> reads a summary comment saved to a file and lists its open findings for the coding agent (--json: as JSON).

--map prints instead the architecture map comment of this branch (what CI posts on pull requests): new and removed
dependencies between domains, violations, reach. It compares with the merge base through a temporary git worktree.
Exit code 0 even with violations (check is the gate), 2 when it could not run.`;

// core.quotepath=off: non-ASCII names stay readable (`café.js`, not `"caf\303\251.js"`) in diffs and name lists
const git = (root, args) => execFileSync('git', ['-c', 'core.quotepath=off', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });

/**
 * @param {{ diff: string, files: string[], checklist: string, notes: { file: string, body: string }[], base: string, maxBytes: number }} d
 */
export function buildReviewPrompt(d) {
  const truncated = Buffer.byteLength(d.diff) > d.maxBytes;
  const diff = truncated ? `${Buffer.from(d.diff).subarray(0, d.maxBytes).toString()}\n… [diff truncated at ${d.maxBytes} bytes; review the rest file by file]` : d.diff;
  return [
    '# Code review request',
    '',
    'You are reviewing a change that is not committed yet. Do not edit files and do not commit.',
    'Go through the checklist item by item, then list findings, most important first: file and line, what is wrong, why it matters, suggested fix.',
    'Finish with the checklist items that pass and anything you could not verify.',
    '',
    `## Files changed (${d.files.length}, compared to ${d.base})`,
    '',
    ...d.files.map((f) => `- ${f}`),
    '',
    '## Checklist',
    '',
    d.checklist.trim(),
    '',
    ...(d.notes.length ? ['## Module notes for these paths', '', ...d.notes.flatMap((n) => [`### ${n.file}`, '', n.body, ''])] : []),
    '## Diff',
    '',
    '```diff',
    diff.trimEnd(),
    '```',
    '',
  ].join('\n');
}

/** @param {{ root: string, values: Record<string, any>, out: (s: string) => void, env?: NodeJS.ProcessEnv }} ctx */
export async function review(ctx) {
  const { root, values, out } = ctx;
  if (values.findings !== undefined) {
    const file = path.resolve(ctx.cwd ?? root, values.findings);
    if (!existsSync(file)) throw new CliError(`--findings: file not found: ${values.findings}`);
    const state = parseMarker(readFileSync(file, 'utf8'));
    if (!state) throw new CliError('--findings: no reins review marker in that file (save the body of the "reins review" comment).');
    out(values.json ? JSON.stringify(state.open, null, 2) : renderFindingsList(state));
    return 0;
  }
  const executor = EXECUTORS[values.executor ?? 'print'];
  if (!executor) throw new CliError(`Unknown executor "${values.executor}". Available: ${Object.keys(EXECUTORS).join(', ')}.`);
  if ((values.previous || values.full || values.json || values.dismissed) && values.executor !== 'opencode') throw new CliError('--previous, --dismissed, --full and --json go with --executor opencode.');
  const maxBytes = values['max-bytes'] === undefined ? DEFAULT_MAX_BYTES : Number(values['max-bytes']);
  if (!Number.isInteger(maxBytes) || maxBytes < 1000) throw new CliError('--max-bytes must be a whole number ≥ 1000.');
  if (!isGitRepo(root)) throw new CliError('reins review needs a git repository.');
  if (values.base) {
    try {
      git(root, ['rev-parse', '--verify', '--quiet', `${values.base}^{commit}`]);
    } catch {
      throw new CliError(`Base ref "${values.base}" not found.`);
    }
  }

  if (values.map) {
    let result;
    try {
      result = await buildPrMap(ctx);
    } catch (e) {
      if (e instanceof CliError) throw e;
      throw new CliError(`reins review --map could not run: ${e.message}`); // exit 2, never a stack trace
    }
    const { markdown, warnings } = result;
    for (const w of warnings) ctx.err?.(`! warning  ${w}`);
    out(markdown.trimEnd());
    return 0;
  }
  const cmp = comparison(root, { explicit: values.base, env: ctx.env });
  if (values.base && !cmp.commit) throw new CliError(`Could not compare with "${values.base}": the ref was not found or shares no history with HEAD.`);
  for (const w of cmp.warnings) ctx.err?.(`! warning  ${w}`);
  const base = cmp.commit ?? 'HEAD';
  const label = cmp.commit ? cmp.label : 'HEAD';
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard']).split('\n').filter((f) => f && !isOtherRepo(f) && !f.startsWith('.reins/progress/') && !f.startsWith('.reins/backlog/'));
  let diff = git(root, ['diff', base]);
  for (const f of untracked) {
    try {
      diff += git(root, ['diff', '--no-index', '--', '/dev/null', f]);
    } catch (e) {
      diff += e.stdout ?? ''; // `git diff --no-index` exits 1 when files differ
    }
  }
  const files = [...new Set([...git(root, ['diff', '--name-only', base]).split('\n').filter(Boolean).map(unquoted), ...untracked])].sort();
  if (!files.length) {
    out(`No changes compared to ${label}: nothing to review.`);
    return 0;
  }
  const checklist = reviewChecklist(root);
  const notes = loadNotes(root)
    .notes.map((n) => ({ ...n, applies: files.filter((f) => notesFor(f, [n]).length) }))
    .filter((n) => n.applies.length);
  return executor.run({ base, label, files, diff, checklist, notes }, ctx);
}

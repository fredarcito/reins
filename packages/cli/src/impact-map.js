// The impact map: for every file other code imports, how many files import it and the minimum task level if a
// change breaks them (the numbers `reins impact` prints). Built once per session in the background (resume --hook
// starts `reins impact --map`) because the graph takes seconds on large repos; the notes hook reads it in
// milliseconds and warns when a shared file is touched under a lower declared level.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS, parseTriageLog, scopeSignals, suggestLevel, taskAnchor } from '@agentreins/core';
import { ARCHITECTURE_FILE, REINS_DIR } from './context.js';
import { writeFileAtomic } from './local-state.js';
import { readDoctorConfig, readText } from './project.js';
import { TRIAGE_LOG } from './triage-log.js';
import { branchTasks, resolveTask } from './notebooks.js';

export const IMPACT_MAP = `${REINS_DIR}/progress/.impact-map.json`;

/**
 * @typedef {{ consumers: number, domains: string[], importers: string[], level: string, reasons: string[] }} ImpactEntry
 */

/**
 * Who imports each file: direct edges and imports through barrels (`uses`), never a file itself. Sorted, in the
 * shape `scopeSignals` takes.
 * @param {{ edges: { from: string, to: string }[], uses?: { from: string, to: string }[] }} graph
 * @returns {Record<string, string[]>}
 */
export function importersOf(graph) {
  /** @type {Map<string, Set<string>>} */
  const importers = new Map();
  for (const edge of [...graph.edges, ...(graph.uses ?? [])]) {
    if (edge.from === edge.to) continue;
    if (!importers.has(edge.to)) importers.set(edge.to, new Set());
    /** @type {Set<string>} */ (importers.get(edge.to)).add(edge.from);
  }
  return Object.fromEntries([...importers].sort(([a], [b]) => (a < b ? -1 : 1)).map(([file, from]) => [file, [...from].sort()]));
}

/**
 * Impact of every imported file, from the graph `check` uses. Same counting as `reins impact`: importers outside the
 * file, direct or through barrels (`uses`); the level of the file plus its importers.
 * @param {string} root
 * @param {{ edges: { from: string, to: string }[], uses?: { from: string, to: string }[] }} graph
 * @param {{ name: string, paths: string[], publicApi: string[] }[]} domains
 * @returns {Record<string, ImpactEntry>}
 */
export function impactMap(root, graph, domains) {
  const importers = importersOf(graph);
  const thresholds = readDoctorConfig(root).triage;
  /** @type {Record<string, ImpactEntry>} */
  const out = {};
  for (const [file, from] of Object.entries(importers)) {
    const { level, reasons } = suggestLevel(scopeSignals([file, ...from], domains, ARCHITECTURE_FILE, [], importers), thresholds);
    out[file] = { consumers: from.length, domains: scopeSignals(from, domains, ARCHITECTURE_FILE).domains, importers: from, level, reasons };
  }
  return out;
}

/**
 * The importers of every file, from the session's impact map, for `scopeSignals`: a public API file that only its
 * domain and its mount point import is then medium instead of large. Null without a map, with an unreadable one, or
 * with one written before maps listed importers: every public API then counts as shared.
 * @param {string} root
 * @returns {Record<string, string[]> | null}
 */
export function readImporters(root) {
  try {
    /** @type {Record<string, ImpactEntry>} */
    const files = JSON.parse(readFileSync(path.join(root, IMPACT_MAP), 'utf8')).files;
    const entries = Object.entries(files);
    if (!entries.every(([, entry]) => Array.isArray(entry.importers))) return null;
    return Object.fromEntries(entries.map(([file, entry]) => [file, entry.importers]));
  } catch {
    return null;
  }
}

/** Writes the map; `reins impact --map`. */
export function writeImpactMap(root, map) {
  writeFileAtomic(path.join(root, IMPACT_MAP), JSON.stringify({ files: map }));
}

/**
 * Starts `reins impact --map` detached, so the session start does not wait for the graph. Never throws.
 * @param {string} root
 */
export function buildImpactMapInBackground(root) {
  try {
    const bin = fileURLToPath(new URL('./bin.js', import.meta.url));
    spawn(process.execPath, [bin, 'impact', '--map'], { cwd: root, detached: true, stdio: 'ignore' }).unref();
  } catch {
    /* no map this session: the notes hook stays silent about impact */
  }
}

const rank = (level) => LEVELS.indexOf(level);

/**
 * The level declared for the current task of the branch: the highest among the lines that share the latest
 * line's start commit (the same window doctor uses), or the latest line's when it has none. Null without a line.
 * With a `session`, only that session's task counts: the lines that name the task it claimed (`task:`), else the
 * session's latest line when it names no task (a triage just before `progress new`, or a small task with no
 * notebook). So neither a level another session declared on the same branch nor one this session measured for an
 * earlier task passes for this one. Null when
 * the session has measured nothing yet. A branch whose lines carry no `session:` at all (written by an older
 * reins, or by hand) keeps the branch-wide answer.
 * @param {string} root
 * @param {string | null} [session]
 */
export function declaredLevel(root, session = null) {
  const text = readText(root, TRIAGE_LOG);
  if (!text) return null;
  let branch;
  try {
    branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
  const highest = (entries) => entries.reduce((best, entry) => (rank(entry.level) > rank(best) ? entry.level : best), 'small');
  const onBranch = parseTriageLog(text).entries.filter((entry) => entry.branch === branch);
  if (session && onBranch.some((entry) => entry.session)) {
    const owned = resolveTask(branchTasks(root, branch), { session });
    const task = owned.guessed ? null : owned.current?.task ?? null;
    const ofTask = task === null ? [] : onBranch.filter((entry) => entry.task === task);
    if (ofTask.length) return highest(ofTask);
    const latest = onBranch.filter((entry) => entry.session === session).at(-1);
    return latest && latest.task === null ? latest.level : null;
  }
  if (!onBranch.length) return null;
  const anchor = taskAnchor(onBranch, branch);
  return highest(anchor ? onBranch.filter((entry) => entry.commit === anchor) : [onBranch[onBranch.length - 1]]);
}

/**
 * What the notes hook says before an edit when this session has not measured its task: once per session, so the
 * agent runs `reins triage --files` before changing code, whatever file it starts with (new files included).
 * Null when the level is known, the session is unknown, or the files are reins' own state.
 * @param {string} root
 * @param {string | null} session
 * @param {string[]} files repo-relative, the ones of one call
 * @returns {{ text: string, key: string } | null}
 */
export function untriagedHint(root, session, files) {
  if (!session || files.every((file) => file.startsWith(`${REINS_DIR}/`))) return null;
  if (declaredLevel(root, session) !== null) return null;
  return {
    text: 'No level is measured for this task yet: before editing code, run `npx @agentreins/cli triage "<reason>" --files <paths you expect to touch>`, then state the level reins measured and why, in one line. Don\'t give a level yourself, only raise it.',
    key: 'untriaged:edit',
  };
}

/**
 * What the notes hook says about a shared file, or null: only when the file has importers and the task has no
 * declared level, or one lower than the minimum. Silent without a map. `key` is what the hook delivers once per
 * session: one per minimum level when the agent opens a shared file, and one more when it changes one. One per file was
 * noise: in one session, two subagents that were only reading got 18 (VERIFIED P18).
 * @param {string} root
 * @param {string[]} files repo-relative, the ones of one call: a Codex patch can change several, and the one that needs
 *   the highest level counts
 * @param {string | null} [session] the hook's session: its own task's level, see declaredLevel
 * @param {boolean} [changes] whether the call changes them
 * @returns {{ text: string, key: string } | null}
 */
export function impactHint(root, files, session = null, changes = false) {
  const abs = path.join(root, IMPACT_MAP);
  if (!existsSync(abs)) return null;
  /** @type {Record<string, ImpactEntry>} */
  const map = JSON.parse(readFileSync(abs, 'utf8')).files ?? {};
  const [file] = files.filter((candidate) => map[candidate]).sort((one, other) => rank(map[other].level) - rank(map[one].level));
  if (!file) return null;
  const entry = map[file];
  const declared = declaredLevel(root, session);
  if (declared && rank(declared) >= rank(entry.level)) return null;
  // nothing measured, and it may well be small: untriagedHint asks to measure it, and this would add nothing
  if (!declared && changes && entry.level === 'small') return null;
  const who = `imported by ${entry.consumers} file${entry.consumers === 1 ? '' : 's'}${entry.domains.length ? ` (domains: ${entry.domains.join(', ')})` : ''}`;
  const head = `Impact of changing ${file} (from reins impact): ${who}. Minimum level if the change breaks its importers: ${entry.level} (${entry.reasons.join('; ')}).`;
  const action = declared
    ? `This task is declared ${declared}. Before editing it: tell the person the task is ${entry.level}, run \`npx @agentreins/cli triage ${entry.level} "<reason>"${entry.level === 'large' ? '' : ` --files ${file}`}\`${entry.level === 'large' ? ' and present the plan; wait for confirmation' : ''}. Run \`npx @agentreins/cli impact ${file}\` for the details.`
    : `No level is declared for this task yet: triage it first (\`npx @agentreins/cli triage "<reason>" --files <paths you expect to touch>\`); it is at least ${entry.level}.`;
  return { text: `${head}\n${action}`, key: `impact:${changes ? 'change' : 'open'}:${declared ?? 'untriaged'}:${entry.level}` };
}

// reins check: architecture rules + adapter rules + integrity, compared with the baseline.
// Exit codes: 0 = no new errors, 1 = new errors, 2 = could not run (config, adapter, usage).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseDocument } from 'yaml';
import {
  CORE_RULES, adapterNamesOf, parseConfig, ConfigError, runCheck, normalizeGraph, validateEdges,
  alreadyIn, parseBaseline, emptyBaseline, createBaseline, serializeBaseline, checkIntegrity, planFit, formatText, formatJson,
} from '@agentreins/core';
import { resolveAdapter } from '../adapter.js';
import { comparison } from '../base.js';
import { ARCHITECTURE_FILE, BASELINE_FILE, CliError, installedCheckout, isGitRepo, otherCheckoutsInside, pathArgument } from '../context.js';
import { isSynced, sync as runSync, MANIFEST_FILE } from '../sync/index.js';
import { recordCaught } from '../caught.js';
import { computeCoverage, formatCoverage } from '../coverage.js';
import { conventions, presetsOf } from '../init/conventions.js';
import { indexNames, linkMissing, stagedChange, withStagedCopy } from '../staged.js';
import { doctorResult, readyToClose } from './doctor.js';

export const options = {
  staged: { type: 'boolean' },
  files: { type: 'string', multiple: true },
  json: { type: 'boolean' },
  base: { type: 'string' },
  'update-baseline': { type: 'boolean' },
  verbose: { type: 'boolean' },
  coverage: { type: 'boolean' },
};

export const help = `Usage: reins check [options]

Checks the architecture rules of .reins/architecture.yml. Only violations that are not in
.reins/baseline.json fail (exit code 1).

Options:
  --staged             Check what \`git commit\` is about to record: the staged content, not the files on disk. Only
                       reports violations involving staged files (what the pre-commit hook runs)
  --files <a,b>        Only report violations involving these files. Repeatable
  --json               JSON output for agents and tools
  --base <ref>         Compare the integrity rule with this branch (default: where this branch started, then
                       $REINS_BASE, $GITHUB_BASE_REF, base: in architecture.yml, origin/HEAD, origin/main, main)
  --update-baseline    Write the current violations to baseline.json (review the diff before committing)
  --verbose            Also list violations already in the baseline
  --coverage           Show what the plan covers instead of checking: files per layer and domain, folders outside
                       every layer, imports between layers, exceptions and the baseline (with --json too)`;

/**
 * @typedef {{ adapter: import('@agentreins/core/contract').Adapter, packageName: string }} LoadedAdapter
 */

/**
 * Loads config + adapters and computes every violation. Shared by `check`, `init`, `impact`, `notes` and the PR map.
 * @param {string} root
 * @param {{ searchPaths?: string[] }} adapterOpts
 * @param {{ configText?: string, folder?: string, entries?: import('../staged.js').IndexEntry[], loaded?: LoadedAdapter[], config?: import('@agentreins/core').Config }} [over]
 *   `configText`: use this architecture.yml text instead of the file. `folder` + `entries`: analyze this copy of what is
 *   staged (its plan, its files) with the adapters installed in `root`. `loaded` + `config`: analyze `root` with adapters and config
 *   that are already loaded (the PR map's base checkout must use the head's adapters, never the ones inside the checkout)
 * @returns {Promise<{ config: import('@agentreins/core').Config, loaded: LoadedAdapter[], graph: ReturnType<typeof normalizeGraph>, extra: any[] }>}
 */
export async function analyze(root, adapterOpts, over = {}) {
  const otherCheckouts = otherCheckoutsInside(root);
  if (over.loaded && over.config) return analyzeWith(root, over.loaded, over.config, otherCheckouts);
  const folder = over.folder ?? root;
  const file = path.join(folderWith(ARCHITECTURE_FILE, folder, root), ARCHITECTURE_FILE);
  if (over.configText === undefined && !existsSync(file)) {
    throw new CliError(`${ARCHITECTURE_FILE} not found. Run \`reins init\` to draft it.`);
  }
  const text = over.configText ?? readFileSync(file, 'utf8');
  let config;
  const loaded = [];
  try {
    const names = adapterNamesOf(parseYaml(text));
    if (!names.length) parseConfig(text, { file: ARCHITECTURE_FILE }); // reports the missing or invalid adapter key properly
    for (const name of names) loaded.push(await resolveAdapter(root, name, adapterOpts));
    config = parseConfig(text, { file: ARCHITECTURE_FILE, knownRules: knownRulesOf(loaded) });
    checkPreset(config, loaded);
  } catch (e) {
    if (e instanceof ConfigError) throw new CliError(e.message);
    throw e;
  }
  const problems = [];
  if (folder !== root) {
    // this checkout first: what a tool generated here (aliases) is of this branch. What it lacks comes from where the packages are
    for (const source of new Set([root, installedCheckout(root)])) {
      for (const { adapter } of loaded) problems.push(...((await adapter.prepareCheckout?.(folder, source))?.warnings ?? []));
    }
    problems.push(...linkMissing(root, folder, over.entries ?? []));
  }
  const analysis = await analyzeWith(folder, loaded, config, otherCheckouts);
  analysis.graph.warnings.unshift(...problems);
  return analysis;
}

/** `folder` when it has the file, else `root`: a plan or a baseline nobody has added to git yet is only on disk. */
const folderWith = (file, folder, root) => (existsSync(path.join(folder, file)) ? folder : root);

/** The architecture.yml text as plain data, or null when it is not valid YAML (parseConfig then reports why). */
function parseYaml(text) {
  try {
    return parseDocument(text).toJS();
  } catch {
    return null;
  }
}

/**
 * Core rules plus every adapter's rules. Two adapters declaring the same rule id would make `rules:` ambiguous.
 * @param {LoadedAdapter[]} loaded
 */
export function knownRulesOf(loaded) {
  const owner = new Map();
  for (const { adapter, packageName } of loaded) {
    for (const id of adapter.rules ?? []) {
      if (CORE_RULES.includes(id)) throw new CliError(`${packageName} declares rule "${id}", which is a core rule.`);
      if (owner.has(id)) throw new CliError(`${owner.get(id)} and ${packageName} both declare rule "${id}": a rule id must belong to one adapter.`);
      owner.set(id, packageName);
    }
  }
  return [...CORE_RULES, ...owner.keys()];
}

/**
 * With several adapters, `preset` reaches only the adapter that lists it, so a preset no adapter lists (a typo) would be
 * dropped silently. With one adapter, the adapter itself reports an unknown preset, as before.
 * @param {import('@agentreins/core').Config} config
 * @param {LoadedAdapter[]} loaded
 */
function checkPreset(config, loaded) {
  if (!config.preset || loaded.length < 2 || loaded.some(({ adapter }) => (adapter.presets ?? []).includes(config.preset))) return;
  const known = loaded.map(({ adapter }) => `${adapter.name}: ${(adapter.presets ?? []).join(', ') || 'none'}`).join('; ');
  throw new CliError(`${ARCHITECTURE_FILE}: preset "${config.preset}" is not a preset of any adapter (${known}).`);
}

/**
 * The config one adapter sees: `preset` names one adapter's preset, so the others don't get it, and `ignore` also has the
 * other checkouts of the repo.
 * @param {import('@agentreins/core/contract').Adapter} adapter
 * @param {import('@agentreins/core').Config} config
 * @param {string[]} otherCheckouts globs
 */
function configFor(adapter, config, otherCheckouts) {
  const own = { ...config, ignore: [...(config.ignore ?? []), ...otherCheckouts] };
  if (!config.preset || config.adapters.length < 2 || (adapter.presets ?? []).includes(config.preset)) return own;
  const { preset, ...rest } = own;
  return rest;
}

/**
 * Builds each adapter's graph, runs its own rules on its own graph, and merges the results for the core.
 * @param {string} root
 * @param {LoadedAdapter[]} loaded
 * @param {import('@agentreins/core').Config} config
 * @param {string[]} otherCheckouts globs
 */
async function analyzeWith(root, loaded, config, otherCheckouts) {
  const graph = { edges: [], files: [], entries: [], warnings: [], barrels: [], uses: [], names: [], dynamicLoads: [] };
  const extra = [];
  /** @type {{ name: string, files: string[] }[]} which adapter read which files (the PR map keeps languages apart) */
  const byAdapter = [];
  for (const { adapter, packageName } of loaded) {
    const own = configFor(adapter, config, otherCheckouts);
    let g;
    try {
      g = normalizeGraph(await adapter.graph(root, own));
    } catch (e) {
      throw new CliError(e.message);
    }
    const bad = validateEdges(g.edges);
    if (bad.length) throw new CliError(`${packageName} returned an invalid graph:\n${bad.map((p) => `  - ${p}`).join('\n')}`);
    for (const k of Object.keys(graph)) graph[k].push(...g[k]);
    byAdapter.push({ name: adapter.name, files: g.files });
    if (adapter.evaluate) extra.push(...(await adapter.evaluate(root, own, g)));
  }
  if (loaded.length > 1) for (const k of ['files', 'entries', 'barrels', 'warnings']) graph[k] = [...new Set(graph[k])];
  return { config, loaded, graph, extra, byAdapter };
}

/**
 * @param {string} root
 * @returns {{ baseline: import('@agentreins/core').Baseline, missing: boolean }} throws CliError when the file can't be parsed
 */
export function readBaseline(root) {
  const file = path.join(root, BASELINE_FILE);
  if (!existsSync(file)) return { baseline: emptyBaseline(), missing: true };
  try {
    return { baseline: parseBaseline(readFileSync(file, 'utf8')), missing: false };
  } catch (e) {
    throw new CliError(`${BASELINE_FILE}: ${e.message}`);
  }
}

/** After a passing check of the whole project: the close proposal when the doctor is clean too. Never throws. */
function readyAfterCheck(root, env) {
  if (env.CI) return null;
  try {
    const { result, state } = doctorResult(root, {}, env);
    return readyToClose(state, result.violations, env);
  } catch {
    return null;
  }
}

/** Parts of the plan named in one warning; the rest are counted (`--coverage` lists them all). */
const MAX_NAMED_PARTS = 5;

/**
 * What to say when a part of the plan has no files: its rules can't fail, so a pass would hide that nothing was checked.
 * @param {import('@agentreins/core').PlanFit} fit
 * @param {string[]} files every file the adapters read
 * @returns {string | null}
 */
export function planWarning({ active, covered, empty }, files) {
  if (!active) return null;
  if (!covered && !empty.length) {
    return files.length ? `${ARCHITECTURE_FILE} has no layers and no domains, so layer-direction and domain-boundary checked nothing. Add the ones this repo has, or turn both rules off.` : null;
  }
  if (!empty.length) return null;
  const named = empty.slice(0, MAX_NAMED_PARTS).map((part) => `${part.kind} "${part.name}" (${part.paths.join(', ')})`).join(', ');
  const parts = `${named}${empty.length > MAX_NAMED_PARTS ? ` and ${empty.length - MAX_NAMED_PARTS} more` : ''}`;
  return `${empty.length === 1 ? '1 part' : `${empty.length} parts`} of ${ARCHITECTURE_FILE} ${empty.length === 1 ? 'has' : 'have'} no files, so nothing in ${empty.length === 1 ? 'it' : 'them'} is checked: ${parts}. ` +
    'If a folder was renamed or moved, update its path there; `reins check --coverage` shows what each part covers.';
}

/**
 * Where `check` looks.
 * @typedef {object} Source
 * @property {string} folder        the repo, or a temporary copy of what is staged
 * @property {string[]} [files]     only report violations involving these
 * @property {import('../staged.js').IndexEntry[]} [entries]  what the commit will have: imports written in any other file are left out
 * @property {string[]} [changedOnDisk]  staged files that are different on disk
 * @property {string} [scope]       what the summary says was checked, when it was not everything
 * @property {string[]} [warnings]
 */

/**
 * @param {{ root: string, cwd: string, values: Record<string, any>, out: (s: string) => void, err: (s: string) => void,
 *   adapterSearchPaths?: string[], env?: NodeJS.ProcessEnv, today?: string }} ctx
 * @returns {Promise<number>}
 */
export async function check(ctx) {
  const { root, cwd, values, out } = ctx;
  if (!values.staged) {
    const files = values.files?.flatMap((f) => f.split(',')).map((f) => f.trim()).filter(Boolean).map((f) => pathArgument(root, cwd, f));
    if (values['update-baseline'] && files) throw new CliError('--update-baseline needs the whole project: run it without --files.');
    return checkFrom(ctx, { folder: root, files });
  }

  const other = ['files', 'update-baseline', 'coverage'].find((option) => values[option]);
  if (other) throw new CliError(`Use either --staged or --${other}, not both.`);
  const { files, entries, changedOnDisk } = stagedChange(root);
  if (!files.length && !values.json) {
    out('reins check: nothing staged to check.');
    return 0;
  }
  // the files on disk are faster, and they have what git ignores (generated code); they are right when they are as staged
  const onDisk = { folder: root, files, entries, scope: 'staged files only' };
  // a git worktree without packages is checked in the copy, which gets the main checkout's: without them the imports between
  // the packages of a monorepo lead nowhere, or to the main checkout's code
  if (!changedOnDisk.length && installedCheckout(root) === root) return checkFrom(ctx, onDisk);
  return withStagedCopy(root, entries.filter(({ leftOut }) => !leftOut), (folder, problem) => checkFrom(ctx, folder
    ? { folder, files, entries, changedOnDisk, scope: changedOnDisk.length ? 'staged files only, as they are staged: some are different on disk' : onDisk.scope }
    : { ...onDisk, warnings: [`What is staged could not be copied (${problem}), so the files on disk were checked${changedOnDisk.length ? ', and some are different' : ''}.`] }));
}

/**
 * What the commit will have: a file git ignores or nobody has staged is not part of it, only its importers are checked.
 * @param {{ graph: ReturnType<typeof normalizeGraph>, extra: any[] }} analysis
 * @param {string[]} files staged files
 * @param {import('../staged.js').IndexEntry[]} entries
 */
function onlyIndexed({ graph, extra }, files, entries) {
  const nameInIndex = indexNames(entries.map(({ file }) => file));
  const isIndexed = (file) => nameInIndex(file) !== null;
  const staged = new Set(files);
  const known = graph.files.filter(isIndexed);
  return {
    graph: { ...graph, files: known, edges: graph.edges.filter((edge) => isIndexed(edge.from)) },
    extra: extra.filter((violation) => isIndexed(violation.from)),
    // the disk may spell a staged name in another way
    files: [...new Set([...files, ...known.filter((file) => staged.has(nameInIndex(file)))])],
  };
}

/**
 * The generated files that are not as `sync` writes them. A commit is judged by what it will have: one that is old or
 * missing there counts, whatever the disk has.
 * @param {string} root
 * @param {import('../staged.js').IndexEntry[]} [entries] what the commit will have
 * @returns {Promise<{ divergences: string[], ignored: string[] }>}
 */
async function outOfSync(root, entries) {
  if (!entries) return runSync(root, { check: true });
  return withStagedCopy(root, entries.filter(({ file }) => isSynced(file)), (folder) => runSync(folder ?? root, { check: true, repo: root }));
}

/**
 * @param {Parameters<typeof check>[0]} ctx
 * @param {Source} source
 * @returns {Promise<number>}
 */
async function checkFrom(ctx, source) {
  const { root, values, out } = ctx;
  const { folder, entries } = source;
  const analysis = await analyze(root, { searchPaths: ctx.adapterSearchPaths }, { folder, entries });
  const { config, loaded } = analysis;
  const { graph, extra, files } = entries ? onlyIndexed(analysis, source.files, entries) : { ...analysis, files: source.files };
  const warnings = [...(source.warnings ?? []), ...graph.warnings];

  if (values.coverage) {
    const lang = conventions(presetsOf(loaded, root, config.preset).map((p) => p.preset));
    const coverage = computeCoverage(config, graph, readBaseline(root).baseline, lang);
    out(values.json ? JSON.stringify({ ...coverage, warnings }, null, 2) : formatCoverage(coverage));
    if (!values.json) for (const w of warnings) out(`! warning  ${w}`);
    return 0;
  }

  if (values['update-baseline']) {
    const { baseline: before } = readBaseline(root);
    const next = createBaseline(runCheck({ edges: graph.edges, config, baseline: emptyBaseline(), extra }).violations);
    writeFileSync(path.join(root, BASELINE_FILE), serializeBaseline(next));
    const old = new Set(before.violations.map((v) => v.key));
    const wasThere = alreadyIn(old);
    const now = new Set(next.violations.map((v) => v.key));
    const added = [...now].filter((key) => !wasThere(key)).length;
    const removed = [...old].filter((k) => !now.has(k)).length;
    out(`${BASELINE_FILE} updated: ${next.violations.length} violation(s) (+${added} frozen, -${removed} fixed).`);
    if (added) out('Frozen violations are debt: the integrity rule will flag the growth in the PR. Review the diff before committing.');
    return 0;
  }

  // every file, also the ones git ignores: a layer of generated code is not an empty one
  const fit = planFit(config, analysis.graph.files);
  const uncovered = planWarning(fit, analysis.graph.files);
  // a plan without layers or domains is no news in a commit: there, only the result line says it
  if (uncovered && (fit.empty.length || !entries)) warnings.push(uncovered);

  const { baseline, missing } = readBaseline(folderWith(BASELINE_FILE, folder, root));
  if (missing) warnings.push(`${BASELINE_FILE} not found: every violation counts as new. Run \`reins init\` or \`reins check --update-baseline\`.`);

  const integrityRule = config.rules.integrity;
  const integrity = [];
  if (integrityRule && integrityRule.severity !== 'off') {
    if (!isGitRepo(root)) warnings.push('Not a git repository: the integrity rule was skipped.');
    else {
      // the whole branch, like the pull request: never the task's triage line (a second task must not hide the first's changes)
      const cmp = comparison(root, { explicit: values.base, env: ctx.env });
      warnings.push(...cmp.warnings);
      const baseRef = values.base ?? cmp.ref;
      if (!cmp.commit && !baseRef) warnings.push('No base branch found (tried origin/HEAD, origin/main, main…): the integrity rule was skipped. Pass --base <ref>.');
      else integrity.push(...checkIntegrity({ repoRoot: root, currentRoot: folder, baseRef: baseRef ?? 'HEAD', since: cmp.commit ?? undefined, label: cmp.label, architectureFile: ARCHITECTURE_FILE, baselineFile: BASELINE_FILE, severity: /** @type {'error'|'warn'} */ (integrityRule.severity) }));
    }
  }

  // integrity of generated files: only once reins sync has been adopted (a manifest exists)
  const adopted = entries ? entries.some(({ file }) => file === MANIFEST_FILE) : existsSync(path.join(root, MANIFEST_FILE));
  if (integrityRule && integrityRule.severity !== 'off' && adopted) {
    const { divergences, ignored } = await outOfSync(root, entries);
    // gitignored generated files (say .claude/) are this machine's, not the PR's: a plain warning, and none in CI,
    // where nobody uses them and a findings line on every PR would teach people to skip integrity warnings, or for a
    // commit, which can't have them
    if (ignored.length && !entries && !ctx.env?.CI) {
      warnings.push(`${ignored.length} generated file(s) the repo gitignores are missing or out of date on this machine (${ignored[0]}${ignored.length > 1 ? ', …' : ''}): run \`npx @agentreins/cli sync --local\` (installing dependencies does it once \`reins sync\` has added it to package.json).`);
    }
    for (const d of divergences) {
      integrity.push({
        rule: 'integrity', severity: /** @type {'error'|'warn'} */ (integrityRule.severity), key: `integrity|generated|${d}`, from: MANIFEST_FILE,
        message: `Generated file out of sync: ${d}.`,
        fix: 'Run `reins sync` and commit the result. Edit the sources in .reins/, not the generated files.',
      });
    }
  }

  const result = runCheck({ edges: graph.edges, config, baseline, extra: [...extra, ...integrity], files });
  const found = result.violations.filter((violation) => violation.status === 'new' && violation.severity === 'error');
  // not without a baseline: there every violation counts as new, also the ones from before reins
  if (!missing) recordCaught(root, found, { inCommit: Boolean(entries), date: ctx.today ?? new Date().toISOString().slice(0, 10), env: ctx.env ?? process.env });
  if (values.json) out(formatJson(result, { warnings }));
  else {
    out(formatText(result, { verbose: values.verbose, warnings, scope: source.scope, uncovered: Boolean(uncovered) && !fit.covered }));
    const different = new Set(source.changedOnDisk);
    if (found.some(({ from, to, files: cycle = [] }) => [from, to, ...cycle].some((file) => different.has(file)))) {
      out('Already fixed on disk? Stage the fix with `git add` and commit again.');
    }
    if (result.ok && !files) {
      const ready = readyAfterCheck(root, ctx.env ?? process.env);
      if (ready) out(ready);
    }
  }
  return result.ok ? 0 : 1;
}

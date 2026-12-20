// reins impact <file-or-folder>: the reverse of scope. Before changing a shared file: which domains
// consume it, which imports bypass a public API, which violations already involve it, and the minimum
// task level if the change breaks its importers (same thresholds as `reins scope`).
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { emptyBaseline, impactOf, indirectConsumers, notesFor, runCheck, scopeSignals, suggestLevel } from '@agentreins/core';
import { ARCHITECTURE_FILE, CliError, toRepoPath } from '../context.js';
import { loadNotes, readDoctorConfig } from '../project.js';
import { analyze, readBaseline } from './check.js';
import { IMPACT_MAP, impactMap, importersOf, writeImpactMap } from '../impact-map.js';

export const options = { json: { type: 'boolean' }, map: { type: 'boolean' }, export: { type: 'string' } };
export const positionals = true;

export const help = `Usage: reins impact <file-or-folder> [--json]
       reins impact <file> --export <name> [--json]
       reins impact --map

What a change to one file (or everything under a folder) would reach, from the import graph:
the domains that consume it, which imports bypass a domain's public_api, which violations already
involve it, the notes to read first, and the minimum task level if the change breaks its importers
(same thresholds as \`reins scope\`).

--export <name> (experimental): only the importers that use that export of the file (\`default\` for
the default export), from the names in their import clauses, through barrels and namespace members
(\`ui.Card\`) too. Importers reins can't tell stay, marked as unknown. Then one more hop: the files that
use an export of those importers that depends on the changed one (when the adapter can tell).

Files that build an import path at run time, like import(\`../locales/\${x}\`), whose path covers the
target are listed as "maybe loaded by": the graph can't have that dependency.

--map writes ${IMPACT_MAP}: the importers count and minimum level of every imported file. The Claude
Code session hook builds it in the background; the notes hook uses it to warn when a shared file is touched
under a lower declared task level.`;

/** Direct consumers the second hop of `--export` asks the adapter about, at most (a widely used utility has hundreds). */
export const SECOND_HOP_LIMIT = 200;

/** "no domain" group of consumers, for the text output. */
const group = (g) => `${g.domain ?? 'no domain'} (${g.files.length})`;

/**
 * @param {{ root: string, cwd: string, values: Record<string, any>, positionals: string[], out: (s: string) => void,
 *   adapterSearchPaths?: string[] }} ctx
 * @returns {Promise<number>}
 */
export async function impact(ctx) {
  const { root, cwd, values, out } = ctx;
  if (values.map) {
    const { config, graph } = await analyze(root, { searchPaths: ctx.adapterSearchPaths });
    const map = impactMap(root, graph, config.domains);
    writeImpactMap(root, map);
    out(`Wrote ${IMPACT_MAP}: ${Object.keys(map).length} imported files.`);
    return 0;
  }
  if (ctx.positionals.length !== 1) {
    out(help);
    return 2;
  }
  const file = toRepoPath(root, cwd, ctx.positionals[0]).replace(/\/$/, '');
  const abs = path.join(root, file);
  if (!existsSync(abs)) throw new CliError(`"${file}" does not exist in the repo.`);
  const isFolder = statSync(abs).isDirectory();
  const exportName = values.export;
  if (exportName !== undefined && (isFolder || !exportName)) throw new CliError('--export needs a file and an export name, e.g. `reins impact src/lib/dates.ts --export formatDate`.');

  const { config, graph, extra, loaded } = await analyze(root, { searchPaths: ctx.adapterSearchPaths });
  const result = impactOf(file, graph.edges, config.domains, graph.uses, {
    dynamicLoads: graph.dynamicLoads,
    ...(exportName ? { names: graph.names, exportName } : {}),
  });
  const warnings = [...graph.warnings];
  const second = exportName ? await secondHop(root, loaded, file, exportName, result.consumers.map((consumer) => consumer.file), graph, config.domains) : null;

  // The files a breaking change would touch: the target, everyone who imports it, the second hop and the files that
  // may load it at run time.
  const reached = [...result.consumers, ...(second?.indirect ?? []), ...result.possible].map((consumer) => consumer.file);
  const files = result.targets.length ? [...new Set([...result.targets, ...reached])] : [file, ...reached];
  const thresholds = readDoctorConfig(root).triage;
  const signals = scopeSignals(files, config.domains, ARCHITECTURE_FILE, [], importersOf(graph));
  const suggestion = suggestLevel(signals, thresholds);
  const { notes: all } = loadNotes(root);
  const notes = [...new Set(files.flatMap((f) => notesFor(f, all).map((n) => n.file)))];

  // Violations whose from or to is the target (so its importers' imports of it count): the `check --files` filter.
  let baseline = emptyBaseline();
  try {
    baseline = readBaseline(root).baseline;
  } catch (e) {
    warnings.push(e.message);
  }
  const violations = runCheck({ edges: graph.edges, config, baseline, extra, files: [file, ...result.targets] }).violations;

  if (values.json) {
    out(JSON.stringify({
      file,
      folder: isFolder,
      owner: result.owner,
      targets: result.targets,
      consumers: result.consumers,
      ...(exportName
        ? { export: { name: exportName, experimental: true, dropped: result.dropped ?? [], indirect: second?.indirect ?? [], notFollowed: second?.notFollowed ?? [] } }
        : {}),
      possible: result.possible,
      domains: result.domains,
      publicApi: result.publicApi,
      crossings: result.crossings,
      violations: violations.map(({ rule, severity, status, from, to, message }) => ({ rule, severity, status, from, to, message })),
      notes,
      level: suggestion.level,
      reasons: suggestion.reasons,
      warnings,
    }, null, 2));
    return 0;
  }

  for (const w of warnings) out(`! warning  ${w}`);
  // `check --files` matches paths exactly: a folder must be spelled out as its files.
  const checkArgs = !isFolder ? file : result.targets.length <= 3 ? result.targets.join(',') : null;
  const importedBy = result.consumers.length
    ? `${result.consumers.length} file${result.consumers.length === 1 ? '' : 's'} — ${result.domains.map(group).join(', ')}`
    : exportName ? `nobody uses ${exportName}` : 'nobody (no importers in the graph)';
  const unknown = result.consumers.filter((consumer) => consumer.export === 'unknown').map((consumer) => consumer.file);
  const exportLine = exportName
    ? `Export: ${exportName} (experimental) — ${(result.dropped ?? []).length} importer(s) left out because they use other exports` +
      `${(result.dropped ?? []).length ? ` (${(result.dropped ?? []).join(', ')})` : ''}` +
      `${unknown.length ? `; ${unknown.length} kept because their imports can't be read by name (${unknown.join(', ')})` : ''}`
    : null;
  const indirect = second?.indirect ?? [];
  const indirectLine = exportName
    ? `Through its importers: ${indirect.length
      ? indirect.map((entry) => `${entry.file} (via ${entry.via.join(', ')}${entry.exports.length ? `: ${entry.exports.join(', ')}` : ', unknown'})`).join('; ')
      : 'nobody else'}${second?.notFollowed.length ? ` (not followed: ${second.notFollowed.join(', ')})` : ''}`
    : null;
  const possibleLine = result.possible.length
    ? `Maybe loaded by: ${result.possible.map((entry) => `${entry.file} (builds a path under ${entry.prefix} at run time)`).join('; ')}`
    : null;
  const crossings = result.crossings.length
    ? `${result.crossings.length} — ${result.crossings.map((x) => `${x.from} imports ${x.to} (bypasses ${x.domain}'s public API)`).join('; ')}`
    : 'none';
  const existing = violations.length
    ? `${violations.length} (${[...violations.reduce((m, v) => m.set(`${v.rule} ${v.status}`, (m.get(`${v.rule} ${v.status}`) ?? 0) + 1), new Map())]
        .map(([k, n]) => `${k}${n > 1 ? ` ×${n}` : ''}`)
        .join(', ')}; run \`reins check${checkArgs ? ` --files ${checkArgs}` : ''}\` to see them)`
    : 'none';
  out(
    [
      `${isFolder ? 'Folder' : 'File'}: ${file}${result.owner ? ` (domain: ${result.owner})` : ' (no domain)'}`,
      `Imported by: ${importedBy}`,
      ...(exportLine ? [exportLine] : []),
      ...(indirectLine ? [indirectLine] : []),
      ...(possibleLine ? [possibleLine] : []),
      `Public API: ${result.publicApi.length ? `yes (${result.publicApi.join(', ')})` : 'no'}`,
      `Boundary crossings: ${crossings}`,
      `Existing violations: ${existing}`,
      `Notes to read: ${notes.join(', ') || 'none'}`,
      `Minimum level (if the change breaks importers): ${suggestion.level} (${suggestion.reasons.join('; ')})`,
    ].join('\n'),
  );
  return 0;
}

/**
 * The second hop of `--export`: asks each adapter that can tell (`exportsCarrying`) which exports of the direct
 * consumers carry the change, then finds who uses those exports. Adapters without it leave the hop not followed.
 * @param {string} root
 * @param {{ adapter: import('@agentreins/core/contract').Adapter }[]} loaded
 * @param {string} file
 * @param {string} exportName
 * @param {string[]} direct
 * @param {Parameters<typeof indirectConsumers>[3]} graph
 * @param {Parameters<typeof indirectConsumers>[4]} domains
 */
async function secondHop(root, loaded, file, exportName, direct, graph, domains) {
  /** @type {Map<string, string[] | null>} */
  const carried = new Map();
  // each request is a parse: past the cap the rest is reported as not followed, never guessed
  const requests = direct.slice(0, SECOND_HOP_LIMIT).map((consumer) => ({ file: consumer, target: file, names: [exportName] }));
  for (const { adapter } of loaded) {
    if (!adapter.exportsCarrying || !requests.length) continue;
    for (const answer of await adapter.exportsCarrying(root, requests)) {
      // several adapters: a definite answer wins over "can't tell"
      if (!carried.has(answer.file) || carried.get(answer.file) === null) carried.set(answer.file, answer.exports);
    }
  }
  return indirectConsumers(file, direct, carried, graph, domains);
}

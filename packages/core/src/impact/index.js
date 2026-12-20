// `impact`: the reverse of scope. Scope goes "path -> domain"; impact goes "file -> who consumes it".
// Pure: no file system, no git. The CLI loads the graph (the same one `check` uses) and passes it in.
import { matchesAny } from '../glob.js';

/** @typedef {import('../contract/index.js').Edge} Edge */
/** @typedef {{ name: string, paths: string[], publicApi: string[] }} Domain */

/**
 * Does `candidate` point at the target itself or inside it (folder targets)?
 * @param {string} candidate repo-relative path of a file of the graph
 * @param {string} target repo-relative path, file or folder, no trailing "/"
 */
function inside(candidate, target) {
  return candidate === target || candidate.startsWith(`${target}/`);
}

/** @param {string} file @param {Domain[]} domains @returns {Domain | null} */
const domainOf = (file, domains) => domains.find((d) => matchesAny(file, d.paths)) ?? null;

/**
 * What a change to `file` can reach, from the import graph alone.
 *
 * Consumers are files outside the target that import it (any import kind: a type-only import also
 * breaks when the type changes, even when the rules ignore it). A crossing is an import that reaches
 * a domain's internals instead of its public API — the same shape `domain-boundary` reports, before
 * exceptions (`allow`, `ignore_kinds`) are applied.
 *
 * Imports through barrels: an edge only reaches the barrel (`utils/index.ts`), so the files behind it would
 * show a single consumer — the barrel. The adapter's `uses` (importer -> file behind the barrels) adds those
 * importers as consumers with kind `barrel`. Crossings stay on real edges: going through a domain's public
 * API barrel is the legal path, not a bypass.
 *
 * @param {string} file target file or folder, repo-relative
 * @param {Edge[]} edges the adapter's graph
 * @param {Domain[]} domains from architecture.yml
 * Experimental, `exportName` (a file target only): keep the consumers that use that export of the target. With the
 * adapter's `names`, a consumer whose imports name other exports only is dropped (listed in `dropped`); one the adapter
 * can't tell (namespace or dynamic import, an adapter without `names`) stays, marked `export: 'unknown'`.
 *
 * @param {{ from: string, to: string }[]} [uses] the adapter's `uses`: what importers reach through barrels
 * Possible consumers: the adapter's `dynamicLoads` whose prefix covers the target (a file that builds a path at run
 * time, like `` import(`../locales/${locale}`) ``). The graph can't have that edge; listing them keeps the gap visible.
 *
 * @param {{ names?: { from: string, to: string, names: string[] | null }[], exportName?: string,
 *   dynamicLoads?: { from: string, prefix: string }[] }} [options]
 * @returns {{
 *   file: string, owner: string | null, targets: string[],
 *   consumers: { file: string, domain: string | null, kinds: string[], export?: 'uses' | 'unknown' }[],
 *   dropped?: string[],
 *   possible: { file: string, domain: string | null, prefix: string }[],
 *   domains: { domain: string | null, files: string[] }[],
 *   publicApi: string[],
 *   crossings: { from: string, to: string, domain: string, kinds: string[] }[],
 * }}
 */
export function impactOf(file, edges, domains, uses = [], options = {}) {
  const target = file.replace(/\/$/, '');
  /** Files of the target that appear in the graph (for a folder: everything inside with edges). */
  const targets = new Set();
  /** @type {Map<string, { file: string, domain: string | null, kinds: Set<string>, export?: 'uses' | 'unknown' }>} */
  const consumers = new Map();
  /** @type {Map<string, { from: string, to: string, domain: string, kinds: Set<string> }>} */
  const crossings = new Map();
  for (const e of edges) {
    if (inside(e.from, target)) targets.add(e.from);
    if (inside(e.to, target)) targets.add(e.to);
    if (!inside(e.to, target) || inside(e.from, target)) continue; // internal imports are not consumers
    const toDomain = domainOf(e.to, domains);
    const fromDomain = domainOf(e.from, domains);
    let c = consumers.get(e.from);
    if (!c) consumers.set(e.from, (c = { file: e.from, domain: fromDomain?.name ?? null, kinds: new Set() }));
    c.kinds.add(e.kind);
    if (toDomain && fromDomain?.name !== toDomain.name && !matchesAny(e.to, toDomain.publicApi)) {
      let x = crossings.get(`${e.from}|${e.to}`);
      if (!x) crossings.set(`${e.from}|${e.to}`, (x = { from: e.from, to: e.to, domain: toDomain.name, kinds: new Set() }));
      x.kinds.add(e.kind);
    }
  }
  for (const u of uses) {
    if (!inside(u.to, target) || inside(u.from, target)) continue;
    let c = consumers.get(u.from);
    if (!c) consumers.set(u.from, (c = { file: u.from, domain: domainOf(u.from, domains)?.name ?? null, kinds: new Set() }));
    c.kinds.add('barrel');
  }

  /** @type {string[]} consumers left out because they use other exports of the target */
  const dropped = [];
  const { exportName } = options;
  if (exportName) {
    /** @type {Map<string, string[] | null>} importer -> exports of the target it uses (null: can't tell) */
    const namesOf = new Map((options.names ?? []).filter((pair) => pair.to === target).map((pair) => [pair.from, pair.names]));
    for (const consumer of [...consumers.values()]) {
      const names = namesOf.get(consumer.file) ?? null;
      if (names && !names.includes(exportName)) {
        consumers.delete(consumer.file);
        dropped.push(consumer.file);
      } else consumer.export = names ? 'uses' : 'unknown';
    }
  }

  // A public API file counts even when nobody imports it yet: changing it is what the level warns about.
  const publicApi = [...new Set([...targets, target])]
    .filter((f) => {
      const d = domainOf(f, domains);
      return d && matchesAny(f, d.publicApi);
    })
    .sort();

  /** @type {Map<string | null, string[]>} */
  const byDomain = new Map();
  for (const c of consumers.values()) byDomain.set(c.domain, [...(byDomain.get(c.domain) ?? []), c.file]);
  const groups = [...byDomain.entries()]
    .map(([domain, files]) => ({ domain, files: files.sort() }))
    .sort((a, b) => b.files.length - a.files.length || (a.domain === null) - (b.domain === null) || `${a.domain}`.localeCompare(`${b.domain}`));

  // A folder never matches a `dir/**` glob itself: it belongs to a domain when all its files do.
  const owners = new Set([...targets].map((f) => domainOf(f, domains)?.name ?? null));
  const owner = domainOf(target, domains)?.name ?? (owners.size === 1 ? [...owners][0] : null);

  return {
    file: target,
    owner,
    targets: [...targets].sort(),
    consumers: [...consumers.values()]
      .map((c) => ({ file: c.file, domain: c.domain, kinds: [...c.kinds].sort(), ...(c.export ? { export: c.export } : {}) }))
      .sort((a, b) => a.file.localeCompare(b.file)),
    domains: groups,
    publicApi,
    crossings: [...crossings.values()]
      .map((x) => ({ ...x, kinds: [...x.kinds].sort() }))
      .sort((a, b) => a.from.localeCompare(b.from)),
    ...(exportName ? { dropped: dropped.sort() } : {}),
    possible: possibleConsumers(target, options.dynamicLoads ?? [], consumers, domains),
  };
}

/**
 * Files that may load the target through a path built at run time: their prefix covers the target (or, for a folder
 * target, something inside it), and they are neither inside the target nor already consumers.
 * @param {string} target
 * @param {{ from: string, prefix: string }[]} dynamicLoads
 * @param {Map<string, unknown>} consumers
 * @param {Domain[]} domains
 */
function possibleConsumers(target, dynamicLoads, consumers, domains) {
  /** @type {Map<string, { file: string, domain: string | null, prefix: string }>} */
  const possible = new Map();
  for (const load of dynamicLoads) {
    if (inside(load.from, target) || consumers.has(load.from) || possible.has(load.from)) continue;
    if (!target.startsWith(load.prefix) && !load.prefix.startsWith(`${target}/`)) continue;
    possible.set(load.from, { file: load.from, domain: domainOf(load.from, domains)?.name ?? null, prefix: load.prefix });
  }
  return [...possible.values()].sort((a, b) => a.file.localeCompare(b.file));
}

/**
 * The second hop of `reins impact --export`: files that use, from a direct consumer, an export that carries the change.
 * `carried` comes from the adapter (`exportsCarrying`): per direct consumer, the exports of it that depend on the
 * changed export, or null when it can't tell (then every importer of that consumer counts, marked unknown). A
 * consumer missing from `carried` is not followed (listed in `notFollowed`). Re-export files (`barrels`) are never a
 * hop of their own: their importers already reach the files behind them through `uses`.
 *
 * @param {string} file the target file
 * @param {string[]} direct the direct consumers kept by `impactOf`
 * @param {Map<string, string[] | null>} carried
 * @param {{ edges: Edge[], uses?: { from: string, to: string }[], names?: { from: string, to: string, names: string[] | null }[], barrels?: string[] }} graph
 * @param {Domain[]} domains
 * @returns {{ indirect: { file: string, domain: string | null, via: string[], exports: string[], export: 'uses' | 'unknown' }[], notFollowed: string[] }}
 */
export function indirectConsumers(file, direct, carried, graph, domains) {
  const target = file.replace(/\/$/, '');
  const seen = new Set([...direct, target]);
  const barrels = new Set(graph.barrels ?? []);
  /** @type {Map<string, string[] | null>} "from\nto" -> names */
  const namesOf = new Map((graph.names ?? []).map((pair) => [`${pair.from}\n${pair.to}`, pair.names]));
  /** @type {Map<string, Set<string>>} file -> its importers, direct or through barrels */
  const importers = new Map();
  for (const link of [...graph.edges, ...(graph.uses ?? [])]) {
    if (!importers.has(link.to)) importers.set(link.to, new Set());
    /** @type {Set<string>} */ (importers.get(link.to)).add(link.from);
  }
  /** @type {Map<string, { file: string, domain: string | null, via: Set<string>, exports: Set<string>, export: 'uses' | 'unknown' }>} */
  const found = new Map();
  const notFollowed = [];
  for (const consumer of direct) {
    if (!carried.has(consumer)) {
      notFollowed.push(consumer);
      continue;
    }
    const exports = carried.get(consumer) ?? null;
    if (exports && !exports.length) continue;
    for (const importer of importers.get(consumer) ?? []) {
      if (seen.has(importer) || inside(importer, target) || barrels.has(importer)) continue;
      const names = namesOf.get(`${importer}\n${consumer}`) ?? null;
      const used = exports && names ? names.filter((name) => exports.includes(name)) : null;
      if (used && !used.length) continue;
      let entry = found.get(importer);
      if (!entry) found.set(importer, (entry = { file: importer, domain: domainOf(importer, domains)?.name ?? null, via: new Set(), exports: new Set(), export: 'uses' }));
      entry.via.add(consumer);
      for (const name of used ?? []) entry.exports.add(name);
      if (!used) entry.export = 'unknown';
    }
  }
  return {
    indirect: [...found.values()]
      .map((entry) => ({ file: entry.file, domain: entry.domain, via: [...entry.via].sort(), exports: [...entry.exports].sort(), export: entry.export }))
      .sort((a, b) => a.file.localeCompare(b.file)),
    notFollowed: notFollowed.sort(),
  };
}

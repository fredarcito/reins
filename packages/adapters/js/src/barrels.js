// Re-export files ("barrels", e.g. components/index.js with `export * from './Button'`). The import graph only
// says that a page imports the barrel, not which component it uses through it, so every page seems to use every
// component. This reads the barrels and their importers to find what each importer really uses.
// For inference (reins init) and for `reins impact` (importers behind barrels, and with --export the names each
// importer uses): the rules keep checking the real edges.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { stripComments } from './source.js';

const REEXPORT = /export\s+(?:type\s+)?(\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s*from\s*(['"])([^'"]+)\2\s*;?/g;
const DIRECTIVE = /^\s*(['"])use (?:client|server)\1\s*;?/;
const INDEX = /(^|\/)index\.(js|jsx|mjs|cjs|ts|tsx|mts|cts)$/;
const MAX_DEPTH = 4;

/**
 * Names in an import or export clause body (`A, B as C, type D`), as [exported, original] pairs.
 * @param {string} body
 * @returns {[string, string][]}
 */
function clauseNames(body) {
  return body.split(',').map((item) => item.trim().replace(/^type\s+/, '')).filter(Boolean).map((item) => {
    const match = /^([\w$]+)(?:\s+as\s+([\w$]+))?$/.exec(item);
    return match ? /** @type {[string, string]} */ ([match[2] ?? match[1], match[1]]) : /** @type {[string, string]} */ ([item, item]);
  });
}

/**
 * The re-exports of a file that does nothing but re-export, or null.
 * @param {string} source
 * @returns {{ star: boolean, names: [string, string][], spec: string }[] | null}
 *   `names`: [name exported by the barrel, name in the target]; `star`: `export * from` (names unknown)
 */
export function parseBarrel(source) {
  const code = stripComments(source).replace(DIRECTIVE, '');
  const entries = [];
  const rest = code.replace(REEXPORT, (_match, clause, _quote, spec) => {
    if (clause.startsWith('*')) {
      const ns = /as\s+([\w$]+)/.exec(clause)?.[1];
      entries.push(ns ? { star: false, names: [[ns, '*']], spec } : { star: true, names: [], spec });
    } else {
      entries.push({ star: false, names: clauseNames(clause.slice(1, -1)), spec });
    }
    return '';
  });
  return entries.length && !rest.replace(/;/g, '').trim() ? entries : null;
}

/**
 * Names a file imports from a module specifier, or null when it can't tell (default or namespace imports, a
 * dynamic `import()`, `require`): then the importer is taken to use everything.
 * @param {string} source
 * @param {string} spec
 */
export function importedNames(source, spec) {
  const code = stripComments(source);
  const esc = spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const names = [];
  let found = false;
  for (const match of code.matchAll(new RegExp(`(?:import|export)\\s+(?:type\\s+)?([^;'"\`]*?)\\s+from\\s*(['"])${esc}\\2`, 'g'))) {
    found = true;
    const braces = /^\{([^}]*)\}$/.exec(match[1].trim());
    if (!braces) return null;
    names.push(...clauseNames(braces[1]).map(([, original]) => original));
  }
  if (!found || new RegExp(`(?:import|require)\\s*\\(\\s*(['"\`])${esc}\\1`).test(code)) return null;
  return names;
}

/**
 * The members a file reads from a namespace binding (`ui.Card`, `<ui.Card />`, `ui?.Card`), or null when the binding
 * is used any other way (passed around, spread with `...ui`, `ui[name]`): then any member may be used.
 * @param {string} code source without comments, and without the import that declares the binding
 * @param {string} binding
 * @returns {string[] | null}
 */
export function namespaceMembers(code, binding) {
  const esc = binding.replace(/[$]/g, '\\$&');
  const members = new Set();
  for (const match of code.matchAll(new RegExp(`(?<![\\w$])${esc}(?![\\w$])`, 'g'))) {
    const before = code.slice(0, /** @type {number} */ (match.index));
    if (/\.\.\.\s*$/.test(before)) return null; // `{...ui}`, `[...ui]`: every member
    if (/\.\s*$/.test(before)) continue; // `other.ui`: a property of something else
    const member = /^\s*\??\.\s*([\w$]+)/.exec(code.slice(/** @type {number} */ (match.index) + binding.length));
    if (!member) return null;
    members.add(member[1]);
  }
  return [...members].sort();
}

/**
 * The exports of the module at `spec` that a file uses, for `reins impact --export`: the names in its import and
 * re-export clauses, `default` for a default import, and for a namespace import (`import * as ui`) the members it
 * reads (`ui.Card`). Null when it can't tell: a namespace used as a whole, `export *` or `export * as ns`, a
 * side-effect import, a dynamic `import()` or `require`. Unlike `importedNames`, a default import counts as the name
 * `default`.
 * @param {string} source
 * @param {string} spec
 * @returns {string[] | null}
 */
export function namesUsed(source, spec) {
  return namesUsedInCode(stripComments(source), spec);
}

/**
 * `namesUsed` on a source already stripped of comments (resolveBarrels strips each file once, not once per import).
 * @param {string} code
 * @param {string} spec
 * @returns {string[] | null}
 */
export function namesUsedInCode(code, spec) {
  const esc = spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`(?:import|require)\\s*\\(\\s*(['"\`])${esc}\\1`).test(code)) return null;
  // a side-effect import (`import './dates'`) uses the module as a whole, whatever a string elsewhere looks like
  if (new RegExp(`\\bimport\\s*(['"])${esc}\\1`).test(code)) return null;
  const names = new Set();
  let found = false;
  // the clause never crosses another `import`/`export`: in code without semicolons, `export const x = 1` would
  // otherwise swallow the next line's import
  const clauseText = `((?:(?!\\b(?:import|export)\\b)[^;'"\`])*?)`;
  for (const match of code.matchAll(new RegExp(`(import|export)\\s+(?:type\\s+)?${clauseText}\\s+from\\s*(['"])${esc}\\3`, 'g'))) {
    found = true;
    const clauseText = match[2].trim();
    const namespace = /^(?:([\w$]+)\s*,\s*)?\*\s+as\s+([\w$]+)$/.exec(clauseText);
    if (namespace && match[1] === 'import') {
      const members = namespaceMembers(code.replace(match[0], ''), namespace[2]);
      if (!members) return null;
      if (namespace[1]) names.add('default');
      for (const member of members) names.add(member);
      continue;
    }
    const clause = /^(?:([\w$]+)\s*,?\s*)?(\{[^}]*\})?$/.exec(clauseText);
    if (!clause || (!clause[1] && !clause[2])) return null; // `export *`, `export * as ns`
    if (clause[1]) names.add('default');
    if (clause[2]) for (const [, original] of clauseNames(clause[2].slice(1, -1))) names.add(original);
  }
  return found ? [...names].sort() : null;
}

/** Names a module declares as exports (`export const A`, `export function B`, `export { C }`, `export default`). */
export function declaredExports(source) {
  const code = stripComments(source);
  const names = new Set();
  for (const match of code.matchAll(/export\s+(?:declare\s+)?(?:default\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|class|const|let|var|type|interface|enum)\s+([\w$]+)/g)) names.add(match[1]);
  for (const match of code.matchAll(/export\s*\{([^}]*)\}(?!\s*from)/g)) for (const [exported] of clauseNames(match[1])) names.add(exported);
  if (/export\s+default\b/.test(code)) names.add('default');
  return names;
}

/**
 * A cached reader of repo files: each file is read once, '' when it can't be read.
 * @param {string} root
 * @returns {((file: string) => string) & { failed: Set<string> }} `failed`: files that could not be read
 */
export function textReader(root) {
  /** @type {Map<string, string>} */
  const text = new Map();
  const failed = new Set();
  const read = (file) => {
    if (!text.has(file)) {
      try {
        text.set(file, readFileSync(path.join(root, file), 'utf8'));
      } catch {
        text.set(file, '');
        failed.add(file);
      }
    }
    return /** @type {string} */ (text.get(file));
  };
  return Object.assign(read, { failed });
}

/**
 * Barrels of the repo and what each importer uses through them.
 * @param {string} root real path of the repo
 * @param {{ from: string, to: string }[]} edges local edges
 * @param {Map<string, Map<string, string>>} specs per file: import specifier -> resolved local file
 * @param {(file: string) => string} [readText] reads a repo file, '' when it can't (graph() shares one cache)
 * @returns {{ barrels: string[], uses: { from: string, to: string }[], names: { from: string, to: string, names: string[] | null }[], resolveName: (barrel: string, name: string) => { file: string, name: string } | null, namespaceName: (barrel: string, name: string) => boolean, reachesFile: (barrel: string, file: string) => boolean }}
 *   `uses`: `from` uses `to` through one or more barrels (a direct edge to `to` is not repeated)
 *   `names`: per importer and imported file (direct or behind barrels), the exports it uses; null when it can't tell
 */
export function resolveBarrels(root, edges, specs, readText = textReader(root)) {
  const read = readText;
  /** @type {Map<string, string>} */
  const stripped = new Map();
  const strippedOf = (file) => {
    if (!stripped.has(file)) stripped.set(file, stripComments(read(file)));
    return /** @type {string} */ (stripped.get(file));
  };
  /** @type {Map<string, Set<string>>} */
  const declared = new Map();
  const declaredIn = (file) => {
    if (!declared.has(file)) declared.set(file, declaredExports(read(file)));
    return /** @type {Set<string>} */ (declared.get(file));
  };
  /** @type {Map<string, { star: boolean, names: [string, string][], target: string | null }[]>} */
  const barrels = new Map();
  for (const file of new Set(edges.map((edge) => edge.to))) {
    if (!INDEX.test(file)) continue;
    const entries = parseBarrel(read(file));
    if (entries) barrels.set(file, entries.map((entry) => ({ star: entry.star, names: entry.names, target: specs.get(file)?.get(entry.spec) ?? null })));
  }

  /** Every file a barrel re-exports from, through nested barrels. */
  const allTargets = (barrel, depth = 0) => {
    const out = new Set();
    for (const entry of barrels.get(barrel) ?? []) {
      if (!entry.target) continue;
      if (barrels.has(entry.target) && depth < MAX_DEPTH) for (const reached of allTargets(entry.target, depth + 1)) out.add(reached);
      else out.add(entry.target);
    }
    return out;
  };
  /**
   * The file that defines `name` exported by barrel `barrel`, and the name it has there (`export { a as b }`), or null.
   * @returns {{ file: string, name: string } | null}
   */
  const resolveName = (barrel, name, depth = 0) => {
    if (depth > MAX_DEPTH) return null;
    for (const entry of barrels.get(barrel) ?? []) {
      const pair = entry.names.find(([exported]) => exported === name);
      if (!pair || !entry.target) continue;
      if (pair[1] === '*') return null; // `export * as ns`: the namespace stands for the whole target
      return barrels.has(entry.target) ? resolveName(entry.target, pair[1], depth + 1) : { file: entry.target, name: pair[1] };
    }
    for (const entry of barrels.get(barrel) ?? []) {
      if (!entry.star || !entry.target) continue;
      if (barrels.has(entry.target)) {
        const reached = resolveName(entry.target, name, depth + 1);
        if (reached) return reached;
      } else if (declaredIn(entry.target).has(name)) return { file: entry.target, name };
    }
    return null;
  };
  /** Does `barrel` export `name` as a namespace (`export * as name`), directly, through nested `export *` or through
   * named re-exports of another barrel (`export { currency } from './index'`)? */
  const namespaceName = (barrel, name, depth = 0) => {
    if (depth > MAX_DEPTH) return false;
    for (const entry of barrels.get(barrel) ?? []) {
      const pair = entry.names.find(([exported]) => exported === name);
      if (pair && pair[1] === '*') return true;
      if (pair && entry.target && barrels.has(entry.target) && namespaceName(entry.target, pair[1], depth + 1)) return true;
      if (entry.star && entry.target && barrels.has(entry.target) && namespaceName(entry.target, name, depth + 1)) return true;
    }
    return false;
  };

  /** "from\nto" -> the exports of `to` that `from` uses, or null when it can't tell (for `reins impact --export`). */
  /** @type {Map<string, Set<string> | null>} */
  const namesByPair = new Map();
  const addNames = (from, to, names) => {
    const key = `${from}\n${to}`;
    const known = namesByPair.has(key) ? namesByPair.get(key) : new Set();
    if (!known || !names) namesByPair.set(key, null);
    else namesByPair.set(key, new Set([...known, ...names]));
  };
  for (const edge of edges) {
    const viaSpecs = [...(specs.get(edge.from) ?? [])].filter(([, target]) => target === edge.to).map(([spec]) => spec);
    if (!viaSpecs.length) addNames(edge.from, edge.to, null);
    for (const spec of viaSpecs) addNames(edge.from, edge.to, namesUsedInCode(strippedOf(edge.from), spec));
  }

  const uses = new Set();
  for (const edge of edges) {
    if (!barrels.has(edge.to) || barrels.has(edge.from)) continue;
    const viaSpecs = [...(specs.get(edge.from) ?? [])].filter(([, target]) => target === edge.to).map(([spec]) => spec);
    const used = new Set();
    for (const spec of viaSpecs) {
      const names = importedNames(read(edge.from), spec);
      const targets = names?.map((name) => resolveName(edge.to, name));
      if (!targets || targets.some((target) => !target)) {
        // `uses` stays conservative (every file behind the barrel); `names` can still be exact for a namespace
        // import whose members are all read by name (`ui.Card`): the other files get no name at all
        const members = namesUsedInCode(strippedOf(edge.from), spec)?.map((name) => resolveName(edge.to, name));
        const exact = members && members.every(Boolean) ? /** @type {{ file: string, name: string }[]} */ (members) : null;
        for (const target of allTargets(edge.to)) {
          used.add(target);
          addNames(edge.from, target, exact ? exact.filter((member) => member.file === target).map((member) => member.name) : null);
        }
      } else {
        for (const target of /** @type {{ file: string, name: string }[]} */ (targets)) {
          used.add(target.file);
          addNames(edge.from, target.file, [target.name]);
        }
      }
    }
    if (!viaSpecs.length) {
      for (const target of allTargets(edge.to)) {
        used.add(target);
        addNames(edge.from, target, null);
      }
    }
    for (const target of used) uses.add(`${edge.from}\n${target}`);
  }
  return {
    barrels: [...barrels.keys()].sort(),
    uses: [...uses].sort().map((key) => {
      const [from, to] = key.split('\n');
      return { from, to };
    }),
    resolveName: (barrel, name) => resolveName(barrel, name),
    namespaceName: (barrel, name) => namespaceName(barrel, name),
    reachesFile: (barrel, file) => allTargets(barrel).has(file),
    names: [...namesByPair.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, names]) => {
      const [from, to] = key.split('\n');
      return { from, to, names: names ? [...names].sort() : null };
    }),
  };
}

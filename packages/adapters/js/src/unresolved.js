// Imports that lead to nothing. One of a package that is not installed is no news: packages are not in the graph. One of
// the repo's own code is an edge that no rule will see, so it has to be said, also when reins doesn't know the alias and
// the name could be a package's: `@ui/Button`, `$lib/server/db`, `components/Button`.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { packageName } from './workspaces.js';

/** @typedef {{ from: string, specifier: string }} UnresolvedImport `from`: the file, relative to the root */

/**
 * Imports that look local (relative, absolute, or with a prefix no package can have: `@/`, `@@/`, `~`, `#`) as opposed to
 * npm packages.
 * @param {string} specifier
 * @param {string[]} aliasNames
 */
export function looksLocal(specifier, aliasNames) {
  if (/^[./~#]/.test(specifier) || /^\W+\//.test(specifier)) return true;
  return aliasNames.some((alias) => specifier === alias || specifier.startsWith(`${alias}/`));
}

/** `virtual:pwa`, `bun:test`, `https://…`: never a file of the repo. */
const SCHEME = /^[a-z][a-z\d+.-]*:/i;
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

/**
 * The packages that the files next to one package.json may import. The types of a package (`@types/geojson`) also stand for
 * it, and a package with `exports` can import itself by its name.
 */
function packagesIn(file) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return []; // there is none in this folder, or it can't be read
  }
  const declared = DEPENDENCY_FIELDS.flatMap((field) => Object.keys(manifest?.[field] ?? {}));
  const typed = declared.filter((name) => name.startsWith('@types/')).map((name) => name.slice('@types/'.length));
  return [...declared, ...typed.map((name) => (name.includes('__') ? `@${name.replace('__', '/')}` : name)), ...(manifest?.exports ? [manifest.name] : [])];
}

/**
 * Says whether a file may import a package: the package.json of its folder, or of one above it up to the root, declares it.
 * @param {string} root
 */
function declarations(root) {
  /** @type {Map<string, Set<string>>} */
  const byFolder = new Map();
  /** @param {string} folder @returns {Set<string>} */
  const declaredFrom = (folder) => {
    let declared = byFolder.get(folder);
    if (!declared) {
      const own = packagesIn(path.join(root, folder, 'package.json'));
      declared = new Set(folder === '.' ? own : [...own, ...declaredFrom(path.posix.dirname(folder))]);
      byFolder.set(folder, declared);
    }
    return declared;
  };
  return (file, name) => declaredFrom(path.posix.dirname(file)).has(name);
}

/** A file as an import names it: without `?raw` and the like, without the extension, and by its folder when it is the index. */
const moduleName = (file) => file.replace(/\?.*/, '').replace(/\.(?:d\.)?[cm]?[jt]sx?$/, '').replace(/\/index$/, '');

/**
 * Says whether an import names the path of a file of the repo, with its alias as a folder (`@ui/Button` ->
 * `src/ui/Button.tsx`) or without it (`@app/ui/Button` -> `src/ui/Button.tsx`). One word alone proves nothing: `history` and
 * `@lingui/react` are packages, also in a repo with a `utils/history.ts` and a `trpc/react.tsx`.
 * @param {string[]} files
 */
function repoPaths(files) {
  /** @type {Map<string, string[]>} last part of the path -> the paths that end with it */
  const byLastPart = new Map();
  for (const file of files) {
    const name = `/${moduleName(file)}`;
    const last = path.posix.basename(name);
    if (!byLastPart.has(last)) byLastPart.set(last, []);
    /** @type {string[]} */ (byLastPart.get(last)).push(name);
  }
  const isPathOfAFile = (ending) => (byLastPart.get(path.posix.basename(ending)) ?? []).some((name) => name.endsWith(`/${ending}`));
  return (specifier) => {
    const [alias, ...rest] = moduleName(specifier).split('/');
    const folder = alias.replace(/^[\W_]+/, '');
    if (rest.length === 0 && folder === alias) return false; // `ui` alone can be a package; `@ui` can't
    const endings = [[alias, ...rest], [folder, ...rest]]; // `@core/theme` is `src/@core/theme.js` or `src/core/theme.js`
    if (rest.length > 1) endings.push(rest);
    return endings.some((parts) => isPathOfAFile(parts.join('/')));
  };
}

/**
 * The unresolved imports that lead to code of this repo. One that could be a package's counts when no package.json
 * declares that package and its path is the one of a file here.
 * @param {string} root
 * @param {string[]} files  every file of the graph, with any other name an import can give it
 * @param {UnresolvedImport[]} unresolved
 * @param {string[]} aliasNames  the aliases reins knows
 * @returns {UnresolvedImport[]}
 */
export function importsOfThisRepo(root, files, unresolved, aliasNames) {
  const isDeclared = declarations(root);
  /** @type {ReturnType<typeof repoPaths> | undefined} */
  let isRepoPath; // most repos have no doubtful import
  return unresolved.filter(({ from, specifier }) => {
    if (looksLocal(specifier, aliasNames)) return true;
    if (SCHEME.test(specifier) || isDeclared(from, packageName(specifier))) return false;
    isRepoPath ??= repoPaths(files);
    return isRepoPath(specifier);
  });
}

/** How many imports there are, and the first ones. A file that has one twice, for a type and for a value, counts once. */
function summaryOf(imports) {
  const lines = [...new Set(imports.map(({ from, specifier }) => `'${specifier}' in ${from}`))];
  return { count: lines.length, shown: lines.slice(0, 5).join(', ') + (lines.length > 5 ? `, and ${lines.length - 5} more` : '') };
}

/**
 * @param {UnresolvedImport[]} imports  at least one
 * @param {import('./aliases.js').MissingConfig[]} missing
 */
export function unresolvedWarning(imports, missing) {
  const { count, shown } = summaryOf(imports);
  const [first, ...others] = missing;
  const cause = first && `${first.neededBy} ${first.how} ${first.file}, which does not exist${others.length ? ` (nor ${others.length} more)` : ''}`;
  return `${count} local import(s) could not be resolved, so they are not checked: ${shown}. ` +
    (cause ? `${cause}: if their alias is declared there, create it before running reins, in CI too (Nuxt, SvelteKit or WXT generate theirs). If not, ` : 'If they use an alias, ') +
    'declare it in the root jsconfig.json/tsconfig.json "paths" or in vite.config resolve.alias.';
}

/** @param {UnresolvedImport[]} imports  of packages of this repo, or of their own `#` names; at least one */
export function notFollowedWarning(imports) {
  const { count, shown } = summaryOf(imports);
  return `${count} import(s) of packages of this repo lead to no file, so they are not checked: ${shown}. ` +
    'If the file is generated, generate it before running reins, in CI too. If a build makes it, name its source in that package.json ' +
    '(a "source" condition in "exports" or "imports", or a "source" field) or in "paths" of the root tsconfig.json.';
}

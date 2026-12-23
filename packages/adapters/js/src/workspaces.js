// The packages of this repo, which the files of the others import by name (`@acme/ui/cart`), and their own files by the
// names of "imports" (`#src/cart`). In a monorepo their package.json often leads to the build (`"main": "dist/index.js"`),
// which is not code of the repo and may not be there: those imports were lost without a word, built or not. Here such an
// import leads to the source of that build. When nothing tells which file it is, it is not guessed (a wrong one would be
// a violation that doesn't exist): the import counts as not followed.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { isOutside } from './links.js';

/** @typedef {{ name: string | undefined, folder: string, manifest: any }} RepoPackage `folder`: relative to the root, '' for the root itself */
/** @typedef {{ file: string, isUsual: boolean }} Target a path in a package.json; `isUsual`: the resolver takes its conditions */

/** The conditions of "exports" that the resolver takes. Not `source`: packages from npm have it too, without the file. */
export const CONDITIONS = ['import', 'require', 'node', 'default', 'types'];

const PACKAGE_NAME = /^(?:@[\w.~-]+\/)?[\w~-][\w.~-]*$/;
/** Folders that a build writes: `dist/esm/cart.js` comes from `src/cart.ts`, or from `cart.ts`. */
const BUILD_FOLDER = /^(?:dist|build|out|lib|es|esm|cjs|umd|commonjs|module|types|typings|legacy|modern|dev|development|prod|production|(?:dist|build)[-_].+|f?esm?\d+)$/;
const NOT_CODE = /\.(?:css|scss|sass|less|json|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|wasm|node|html|mdx?|txt|ya?ml|graphql|gql)$/i;
const CODE_EXTENSION = /(?:\.d)?\.[cm]?[jt]sx?$/;
const TYPESCRIPT = /(?<!\.d)\.[cm]?tsx?$/;
const DECLARATION = /\.d\.[cm]?ts$/;
const TYPESCRIPT_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts'];
const JAVASCRIPT_EXTENSIONS = ['.js', '.jsx', '.mjs', '.cjs'];
const DECLARATION_EXTENSIONS = ['.d.ts', '.d.mts', '.d.cts'];

const isString = (value) => typeof value === 'string';
const withoutDot = (target) => target.replace(/^\.\//, '');
const withoutExtension = (file) => file.replace(CODE_EXTENSION, '');

/** `@scope/name/part` -> `@scope/name`; `name/part` -> `name`. */
export const packageName = (specifier) => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');

/**
 * Every package.json, in a workspace or not: another one may ask for it by its path (`file:../ui`).
 * @param {string} root
 * @param {string[]} skippedDirs folders the graph never reads
 * @param {(file: string) => boolean} isIgnored what the plan leaves out
 */
function findPackages(root, skippedDirs, isIgnored) {
  /** @type {RepoPackage[]} */
  const packages = [];
  /** @param {string} folder */
  const visit = (folder) => {
    for (const entry of readdirSync(path.join(root, folder), { withFileTypes: true })) {
      const file = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!skippedDirs.includes(entry.name) && !isIgnored(file)) visit(file);
      } else if (entry.name === 'package.json' && !isIgnored(file)) {
        let manifest;
        try { manifest = JSON.parse(readFileSync(path.join(root, file), 'utf8')); } catch { continue; } // a template, or broken
        const name = isString(manifest?.name) && PACKAGE_NAME.test(manifest.name) ? manifest.name : undefined;
        packages.push({ name, folder, manifest: manifest ?? {} });
      }
    }
  };
  visit('');
  return packages;
}

/** Every path in an entry of "exports" or "imports", under any condition. @returns {Target[]} */
function targetsIn(value, isUsual = true) {
  if (isString(value)) return [{ file: value, isUsual }];
  return Object.entries(value ?? {}).flatMap(([condition, inner]) => targetsIn(inner, isUsual && (Array.isArray(value) || CONDITIONS.includes(condition))));
}

/**
 * The name in "exports" or "imports" that an import takes, as Node chooses it (the exact one, or the longest before its
 * `*`), and what the `*` stands for.
 * @param {string[]} names
 * @param {string} key `.`, `./cart`, `#src/cart`
 */
function exportedName(names, key) {
  if (names.includes(key)) return { name: key, star: '' };
  const [name] = names
    .filter((candidate) => {
      const [before, after] = candidate.split('*');
      return after !== undefined && key.length >= candidate.length && key.startsWith(before) && key.endsWith(after);
    })
    .sort((first, second) => second.indexOf('*') - first.indexOf('*') || second.length - first.length);
  if (name === undefined) return undefined;
  const [before, after] = name.split('*');
  return { name, star: key.slice(before.length, key.length - after.length) };
}

/**
 * The paths that "exports" or "imports" gives a name; undefined when it is not there.
 * @param {Record<string, any>} declared
 * @param {string} key
 * @returns {Target[] | undefined}
 */
function targetsNamed(declared, key) {
  // `"./icons/": "./dist/icons/"` is the old way to write `"./icons/*": "./dist/icons/*"`
  const byName = new Map(Object.entries(declared).map(([name, value]) => [name.endsWith('/') ? `${name}*` : name, value]));
  const exported = exportedName([...byName.keys()], key);
  return exported && targetsIn(byName.get(exported.name)).map(({ file, isUsual }) => ({ file: file.replace(/\/$/, '/*').replaceAll('*', exported.star), isUsual }));
}

/**
 * The paths that a package.json gives a name, the ones that the resolver would take first.
 * @param {any} manifest
 * @param {string} key `.` or `./cart` for the others, `#src/cart` for its own files
 * @returns {Target[]}
 */
function targetsOf(manifest, key) {
  if (key.startsWith('#')) {
    const own = (targetsNamed(manifest.imports ?? {}, key) ?? []).filter(({ file }) => file.startsWith('./')); // or it is a package's name
    return own.sort((first, second) => Number(second.isUsual) - Number(first.isUsual));
  }
  const usual = (file) => ({ file, isUsual: true });
  const fields = key === '.' ? ['main', 'source', 'module', 'types', 'typings'].map((field) => manifest[field]).filter(isString).map(usual) : [];
  const { exports: declared } = manifest;
  if (!declared) return fields.length ? fields : [usual(key === '.' ? 'index.js' : key)]; // without "exports", any file by its path
  const isByName = !isString(declared) && Object.keys(declared).some((name) => name.startsWith('.'));
  const targets = targetsNamed(isByName ? declared : { '.': declared }, key);
  if (!targets) return [...fields, usual(key)]; // the tools that don't read "exports" find it by its path too
  return [...targets.filter(({ isUsual }) => isUsual), ...fields, ...targets.filter(({ isUsual }) => !isUsual)];
}

/**
 * The paths that built files may come from, in the folder of the source and without extension: their own without the
 * folders of the build. `dist/types/cart.d.ts` may be `types/cart` or `cart`: the one that most files agree on goes first.
 * @param {string[]} builds what one name leads to: `dist/esm/cart.js`, `dist/types/cart.d.ts`
 * @param {string} name `cart`; `index` for the package itself
 */
function sourcePaths(builds, name) {
  /** @type {Map<string, number>} */
  const votes = new Map();
  for (const built of builds) {
    const parts = withoutExtension(built).split('/');
    for (let start = 1; start < parts.length; start++) {
      const rest = parts.slice(start).join('/');
      votes.set(rest, (votes.get(rest) ?? 0) + 1);
      if (parts[start] === 'lib' || !BUILD_FOLDER.test(parts[start])) break; // `dist/lib/cart.js` comes from a `lib` folder
    }
  }
  const isNamed = (rest) => Number(rest === name || rest === `${name}/index`);
  return [...votes]
    .sort(([first, votesOfFirst], [second, votesOfSecond]) => votesOfSecond - votesOfFirst || isNamed(second) - isNamed(first) || first.length - second.length)
    .map(([rest]) => rest);
}

/**
 * @param {string} root real path
 * @param {string[]} skippedDirs
 * @param {(file: string) => boolean} isIgnored
 */
export function readWorkspaces(root, skippedDirs, isIgnored) {
  const packages = findPackages(root, skippedDirs, isIgnored);
  const byName = Map.groupBy(packages, ({ name }) => name);
  const byFolder = new Map(packages.map((repoPackage) => [repoPackage.folder, repoPackage]));
  const statOf = (file) => statSync(path.join(root, file), { throwIfNoEntry: false });
  const isSkipped = (file) => file.split('/').some((part) => skippedDirs.includes(part));

  /**
   * The file that a path leads to: its TypeScript first (the `.js` next to it is its build), or the index of a folder.
   * @param {string} place relative to the root
   * @returns {string | undefined} never one that the graph doesn't read
   */
  const locate = (place) => {
    const bare = withoutExtension(place);
    const named = (extensions) => extensions.map((extension) => bare + extension);
    const index = [...TYPESCRIPT_EXTENSIONS, ...JAVASCRIPT_EXTENSIONS].map((extension) => `${bare}/index${extension}`);
    const files = [...named(TYPESCRIPT_EXTENSIONS), place, ...named(JAVASCRIPT_EXTENSIONS), ...index, ...named(DECLARATION_EXTENSIONS)];
    return isSkipped(place) || isOutside(place) ? undefined : files.find((file) => statOf(file)?.isFile());
  };

  /** A `lib` or a `types` may be where the source is, not a build: with TypeScript in it, or in a package without `src`. */
  const isBuild = (folder, target) => {
    const [first] = target.split('/');
    if (!BUILD_FOLDER.test(first) || (first === target && path.extname(target))) return false;
    const file = locate(path.posix.join(folder, target));
    return !file || (!TYPESCRIPT.test(file) && Boolean(statOf(`${folder}/src`)?.isDirectory()));
  };

  /** @param {RepoPackage} repoPackage @param {string} key `.`, `./cart`, `#src/cart` @returns {string | undefined} */
  const sourceOf = ({ folder, manifest }, key) => {
    const targets = targetsOf(manifest, key).map(({ file, isUsual }) => ({ file: withoutDot(file), isUsual }));
    const builds = targets.filter(({ file }) => isBuild(folder, file));
    const usualBuilds = builds.filter(({ isUsual }) => isUsual);
    const others = targets.filter((target) => !builds.includes(target)).map(({ file }) => file);
    // next to a build, these are often just a door to it: an `index.js` that requires `./dist`, a `.d.ts` that re-exports it
    const isDoor = (file) => builds.length > 0 && (DECLARATION.test(file) || (!file.includes('/') && !TYPESCRIPT.test(file)));
    const name = key === '.' ? 'index' : withoutExtension(key.replace(/^(?:\.\/|#)/, ''));
    const sources = [...sourcePaths((usualBuilds.length ? usualBuilds : builds).map(({ file }) => file), name), name];
    const candidates = [
      ...others.filter((file) => !isDoor(file)), // `"source": "./src/index.ts"`
      ...sources.map((file) => `src/${file}`),
      ...sources, // a package without `src`
      ...others.filter(isDoor),
    ];
    for (const candidate of candidates) {
      const file = locate(path.posix.join(folder, candidate));
      if (file) return file;
    }
    return undefined;
  };

  /** @type {Map<string, string | undefined>} */
  const known = new Map();
  /** @param {RepoPackage} repoPackage @param {string} specifier */
  const sourceOnce = (repoPackage, specifier) => {
    const id = `${repoPackage.folder}\n${specifier}`;
    if (!known.has(id)) known.set(id, sourceOf(repoPackage, specifier.startsWith('#') ? specifier : `.${specifier.slice(packageName(specifier).length)}`));
    return known.get(id);
  };

  /** The package whose folder a file is in. @param {string} file @returns {RepoPackage | undefined} */
  const packageAround = (file) => {
    const folder = path.posix.dirname(file);
    return folder === '.' ? byFolder.get('') : byFolder.get(folder) ?? packageAround(folder);
  };

  /** The packages of the repo that an import may name: more than one when they share the name. */
  const packagesNamed = (specifier, from) => {
    if (!specifier.startsWith('#')) return byName.get(packageName(specifier)) ?? [];
    const own = packageAround(from);
    return own && targetsOf(own.manifest, specifier).length ? [own] : [];
  };

  return {
    /**
     * Does it name a package of the repo, or something in it?
     * @param {string} specifier
     * @param {string} from the file that imports it
     */
    isOwn: (specifier, from) => packagesNamed(specifier, from).length > 0,
    /**
     * The file that an import leads to: the one that the resolver found, unless it is the build of a package of the repo.
     * @param {string} specifier one that `isOwn`
     * @param {string} from
     * @param {string | null} found relative to the root; null when it found nothing
     * @returns {string | null} null when nothing tells which file it is
     */
    follow(specifier, from, found) {
      const named = packagesNamed(specifier, from);
      const holder = found === null ? undefined : named.find(({ folder }) => folder === '' || found.startsWith(`${folder}/`));
      const readable = found === null || isSkipped(found) ? null : found;
      if (readable && !(holder && isBuild(holder.folder, holder.folder ? readable.slice(holder.folder.length + 1) : readable))) return readable;
      const repoPackage = holder ?? (named.length === 1 ? named[0] : undefined); // two with one name: nothing tells which
      return (repoPackage && sourceOnce(repoPackage, specifier)) ?? readable;
    },
  };
}

/**
 * Says whether an import that leads nowhere should have led to code: a style sheet or an image of another package is
 * made by its build, and no rule looks at it.
 * @param {string} specifier
 */
export const isCode = (specifier) => !NOT_CODE.test(specifier.replace(/\?.*$/, ''));

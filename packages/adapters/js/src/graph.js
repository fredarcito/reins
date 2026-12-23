// Computes the dependency graph with dependency-cruiser and returns it in the contract's format.
import { readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { cruise, getAvailableTranspilers } from 'dependency-cruiser';
import { matchesAny } from '@agentreins/core/contract';
import { readAliases } from './aliases.js';
import { resolveBarrels, textReader } from './barrels.js';
import { detectFramework } from './detect.js';
import { isOutside, namesInRepo } from './links.js';
import { loadPreset } from './presets.js';
import { computedImportPrefixes } from './source.js';
import { importsOfThisRepo, looksLocal, notFollowedWarning, unresolvedWarning } from './unresolved.js';
import { CONDITIONS, isCode, readWorkspaces } from './workspaces.js';

/** Folders never scanned: packages, builds, and what a framework generates (a config there is still read for its aliases). */
export const IGNORED_DIRS = ['node_modules', '.git', '.next', '.nuxt', '.svelte-kit', '.wxt', '.output', '.reins', 'dist', 'build', 'out', 'coverage', '.turbo', '.vercel', '.cache', 'storybook-static'];
/** The ones of a build. An import that leads there is not followed, but it is known: it may stand for a source file (workspaces.js). */
const BUILD_DIRS = ['dist', 'build', 'out'];
const inFolder = (dirNames) => `(^|/)(${dirNames.map((dirName) => dirName.replace(/\./g, '\\.')).join('|')})(/|$)`;
const NEVER_NAMED = IGNORED_DIRS.filter((dirName) => !BUILD_DIRS.includes(dirName));
const EXCLUDE = inFolder(NEVER_NAMED);
const IN_BUILD = new RegExp(inFolder(BUILD_DIRS));
/** A glob that leaves out a whole folder (`legacy/**`), which dependency-cruiser can skip without reading it. */
const WHOLE_FOLDER = /^([^*?{]+)\/\*\*$/;
const escapeRegExp = (text) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
/** @param {string[]} globs @returns {string[]} */
const skippedFolders = (globs) => globs.flatMap((glob) => WHOLE_FOLDER.exec(glob)?.[1] ?? []).map((folder) => `^${escapeRegExp(folder)}(/|$)`);
const TS_FILE = /\.(ts|tsx|mts|cts)$/;

/**
 * The last graph built for each repo root, for `exportsCarrying` (exports.js), which runs in the same process right
 * after it: how each file's import specifiers resolve, the barrels, and how a barrel's export resolves to a file.
 * @type {Map<string, { specs: Map<string, Map<string, string>>, barrels: Set<string>, resolveName: (barrel: string, name: string) => { file: string, name: string } | null, namespaceName: (barrel: string, name: string) => boolean, reachesFile: (barrel: string, file: string) => boolean }>}
 */
export const lastAnalysis = new Map();

/** Presets of React Native apps: Metro resolves platform files, and the native projects are not JavaScript. */
const REACT_NATIVE_PRESETS = ['react-native', 'expo-router'];
const PLATFORMS = ['ios', 'android', 'native', 'web'];
const SOURCE_EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js'];
// Metro's order: `./Button` is Button.ios.tsx before Button.native.tsx before Button.tsx. The other platforms' files
// are linked afterwards (`linkPlatformVariants`), so the first platform chosen here only decides which one resolves.
const REACT_NATIVE_EXTENSIONS = [
  ...PLATFORMS.flatMap((platform) => SOURCE_EXTENSIONS.map((extension) => `.${platform}${extension}`)),
  '.js', '.cjs', '.mjs', '.jsx', '.ts', '.tsx', '.d.ts', '.cts', '.mts', '.json',
];
// Xcode and Gradle projects, and Expo's local cache: generated bundles there would add files nobody imports.
const REACT_NATIVE_EXCLUDE = '^(ios|android|\\.expo)/';
/** `src/Button.ios.tsx` -> `src/Button` (the module a platform-less import names); null for other files. */
const PLATFORM_FILE = new RegExp(`^(.+)\\.(?:${PLATFORMS.join('|')})\\.(?:tsx?|jsx?)$`);
const PLAIN_FILE = /^(.+)\.(?:tsx?|jsx?)$/;

/** @param {string} filePath */
const toPosix = (filePath) => filePath.split(path.sep).join('/');

/** True if the repo has TypeScript sources (stops at the first one). */
function hasTypeScript(root, isIgnored, folder = '', depth = 0) {
  if (depth > 12) return false;
  for (const entry of readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const file = folder ? `${folder}/${entry.name}` : entry.name;
    if (isIgnored(file)) continue;
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.includes(entry.name)) continue;
      if (hasTypeScript(root, isIgnored, file, depth + 1)) return true;
    } else if (TS_FILE.test(entry.name) && !entry.name.endsWith('.d.ts')) return true;
  }
  return false;
}

/**
 * Without the `typescript` package, dependency-cruiser silently skips .ts/.tsx files, and check would pass
 * without looking at them. Fail loudly instead.
 */
function assertTypeScriptAvailable(repoPath, isIgnored) {
  const problem = typeScriptProblem(repoPath, Boolean(getAvailableTranspilers().find((transpiler) => transpiler.name === 'typescript')?.available), isIgnored);
  if (problem) throw new Error(problem);
}

/**
 * @param {string} repoPath
 * @param {boolean} available whether dependency-cruiser can load the typescript package
 * @param {(file: string) => boolean} [isIgnored] what the plan leaves out
 * @returns {string | null} error message, or null when there is no problem
 */
export function typeScriptProblem(repoPath, available, isIgnored = () => false) {
  if (available || !hasTypeScript(repoPath, isIgnored)) return null;
  return (
    'adapter-js: this repo has TypeScript files, but the "typescript" package is not available, so they would be skipped silently.\n' +
    'Fix: install it in the repo (e.g. `pnpm add -D typescript`) and run again.'
  );
}

/**
 * An import of `./Button` resolves to one platform's file (Button.ios.tsx), but the app also ships Button.android.tsx
 * and maybe Button.tsx. Adds an edge, of the same kind, to every other variant of the same module, so no platform's
 * file looks like an orphan and its imports are checked too.
 * @param {import('@agentreins/core/contract').Edge[]} edges
 * @param {string[]} files
 */
function linkPlatformVariants(edges, files) {
  /** @type {Map<string, string[]>} module path without platform and extension -> its files */
  const variants = new Map();
  for (const file of files) {
    const module = PLATFORM_FILE.exec(file)?.[1] ?? PLAIN_FILE.exec(file)?.[1];
    if (!module) continue;
    if (!variants.has(module)) variants.set(module, []);
    /** @type {string[]} */ (variants.get(module)).push(file);
  }
  const seen = new Set(edges.map((edge) => `${edge.from}|${edge.to}`));
  for (const edge of [...edges]) {
    const module = PLATFORM_FILE.exec(edge.to)?.[1] ?? PLAIN_FILE.exec(edge.to)?.[1];
    const siblings = module ? variants.get(module) ?? [] : [];
    if (!siblings.some((file) => PLATFORM_FILE.test(file))) continue;
    for (const sibling of siblings) {
      if (sibling === edge.from || seen.has(`${edge.from}|${sibling}`)) continue;
      seen.add(`${edge.from}|${sibling}`);
      edges.push({ from: edge.from, to: sibling, kind: edge.kind });
    }
  }
}

const SCRIPT_FILE = /\.(?:[cm]?[jt]sx?)$/;

/**
 * Files that load a local-looking path computed at run time (`` import(`../locales/${locale}`) ``): the import graph
 * can't follow them, so the files they load look unimported. Only paths that start like a local import count;
 * `import(url)` or `require(name)` say nothing about repo files.
 * @param {(file: string) => string} read the graph's shared reader ('' for a file it can't read; it records those)
 * @param {string[]} files
 * @param {string[]} aliasNames
 * @returns {{ from: string, written: string }[]} the file and the fixed start of the path as written
 */
function computedLocalImports(read, files, aliasNames) {
  const found = [];
  for (const file of files) {
    if (!SCRIPT_FILE.test(file)) continue;
    const source = read(file);
    if (!/(?:import|require)\s*\(/.test(source)) continue;
    for (const written of computedImportPrefixes(source)) if (looksLocal(written, aliasNames)) found.push({ from: file, written });
  }
  return found;
}

/**
 * Where a computed path's fixed start points in the repo, as a repo-relative prefix (`src/locales/`), or null when
 * it can't tell (an alias that isn't declared, a path outside the repo).
 * @param {string} root
 * @param {string} from the file that loads it
 * @param {string} written e.g. `../locales/` or `@/locales/`
 * @param {Record<string, string[]>} alias dependency-cruiser aliases (absolute targets)
 */
function repoPrefix(root, from, written, alias) {
  if (written.startsWith('.')) return insideRepo(path.posix.join(path.posix.dirname(from), written));
  for (const [name, targets] of Object.entries(alias)) {
    const key = name.replace(/\$$/, '');
    if (written !== key && !written.startsWith(`${key}/`)) continue;
    if (targets[0] === undefined) return null;
    // an alias to the repo root (`"@/*": ["./*"]`) is '' here: join, never concatenate, or the prefix starts with '/'
    return insideRepo(path.posix.join(toPosix(path.relative(root, targets[0])) || '.', written.slice(key.length)));
  }
  return null;
}

/**
 * A joined path as a repo-relative prefix, or null when it leaves the repo or is the whole repo (`./${name}` in a
 * root file): a prefix that matches every file would list that loader for every change.
 * @param {string} joined
 */
function insideRepo(joined) {
  const prefix = path.posix.normalize(joined);
  const outside = prefix === '..' || prefix.startsWith('../') || prefix.startsWith('/');
  return outside || prefix === '.' || prefix === './' ? null : prefix;
}

/** @param {string[]} dependencyTypes */
function kindOf(dependencyTypes) {
  if (dependencyTypes.includes('type-only') || dependencyTypes.includes('type-import')) return 'type';
  if (dependencyTypes.includes('dynamic-import')) return 'dynamic';
  return 'static';
}

/**
 * @param {string} repoPath
 * @param {{ preset?: string, ignore?: string[] }} [config] the parsed architecture.yml (uses `preset` and `ignore`)
 * @returns {Promise<{ edges: import('@agentreins/core/contract').Edge[], files: string[], entries: string[], warnings: string[], barrels: string[], uses: { from: string, to: string }[], names: { from: string, to: string, names: string[] | null }[], dynamicLoads: { from: string, prefix: string }[] }>}
 */
export async function graph(repoPath, config = {}) {
  // Real path: symlinked workspaces resolve to real paths, which must stay inside the root (macOS /var -> /private/var).
  const root = realpathSync(path.resolve(repoPath));
  const ignore = config.ignore ?? [];
  const ignored = (file) => ignore.length > 0 && matchesAny(file, ignore);
  assertTypeScriptAvailable(root, ignored);
  const aliases = readAliases(root);
  const warnings = [...aliases.warnings];
  const aliasNames = Object.keys(aliases.alias).map((alias) => alias.replace(/\$$/, ''));
  const presetName = config.preset ?? detectFramework(root)?.suggestedPreset;
  const reactNative = presetName !== undefined && REACT_NATIVE_PRESETS.includes(presetName);

  /**
   * @param {string[]} places files, or '.' for the whole repo
   * @param {Record<string, string[]>} alias
   * @param {string[]} modules where the packages are
   * @param {string} doNotFollow the files that are named, but not read
   */
  const cruiseFrom = async (places, alias, modules, doNotFollow) => {
    const result = await cruise(
      places,
      {
        baseDir: root,
        exclude: { path: [EXCLUDE, ...(reactNative ? [REACT_NATIVE_EXCLUDE] : []), ...skippedFolders(ignore)] },
        doNotFollow: { path: doNotFollow },
        tsPreCompilationDeps: true,
        skipAnalysisNotInRules: true, // its cycles, dependents and orphans: the core finds its own
        // Packages that only declare "exports" (e.g. workspace packages in a monorepo) don't resolve without this,
        // and their edges would disappear. Symlinked workspaces resolve to their real path inside the repo.
        enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: CONDITIONS },
      },
      { alias, modules, ...(reactNative ? { extensions: REACT_NATIVE_EXTENSIONS } : {}) },
    );
    return /** @type {import('dependency-cruiser').ICruiseResult} */ (result.output);
  };
  const output = await cruiseFrom(['.'], aliases.alias, [...aliases.modules, 'node_modules'], inFolder(['node_modules', ...BUILD_DIRS]));

  const nameInRepo = namesInRepo(root, NEVER_NAMED, ignored); // the copy of what is staged links the builds too
  const workspaces = readWorkspaces(root, IGNORED_DIRS, ignored);
  // a file outside the root is also read by its name in the repo when a link leads to it, so this one is left out
  const isLocalFile = (cruised) => !cruised.coreModule && !cruised.couldNotResolve && !/(^|\/)node_modules\//.test(cruised.source) && !isOutside(cruised.source) && !IN_BUILD.test(cruised.source) && !ignored(toPosix(cruised.source));
  const files = output.modules.filter(isLocalFile).map((cruised) => toPosix(cruised.source)).sort();
  const edges = [];
  /** @type {import('./unresolved.js').UnresolvedImport[]} */
  const unresolved = [];
  /** @type {import('./unresolved.js').UnresolvedImport[]} the ones of a package of this repo */
  const notFollowed = [];
  /** @type {{ from: string, specifier: string, to: string }[]} the ones whose file was found here */
  const foundHere = [];
  /** @type {Map<string, Map<string, string>>} per file: import specifier -> local file it resolves to */
  const specs = new Map();
  const addEdge = (from, to, { module: specifier, dependencyTypes }) => {
    if (IN_BUILD.test(to) || ignored(to)) return;
    edges.push({ from, to, kind: kindOf(dependencyTypes) });
    if (!specs.has(from)) specs.set(from, new Map());
    /** @type {Map<string, string>} */ (specs.get(from)).set(specifier, to);
  };
  for (const cruised of output.modules) {
    if (!isLocalFile(cruised)) continue;
    const from = toPosix(cruised.source);
    for (const dependency of cruised.dependencies) {
      const { module: specifier, resolved, couldNotResolve } = dependency;
      if (dependency.coreModule || (!couldNotResolve && /(^|\/)node_modules\//.test(resolved))) continue;
      const isComment = dependency.moduleSystem === 'tsd'; // `/// <reference path="types/app.d.ts" />`: no alias works there
      const isOwn = workspaces.isOwn(specifier, from);
      if (couldNotResolve && !isOwn) {
        if ((!isComment || specifier.startsWith('.')) && !IN_BUILD.test(specifier)) unresolved.push({ from, specifier });
        continue;
      }
      const found = couldNotResolve ? null : nameInRepo(resolved);
      if (!couldNotResolve && found === null) continue; // outside the repo
      const to = isOwn ? workspaces.follow(specifier, from, found) : found;
      if (to === null) {
        if (!isComment && isCode(specifier)) notFollowed.push({ from, specifier });
      } else if (couldNotResolve) foundHere.push({ from, specifier, to });
      else addEdge(from, to, dependency);
    }
  }
  if (foundHere.length) {
    // an import that was not resolved comes without its kind (only of types, dynamic): with its file known, it is read again
    const idOf = (from, specifier) => `${from}\n${specifier}`;
    const fileOf = new Map(foundHere.map(({ from, specifier, to }) => [idOf(from, specifier), to]));
    // `#src/cart` is another file in another package: any of them does here, where only the kind is read
    const byName = Object.fromEntries(foundHere.map(({ specifier, to }) => [`${specifier}$`, [path.join(root, to)]]));
    const again = await cruiseFrom([...new Set(foundHere.map(({ from }) => from))], byName, [], '.');
    for (const { source, dependencies } of again.modules) {
      const from = toPosix(source);
      for (const dependency of dependencies) {
        const to = fileOf.get(idOf(from, dependency.module));
        if (to !== undefined) addEdge(from, to, dependency);
      }
    }
  }
  if (reactNative) linkPlatformVariants(edges, files);
  const byPlatform = reactNative ? files.flatMap((file) => PLATFORM_FILE.exec(file)?.[1] ?? []) : []; // an import names Button.ios.tsx as Button
  const ofThisRepo = importsOfThisRepo(root, [...files, ...byPlatform], unresolved, aliasNames);
  if (ofThisRepo.length) warnings.push(unresolvedWarning(ofThisRepo, aliases.missing));
  if (notFollowed.length) warnings.push(notFollowedWarning(notFollowed));

  const read = textReader(root);
  const computed = computedLocalImports(read, files, aliasNames);
  /** @type {{ from: string, prefix: string }[]} for `reins impact`: files under `prefix` may be loaded by `from` */
  const dynamicLoads = [];
  for (const load of computed) {
    const prefix = repoPrefix(root, load.from, load.written, aliases.alias);
    if (prefix) dynamicLoads.push({ from: load.from, prefix });
  }
  if (computed.length) {
    const listed = computed.map((load) => `${load.from} (\`${load.written}…\`)`);
    const shown = listed.slice(0, 5).join(', ') + (listed.length > 5 ? `, and ${listed.length - 5} more` : '');
    warnings.push(
      `${computed.length} dynamic import(s) build their path at run time, so the files they load don't show as imported ` +
        `(impact and the rules don't see those dependencies): ${shown}.`,
    );
  }

  const entryGlobs = presetName ? loadPreset(presetName).entries : [];
  const entries = files.filter((file) => matchesAny(file, entryGlobs));
  // what each importer really uses through re-export files, for reins init and impact (the rules keep the real edges),
  // and which exports of each file it uses, for `reins impact --export`
  const { barrels, uses, names, resolveName, namespaceName, reachesFile } = resolveBarrels(root, edges, specs, read);
  if (read.failed.size) {
    const unreadable = [...read.failed].sort();
    warnings.push(
      `${unreadable.length} file(s) could not be read, so their dynamic imports and import names are not known: ` +
        `${unreadable.slice(0, 5).join(', ')}${unreadable.length > 5 ? `, and ${unreadable.length - 5} more` : ''}.`,
    );
  }
  lastAnalysis.set(root, { specs, barrels: new Set(barrels), resolveName, namespaceName, reachesFile });
  return { edges, files, entries, warnings, barrels, uses, names, dynamicLoads };
}

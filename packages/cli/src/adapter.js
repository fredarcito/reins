// Finds and loads the language adapter named in architecture.yml.
// Resolution starts at the consumer repo (not at the CLI's own folder): with pnpm, the CLI can't see packages
// it doesn't declare, and adapters are installed separately. Only `setup` (and `update`) install packages.
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONTRACT_VERSION, validateAdapter } from '@agentreins/core';
import { CliError, installedCheckout, installCommand, installDependenciesCommand } from './context.js';
import { pkg as cliPkg, SCOPE } from './scope.js';

/** Package names tried, in order, for adapter `name`. */
export const candidates = (name) => [`${SCOPE}/adapter-${name}`, `reins-adapter-${name}`];

/** Directory of a resolved package, walking up from its entry file to the package.json with that name. */
function packageDir(entry, pkgName) {
  let dir = path.dirname(entry);
  while (dir !== path.dirname(dir)) {
    const file = path.join(dir, 'package.json');
    if (existsSync(file)) {
      try {
        if (JSON.parse(readFileSync(file, 'utf8')).name === pkgName) return dir;
      } catch {
        /* keep walking */
      }
    }
    dir = path.dirname(dir);
  }
  return null;
}

/** The first of `names` the repo's package.json lists as a dependency, or null. */
function listedPackage(repoRoot, names) {
  try {
    const { dependencies, devDependencies, optionalDependencies } = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    const listed = { ...dependencies, ...devDependencies, ...optionalDependencies };
    return names.find((name) => Object.hasOwn(listed, name)) ?? null;
  } catch {
    return null; // no package.json, or not valid JSON
  }
}

/**
 * @param {string} repoRoot
 * @param {string} name adapter name from architecture.yml, e.g. "js"
 * @param {{ searchPaths?: string[] }} [opts] extra folders to resolve from (tests, monorepo setups)
 * @returns {Promise<{ adapter: import('@agentreins/core/contract').Adapter, packageName: string, version: string }>}
 */
export async function resolveAdapter(repoRoot, name, opts = {}) {
  const bases = [...new Set([repoRoot, installedCheckout(repoRoot)]), ...(opts.searchPaths ?? [])];
  for (const pkgName of candidates(name)) {
    for (const base of bases) {
      const req = createRequire(path.join(base, 'package.json'));
      let entry;
      try {
        entry = req.resolve(pkgName);
      } catch {
        continue;
      }
      const dir = packageDir(entry, pkgName);
      const pkg = dir ? JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) : {};
      const declared = pkg.reins?.contract;
      if (declared !== CONTRACT_VERSION) {
        throw new CliError(
          `${pkgName}@${pkg.version ?? '?'} implements adapter contract ${declared ?? '(none declared)'}, but this version of reins needs contract ${CONTRACT_VERSION}.\n` +
            `Fix: install a matching version of ${pkgName} and ${cliPkg.name}.`,
        );
      }
      const mod = await import(pathToFileURL(entry).href);
      const adapter = mod.default ?? mod;
      const problems = validateAdapter(adapter);
      if (problems.length) throw new CliError(`${pkgName} is not a valid reins adapter:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
      return { adapter, packageName: pkgName, version: pkg.version ?? '?' };
    }
  }
  const listed = listedPackage(repoRoot, candidates(name));
  // a fresh clone or a new worktree: adding the package again would only change package.json and the lockfile
  if (listed) {
    throw new CliError(`Adapter "${name}" is not installed here: package.json lists ${listed}, but the dependencies are missing.\nFix: ${installDependenciesCommand(repoRoot)}`);
  }
  const [official] = candidates(name);
  throw new CliError(
    `Adapter "${name}" is not installed (looked for ${candidates(name).join(' and ')}).\n` +
      `Fix: ${installCommand(repoRoot, official)}`,
  );
}

/**
 * Marker files of each language, in order: the first adapter found is the repo's main language. A Tauri app keeps
 * its Rust crate in src-tauri/ and its web frontend at the root, so there `js` comes first and `rust` second.
 * @type {{ name: string, files: string[] }[]} `files`: all of them must exist
 */
const LANGUAGE_MARKERS = [
  { name: 'rails', files: ['Gemfile', 'config/application.rb'] },
  { name: 'rust', files: ['Cargo.toml'] },
  { name: 'js', files: ['package.json'] },
  { name: 'rust', files: ['src-tauri/Cargo.toml'] },
];

/**
 * Cheap guess of which adapters a repo needs, before any adapter is installed. Only looks at marker files.
 * The first one is the repo's main language; `init` adds the others when they are installed and recognize the repo
 * (a Rails app with a Vite frontend is `rails` + `js`; a Rails API whose package.json only holds tooling is `rails`;
 * a Tauri app is `js` + `rust`).
 * @returns {string[]}
 */
export function guessAdapterNames(repoRoot) {
  const found = LANGUAGE_MARKERS.filter((marker) => marker.files.every((file) => existsSync(path.join(repoRoot, file))));
  const names = [...new Set(found.map((marker) => marker.name))];
  // `reins setup` gives a Rails or Rust repo a package.json only to run reins: that is no JavaScript code
  return names.length > 1 && onlyReinsTooling(repoRoot) ? names.filter((name) => name !== 'js') : names;
}

/**
 * A package a package.json may hold only to run reins and its git hook. The JavaScript adapter is not one: whoever
 * declared it chose to check JavaScript.
 */
const isReinsTooling = (name) => (name.startsWith(`${SCOPE}/`) && name !== `${SCOPE}/adapter-js`) || ['husky', 'lefthook'].includes(name);

/** True when package.json declares reins and nothing else but a hook manager (an empty one is a JavaScript project). */
function onlyReinsTooling(repoRoot) {
  try {
    const manifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    const names = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
    return names.some((name) => name.startsWith(`${SCOPE}/`)) && names.every(isReinsTooling);
  } catch {
    return false;
  }
}

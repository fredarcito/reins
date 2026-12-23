// prepareCheckout: makes a copy of the repo without its packages resolvable, without installing anything: a checkout of
// another commit (a git worktree), or what is staged. It mirrors every node_modules of the main checkout entry by entry.
// Workspace links (a symlink whose target is a package inside the repo) are recreated relative to the copy, so they
// resolve to its own code. Everything else points by absolute path at the main checkout's install. A config with aliases
// that a tool generates and git ignores (`.nuxt/tsconfig.json`) is linked too.
import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, statSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { readAliases } from './aliases.js';
import { isOutside } from './links.js';

// Folders that hold build output or caches, never a package's own node_modules worth mirroring.
const SKIP_DIRS = new Set(['.git', 'node_modules', '.reins', '.next', '.nuxt', '.svelte-kit', '.turbo', '.nx', '.cache', '.yarn', 'dist', 'build', 'out', 'coverage']);

/**
 * @param {string} checkoutDir
 * @param {string} repoRoot
 * @returns {{ warnings: string[] }}
 */
export function prepareCheckout(checkoutDir, repoRoot) {
  const warnings = [];
  const root = realpathSync(repoRoot);
  const checkout = realpathSync(checkoutDir);
  let failed = 0;
  linkMissingConfigs(root, checkout, () => failed++);
  if (existsSync(path.join(root, '.pnp.cjs')) || existsSync(path.join(root, '.pnp.js'))) {
    warnings.push('Yarn Plug\'n\'Play has no node_modules, so in a copy of the repo (the base of a pull request, what is staged) imports between its packages are not followed.');
    return { warnings };
  }
  for (const relativeDir of findNodeModules(root, root, [], () => failed++)) {
    const parent = path.join(checkout, path.dirname(relativeDir));
    if (!existsSync(parent)) continue; // the package does not exist at that commit
    mirror(path.join(root, relativeDir), path.join(checkout, relativeDir), root, checkout, () => failed++);
  }
  if (failed) warnings.push(`${failed} node_modules entries or config files could not be read or linked, so imports through them are not followed in a copy of the repo (the base of a pull request, what is staged).`);
  return { warnings };
}

/**
 * Links the config files that the copy names and only the main checkout has, each by its topmost folder that is missing:
 * the alias paths they write (`../src/*`) then lead to the code of the copy.
 */
function linkMissingConfigs(root, checkout, onError) {
  for (const { file } of readAliases(checkout).missing) {
    if (isOutside(file) || !existsSync(path.join(root, file))) continue;
    let name = file;
    while (path.posix.dirname(name) !== '.' && !existsSync(path.join(checkout, path.posix.dirname(name)))) name = path.posix.dirname(name);
    if (existsSync(path.join(checkout, name))) continue; // the folder came with another file
    try {
      symlinkSync(path.join(root, name), path.join(checkout, name), name === file ? 'file' : 'junction');
    } catch {
      onError();
    }
  }
}

/** Repo-relative paths of every node_modules folder (or link to one) that is not inside another one. */
function findNodeModules(root, dir, out, onError) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    onError();
    return out;
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules') {
      // a root node_modules may itself be a link to a folder elsewhere: follow it
      let isDir = entry.isDirectory();
      if (entry.isSymbolicLink()) {
        try { isDir = statSync(path.join(dir, entry.name)).isDirectory(); } catch { isDir = false; }
      }
      if (isDir) out.push(path.relative(root, path.join(dir, entry.name)));
    } else if (entry.isDirectory() && !SKIP_DIRS.has(entry.name)) findNodeModules(root, path.join(dir, entry.name), out, onError);
  }
  return out;
}

function mirror(src, dest, root, checkout, onError) {
  mkdirSync(dest, { recursive: true });
  let names;
  try {
    names = readdirSync(src);
  } catch {
    onError();
    return;
  }
  for (const name of names) {
    const from = path.join(src, name);
    const to = path.join(dest, name);
    if (existsSync(to) || name === '.bin') continue;
    try {
      const stats = lstatSync(from);
      if (stats.isSymbolicLink()) {
        let target;
        try { target = realpathSync(from); } catch { continue; } // dangling link
        const relative = path.relative(root, target);
        const inRepo = !relative.startsWith('..') && !path.isAbsolute(relative);
        const workspace = inRepo && !relative.split(path.sep).includes('node_modules');
        // a workspace link points at the checkout's copy, relative like pnpm writes it
        symlinkSync(workspace ? path.relative(path.dirname(to), path.join(checkout, relative)) : target, to);
      } else if (stats.isDirectory() && name.startsWith('@')) mirror(from, to, root, checkout, onError);
      else symlinkSync(from, to); // real dir or file (npm/hoisted layout, pnpm's .pnpm store)
    } catch {
      onError();
    }
  }
}

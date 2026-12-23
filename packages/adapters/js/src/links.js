// Files reached through a link. An import resolves to the real path of a file, and a link may lead outside the repo: to
// a folder shared with another one, to a package linked with `npm link`, or, in the copy of what is staged that
// `reins check --staged` analyzes, to the code git ignores.
import { readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';

const toPosix = (file) => file.split(path.sep).join('/');

/** @param {string} file relative to the root, as dependency-cruiser writes it */
export const isOutside = (file) => toPosix(file).startsWith('../') || path.isAbsolute(file);

const contains = (folder, file) => file === folder || file.startsWith(folder + path.sep);

/** Links whose target is outside the repo, the longest target first. */
function linksToOutside(root, skippedDirs, isIgnored) {
  const links = [];
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (skippedDirs.includes(entry.name)) continue;
      const file = path.join(dir, entry.name);
      if (isIgnored(toPosix(path.relative(root, file)))) continue;
      if (entry.isDirectory()) visit(file);
      else if (entry.isSymbolicLink()) {
        let target;
        try { target = realpathSync(file); } catch { continue; } // it leads nowhere
        if (!contains(root, target)) links.push({ name: path.relative(root, file), target });
      }
    }
  };
  visit(root);
  return links.sort((first, second) => second.target.length - first.target.length);
}

/**
 * The name a resolved file has in the repo. One outside the root keeps the name of the link that leads to it; without
 * a link it is not part of the repo, like any package: null.
 * @param {string} root real path
 * @param {string[]} skippedDirs folders the graph never reads
 * @param {(file: string) => boolean} isIgnored what the plan leaves out: a link there names nothing
 * @returns {(file: string) => string | null}
 */
export function namesInRepo(root, skippedDirs, isIgnored) {
  /** @type {{ name: string, target: string }[] | undefined} */
  let links; // looked for only when a file is outside: most repos have none
  return (file) => {
    if (!isOutside(file)) return toPosix(file);
    links ??= linksToOutside(root, skippedDirs, isIgnored);
    const absolute = path.resolve(root, file);
    const link = links.find(({ target }) => contains(target, absolute));
    return link ? toPosix(path.join(link.name, path.relative(link.target, absolute))) : null;
  };
}

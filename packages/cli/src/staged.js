// What `git commit` is about to record: the index, not the files on disk. Inside a hook git names the index of that
// commit in GIT_INDEX_FILE (`git commit -a` and `git commit <path>` use a temporary one), and every git call here
// inherits it. Nothing here writes to the index or to the person's files.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readlinkSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cleaningUp } from './cleanup.js';
import { CliError, isGitRepo } from './context.js';

/** Git without the writes it does by its own (refreshing the index) and without downloading Git LFS files. */
const READ_ONLY = { GIT_OPTIONAL_LOCKS: '0', GIT_LFS_SKIP_SMUDGE: '1' };

function git(root, args, input = '') {
  try {
    return execFileSync('git', args, { cwd: root, env: { ...process.env, ...READ_ONLY }, input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: 'pipe' });
  } catch (error) {
    throw new CliError(`git ${args[0]} failed: ${String(error.stderr ?? '').trim() || error.message}`);
  }
}

/** Names as git keeps them: with `-z` it never quotes or escapes them, whatever characters they have. */
const names = (text) => text.split('\0').filter(Boolean);

/** The modes git gives to what is not a plain file. The index has the commit of a submodule, not its files. */
const LINK = '120000';
const SUBMODULE = '160000';

/**
 * @typedef {object} IndexEntry
 * @property {string} file
 * @property {string} mode
 * @property {boolean} skipped    marked `skip-worktree`: by a person, or by a sparse checkout
 * @property {boolean} unwatched  git was told not to look at what the disk has (`assume-unchanged`, `skip-worktree`)
 * @property {boolean} leftOut    a sparse checkout left it out of the disk
 */

/** @returns {IndexEntry[]} every file the commit will have */
function indexEntries(root) {
  return names(git(root, ['ls-files', '-v', '--stage', '-z'])).map((entry) => {
    const [details, file] = [entry.slice(0, entry.indexOf('\t')), entry.slice(entry.indexOf('\t') + 1)];
    const [tag, mode] = details.split(' '); // `H`, or `S` for `skip-worktree`; lowercase for `assume-unchanged`
    const skipped = tag.toUpperCase() === 'S';
    return { file, mode, skipped, unwatched: skipped || tag !== tag.toUpperCase(), leftOut: skipped && !existsSync(path.join(root, file)) };
  });
}

/**
 * @typedef {object} StagedChange
 * @property {string[]} files          staged files (added, changed or renamed; a deleted one has nothing to check)
 * @property {IndexEntry[]} entries
 * @property {string[]} changedOnDisk  files of the index that are not on disk as they are staged, or that may not be
 */

/**
 * @param {string} root
 * @returns {StagedChange}
 */
export function stagedChange(root) {
  if (!isGitRepo(root)) throw new CliError('--staged needs a git repository: it checks what `git commit` is about to record.');
  const entries = indexEntries(root);
  return {
    files: names(git(root, ['diff', '--cached', '--name-only', '-z', '--no-renames', '--diff-filter=d'])),
    entries,
    // plumbing on purpose: `git diff` may rewrite the index to refresh it. Neither says anything of a file git doesn't look at
    changedOnDisk: [...names(git(root, ['diff-files', '--name-only', '-z', '--ignore-submodules'])), ...entries.filter(({ unwatched, leftOut }) => unwatched && !leftOut).map(({ file }) => file)],
  };
}

/** The same name however it is written: macOS can spell an accent in two ways, and it finds a file in any case. */
const canonicalName = (file) => file.normalize('NFC').toLowerCase();

/**
 * Finds the name the index has for a file found on disk: null for a file nobody has staged.
 * @param {string[]} indexed
 * @returns {(file: string) => string | null}
 */
export function indexNames(indexed) {
  const exact = new Set(indexed);
  const byCanonicalName = new Map(indexed.map((file) => [canonicalName(file), file]));
  return (file) => (exact.has(file) ? file : byCanonicalName.get(canonicalName(file)) ?? null);
}

/** A link that leads outside the repo by a relative path would lead somewhere else from the copy: gives it the real path. */
function repointLink(root, folder, file) {
  const link = path.join(folder, file);
  let text;
  try {
    text = readlinkSync(link);
  } catch {
    return; // where git can't make links (Windows) it writes a file with the text, in the repo too
  }
  const target = path.resolve(root, path.dirname(file), text);
  if (path.isAbsolute(text) || path.relative(root, target).split(path.sep)[0] !== '..') return;
  rmSync(link);
  symlinkSync(target, link);
}

/** Writes these entries of the index as git would write them in the repo. */
function writeEntries(root, folder, entries) {
  const written = entries.filter(({ mode }) => mode !== SUBMODULE);
  // git leaves out what is marked `skip-worktree` (since 2.36) unless it is told not to; an older one doesn't know the option
  const options = written.some(({ skipped }) => skipped) ? ['--ignore-skip-worktree-bits'] : [];
  git(root, ['checkout-index', '--stdin', '-z', ...options, `--prefix=${folder.split(path.sep).join('/')}/`], written.map(({ file }) => file).join('\0'));
  for (const { file } of written.filter(({ mode }) => mode === LINK)) repointLink(root, folder, file);
}

/**
 * Writes entries of the index to a temporary folder and runs `use(folder)`; the folder is always removed. `git
 * checkout-index` instead of a git worktree: it runs no `post-checkout` hook and leaves nothing in `.git`. When the
 * copy can't be written, `use` gets no folder and the reason.
 * @template T
 * @param {string} root
 * @param {IndexEntry[]} entries
 * @param {(folder: string | null, problem?: string) => Promise<T> | T} use
 * @returns {Promise<T>}
 */
export async function withStagedCopy(root, entries, use) {
  let folder;
  try {
    folder = mkdtempSync(path.join(realpathSync(tmpdir()), 'reins-staged-'));
  } catch (error) {
    return use(null, error.message);
  }
  return cleaningUp(() => rmSync(folder, { recursive: true, force: true }), () => {
    try {
      writeEntries(root, folder, entries);
    } catch (error) {
      return use(null, error.message);
    }
    return use(folder);
  });
}

/**
 * Links in the copy what the index doesn't have (generated code git ignores, files nobody has staged, submodules): the
 * staged code may import it, and has to find it as it does on disk. Run it after the adapters have put their own
 * packages there.
 * @param {string} root
 * @param {string} folder
 * @param {IndexEntry[]} entries
 * @returns {string[]} warnings
 */
export function linkMissing(root, folder, entries) {
  const submodules = entries.filter(({ mode }) => mode === SUBMODULE).map(({ file }) => `${file}/`);
  // `--directory` names a folder without tracked files once, and doesn't read it
  const untracked = names(git(root, ['ls-files', '--others', '--directory', '-z']));
  const failed = [];
  for (const entry of [...untracked, ...submodules]) {
    const name = entry.replace(/\/$/, '');
    const link = path.join(folder, name);
    if (existsSync(link)) continue;
    try {
      mkdirSync(path.dirname(link), { recursive: true });
      symlinkSync(path.join(root, name), link, entry.endsWith('/') ? 'junction' : 'file');
    } catch {
      failed.push(name);
    }
  }
  return failed.length ? [`${failed.length} file(s) or folder(s) the index doesn't have could not be linked, so imports of them are not checked: ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? ', …' : ''}.`] : [];
}

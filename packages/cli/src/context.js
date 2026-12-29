// Where things live in a consumer repo, and small path helpers.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

export const REINS_DIR = '.reins';
export const ARCHITECTURE_FILE = `${REINS_DIR}/architecture.yml`;
export const BASELINE_FILE = `${REINS_DIR}/baseline.json`;
export const INIT_REPORT_FILE = `${REINS_DIR}/init-report.md`;

/** Git root of `cwd`, or `cwd` itself when it is not inside a git repo. */
export function findRepoRoot(cwd) {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return cwd;
  }
}

export const isGitRepo = (root) => existsSync(path.join(root, '.git'));

/** What a git worktree has instead of a `.git` folder: a file that says where its repo is. A submodule's names other folders. */
const WORKTREE_LINK = /^gitdir: (.+?)[\\/]\.git[\\/]worktrees[\\/][^\\/]+\s*$/;

/**
 * The main checkout of the repo that `root` is a git worktree of, or `root` itself. What belongs to a session and not
 * to a branch lives there: an agent may move between checkouts.
 * @param {string} root
 */
export function mainCheckout(root) {
  try {
    const link = WORKTREE_LINK.exec(readFileSync(path.join(root, '.git'), 'utf8'));
    return link ? path.resolve(root, link[1]) : root;
  } catch {
    return root; // `.git` is a folder, or there is no git
  }
}

/**
 * The checkout whose packages `root` runs with: its own, or the main one's for a git worktree where nobody installed
 * them. `.reins/hooks/run.sh`, which the pre-commit script and the agents' hooks call, looks in the same order. Yarn
 * Plug'n'Play has no node_modules, only .pnp.cjs.
 * @param {string} root
 */
export function installedCheckout(root) {
  const hasReins = (checkout) => ['node_modules/.bin/reins', '.pnp.cjs'].some((file) => existsSync(path.join(checkout, file)));
  const main = mainCheckout(root);
  return !hasReins(root) && hasReins(main) ? main : root;
}

/**
 * The checkout a path is in: `root`, or another one of the same repo. Claude Code makes a git worktree in
 * `.claude/worktrees/` for an agent that works apart, and a person may have others next to the repo. A different repo
 * inside one (a submodule) is part of it.
 * @param {string} root real path
 * @param {string} target real path of a file or folder, which may not exist yet
 */
export function checkoutOf(root, target) {
  const main = mainCheckout(root);
  for (let folder = target; folder !== root && folder !== path.dirname(folder); folder = path.dirname(folder)) {
    if (isGitRepo(folder) && mainCheckout(folder) === main) return folder;
  }
  return root;
}

/**
 * The other checkouts of this repo that are inside its folder, as globs for `ignore`: Claude Code makes a git worktree in
 * `.claude/worktrees/` for each agent that works apart, and some teams keep theirs in `.worktrees/`. Their files are the
 * code of another branch, so no analysis of this one may read them.
 * @param {string} root real path
 * @returns {string[]}
 */
export function otherCheckoutsInside(root) {
  let list;
  try {
    list = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return []; // not a git repo
  }
  return list.split('\n').filter((line) => line.startsWith('worktree ')).map((line) => line.slice('worktree '.length))
    .filter(isGitRepo) // git keeps one that was deleted by hand, and that folder may be code of this checkout now
    .map((folder) => path.relative(root, folder))
    .filter((folder) => folder && folder.split(path.sep)[0] !== '..' && !path.isAbsolute(folder))
    .map((folder) => `${folder.split(path.sep).join('/').replace(/[*{]/g, '?')}/**`); // a glob can't quote these two: `?` is any one character
}

/** Git lists a repo inside this one (a worktree, a clone) as an untracked folder: its files are not of this repo. */
export const isOtherRepo = (untracked) => untracked.endsWith('/');

/** Repo-relative POSIX path. */
export const toRepoPath = (root, cwd, file) => path.relative(root, path.resolve(cwd, file)).split(path.sep).join('/');

/**
 * The repo-relative path of a file or folder given to a command. One in another checkout of the repo is refused: the graph,
 * the plan and the notes here say nothing of it, and "imported by nobody" or a pass would be a wrong answer.
 * @param {string} root real path
 * @param {string} cwd
 * @param {string} given
 */
export function pathArgument(root, cwd, given) {
  const checkout = checkoutOf(root, path.resolve(cwd, given));
  if (checkout !== root && realpathSync(checkout) !== root) throw new CliError(`"${given}" is in another checkout of this repo. Run the command from that one: ${path.relative(cwd, checkout)}`);
  return toRepoPath(root, cwd, given).replace(/\/$/, '');
}

export const PACKAGE_MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'];

/** Each package manager's lockfiles, in the order they win when a repo has several. */
export const LOCKFILES = [
  ['pnpm', 'pnpm-lock.yaml'],
  ['yarn', 'yarn.lock'],
  ['bun', 'bun.lock'],
  ['bun', 'bun.lockb'],
  ['npm', 'package-lock.json'],
];

/**
 * The package manager the repo uses and why: package.json's `packageManager` field (Corepack) first, then the
 * lockfile; npm when there is neither. `conflicts` lists the lockfiles of other package managers, so setup can warn.
 * @param {string} root
 * @returns {{ name: 'pnpm' | 'yarn' | 'bun' | 'npm', source: string, conflicts: string[] }}
 */
export function detectPackageManager(root) {
  const lockfiles = LOCKFILES.filter(([, file]) => existsSync(path.join(root, file)));
  let declared = null;
  try {
    declared = /^(npm|pnpm|yarn|bun)@/.exec(JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).packageManager ?? '')?.[1] ?? null;
  } catch {
    // no package.json, or not valid JSON: the lockfile decides
  }
  const name = declared ?? lockfiles[0]?.[0] ?? 'npm';
  const source = declared ? 'package.json "packageManager"' : (lockfiles[0]?.[1] ?? 'no lockfile');
  return { name, source, conflicts: lockfiles.filter(([manager]) => manager !== name).map(([, file]) => file) };
}

/**
 * The package manager the repo uses (see detectPackageManager).
 * @returns {'pnpm' | 'yarn' | 'bun' | 'npm'}
 */
export const packageManager = (root) => detectPackageManager(root).name;

/**
 * True when the repo uses Yarn 1 (classic): a v1 yarn.lock, no .yarnrc.yml, and no `packageManager` asking for a later
 * Yarn. The `yarn` on the machine may be Yarn 2 or later, which would migrate such a repo to its own lockfile format
 * and Plug'n'Play on the first `yarn add` (found on node-express-boilerplate with Yarn 4.9.2, 2026-12-18): reins runs
 * Yarn 1 itself there instead.
 * @param {string} root
 */
export function isYarnClassic(root) {
  if (existsSync(path.join(root, '.yarnrc.yml'))) return false;
  let lockfile = '';
  try {
    lockfile = readFileSync(path.join(root, 'yarn.lock'), 'utf8').slice(0, 300);
  } catch {
    return false;
  }
  if (!/^# yarn lockfile v1$/m.test(lockfile)) return false;
  try {
    const declared = /^yarn@(\d+)/.exec(JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).packageManager ?? '');
    return !declared || Number(declared[1]) < 2;
  } catch {
    return true;
  }
}

/**
 * The command that adds dev dependencies with `pm`, as [command, args]. At a pnpm workspace root, `pnpm add` refuses
 * to run without -w.
 * @param {string} root @param {string} pm @param {string[]} packages
 * @returns {[string, string[]]}
 */
export function addDevCommand(root, pm, packages) {
  if (pm === 'pnpm') return ['pnpm', ['add', '-D', ...(existsSync(path.join(root, 'pnpm-workspace.yaml')) ? ['-w'] : []), ...packages]];
  if (pm === 'yarn') return isYarnClassic(root) ? ['npx', ['--yes', 'yarn@1', 'add', '-D', ...packages]] : ['yarn', ['add', '-D', ...packages]];
  if (pm === 'bun') return ['bun', ['add', '-d', ...packages]];
  return ['npm', ['install', '-D', ...packages]];
}

/**
 * The command that runs a binary installed in the repo (`reins`, `husky`, `lefthook`), as [command, args]. Yarn 1
 * installs into node_modules, so npm runs its binaries without the machine's `yarn`, which may be a later one.
 * @param {string} pm @param {string[]} args the binary and its arguments @param {string} [root]
 * @returns {[string, string[]]}
 */
export function execBinCommand(pm, args, root) {
  if (pm === 'pnpm') return ['pnpm', ['exec', ...args]];
  if (pm === 'yarn') return root && isYarnClassic(root) ? ['npm', ['exec', '--', ...args]] : ['yarn', ['run', ...args]];
  if (pm === 'bun') return ['bun', ['run', ...args]];
  return ['npm', ['exec', '--', ...args]];
}

/** Install command for the package manager the repo uses. */
export function installCommand(root, pkg) {
  if (existsSync(path.join(root, 'pnpm-lock.yaml'))) return `pnpm add -D ${pkg}`;
  if (existsSync(path.join(root, 'yarn.lock'))) return isYarnClassic(root) ? `npx yarn@1 add -D ${pkg}` : `yarn add -D ${pkg}`;
  if (existsSync(path.join(root, 'bun.lockb')) || existsSync(path.join(root, 'bun.lock'))) return `bun add -d ${pkg}`;
  return `npm install -D ${pkg}`;
}

/** The command that installs what package.json already lists, with the package manager the repo uses. */
export function installDependenciesCommand(root) {
  const pm = packageManager(root);
  return pm === 'yarn' && isYarnClassic(root) ? 'npx yarn@1 install' : `${pm} install`;
}

/** How to run a package.json script with the repo's package manager. */
export function runScriptCommand(root, script) {
  if (existsSync(path.join(root, 'pnpm-lock.yaml'))) return `pnpm ${script}`;
  if (existsSync(path.join(root, 'yarn.lock'))) return `yarn ${script}`;
  if (existsSync(path.join(root, 'bun.lockb')) || existsSync(path.join(root, 'bun.lock'))) return `bun run ${script}`;
  return script === 'test' ? 'npm test' : `npm run ${script}`;
}

/** Error with an exit code; the message is shown as is. */
export class CliError extends Error {
  /** @param {string} message @param {number} [exitCode] */
  constructor(message, exitCode = 2) {
    super(message);
    this.name = 'CliError';
    this.exitCode = exitCode;
  }
}

/**
 * The event name a hook response must carry, in Claude Code's spelling. Cursor runs the same hooks from
 * .claude/settings.json but sends its own spelling (`preToolUse`, `sessionStart`; VERIFIED P12).
 * @param {unknown} name the payload's `hook_event_name`
 * @param {string} fallback
 */
export const hookEventName = (name, fallback) => (typeof name === 'string' && name ? name[0].toUpperCase() + name.slice(1) : fallback);

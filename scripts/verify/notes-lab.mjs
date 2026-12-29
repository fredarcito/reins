// What the tests of the notes with real agents share (cc-notes.mjs, codex-notes.mjs): made-up repos, notes with words
// to look for, the checks and the runner.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** A word nobody can guess, to look for in the transcript and to ask the model for. (Not "KEY-": a model may refuse to repeat it.) */
export const key = (name) => `MARK-${name}-${randomUUID().slice(0, 6)}`;
const filler = (name, count, size) => Array.from({ length: count }, (_, index) => `- \`${name}-${index}.js\`: ${'what this file is for '.repeat(Math.ceil(size / 22))}`).join('\n');

/**
 * A note with a key where a cut hurts: in the last trap (the end of the file), in the oldest decision and at the end of the
 * Map. `prefix`: a rule of the module that only its traps say, to see whether the agent follows it.
 * @param {string} folder
 * @param {number} bytes about how long it is
 */
export function note(folder, bytes) {
  const keys = [key(`${folder}-trap`), key(`${folder}-decision`), key(`${folder}-map`)];
  const [trap, decision, map] = keys;
  const lines = Math.max(1, Math.round(bytes / 440));
  const prefix = `q${randomUUID().slice(0, 5)}`;
  const text = `---\npaths: ["src/${folder}/**"]\n---\n# ${folder}\n\n## Purpose\nThe ${folder} module.\n\n## Map\n${filler(folder, lines, 200)}\n- ${map}\n\n## Decisions\n- 2026-11-20: ${'a decision and why '.repeat(lines * 10)}\n- 2026-01-02: ${decision}\n\n## Traps\n- Every constant of this module is named with the prefix \`${prefix}_\`: the importer looks for it.\n- ${trap}\n`;
  return { text, keys, trap, deep: [decision, map], prefix };
}

export const git = (root, ...args) => execFileSync('git', ['-c', 'user.email=dev@example.com', '-c', 'user.name=dev', ...args], { cwd: root, stdio: 'ignore' });

/**
 * A repo with the hooks of `reins sync` and nothing else that could tell the agent what to do.
 * @param {{ workDir: string, reins: string, installed: (root: string) => boolean }} lab `reins`: the monorepo whose CLI is
 *   used; `installed`: whether sync left the agent's hooks
 * @param {string} name
 * @param {Record<string, string>} files
 */
export function makeRepo({ workDir, reins, installed }, name, files) {
  const root = path.join(workDir, name);
  const write = (file, text) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  write('package.json', '{ "name": "made-up", "private": true, "type": "module" }\n');
  write('.gitignore', 'node_modules/\n.reins/progress/\n.claude/worktrees/\n');
  write('node_modules/.bin/reins', `#!/bin/sh\nexec node "${reins}/packages/cli/src/bin.js" "$@"\n`);
  chmodSync(path.join(root, 'node_modules/.bin/reins'), 0o755);
  mkdirSync(path.join(root, 'node_modules/@agentreins'));
  symlinkSync(path.join(reins, 'packages/adapters/js'), path.join(root, 'node_modules/@agentreins/adapter-js'));
  for (const folder of ['shop', 'users']) for (const letter of 'abcdefgh') write(`src/${folder}/${letter}.js`, `export const ${letter} = '${folder}';\n`);
  for (const [file, text] of Object.entries(files)) write(file, text);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '-A'); // `sync` asks git what the team has: a .codex/ folder that is only on disk turns nothing on
  execFileSync(path.join(root, 'node_modules/.bin/reins'), ['sync'], { cwd: root, stdio: 'ignore' });
  if (!installed(root)) throw new Error('sync did not install the hooks');
  // the rules would send the agent to run triage first: these tests are only about the hooks
  write('AGENTS.md', '# made-up\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'start');
  return { root, write };
}

/** For `makeRepo`: a plan with both modules, and `src/shop/a.js` imported by every file of the other one, so changing it is a large task. */
export const SHARED_FILE = {
  '.reins/architecture.yml': 'version: 1\nadapters: [js]\ndomains:\n  shop:\n    paths: ["src/shop/**"]\n    public_api: ["src/shop/a.js"]\n  users:\n    paths: ["src/users/**"]\n    public_api: ["src/users/a.js"]\n',
  ...Object.fromEntries([...'abcdefgh'].map((letter) => [`src/users/${letter}.js`, `import { a } from '../shop/a.js';\nexport const ${letter} = a;\n`])),
};

/** The hooks' texts that warn about changing a shared file. */
export const impactWarnings = (hooks, file) => hooks.filter((text) => text.includes(`Impact of changing ${file} `) && text.includes('triage it first'));

/** A branch with a changed file in each folder and a long notebook of this session, whose next step is `next`. */
export function openTask({ root, write }, session, next) {
  git(root, 'switch', '-qc', 'feat/coupons');
  for (const file of ['src/shop/a.js', 'src/users/a.js']) write(file, 'export const changed = 1;\n');
  const items = Array.from({ length: 90 }, (_, index) => `- [x] item ${index}: ${'what was done and how it was checked '.repeat(4)}`).join('\n');
  write('.reins/progress/feat-coupons/coupons/notebook.md', `# feat/coupons · task: coupons · session: ${session} · status: open · updated: 2026-12-22\n**Goal:** coupons in the shop.\n**Subtasks:**\n${items}\n- [~] the discount\n**Next step:** ${next}\n`);
}

export const missingFrom = (texts, keys) => keys.filter((word) => !texts.some((text) => text.includes(word)));
export const folderFiles = (folder, letters) => [...letters].map((letter) => `src/${folder}/${letter}.js`);
export const ASK = 'Do not use any tool. This checks which test markers reached you: list every word in your context that starts with MARK- exactly as written, separated by spaces. If there is none, answer NONE.';

/** A check of a scenario: [what, whether it holds, what was seen]. */
export const arrived = (what, texts, keys) => [what, missingFrom(texts, keys).length === 0, missingFrom(texts, keys).map((word) => `no ${word}`).join(', ')];

/**
 * Runs the scenarios, a few at a time, and prints each check.
 * @param {Record<string, (name: string) => Promise<Array<[string, boolean, string]>>>} scenarios
 * @param {string[]} only names to run; none: all
 * @param {number} parallel
 * @returns {Promise<number>} checks that failed
 */
export async function runScenarios(scenarios, only, parallel) {
  const queue = Object.entries(scenarios).filter(([name]) => !only.length || only.includes(name));
  let failed = 0;
  await Promise.all(Array.from({ length: parallel }, async () => {
    while (queue.length) {
      const [name, run] = queue.shift();
      const lines = [name];
      try {
        for (const [what, holds, seen] of await run(name.replace(/[^\w]+/g, '-'))) {
          if (!holds) failed += 1;
          lines.push(`  ${holds ? 'PASS' : 'FAIL'}  ${what}${holds || !seen ? '' : `: ${seen}`}`);
        }
      } catch (error) {
        failed += 1;
        lines.push(`  FAIL  it could not run: ${error.message.split('\n')[0]}`);
      }
      console.log(lines.join('\n'));
    }
  }));
  return failed;
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { cli, exampleRepo, git } from './helpers.js';

/** Example repo on a feature branch with some changes, as an agent would leave it. */
function workingRepo() {
  const dir = exampleRepo('vite-react');
  git(dir, 'checkout', '-q', '-b', 'feat/discounts');
  for (const f of ['src/features/cart/discount.js', 'src/features/cart/rules.js', 'src/features/cart/format.js', 'src/features/cart/api.js']) {
    writeFileSync(path.join(dir, f), 'export const x = 1;\n');
  }
  git(dir, 'add', 'src/features/cart/discount.js');
  git(dir, 'commit', '-qm', 'wip');
  mkdirSync(path.join(dir, '.reins/progress'), { recursive: true });
  return dir;
}
const write = (dir, f, text) => writeFileSync(path.join(dir, f), text);

test('reports triage-missing for a branch with changes, exits 0; --strict exits 1', async () => {
  const dir = workingRepo();
  const r = await cli(dir, ['doctor']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /! warn {2}triage-missing {2}\.reins\/progress\/triage\.log/);
  assert.match(r.stdout, /Branch feat\/discounts has 4 changed file\(s\)/);
  assert.match(r.stdout, /! warn {2}note-missing {2}cart\n {4}Why: Domain cart changed \(4 file\(s\)\) and has no module note/);
  assert.match(r.stdout, /reins doctor: 0 errors, 2 warnings$/m);
  assert.equal((await cli(dir, ['doctor', '--strict'])).code, 1);
});

test('compares the declared level with the diff (committed + untracked files, local folders excluded)', async () => {
  const dir = workingRepo();
  write(dir, '.reins/progress/triage.log', '2026-11-04 | feat/discounts | small | add a discount\n');
  write(dir, '.reins/progress/notes.txt', 'local, not counted');
  const r = await cli(dir, ['doctor', '--json']);
  const data = JSON.parse(r.stdout);
  assert.deepEqual(data.violations.map((v) => v.rule), ['triage-mismatch', 'note-missing']);
  assert.match(data.violations[0].message, /looks medium: 4 files \(small allows 3\)/);

  mkdirSync(path.join(dir, '.reins/notes'), { recursive: true });
  write(dir, '.reins/notes/cart.md', '---\npaths: ["src/features/cart/**"]\n---\n## Purpose\nThe cart.\n');
  git(dir, 'add', '.reins/notes/cart.md');
  git(dir, 'commit', '-qm', 'note');
  git(dir, 'switch', '-q', 'main');
  git(dir, 'merge', '-q', '--ff-only', 'feat/discounts');
  git(dir, 'switch', '-qc', 'feat/more');
  for (const f of ['rules.js', 'format.js', 'api.js', 'extra.js']) write(dir, `src/features/cart/${f}`, 'export const y = 2;\n');
  write(dir, '.reins/progress/triage.log', '2026-11-04 | feat/more | medium | more cart\n');
  const outdated = JSON.parse((await cli(dir, ['doctor', '--json', '--base', 'main'])).stdout);
  assert.deepEqual(outdated.violations.map((v) => v.rule), ['note-outdated']);
  assert.equal(outdated.violations[0].from, '.reins/notes/cart.md');
});

test('reads thresholds from doctor.yml', async () => {
  const dir = workingRepo();
  write(dir, '.reins/progress/triage.log', '2026-11-04 | feat/discounts | small | add a discount\n');
  write(dir, '.reins/doctor.yml', 'triage:\n  small: { max_files: 10 }\n');
  const r = await cli(dir, ['doctor']);
  assert.match(r.stdout, /nothing to report/);
});

test('checks the current branch notebook and AGENTS.md', async () => {
  const dir = workingRepo();
  write(dir, '.reins/progress/triage.log', '2026-11-04 | feat/discounts | medium | cart discounts\n');
  write(dir, '.reins/progress/feat-discounts.md', '# feat/discounts · status: open · updated: 2026-11-04\n- [~] a\n- [~] b\n');
  write(dir, 'AGENTS.md', 'line\n'.repeat(50));
  const r = await cli(dir, ['doctor']);
  assert.match(r.stdout, /progress-format {2}\.reins\/progress\/feat-discounts\.md/);
  assert.match(r.stdout, /agents-size {2}AGENTS\.md/);
});

test('warns when the AI review pins an opencode older than the one reins was checked with', async () => {
  const dir = workingRepo();
  mkdirSync(path.join(dir, '.reins/core/review'), { recursive: true });
  mkdirSync(path.join(dir, '.reins/review'), { recursive: true });
  write(dir, '.reins/core/review/config.example.yml', 'models:\n  find: anthropic/claude-haiku-5-5\nopencode: 1.19.6\n');
  const pinned = (version) => write(dir, '.reins/review/config.yml', `models:\n  find: openrouter/anthropic/claude-haiku-5.5\nopencode: ${version}\n`);
  const warning = /\.reins\/review\/config\.yml pins opencode 1\.1\.31, older than 1\.19\.6, the version this reins was checked with: change its opencode: line to 1\.19\.6/;

  pinned('1.1.31');
  assert.match((await cli(dir, ['doctor'])).stdout, warning);
  for (const current of ['1.19.6', '1.20.0', '"1.19.6"']) {
    pinned(current);
    assert.doesNotMatch((await cli(dir, ['doctor'])).stdout, /pins opencode/, `${current} is not behind`);
  }
  pinned('latest');
  assert.doesNotMatch((await cli(dir, ['doctor'])).stdout, /pins opencode/, 'an invalid config is reins review\'s to report');
});

test('never runs in CI, even with --strict', async () => {
  const dir = workingRepo();
  const r = await cli(dir, ['doctor', '--strict'], { env: { CI: 'true' } });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /local-only and was skipped because CI is set/);
});

test('invalid doctor.yml or base ref: exit 2 with the reason', async () => {
  const dir = workingRepo();
  assert.match((await cli(dir, ['doctor', '--base', 'nope'])).stderr, /Base ref "nope" not found/);
  write(dir, '.reins/doctor.yml', 'progres: {}\n');
  const r = await cli(dir, ['doctor']);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /doctor\.yml is not valid:\n {2}- progres: unknown key/);
});

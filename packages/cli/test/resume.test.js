import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { formatTriageLine, notebookFile } from '@agentreins/core';
import path from 'node:path';
import { cli, exampleRepo, git } from './helpers.js';
import { hookResponse as notesHook } from '../src/commands/notes.js';
import { hookResponse } from '../src/commands/resume.js';

const write = (dir, f, text) => {
  mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
  writeFileSync(path.join(dir, f), text);
};

/** A branch with a notebook, a code change and a note covering it. */
function repo() {
  const dir = exampleRepo('next-app');
  write(dir, '.reins/notes/orders.md', '---\npaths: ["src/features/orders/**"]\n---\n## Purpose\nOrders list.\n## Decisions\n- 2026-11-01: queries run on the server only.\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'note');
  git(dir, 'switch', '-qc', 'feat/filters');
  write(dir, 'src/features/orders/queries.ts', `${readFileSync(path.join(dir, 'src/features/orders/queries.ts'), 'utf8')}\nexport const byStatus = 1;\n`);
  write(dir, '.reins/progress/feat-filters.md', '# feat/filters · status: open · updated: 2026-11-04\n**Goal:** filter orders by status.\n**Next step:** add the select to OrderList.\n');
  return dir;
}

test('resume: notebook, changed files and their notes', async () => {
  const dir = repo();
  const r = await cli(dir, ['resume'], { env: { GITHUB_BASE_REF: 'main' } });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^Context to resume the work on branch feat\/filters/);
  assert.match(r.stdout, /## Your notebook: \.reins\/progress\/feat-filters\.md\n.+\n\n# feat\/filters · status: open/);
  assert.match(r.stdout, /picked because it is the older one-per-branch notebook\. If the request is a different task, create a new one/);
  assert.match(r.stdout, /\*\*Next step:\*\* add the select to OrderList\./);
  assert.match(r.stdout, /## Files changed on this branch \(1\)\n- src\/features\/orders\/queries\.ts/);
  assert.match(r.stdout, /### \.reins\/notes\/orders\.md \(applies to src\/features\/orders\/\*\*\)\n## Purpose\nOrders list\./);
  const json = JSON.parse((await cli(dir, ['resume', '--json'], { env: { GITHUB_BASE_REF: 'main' } })).stdout);
  assert.deepEqual([json.branch, json.files, json.notes.map((n) => n.file)], ['feat/filters', ['src/features/orders/queries.ts'], ['.reins/notes/orders.md']]);
});

/** An open task notebook and its triage line (started at HEAD), as `progress new` and `triage` leave them. */
function openTask(dir, branch, task, items = '- [x] the change') {
  const head = git(dir, 'rev-parse', 'HEAD').trim();
  write(dir, notebookFile(branch, task), `# ${branch} · task: ${task} · status: open · updated: 2026-12-01\n**Goal:** ${task}.\n**Done criteria:**\n${items}\n**Next step:** ship it.\n`);
  const log = path.join(dir, '.reins/progress/triage.log');
  const before = existsSync(log) ? readFileSync(log, 'utf8') : '';
  writeFileSync(log, `${before}${formatTriageLine({ date: '2026-12-01', branch, level: 'medium', reason: task, commit: head, task })}\n`);
}

/** A commit of code only: reins' own files stay out of git, as in a consumer repo. */
function commitCode(dir, message) {
  write(dir, `src/${message}.ts`, `export const ${message} = 1;\n`);
  git(dir, 'add', 'src');
  git(dir, 'commit', '-qm', message);
}

const statusOf = (dir, branch, task) => readFileSync(path.join(dir, notebookFile(branch, task)), 'utf8').match(/status: (\w+)/)[1];

test('resume: a task whose commits were merged into the base is closed; one not merged, or on the base itself, stays open', async () => {
  const dir = exampleRepo('next-app');
  git(dir, 'switch', '-qc', 'feat/a');
  openTask(dir, 'feat/a', 'a');
  commitCode(dir, 'a');
  git(dir, 'switch', '-qc', 'feat/b', 'main');
  openTask(dir, 'feat/b', 'b');
  commitCode(dir, 'b');
  git(dir, 'switch', '-q', 'main');
  openTask(dir, 'main', 'm');
  commitCode(dir, 'm');

  const before = await cli(dir, ['resume', '--json', '--base', 'main']);
  assert.deepEqual(JSON.parse(before.stdout).merged, [], 'nothing merged yet');
  assert.equal(statusOf(dir, 'main', 'm'), 'open', 'every commit on the base is "in the base": a task there is never closed by it');

  git(dir, 'merge', '-q', '--no-ff', '-m', 'merge a', 'feat/a');
  const after = await cli(dir, ['resume', '--base', 'main']);
  assert.equal(after.code, 0, after.stderr);
  assert.match(after.stdout, /Closed task a of branch feat\/a: every commit of this task is in main \(merged\)/);
  assert.equal(statusOf(dir, 'feat/a', 'a'), 'closed');
  assert.match(readFileSync(path.join(dir, notebookFile('feat/a', 'a')), 'utf8'), /\*\*Next step:\*\* Closed by reins: every commit of this task is in main \(merged\)\./);
  assert.equal(statusOf(dir, 'feat/b', 'b'), 'open', 'not merged');
  assert.equal(statusOf(dir, 'main', 'm'), 'open');
  assert.doesNotMatch((await cli(dir, ['resume', '--base', 'main'])).stdout, /Closed task a/, 'said once');
});

// a read-only folder is what makes the write fail, and root writes there anyway
test('resume: a task it cannot close is reported, keeps its triage lines and closes next time', { skip: process.getuid?.() === 0 && 'root ignores folder permissions' }, async () => {
  const dir = exampleRepo('next-app');
  git(dir, 'switch', '-qc', 'feat/a');
  openTask(dir, 'feat/a', 'a');
  commitCode(dir, 'a');
  git(dir, 'switch', '-q', 'main');
  git(dir, 'merge', '-q', '--no-ff', '-m', 'merge a', 'feat/a');
  const folder = path.dirname(path.join(dir, notebookFile('feat/a', 'a')));
  chmodSync(folder, 0o555); // the notebook can be read but not replaced
  let failed;
  try {
    failed = await cli(dir, ['resume', '--base', 'main']);
  } finally {
    chmodSync(folder, 0o755);
  }
  assert.equal(failed.code, 0, failed.stderr);
  assert.match(failed.stdout, /Warning: could not close task a of branch feat\/a, merged \(.+\); resume tries again next session\./);
  assert.equal(statusOf(dir, 'feat/a', 'a'), 'open');
  assert.match(readFileSync(path.join(dir, '.reins/progress/triage.log'), 'utf8'), / \| feat\/a \| medium \| a \| commit:/, 'the lines that prove the merge stay');

  const retried = await cli(dir, ['resume', '--base', 'main']);
  assert.match(retried.stdout, /Closed task a of branch feat\/a/);
  assert.equal(statusOf(dir, 'feat/a', 'a'), 'closed');
});

test('resume: the real flow (triage, then progress new names the task) closes the task once squash merged', async () => {
  const dir = exampleRepo('next-app');
  const as = { env: { CLAUDE_CODE_SESSION_ID: 'flow-1' } };
  git(dir, 'switch', '-qc', 'feat/flow');
  await cli(dir, ['triage', 'the flow', '--files', 'src/flow.ts'], as);
  await cli(dir, ['progress', 'new', 'flow'], as);
  const lines = readFileSync(path.join(dir, '.reins/progress/triage.log'), 'utf8').trim().split('\n');
  assert.match(lines.at(-2), /\| feat\/flow \| \w+ \| the flow \| commit:\w+ \| session:flow-1$/, 'triage names no task yet');
  assert.match(lines.at(-1), /\| feat\/flow \| \w+ \| task flow started: the flow \| commit:\w+ \| task:flow \| session:flow-1$/, 'progress new names its start');
  commitCode(dir, 'flow');
  git(dir, 'switch', '-q', 'main');
  git(dir, 'merge', '-q', '--squash', 'feat/flow');
  git(dir, 'commit', '-qm', 'feat/flow (#3)');

  const r = await cli(dir, ['resume', '--base', 'main']);
  assert.match(r.stdout, /Closed task flow of branch feat\/flow: the branch's whole change is one commit of main \(squash merged\)\./);
  assert.equal(statusOf(dir, 'feat/flow', 'flow'), 'closed');
});

test('progress new: a task created after the session closed a small one does not take its start', async () => {
  const dir = exampleRepo('next-app');
  const as = { env: { CLAUDE_CODE_SESSION_ID: 'after-1' } };
  git(dir, 'switch', '-qc', 'feat/after');
  await cli(dir, ['triage', 'a small fix', '--files', 'src/small.ts'], as);
  const closed = await cli(dir, ['progress', 'close', '--notes-ok', 'no module changed'], as);
  assert.match(closed.stdout, /Closed the small task on feat\/after \(no notebook\)/, closed.stderr);
  const before = readFileSync(path.join(dir, '.reins/progress/triage.log'), 'utf8');
  await cli(dir, ['progress', 'new', 'next'], as);
  assert.equal(readFileSync(path.join(dir, '.reins/progress/triage.log'), 'utf8'), before, 'no start copied from the closed task');
});

test('progress new: when the start line cannot be written, no notebook is left and the command can run again', async () => {
  if (process.getuid?.() === 0) return; // root writes through chmod
  const dir = exampleRepo('next-app');
  const as = { env: { CLAUDE_CODE_SESSION_ID: 'retry-1' } };
  git(dir, 'switch', '-qc', 'feat/retry');
  await cli(dir, ['triage', 'the retry', '--files', 'src/retry.ts'], as);
  const log = path.join(dir, '.reins/progress/triage.log');
  chmodSync(log, 0o444);
  await assert.rejects(cli(dir, ['progress', 'new', 'retry'], as), /EACCES/);
  assert.equal(existsSync(path.join(dir, notebookFile('feat/retry', 'retry'))), false, 'no notebook without its start');
  chmodSync(log, 0o644);
  const again = await cli(dir, ['progress', 'new', 'retry'], as);
  assert.equal(again.code, 0, again.stderr);
  assert.match(readFileSync(log, 'utf8').trim().split('\n').at(-1), /\| task:retry \| session:retry-1$/);
});

test('resume: a squash merge is seen by the deleted remote branch, or by the change found in the base', async () => {
  const dir = exampleRepo('next-app');
  const remote = mkdtempSync(path.join(tmpdir(), 'reins-remote-'));
  git(remote, 'init', '-q', '--bare');
  git(dir, 'remote', 'add', 'origin', remote);
  git(dir, 'push', '-q', '-u', 'origin', 'main');
  // GitHub squashes and deletes the remote branch; the person fetches with --prune and keeps the local branch
  git(dir, 'switch', '-qc', 'feat/gone');
  openTask(dir, 'feat/gone', 'gone');
  commitCode(dir, 'gone');
  git(dir, 'push', '-q', '-u', 'origin', 'feat/gone');
  // squashed with the remote branch kept, after main moved on
  git(dir, 'switch', '-qc', 'feat/squashed', 'main');
  openTask(dir, 'feat/squashed', 'squashed');
  commitCode(dir, 'squashed1');
  commitCode(dir, 'squashed2');
  // squashed with a change edited while merging: not the same change
  git(dir, 'switch', '-qc', 'feat/edited', 'main');
  openTask(dir, 'feat/edited', 'edited');
  commitCode(dir, 'edited');
  // rebased after the task started mid-branch: its start commit is no longer on the branch
  git(dir, 'switch', '-qc', 'feat/rebased', 'main');
  commitCode(dir, 'pre');
  openTask(dir, 'feat/rebased', 'rebased');
  commitCode(dir, 'rebased');
  git(dir, 'switch', '-q', 'main');
  commitCode(dir, 'moved');
  git(dir, 'switch', '-q', 'feat/rebased');
  git(dir, 'rebase', '-q', 'main');
  // abandoned: its remote branch deleted without a merge, items left
  git(dir, 'switch', '-qc', 'feat/abandoned', 'main');
  openTask(dir, 'feat/abandoned', 'abandoned', '- [x] started\n- [ ] not finished');
  commitCode(dir, 'abandoned');
  git(dir, 'push', '-q', '-u', 'origin', 'feat/abandoned');
  // a task in progress on the base branch itself, its commits pushed
  git(dir, 'switch', '-q', 'main');
  openTask(dir, 'main', 'ongoing');
  commitCode(dir, 'other');
  // a change made and reverted on main before the branch started, then made again on the branch: not its squash
  commitCode(dir, 'again');
  git(dir, 'revert', '--no-edit', 'HEAD');
  git(dir, 'switch', '-qc', 'feat/again', 'main');
  openTask(dir, 'feat/again', 'again');
  commitCode(dir, 'again');
  git(dir, 'switch', '-q', 'main');
  for (const branch of ['feat/gone', 'feat/squashed', 'feat/edited', 'feat/rebased']) {
    git(dir, 'merge', '-q', '--squash', branch);
    if (branch === 'feat/edited') write(dir, 'src/edited.ts', 'export const edited = 2;\n');
    git(dir, 'add', 'src');
    git(dir, 'commit', '-qm', `${branch} (#1)`);
  }
  git(dir, 'push', '-q', 'origin', 'main', ':feat/gone', ':feat/abandoned');
  git(dir, 'fetch', '-q', '--prune');
  // a new task on the squashed branch, kept after the merge, with no commits yet: the old squash is not its work
  git(dir, 'switch', '-q', 'feat/squashed');
  openTask(dir, 'feat/squashed', 'next');
  // the same name again on a branch squashed and closed before: its own start counts, not the earlier task's
  git(dir, 'switch', '-qc', 'feat/reused', 'main');
  openTask(dir, 'feat/reused', 'reused');
  commitCode(dir, 'reused');
  git(dir, 'switch', '-q', 'main');
  git(dir, 'merge', '-q', '--squash', 'feat/reused');
  git(dir, 'commit', '-qm', 'feat/reused (#2)');
  git(dir, 'push', '-q', 'origin', 'main');
  const log = path.join(dir, '.reins/progress/triage.log');
  writeFileSync(log, `${readFileSync(log, 'utf8')}${formatTriageLine({ date: '2026-12-02', branch: 'feat/reused', level: 'medium', reason: 'closed', commit: git(dir, 'rev-parse', 'feat/reused').trim(), task: 'reused', closed: true })}\n`);
  git(dir, 'switch', '-q', 'feat/reused');
  openTask(dir, 'feat/reused', 'reused');
  git(dir, 'switch', '-q', 'main');

  // the base as it is in real use: the remote-tracking ref, while a local main exists too
  const r = await cli(dir, ['resume', '--base', 'origin/main']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Closed task gone of branch feat\/gone: its remote branch was deleted \(merged, as GitHub deletes it then, or removed\) and every item is done\./);
  assert.match(r.stdout, /Closed task squashed of branch feat\/squashed: the branch's whole change is one commit of main \(squash merged\)\./);
  assert.deepEqual(['gone', 'squashed', 'edited'].map((t) => statusOf(dir, `feat/${t}`, t)), ['closed', 'closed', 'open'], 'an edited squash is not the same change');
  assert.equal(statusOf(dir, 'feat/abandoned', 'abandoned'), 'open', 'a deleted remote branch alone does not close a task with items left');
  assert.equal(statusOf(dir, 'main', 'ongoing'), 'open', 'origin/main is the base branch main: its tasks are never closed');
  assert.equal(statusOf(dir, 'feat/rebased', 'rebased'), 'closed', 'a rebase after the task started does not hide its squash');
  assert.equal(statusOf(dir, 'feat/again', 'again'), 'open', 'a matching commit from before the fork is not a squash of the branch');
  assert.equal(statusOf(dir, 'feat/squashed', 'next'), 'open', 'a task with no commits is not closed by an earlier squash');
  assert.equal(statusOf(dir, 'feat/reused', 'reused'), 'open', 'a task reusing a closed name starts after that close');
});

test('resume: an open task with every item done and quiet for 7 days is named, never closed', async () => {
  const dir = exampleRepo('next-app');
  openTask(dir, 'main', 'done-one', '- [x] the change\n- [-] the docs: not needed');
  openTask(dir, 'main', 'busy', '- [x] the change\n- [ ] the docs');
  openTask(dir, 'main', 'fresh', '- [x] the change');
  const old = new Date('2026-10-20T12:00:00Z'); // the cli helper's today is 2026-11-04: 15 days before
  for (const task of ['done-one', 'busy']) utimesSync(path.join(dir, notebookFile('main', task)), old, old);

  const r = await cli(dir, ['resume', '--base', 'main']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /## Tasks that look finished\n- done-one\nEvery item is done or dropped and the notebook has not changed for 7 days, but the task is still open\. Ask the person whether it is done/);
  assert.doesNotMatch(r.stdout, /look finished\n(- .+\n)*- (busy|fresh)\n/, 'an item left, or changed this week');
  assert.equal(statusOf(dir, 'main', 'done-one'), 'open', 'only the person closes it');
});

test('resume: nothing to resume on a clean branch; the hook then prints nothing', async () => {
  const dir = exampleRepo('next-app');
  assert.match((await cli(dir, ['resume'])).stdout, /^Nothing to resume on main: no progress notebook and no changes on this branch\./);
  const hook = await cli(dir, ['resume', '--hook'], { stdin: JSON.stringify({ session_id: 's', source: 'startup' }) });
  assert.deepEqual([hook.code, hook.stdout], [0, '']);
  const bad = await cli(dir, ['resume', '--hook'], { stdin: 'not json' });
  assert.deepEqual([bad.code, bad.stdout], [0, ''], 'never breaks the session start');
});

test('resume --hook: after a compaction the notes are delivered again, by both hooks', () => {
  const dir = repo();
  const env = { GITHUB_BASE_REF: 'main' };
  const start = JSON.parse(hookResponse(dir, { session_id: 's1', hook_event_name: 'SessionStart', source: 'startup' }, env));
  assert.equal(start.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(start.hookSpecificOutput.additionalContext, /Next step:\*\* add the select/);
  assert.match(start.hookSpecificOutput.additionalContext, /queries run on the server only/);

  const read = (session) => notesHook(dir, { session_id: session, hook_event_name: 'PreToolUse', tool_input: { file_path: path.join(dir, 'src/features/orders/OrderList.tsx') } });
  assert.equal(read('s1'), null, 'the session start already delivered the note');

  const compacted = JSON.parse(hookResponse(dir, { session_id: 's1', hook_event_name: 'SessionStart', source: 'compact' }, env));
  assert.match(compacted.hookSpecificOutput.additionalContext, /Next step:\*\* add the select/);
  assert.match(compacted.hookSpecificOutput.additionalContext, /queries run on the server only/, 'notes come back after a compaction');
  assert.equal(read('s1'), null, 'and the read hook does not repeat them right after');

  write(dir, '.reins/progress/.notes-seen.json', JSON.stringify({ s1: ['.reins/notes/orders.md'] }));
  const notesOnlyByRead = JSON.parse(hookResponse(dir, { session_id: 's1', source: 'compact' }, env)).hookSpecificOutput.additionalContext;
  assert.match(notesOnlyByRead, /queries run on the server only/, 'a note first seen through a Read also comes back after a compaction');
});

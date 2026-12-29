// Runs the workflow template's "AI review" step script with fake gh, git, npm and npx on the PATH: the posting order,
// the threads read, dedup of inline comments and the failure note, without GitHub or a model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { ACTION_VERSIONS, refreshReviewSteps, stepsHash } from '../src/install-review.js';
import { cli, tempDir } from './helpers.js';

const TEMPLATE = new URL('../../../templates/.github/workflows/reins.yml', import.meta.url);
const hasJq = spawnSync('jq', ['--version']).status === 0;

/** The run script of one of the template's steps. */
function scriptOf(name) {
  // placeholders the template fills at install: {{setup}} is a whole line of steps
  const text = readFileSync(TEMPLATE, 'utf8').replace('{{setup}}\n', '').replaceAll(/\{\{\w+\}\}/g, 'x');
  const steps = parse(text).jobs.reins.steps;
  return steps.find((step) => step.name === name).run;
}

// Fake gh: answers from files in $FAKE, logs every call that writes to GitHub in $FAKE/calls (one line per call).
const FAKE_GH = `#!/usr/bin/env bash
log() { printf '%s\\n' "$*" >> "$FAKE/calls"; }
args="$*"
case "$args" in
  "label create"*) exit 0 ;;
  "api repos/o/r/issues/7/comments --paginate"*) [ -f "$FAKE/comments-fail" ] && exit 1; [ -f "$FAKE/previous.md" ] && echo 123; cat "$FAKE/more-summaries" 2>/dev/null; exit 0 ;;
  "api -X DELETE repos/o/r/issues/comments/"*) log "DELETE \${args##*/}"; exit 0 ;;
  "api repos/o/r/issues/comments/123 --jq .body") [ -f "$FAKE/previous-fail" ] && exit 1; if [ -f "$FAKE/saved.md" ] && [ -f "$FAKE/calls" ]; then cat "$FAKE/saved.md"; else cat "$FAKE/previous.md"; fi; exit 0 ;;
  "api graphql"*) if [ -f "$FAKE/threads-fail" ]; then cat "$FAKE/threads-fail"; exit 1; fi; cat "$FAKE/threads.json"; exit 0 ;;
  "api -X PATCH repos/o/r/issues/comments/123 -F body=@"*) file="\${args##*body=@}"; log "PATCH $(head -c 400 "$file" | tr '\\n' '|')"; [ -f "$FAKE/patch-fail" ] && exit 1; exit 0 ;;
  "api repos/o/r/pulls/7/reviews --input "*) log "REVIEW $(jq -c '[.comments[].body]' "\${args##*--input }")"; [ -f "$FAKE/review-fail" ] && exit 1; exit 0 ;;
  "api repos/o/r/pulls/7/comments --paginate"*) [ -f "$FAKE/inline-list-fail" ] && exit 1; cat "$FAKE/inline-posted" 2>/dev/null; exit 0 ;;
  "api repos/o/r/pulls/7/comments --input -") log "INLINE $(jq -r .body)"; exit 0 ;;
  "pr comment"*) log "COMMENT"; exit 0 ;;
esac
echo "unexpected gh $args" >&2; exit 9
`;
const FAKE_NPX = `#!/usr/bin/env bash
if [ -f "$FAKE/review.json" ]; then cat "$FAKE/review.json"; exit 0; fi
echo "config error" >&2; exit 2
`;

function setup({ previous = true } = {}) {
  const dir = tempDir();
  const fake = path.join(dir, 'fake');
  const bin = path.join(dir, 'bin');
  const temp = path.join(dir, 'runner');
  mkdirSync(fake);
  mkdirSync(bin);
  mkdirSync(path.join(temp, 'reins-opencode/1.19.6/bin'), { recursive: true });
  mkdirSync(path.join(dir, 'repo/.reins/review'), { recursive: true });
  writeFileSync(path.join(dir, 'repo/.reins/review/config.yml'), 'opencode: 1.19.6\n');
  const tools = { gh: FAKE_GH, npx: FAKE_NPX, git: '#!/usr/bin/env bash\nexit 0\n', npm: '#!/usr/bin/env bash\n[ -f "$FAKE/npm-fail" ] && exit 7; exit 0\n' };
  for (const [name, body] of Object.entries(tools)) {
    writeFileSync(path.join(bin, name), body);
    chmodSync(path.join(bin, name), 0o755);
  }
  writeFileSync(path.join(temp, 'reins-opencode/1.19.6/bin/opencode'), '#!/usr/bin/env bash\n');
  chmodSync(path.join(temp, 'reins-opencode/1.19.6/bin/opencode'), 0o755);
  if (previous) writeFileSync(path.join(fake, 'previous.md'), '<!-- reins:review {"v":1} -->\n### reins review · old\nold body\n');
  const run = ({ killed = false } = {}) => {
    // the steps run as GitHub does: the failure note only after a review step that failed. `killed`: the runner ended it
    const step = (name, script = scriptOf(name)) => spawnSync('bash', ['-e', '-c', script], {
      cwd: path.join(dir, 'repo'),
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH}`, HOME: dir, FAKE: fake, RUNNER_TEMP: temp, GITHUB_OUTPUT: path.join(dir, 'output'),
        GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '42',
        REPO: 'o/r', PR_NUMBER: '7', HEAD_SHA: '0123456789abcdef', BASE_REF: 'main', FULL_REVIEW: 'false', ANTHROPIC_API_KEY: 'k',
      },
    });
    const review = scriptOf('AI review');
    const result = step('AI review', killed ? review.replace(/^npx @agentreins.*$/m, () => 'kill -9 $$') : review);
    if (result.status !== 0) assert.equal(step('AI review failure note').status, 0);
    const calls = existsSync(path.join(fake, 'calls')) ? readFileSync(path.join(fake, 'calls'), 'utf8').trim().split('\n') : [];
    const output = existsSync(path.join(dir, 'output')) ? readFileSync(path.join(dir, 'output'), 'utf8') : '';
    return { ...result, calls, output };
  };
  return { fake, run };
}

// replies: the thread's last comments after the opening one, oldest first, as [login, body]
const thread = (id, { author = 'github-actions', tag, quoted, resolved = false, resolvedBy = null, replies = [] }) => ({
  id, isResolved: resolved, resolvedBy: resolvedBy && { login: resolvedBy },
  opening: { nodes: [{ body: `finding${quoted ? ` quoting \`<!-- reins:finding ${quoted} -->\`` : ''}${tag ? ` <!-- reins:finding ${tag} -->` : ''}`, author: { login: author } }] },
  latest: { nodes: [{ body: 'finding', author: { login: author } }, ...replies.map(([login, body]) => ({ body, author: { login } }))].slice(-5) },
});
const page = (nodes, hasNextPage) => JSON.stringify({ data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage, endCursor: 'c' }, nodes } } } } });
const review = (inline, resolve = []) => JSON.stringify({ summary: '<!-- reins:review {"v":2} -->\nnew summary', inline: { comments: inline, resolve } });
const comment = (id) => ({ id, path: 'a.js', line: 1, body: `c ${id} <!-- reins:finding ${id} -->` });

test('AI review step: inline comments before the summary, never twice; dismissals and resolves only from reins threads', { skip: !hasJq && 'jq is not installed' }, () => {
  const { fake, run } = setup();
  writeFileSync(path.join(fake, 'threads.json'), `${page([
    thread('T1', { tag: 'aaaa1111' }), // posted by a run cancelled before its summary: not posted again
    thread('T2', { tag: 'bbbb2222', resolved: true, resolvedBy: 'dev', replies: [['dev', 'intended']] }),
  ], true)}\n${page([
    thread('T3', { author: 'dev', tag: 'cccc3333' }), // a person's thread quoting a tag: never resolved by the bot
    thread('T4', { tag: 'dddd4444' }),
    thread('T5', { tag: 'ffff6666', resolved: true, resolvedBy: 'github-actions[bot]' }), // fixed, then back: posted again
    thread('T6', { author: 'github-actions-x', tag: 'abab7777' }), // a login that only starts like the workflow's
    thread('T7', { tag: 'acac8888', quoted: '99999999' }), // its text quotes another tag before its own
  ], false)}\n`);
  writeFileSync(path.join(fake, 'review.json'), review([comment('aaaa1111'), comment('eeee5555'), comment('ffff6666'), comment('acac8888')], ['cccc3333', 'dddd4444', 'abab7777', '99999999']));
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls.map((call) => call.split(' ')[0]), ['REVIEW', 'PATCH'], 'the inline post comes before the summary');
  assert.match(result.calls[0], /eeee5555/);
  assert.match(result.calls[0], /ffff6666/, 'a resolved thread does not stop a finding that came back');
  assert.doesNotMatch(result.calls[0], /acac8888/, 'the last tag names the thread\'s finding, not a quoted one');
  assert.doesNotMatch(result.calls[0], /aaaa1111/, 'a finding with a thread is not posted again');
  assert.match(result.calls[1], /new summary/);
  assert.equal(result.output.trim(), 'resolve=T4', 'only the workflow\'s own thread');
});

test('AI review step: the dismissal reason is the resolver\'s latest reply, read across pages', { skip: !hasJq && 'jq is not installed' }, () => {
  const { fake, run } = setup();
  writeFileSync(path.join(fake, 'threads.json'), `${page([thread('T1', { tag: 'aaaa1111' })], true)}\n${page([
    thread('T2', { tag: 'bbbb2222', resolved: true, resolvedBy: 'dev', replies: [['dev', 'intended'], ['dev', 'callers want 3'], ['ana', 'why is this a bug?'], ['bot-x', 'x'], ['ana', 'ok']] }),
    thread('T3', { tag: 'cccc3333', resolved: true, resolvedBy: 'github-actions' }), // fixed, not dismissed
    thread('T4', { author: 'dev', tag: 'dddd4444', resolved: true, resolvedBy: 'dev' }),
    thread('T5', { tag: 'eeee5555', resolved: true, resolvedBy: 'github-actions-x', replies: [['ana', 'why?']] }), // not the workflow: a dismissal; another person's question is no reason
    thread('T6', { tag: 'abab6666', resolved: true }), // resolved by an account GitHub no longer knows
  ], false)}\n`);
  writeFileSync(path.join(fake, 'review.json'), review([]));
  const { status, stderr } = run();
  assert.equal(status, 0, stderr);
  const dismissed = JSON.parse(readFileSync(path.join(path.dirname(fake), 'runner/review-dismissed.json'), 'utf8'));
  assert.deepEqual(dismissed, [
    { id: 'bbbb2222', by: 'dev', reason: 'callers want 3' }, // the resolver's latest, not the thread's latest
    { id: 'eeee5555', by: 'github-actions-x', reason: '' },
    { id: 'abab6666', by: '', reason: '' },
  ]);
});

test('AI review step: a failed threads read or a review without summary notes the failure on the previous summary', { skip: !hasJq && 'jq is not installed' }, () => {
  const threadsFail = setup();
  writeFileSync(path.join(threadsFail.fake, 'threads-fail'), page([thread('T1', { tag: 'aaaa1111' })], true)); // one page, then an error
  writeFileSync(path.join(threadsFail.fake, 'review.json'), review([]));
  const first = threadsFail.run();
  assert.equal(first.status, 1);
  assert.match(first.stdout, /::error::reins: could not read the pull request's review threads/);
  assert.equal(first.calls.length, 1);
  assert.match(first.calls[0], /^PATCH <!-- reins:review \{"v":1\} -->\|<!-- reins:failed -->\|> \[!CAUTION\]\|> \*\*The review of 0123456 failed\*\* \(could not read the review threads\)/);

  const noSummary = setup();
  writeFileSync(path.join(noSummary.fake, 'previous.md'), '<!-- reins:review {"v":1} -->\n<!-- reins:failed -->\n> [!CAUTION]\n> old note\n\nold body\n');
  writeFileSync(path.join(noSummary.fake, 'threads.json'), page([], false));
  const second = noSummary.run();
  assert.equal(second.status, 2, 'reins\' own exit code');
  assert.match(second.calls[0], /\(it stopped before writing a summary\)/);
  assert.match(second.calls[0], /\|old body\|$/);
  assert.doesNotMatch(second.calls[0], /old note/, 'an older note is replaced');

  const firstRun = setup({ previous: false });
  const third = firstRun.run();
  assert.equal(third.status, 2);
  assert.deepEqual(third.calls, [], 'no previous summary: nothing to mark');
});

test('AI review step: a failed listing of the PR comments stops the step instead of posting a second summary', { skip: !hasJq && 'jq is not installed' }, () => {
  const { fake, run } = setup();
  writeFileSync(path.join(fake, 'comments-fail'), '');
  writeFileSync(path.join(fake, 'threads.json'), page([], false));
  writeFileSync(path.join(fake, 'review.json'), review([comment('aaaa1111')]));
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stdout, /::error::reins: could not list the pull request's comments/);
  assert.deepEqual(result.calls, [], 'no second summary, no inline comments');
});

test('AI review step: a failure before the review (the opencode install) still notes it on the previous summary', { skip: !hasJq && 'jq is not installed' }, () => {
  const { fake, run } = setup();
  writeFileSync(path.join(path.dirname(fake), 'repo/.reins/review/config.yml'), 'opencode: 1.20.0\n'); // not installed: npm runs
  writeFileSync(path.join(fake, 'npm-fail'), '');
  const result = run();
  assert.equal(result.status, 7, 'npm\'s own exit code');
  assert.equal(result.calls.length, 1);
  assert.match(result.calls[0], /^PATCH <!-- reins:review \{"v":1\} -->\|<!-- reins:failed -->\|.*\(it stopped before it finished, or ran out of time\)/);
});

test('AI review step: when the batch post fails, the one-by-one post skips what GitHub created anyway', { skip: !hasJq && 'jq is not installed' }, () => {
  const posted = setup();
  writeFileSync(path.join(posted.fake, 'threads.json'), page([], false));
  writeFileSync(path.join(posted.fake, 'review.json'), review([comment('aaaa1111'), comment('bbbb2222')]));
  writeFileSync(path.join(posted.fake, 'review-fail'), '');
  writeFileSync(path.join(posted.fake, 'inline-posted'), 'aaaa1111\n');
  const first = posted.run();
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(first.calls.map((call) => call.split(' ')[0]), ['REVIEW', 'INLINE', 'PATCH']);
  assert.match(first.calls[1], /bbbb2222/, 'only the finding GitHub did not create');
  assert.doesNotMatch(first.calls.at(-1), /reins:failed/, 'a saved summary gets no failure note');

  const unknown = setup();
  writeFileSync(path.join(unknown.fake, 'threads.json'), page([], false));
  writeFileSync(path.join(unknown.fake, 'review.json'), review([comment('aaaa1111')]));
  writeFileSync(path.join(unknown.fake, 'review-fail'), '');
  writeFileSync(path.join(unknown.fake, 'inline-list-fail'), '');
  const second = unknown.run();
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(second.calls.map((call) => call.split(' ')[0]), ['REVIEW', 'PATCH'], 'without the list nothing is posted twice');
  assert.match(second.stdout, /::warning::reins: the inline comments were not posted/);
});

test('workflow template: a draft marked ready for review triggers the run (the AI review skips drafts)', () => {
  const text = readFileSync(TEMPLATE, 'utf8').replace('{{setup}}\n', '').replaceAll(/\{\{\w+\}\}/g, 'x');
  assert.deepEqual(parse(text).on.pull_request.types, ['opened', 'synchronize', 'reopened', 'ready_for_review']);
});

test('the failure note\'s step runs after a review step that failed, and only then', () => {
  const workflow = readFileSync(new URL('../../../templates/.github/workflows/reins.yml', import.meta.url), 'utf8');
  assert.match(workflow, /- name: AI review failure note\n +if: "!cancelled\(\) && steps\.ai-review\.outcome == 'failure'"/);
  assert.match(workflow, /- name: AI review\n(?: +(?!- ).*\n)*? +id: ai-review\n/);
});

test('AI review step: the failure note never replaces a summary it could not read, nor a summary just written', { skip: !hasJq && 'jq is not installed' }, () => {
  const unread = setup();
  writeFileSync(path.join(unread.fake, 'previous-fail'), '');
  const first = unread.run();
  assert.equal(first.status, 1);
  assert.deepEqual(first.calls, [], 'the previous summary stays as it was');

  const noMarker = setup();
  writeFileSync(path.join(noMarker.fake, 'previous.md'), 'a body without the marker\n');
  writeFileSync(path.join(noMarker.fake, 'npm-fail'), '');
  writeFileSync(path.join(path.dirname(noMarker.fake), 'repo/.reins/review/config.yml'), 'opencode: 1.20.0\n');
  const second = noMarker.run();
  assert.equal(second.status, 7);
  assert.deepEqual(second.calls, [], 'no marker to keep: no note');

  const patchFails = setup();
  writeFileSync(path.join(patchFails.fake, 'threads.json'), page([], false));
  writeFileSync(path.join(patchFails.fake, 'review.json'), review([]));
  writeFileSync(path.join(patchFails.fake, 'patch-fail'), '');
  const third = patchFails.run();
  assert.notEqual(third.status, 0);
  assert.equal(third.calls.length, 2, 'the new summary\'s PATCH, then the note: the comment still holds the old one');
  assert.match(third.calls[0], /new summary/);
  assert.match(third.calls[1], /\(its summary could not be saved\)/);

  const savedAnyway = setup();
  writeFileSync(path.join(savedAnyway.fake, 'threads.json'), page([], false));
  writeFileSync(path.join(savedAnyway.fake, 'review.json'), review([]));
  writeFileSync(path.join(savedAnyway.fake, 'patch-fail'), '');
  writeFileSync(path.join(savedAnyway.fake, 'saved.md'), '<!-- reins:review {"v":2} -->\nnew summary\n'); // GitHub saved it
  const fourth = savedAnyway.run();
  assert.notEqual(fourth.status, 0);
  assert.equal(fourth.calls.length, 1, 'the comment holds the new summary: no note over it');
});

test('AI review step: one the runner kills (its time limit) still leaves the note on the previous summary', { skip: !hasJq && 'jq is not installed' }, () => {
  const { fake, run } = setup();
  writeFileSync(path.join(fake, 'threads.json'), page([], false));
  writeFileSync(path.join(fake, 'review.json'), review([]));
  const { signal, calls } = run({ killed: true });
  assert.equal(signal, 'SIGKILL', 'nothing else of that step runs, a trap neither');
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^PATCH <!-- reins:review \{"v":1\} -->\|<!-- reins:failed -->\|.*\(it stopped before it finished, or ran out of time\).*\|old body\|$/);
});

test('AI review step: a pull request ends with one summary, the current one', { skip: !hasJq && 'jq is not installed' }, () => {
  const { fake, run } = setup();
  writeFileSync(path.join(fake, 'more-summaries'), '124\n125\n');
  writeFileSync(path.join(fake, 'threads.json'), page([], false));
  writeFileSync(path.join(fake, 'review.json'), review([]));
  const { status, calls } = run();
  assert.equal(status, 0);
  assert.deepEqual(calls.map((call) => call.split(' ').slice(0, 2).join(' ')), ['PATCH <!--', 'DELETE 124', 'DELETE 125']);
  const failed = setup();
  writeFileSync(path.join(failed.fake, 'more-summaries'), '124\n');
  assert.ok(failed.run().calls.every((call) => !call.startsWith('DELETE')), 'a failed review removes none');
});

test('the AI review steps of a workflow: every released version is known and replaced with its key; edited ones are kept', () => {
  const template = readFileSync(TEMPLATE, 'utf8').replace('{{setup}}\n', '').replaceAll(/\{\{\w+\}\}/g, 'x');
  assert.equal(refreshReviewSteps(template).state, 'current');
  const [start, end] = [template.indexOf('      # AI review (optional)'), template.indexOf('\n\n  # AI review threads (optional)')];
  assert.equal(stepsHash(template.slice(start, end)), 'c852ecf7be4c8fdf5aba2b799b4161e645f3c09ec959d2ea32a432358ad1d7e3',
    'the steps changed: if a version with the old ones was published, add its hash to FORMER_STEPS (src/install-review.js); then write the new hash here');

  const older = readFileSync(new URL('./fixtures/reins-0.27.1.yml', import.meta.url), 'utf8'); // as a repo had it: another key, `npx reins`
  const updated = refreshReviewSteps(older);
  assert.equal(updated.state, 'updated');
  assert.equal(refreshReviewSteps(updated.text).state, 'current');
  const steps = parse(updated.text).jobs.reins.steps;
  assert.equal(steps.find((step) => step.name === 'AI review').env.OPENROUTER_API_KEY, '${{ secrets.OPENROUTER_API_KEY }}');
  assert.doesNotMatch(updated.text, /ANTHROPIC_API_KEY: /);
  assert.equal(updated.text.slice(0, older.indexOf('      # AI review (optional)')), older.slice(0, older.indexOf('      # AI review (optional)')), 'nothing else changes');
  assert.deepEqual(parse(updated.text).jobs['reins-resolve'], parse(older).jobs['reins-resolve']);

  const deeper = older.replace(/^/gm, '  ').replace(/^ +$/gm, '');
  assert.deepEqual(parse(refreshReviewSteps(deeper).text), parse(updated.text), 'with another indentation');
  const edited = older.replace('timeout-minutes: 20', 'timeout-minutes: 40');
  assert.deepEqual(refreshReviewSteps(edited), { state: 'edited', text: edited });
});

test('install --review: says whether the steps are current, updates the ones of an older reins and names the old actions', async () => {
  const older = readFileSync(new URL('./fixtures/reins-0.27.1.yml', import.meta.url), 'utf8');
  const dir = tempDir({ '.github/workflows/reins.yml': older, 'package.json': { name: 'app' } });
  const workflow = () => readFileSync(path.join(dir, '.github/workflows/reins.yml'), 'utf8');
  const install = async (...args) => (await cli(dir, ['install', '--review', '--provider', 'openrouter', ...args])).stdout;
  assert.match(await install('--dry-run'), /would update the AI review steps/);
  assert.equal(workflow(), older);
  const first = await install();
  assert.match(first, /updated the AI review steps of \.github\/workflows\/reins\.yml, which an older reins wrote/);
  assert.match(first, /run on Node 20.*actions\/checkout@v4 → v7, pnpm\/action-setup@v4 → v6, actions\/setup-node@v4 → v7/);
  assert.match(await install(), /already has the "AI review" step \(up to date\)/);
  writeFileSync(path.join(dir, '.github/workflows/reins.yml'), workflow().replace('timeout-minutes: 20', 'timeout-minutes: 40').replace(/(checkout|setup-node)@v4/g, '$1@v7').replace('action-setup@v4', 'action-setup@v6'));
  const kept = await install();
  assert.match(kept, /\(kept\)[\s\S]*they have changes of this repo, so they were kept/);
  assert.doesNotMatch(kept, /Node 20/);
  assert.match(workflow(), /timeout-minutes: 40/);
});

test('the actions of the template are the ones reins says to use', () => {
  const used = [...readFileSync(TEMPLATE, 'utf8').matchAll(/uses: (\S+)@v(\d+)/g)];
  assert.ok(used.length);
  for (const [, name, major] of used) assert.equal(Number(major), ACTION_VERSIONS[name], name);
});

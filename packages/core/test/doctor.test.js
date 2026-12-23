import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDoctorConfig, DOCTOR_DEFAULTS, parseTriageLog, formatTriageLine, taskAnchor, scopeSignals, suggestLevel, runDoctor,
  parseNotebook, formatProblems, notebookFile, formatText, DOCTOR_RULES, rankStaleNotes,
  taskFolder, formatHeader, summarizeNotebook, cleanupPlan, newNotebook, setHeader, taskState, uncoveredFolders,
} from '@agentreins/core';

const domains = [
  { name: 'billing', paths: ['src/features/billing/**'], publicApi: ['src/features/billing/index.js'] },
  { name: 'search', paths: ['src/features/search/**'], publicApi: ['src/features/search/index.js'] },
];
const ARCH = '.reins/architecture.yml';
const LOG = '.reins/progress/triage.log';

/** Runs the doctor with sensible empty inputs, overridden by `over`. */
const doctor = (over = {}) =>
  runDoctor({
    config: parseDoctorConfig(null),
    branch: 'feat/x',
    changedFiles: [],
    domains,
    architectureFile: ARCH,
    triageLog: { file: LOG, text: null },
    agentsMd: { file: 'AGENTS.md', text: '# x\n' },
    notebooks: [],
    ...over,
  });
const rules = (r) => r.violations.map((v) => v.rule);

test('doctor.yml: defaults, partial overrides, clear errors', () => {
  assert.deepEqual(parseDoctorConfig(null), DOCTOR_DEFAULTS);
  const c = parseDoctorConfig('triage:\n  small: { max_files: 5 }\nprogress: { hot_max_lines: 60 }\n');
  assert.deepEqual(c.triage.small, { max_files: 5, max_domains: 1 });
  assert.equal(c.progress.hot_max_lines, 60);
  assert.equal(c.agents_md.max_lines, 45);
  assert.throws(() => parseDoctorConfig('triage:\n  tiny: {}\nagents_md: { max_lines: -1 }\n', { file: 'd.yml' }), {
    message: 'd.yml is not valid:\n  - triage.tiny: unknown key (expected one of: small, medium, not_counted)\n  - agents_md.max_lines: expected a whole number ≥ 0',
  });
  // not_counted: a list replaces the default list; anything else is an error
  assert.deepEqual(parseDoctorConfig('triage:\n  not_counted: ["docs/**"]\n').triage.not_counted, ['docs/**']);
  assert.deepEqual(parseDoctorConfig('triage:\n  not_counted: []\n').triage.not_counted, []);
  assert.throws(() => parseDoctorConfig('triage:\n  not_counted: 3\n'), /triage\.not_counted: expected a list of globs/);
});

test('signals: docs and tests that come along with a change are not counted', () => {
  const domains = [{ name: 'cart', paths: ['src/cart/**'], publicApi: ['src/cart/index.js'] }, { name: 'docs', paths: ['docs/**'], publicApi: [] }];
  const files = ['src/cart/total.js', 'src/cart/total.test.js', 'test/cart.js', 'docs/cart.md', 'CHANGELOG.md', 'README.md'];
  const all = scopeSignals(files, domains, 'a.yml');
  assert.deepEqual([all.files, all.domains], [6, ['cart', 'docs']]);
  const code = scopeSignals(files, domains, 'a.yml', DOCTOR_DEFAULTS.triage.not_counted);
  assert.deepEqual([code.files, code.domains], [1, ['cart']]);
  assert.equal(suggestLevel(code, DOCTOR_DEFAULTS.triage).level, 'small');
  assert.equal(suggestLevel(all, DOCTOR_DEFAULTS.triage).level, 'large');
});

test('triage.log: entries, comments and malformed lines', () => {
  const log = parseTriageLog('# comment\n2026-11-04 | feat/x | small | fix the button\nnot a line\n2026-11-04 | feat/x | huge | x\n\n2026-11-05 | main | large | a | b\n');
  assert.deepEqual(log.entries.map((e) => [e.line, e.branch, e.level, e.reason]), [[2, 'feat/x', 'small', 'fix the button'], [6, 'main', 'large', 'a | b']]);
  assert.deepEqual(log.malformed.map((m) => m.line), [3, 4]);
});

test('triage.log: optional commit and task fields at the end of a line', () => {
  const line = formatTriageLine({ date: '2026-11-08', branch: 'feat/x', level: 'medium', reason: ' split\n the cart ', commit: 'abc123def456', task: 'css-refactor' });
  assert.equal(line, '2026-11-08 | feat/x | medium | split the cart | commit:abc123def456 | task:css-refactor');
  assert.equal(formatTriageLine({ date: '2026-11-08', branch: 'main', level: 'small', reason: 'x' }), '2026-11-08 | main | small | x');
  const { entries, malformed } = parseTriageLog(`${line}\n2026-11-08 | main | small | a | b | commit:111\n2026-11-08 | main | small | commit:222\n`);
  assert.deepEqual(entries.map((e) => [e.reason, e.commit, e.task]), [['split the cart', 'abc123def456', 'css-refactor'], ['a | b', '111', null], ['commit:222', null, null]],
    'a reason is never taken for a field');
  assert.deepEqual(malformed, []);
  assert.equal(taskAnchor(entries, 'main'), null, 'the latest line of the branch decides');
  assert.equal(taskAnchor(entries, 'feat/x'), 'abc123def456');
  assert.equal(taskAnchor(entries, 'other'), null);
});

test('suggested level: the thresholds of `reins scope`', () => {
  const t = DOCTOR_DEFAULTS.triage;
  const level = (files) => suggestLevel(scopeSignals(files, domains, ARCH), t).level;
  assert.equal(level(['src/features/billing/a.js', 'src/features/billing/b.js']), 'small');
  assert.equal(level(['README.md']), 'small');
  assert.equal(level(['src/features/billing/a.js', 'src/features/billing/b.js', 'src/features/billing/c.js', 'src/lib/d.js']), 'medium');
  assert.equal(level(['src/features/billing/a.js', 'src/features/search/b.js']), 'large');
  assert.equal(level(['src/features/billing/index.js']), 'large');
  assert.equal(level([ARCH]), 'large');
  const s = suggestLevel(scopeSignals(['src/features/billing/index.js', ARCH], domains, ARCH), t);
  assert.deepEqual(s.reasons, ['touches a public API (src/features/billing/index.js)', 'touches architecture.yml']);
});

test('suggested level: a public API only its domain and its mount point import is medium; shared, large', () => {
  const t = DOCTOR_DEFAULTS.triage;
  const api = 'src/features/billing/index.js';
  const measure = (importers) => suggestLevel(scopeSignals([api], domains, ARCH, [], importers), t);
  // imported by nobody, by its own domain, or by one file in no domain (the router that mounts it)
  assert.equal(measure({}).level, 'medium');
  assert.equal(measure({ [api]: ['src/features/billing/a.js'] }).level, 'medium');
  assert.deepEqual(measure({ [api]: ['src/features/billing/a.js', 'src/routes/index.js'] }),
    { level: 'medium', reasons: ['touches a public API only its domain and where it is mounted import (src/features/billing/index.js)'] });
  // another domain, or several files outside the domain (shared components): its contract reaches other code
  assert.deepEqual(measure({ [api]: ['src/features/search/b.js'] }),
    { level: 'large', reasons: ['touches a public API imported outside its domain (src/features/billing/index.js)'] });
  assert.equal(measure({ [api]: ['src/routes/index.js', 'src/components/Badge.js'] }).level, 'large');
  // importers unknown (no impact map): every public API counts, as before
  assert.equal(measure(null).level, 'large');
});

test('triage-missing: a diff without a line for the branch; nothing without a diff', () => {
  assert.deepEqual(rules(doctor()), []);
  const r = doctor({ changedFiles: ['src/a.js'], triageLog: { file: LOG, text: '2026-11-04 | other | small | x\n' } });
  assert.deepEqual(rules(r), ['triage-missing']);
  assert.match(r.violations[0].message, /Branch feat\/x has 1 changed file\(s\) but no line in/);
  assert.match(r.violations[0].fix, /npx @agentreins\/cli triage <small\|medium\|large> "<reason>"/);
  assert.deepEqual(rules(doctor({ changedFiles: ['src/a.js'] })), ['triage-missing'], 'no triage.log at all');
});

test('triage-mismatch: the highest level declared on the branch is compared with the diff', () => {
  const files = ['src/features/billing/a.js', 'src/features/billing/b.js', 'src/features/billing/c.js', 'src/features/billing/d.js'];
  const log = (...lines) => ({ file: LOG, text: lines.map((l) => `2026-11-04 | ${l}\n`).join('') });
  const r = doctor({ changedFiles: files, triageLog: log('feat/x | small | tweak billing') });
  assert.deepEqual(rules(r), ['triage-mismatch', 'note-missing']);
  assert.match(r.violations[0].message, /Highest level declared on feat\/x is small \(line 1: "tweak billing"\), but the diff looks medium: 4 files \(small allows 3\)/);

  const later = doctor({ changedFiles: files, triageLog: log('feat/x | medium | billing rework', 'feat/x | small | how does X work?') });
  assert.deepEqual(rules(later), ['note-missing'], 'a smaller task after a bigger one does not hide the bigger level');

  const repeated = doctor({ changedFiles: [...files, 'src/features/search/a.js'], triageLog: log('feat/x | small | first', 'other | large | not this branch', 'feat/x | small | second', 'feat/x | small | third') });
  assert.deepEqual(rules(repeated).slice(0, 1), ['triage-mismatch']);
  assert.match(repeated.violations[0].message, /is small \(line 4: "third"\), but the diff looks large/, 'ties cite the latest line; other branches are ignored');

  const order = doctor({ changedFiles: [...files, 'src/features/search/a.js'], triageLog: log('feat/x | small | a', 'feat/x | medium | b', 'feat/x | small | c', 'feat/x | medium | d', 'feat/x | small | e') });
  assert.match(order.violations[0].message, /is medium \(line 4: "d"\), but the diff looks large/, 'cites the line that set the level, not the last one');

  const escalated = doctor({ changedFiles: files, triageLog: { file: LOG, text: '2026-11-04 | feat/x | small | a\n2026-11-04 | feat/x | medium | it grew\n' } });
  assert.deepEqual(rules(escalated), ['note-missing']);
  const large = doctor({ changedFiles: ['README.md'], triageLog: { file: LOG, text: '2026-11-04 | feat/x | large | refactor\n' } });
  assert.deepEqual(rules(large), [], 'declaring more than needed is not flagged');
});

test('note-missing when architecture.yml changed: every domain without a note, even with no code changed', () => {
  const log = { file: LOG, text: '2026-11-04 | feat/x | large | new domains\n' };
  const notes = [{ file: '.reins/notes/billing.md', paths: ['src/features/billing/**'], body: '# billing\n' }];
  const r = doctor({ changedFiles: [ARCH], triageLog: log, notes });
  assert.deepEqual(rules(r), ['note-missing']);
  assert.match(r.violations[0].message, /Domain search is in architecture\.yml but has no module note/);
  assert.match(r.violations[0].fix, /npx @agentreins\/cli notes new search/);
  const withFiles = doctor({ changedFiles: [ARCH], triageLog: log, notes, repoFiles: ['src/features/billing/a.js', 'src/features/search/a.js'] });
  assert.deepEqual(withFiles.violations.map((v) => v.from), ['search']);
  assert.deepEqual(rules(doctor({ changedFiles: ['README.md'], triageLog: log, notes })), [], 'an unchanged plan does not flag notes');
});

test('triage-mismatch with an anchor: only the lines of the current task count, against its own diff', () => {
  const files = ['src/features/billing/a.js', 'src/features/billing/b.js', 'src/features/billing/c.js', 'src/features/billing/d.js'];
  const text = ['feat/x | large | old refactor | commit:aaa1111', 'feat/x | small | tweak | commit:bbb2222', 'feat/x | small | question | commit:bbb2222']
    .map((l) => `2026-11-04 | ${l}\n`).join('');
  const r = doctor({ changedFiles: files, triageLog: { file: LOG, text }, anchor: 'bbb2222' });
  assert.deepEqual(rules(r), ['triage-mismatch', 'note-missing'], 'an older large task does not hide this one');
  assert.match(r.violations[0].message, /Level declared for the current task on feat\/x is small \(line 3: "question"\), but its diff \(since bbb2222\) looks medium/);
  assert.match(r.violations[0].fix, /npx @agentreins\/cli triage medium/);
  const escalated = `${text}2026-11-04 | feat/x | medium | it grew | commit:bbb2222\n`;
  assert.deepEqual(rules(doctor({ changedFiles: files, triageLog: { file: LOG, text: escalated }, anchor: 'bbb2222' })), ['note-missing']);
  assert.deepEqual(rules(doctor({ changedFiles: files, triageLog: { file: LOG, text } })), ['note-missing'], 'without an anchor, the whole branch counts');
});

test('malformed triage lines are reported even without a diff', () => {
  assert.deepEqual(rules(doctor({ triageLog: { file: LOG, text: 'oops\n' } })), ['triage-missing']);
});

test('reins and agent files do not count as task files; architecture.yml still does', () => {
  const reinsOnly = ['AGENTS.md', '.reins/notes/cart.md', '.reins/.generated.json', '.claude/skills/reins-audit/SKILL.md'];
  assert.deepEqual(rules(doctor({ changedFiles: reinsOnly })), [], 'only notes and generated files: no triage needed');
  const r = doctor({ changedFiles: [...reinsOnly, 'src/a.js'], triageLog: { file: LOG, text: '2026-11-04 | feat/x | small | one file\n' } });
  assert.deepEqual(rules(r), [], '1 code file is small, whatever else changed');
  assert.equal(scopeSignals([...reinsOnly, ARCH], domains, ARCH).architecture, true);
  assert.deepEqual(rules(doctor({ changedFiles: [ARCH] })), ['triage-missing', 'note-missing', 'note-missing'], 'its domains have no notes either');
});

test('agents-size', () => {
  const long = Array.from({ length: 46 }, (_, i) => `line ${i}`).join('\n') + '\n\n';
  assert.deepEqual(rules(doctor({ agentsMd: { file: 'AGENTS.md', text: long } })), ['agents-size']);
  assert.deepEqual(rules(doctor({ agentsMd: { file: 'AGENTS.md', text: null } })), []);
});

const notebook = (body, status = 'open') => `# feat/x · status: ${status} · updated: 2026-11-04
**Goal:** add discounts.
**Done criteria:**
${body.criteria ?? '- [x] discount applied\n- [x] `reins check` without new violations'}
**Subtasks:**
${body.subtasks ?? '- [x] model\n- [~] UI\n- [-] coupons — out of scope, ticket 42'}
**Next step:** wire the UI.
`;
const nb = (text) => doctor({ notebooks: [{ file: notebookFile('feat/x'), text }] });

test('a valid notebook produces nothing', () => {
  assert.equal(notebookFile('feat/x'), '.reins/progress/feat-x.md');
  assert.deepEqual(rules(nb(notebook({}))), []);
  assert.deepEqual(formatProblems(parseNotebook(notebook({}))), []);
});

test('one notebook per task: paths, optional task and session in the header', () => {
  assert.equal(notebookFile('feat/x', 'css-refactor'), '.reins/progress/feat-x/css-refactor/notebook.md');
  assert.equal(taskFolder('feat/x', 'css-refactor'), '.reins/progress/feat-x/css-refactor');
  assert.equal(taskFolder('feat/x'), '.reins/progress/feat-x', 'the older notebook keeps its cold folder');
  const text = notebook({}).replace('# feat/x · status', '# feat/x · task: css · session: s1 · status');
  assert.deepEqual(rules(nb(text)), []);
  const { header } = parseNotebook(text);
  assert.deepEqual([header?.branch, header?.task, header?.session, header?.status], ['feat/x', 'css', 's1', 'open']);
  assert.equal(formatHeader(/** @type {any} */ (header)), text.split('\n')[0]);
  assert.deepEqual(summarizeNotebook(text), { task: 'css', session: 's1', status: 'open', updated: '2026-11-04', goal: 'add discounts.', inProgress: 'UI' });
  assert.deepEqual(summarizeNotebook('no header'), { task: null, session: null, status: null, updated: null, goal: null, inProgress: null });

  const created = newNotebook('# <branch> · status: open · updated: YYYY-MM-DD\n', 'feat/x', '2026-11-09', { task: 'css', session: 's1' });
  assert.equal(created, '# feat/x · task: css · session: s1 · status: open · updated: 2026-11-09\n');
  const claimed = setHeader(created, { session: 's2' }, '2026-11-10');
  assert.equal(claimed.split('\n')[0], '# feat/x · task: css · session: s2 · status: open · updated: 2026-11-10');
  assert.equal(setHeader(claimed, { session: 's2' }, '2026-11-11'), claimed, 'no change, no new date');
  assert.match(setHeader(claimed, { status: 'closed' }, '2026-11-11'), /session: s2 · status: closed · updated: 2026-11-11/);
});

test('cleanupPlan: closed after 7 days or with its branch; open only when the branch is gone and quiet for 7 days', () => {
  const today = '2026-11-20';
  const live = new Set(['main', 'feat-a']);
  const plan = cleanupPlan([
    { folder: 'feat-a', status: 'closed', updated: '2026-11-12', changed: '2026-11-12' }, // 8 days: removed
    { folder: 'feat-a', status: 'closed', updated: '2026-11-14', changed: '2026-11-14' }, // 6 days: kept
    { folder: 'gone', status: 'closed', updated: '2026-11-19', changed: '2026-11-19' }, // branch gone: removed
    { folder: 'main', status: 'open', updated: '2025-01-01', changed: '2025-01-01' }, // paused work: kept
    { folder: 'gone', status: 'open', updated: '2026-11-01', changed: '2026-11-01' }, // gone and quiet: removed
    { folder: 'gone', status: 'open', updated: '2026-11-01', changed: '2026-11-18' }, // gone but changed lately: kept
    { folder: 'gone', status: null, updated: null, changed: '2026-11-01' }, // no header: like an open one
  ], live, today);
  assert.deepEqual(plan, [0, 2, 4, 6]);
});

test('progress-hot-size', () => {
  const text = notebook({ subtasks: Array.from({ length: 40 }, (_, i) => `- [ ] step ${i}`).join('\n') });
  assert.deepEqual(rules(nb(text)), ['progress-hot-size']);
});

test('progress-format: two [~], an invalid marker, [-] without reason, bad header', () => {
  const r = nb(notebook({ subtasks: '- [~] a\n- [~] b\n- [?] c\n- [-] d' }));
  assert.deepEqual(rules(r), ['progress-format']);
  assert.match(r.violations[0].message, /invalid marker \[\?\]/);
  assert.match(r.violations[0].message, /discarded item without a reason/);
  assert.match(r.violations[0].message, /2 items in progress \[~\]; only one at a time/);
  assert.match(formatProblems(parseNotebook('no header\n- [ ] x'))[0], /missing header/);
  assert.match(formatProblems(parseNotebook('# b · status: done · updated: today'))[0], /status must be open or closed/);
});

test('progress-closed: closed with unchecked done criteria (subtasks don\'t count)', () => {
  const r = nb(notebook({ criteria: '- [x] discount applied\n- [ ] tests pass', subtasks: '- [ ] leftover idea' }, 'closed'));
  assert.deepEqual(rules(r), ['progress-closed']);
  assert.match(r.violations[0].message, /closed but 1 criterion is not done \(line 5\)/);
  assert.deepEqual(rules(nb(notebook({ subtasks: '- [ ] leftover idea' }, 'closed'))), []);
});

test('every doctor finding is a warning with rule, why and fix; the result never fails by itself', () => {
  const r = doctor({
    changedFiles: ['src/a.js'],
    agentsMd: { file: 'AGENTS.md', text: 'x\n'.repeat(50) },
    notebooks: [{ file: 'n.md', text: notebook({ subtasks: '- [~] a\n- [~] b' }, 'closed').replace('- [x] discount', '- [ ] discount') + 'x\n'.repeat(40) }],
  });
  assert.deepEqual(rules(r).sort(), ['agents-size', 'progress-closed', 'progress-format', 'progress-hot-size', 'triage-missing']);
  assert.ok(r.violations.every((v) => v.severity === 'warn' && v.message && v.fix && DOCTOR_RULES.includes(v.rule)));
  assert.equal(r.ok, true);
  const text = formatText(r, { title: 'reins doctor', baseline: false });
  assert.match(text, /reins doctor: 0 errors, 5 warnings$/);
  assert.doesNotMatch(text, /baseline|Result:/);
  assert.equal(formatText(doctor(), { title: 'reins doctor', baseline: false }), 'reins doctor: nothing to report');
});

const note = (file, paths, body = '## Purpose\nBilling totals.\n') => ({ file, paths, body });
const billingFiles = ['src/features/billing/a.js', 'src/features/billing/b.js', 'src/features/billing/c.js', 'src/features/billing/d.js'];
const medium = { file: LOG, text: '2026-11-04 | feat/x | medium | billing work\n' };

test('note-missing and note-outdated: only for medium and large diffs', () => {
  const small = doctor({ changedFiles: billingFiles.slice(0, 2), triageLog: { file: LOG, text: '2026-11-04 | feat/x | small | fix\n' } });
  assert.deepEqual(rules(small), [], 'a small fix writes nothing');

  const missing = doctor({ changedFiles: billingFiles, triageLog: medium });
  assert.deepEqual(rules(missing), ['note-missing']);
  assert.equal(missing.violations[0].from, 'billing');
  assert.match(missing.violations[0].message, /Domain billing changed \(4 file\(s\)\) and has no module note/);
  assert.match(missing.violations[0].fix, /npx @agentreins\/cli notes new billing/);

  const notes = [note('.reins/notes/billing.md', ['src/features/billing/**'])];
  const outdated = doctor({ changedFiles: billingFiles, triageLog: medium, notes });
  assert.deepEqual(rules(outdated), ['note-outdated']);
  assert.match(outdated.violations[0].message, /^4 file\(s\) of this module changed \(src\/features\/billing\/a\.js, src\/features\/billing\/b\.js, src\/features\/billing\/c\.js, …\), but its note did not\./);

  const updated = doctor({ changedFiles: [...billingFiles, '.reins/notes/billing.md'], triageLog: medium, notes });
  assert.deepEqual(rules(updated), [], 'the note changed with the code');
});

test('note-draft and note-size: for the notes of what the branch touched', () => {
  const draft = note('.reins/notes/billing.md', ['src/features/billing/**'], '## Purpose\nTODO: what it does.\n## Decisions\n- TODO YYYY-MM-DD: x\n');
  const long = note('.reins/notes/search.md', ['src/features/search/**'], Array.from({ length: 61 }, (_, i) => `- ${i}`).join('\n'));
  const untouched = note('.reins/notes/other.md', ['src/other/**'], 'TODO: x');
  const r = doctor({ changedFiles: ['src/features/billing/a.js', '.reins/notes/search.md'], triageLog: { file: LOG, text: '2026-11-04 | feat/x | small | x\n' }, notes: [draft, long, untouched] });
  assert.deepEqual(rules(r), ['note-draft', 'note-size']);
  assert.match(r.violations[1].message, /The note has 61 lines; the limit is 60/);
  const tuned = doctor({ config: parseDoctorConfig('notes: { max_lines: 100 }\n'), changedFiles: ['.reins/notes/search.md'], notes: [long] });
  assert.deepEqual(rules(tuned), []);
  assert.ok(DOCTOR_RULES.includes('note-outdated'));
});

test('note-size counts bytes too: few long lines are still a note that does not fit in one hook answer', () => {
  const changedFiles = ['.reins/notes/cli.md'];
  const body = `## Purpose\nThe command line.\n\n## Map\n- ${'word '.repeat(1300)}\n\n## Traps\n- One.`;
  const [found] = doctor({ changedFiles, notes: [note('.reins/notes/cli.md', ['packages/cli/**'], body)] }).violations;
  assert.equal(found.rule, 'note-size');
  assert.match(found.message, /^The note takes 6,5\d\d bytes; the limit is 6,000\. .*Its largest section: Map \(6,50\d\)\.$/);
  assert.match(found.fix, /npx @agentreins\/cli notes new <folder>/);
  const rulesOf = (text, config) => rules(doctor({ ...(config ? { config: parseDoctorConfig(config) } : {}), changedFiles, notes: [note('.reins/notes/cli.md', ['packages/cli/**'], text)] }));
  assert.deepEqual(rulesOf('x'.repeat(6000)), [], 'exactly at the limit');
  assert.deepEqual(rulesOf('x'.repeat(6001)), ['note-size']);
  assert.deepEqual(rulesOf('é'.repeat(3001)), ['note-size'], 'an accented letter takes two bytes');
  assert.deepEqual(rulesOf(body, 'notes: { max_bytes: 8000 }\n'), []);
  assert.deepEqual(rulesOf(`${'x'.repeat(6001)}${'\n- y'.repeat(70)}`), ['note-size'], 'one warning, not two');
});

test('note-draft: many drafts make one warning, not one per note', () => {
  const drafts = Array.from({ length: 7 }, (_, i) => note(`.reins/notes/m${i}.md`, [`src/m${i}/**`], 'TODO: x'));
  const r = doctor({ changedFiles: drafts.map((n) => n.file), notes: drafts });
  assert.deepEqual(rules(r), ['note-draft']);
  assert.equal(r.violations[0].from, '.reins/notes/');
  assert.match(r.violations[0].message, /^7 notes are still drafts with TODO lines \(m0, m1, m2, m3, m4, \+2 more\)/);
});

test('note-layout: parts live one folder deep, next to their module note and inside its folders', () => {
  const mod = note('.reins/notes/companies.md', ['src/app/(companies)/**'], 'ok');
  const part = note('.reins/notes/companies/salaries.md', ['src/app/(companies)/companies/[slug]/salaries/**'], 'ok');
  const outside = note('.reins/notes/companies/lib.md', ['src/lib/**'], 'ok');
  const orphan = note('.reins/notes/jobs/list.md', ['src/app/jobs/list/**'], 'ok');
  const deep = note('.reins/notes/a/b/c.md', ['src/app/(companies)/a/**'], 'ok');
  const changed = ['src/app/(companies)/companies/[slug]/salaries/page.js', 'src/lib/x.js', 'src/app/jobs/list/a.js', 'src/app/(companies)/a/x.js'];
  const r = doctor({ changedFiles: changed, notes: [mod, part, outside, orphan, deep] });
  const layout = r.violations.filter((v) => v.rule === 'note-layout');
  assert.deepEqual(layout.map((v) => [v.rule, v.from]), [
    ['note-layout', '.reins/notes/companies/lib.md'],
    ['note-layout', '.reins/notes/jobs/list.md'],
    ['note-layout', '.reins/notes/a/b/c.md'],
  ]);
  assert.match(layout[0].message, /are not inside the folders of \.reins\/notes\/companies\.md/);
  assert.match(layout[1].message, /\.reins\/notes\/jobs\.md does not exist/);
  assert.match(layout[2].message, /at most one folder deep/);
  assert.ok(DOCTOR_RULES.includes('note-layout'));
});

test('note-dead-paths and note-dead-refs: for every note, only when the repo files are known', () => {
  const repoFiles = ['src/features/billing/price.js', 'src/features/billing/index.js', 'package.json'];
  const moved = note('.reins/notes/search.md', ['src/features/search/**'], 'ok');
  const half = note('.reins/notes/billing.md', ['src/features/billing/**', 'src/old/**'],
    '- `src/features/billing/price.js:12` and `src/features/billing/` exist; `src/features/billing/tax.js` is gone.\n'
    + '- Not paths: `@agentreins/core`, `node:fs`, `reviews/`, `src/**/*.js`, `.reins/notes/<part>.md`, `lib/x.js` (no lib/ at the root).');
  assert.deepEqual(rules(doctor({ notes: [moved, half] })), [], 'without repoFiles the rules are skipped');

  const r = doctor({ notes: [moved, half], repoFiles });
  assert.deepEqual(rules(r).sort(), ['note-dead-paths', 'note-dead-refs']);
  const paths = r.violations.find((v) => v.rule === 'note-dead-paths');
  assert.equal(paths.from, '.reins/notes/', 'two notes: one grouped warning');
  assert.match(paths.message, /^2 notes have paths that match no file of the repo \(search: src\/features\/search\/\*\*; billing: src\/old\/\*\*\)/);
  const refs = r.violations.find((v) => v.rule === 'note-dead-refs');
  assert.equal(refs.from, '.reins/notes/billing.md');
  assert.equal(refs.message, 'It names files or folders that no longer exist (src/features/billing/tax.js).');

  const one = doctor({ notes: [moved], repoFiles });
  assert.match(one.violations[0].message, /^None of its paths match a file of the repo \(src\/features\/search\/\*\*\), so the note reaches nobody/);
  assert.ok(DOCTOR_RULES.includes('note-dead-paths') && DOCTOR_RULES.includes('note-dead-refs'));
});

test('note-unseen: the task changed a module whose note this session never received; no session, no rule', () => {
  const billing = note('.reins/notes/billing.md', ['src/features/billing/**']);
  const search = note('.reins/notes/search.md', ['src/features/search/**']);
  const changedFiles = ['src/features/billing/tax.js', 'src/features/billing/total.js', '.reins/notes/search.md'];
  const unseen = (seenNotes) => doctor({ changedFiles, notes: [billing, search], seenNotes }).violations.filter((v) => v.rule === 'note-unseen');
  const [v] = unseen(['.reins/notes/search.md', 'impact:src/x.js']);
  assert.equal(v.from, '.reins/notes/billing.md');
  assert.match(v.message, /^This task changed 2 file\(s\) of this module \(src\/features\/billing\/tax\.js, src\/features\/billing\/total\.js\), but this session never received its note/);
  assert.match(v.fix, /npx @agentreins\/cli notes src\/features\/billing\/tax\.js/);
  assert.equal(unseen([]).length, 1, 'a note edited without code changes is not a module change');
  assert.deepEqual(unseen(['.reins/notes/billing.md']), []);
  assert.deepEqual(unseen(null), [], 'no session id (CI, a person): nothing is known');
  assert.equal(doctor({ changedFiles: ['src/features/billing/tax.js'], notes: [billing], seenNotes: [] }).violations.filter((x) => x.rule === 'note-unseen').length, 1, 'every level');
  assert.ok(DOCTOR_RULES.includes('note-unseen'));
});

test('note-uncovered: a sizeable folder the task changed that its note never names', () => {
  const base = 'src/pages/candidates';
  const jm = Array.from({ length: 12 }, (_, i) => `${base}/JobMatches/f${i}.jsx`);
  const small = [`${base}/Tiny/a.jsx`, `${base}/Tiny/b.jsx`];
  const repoFiles = [...jm, ...small, `${base}/index.jsx`];
  const mod = note('.reins/notes/candidates.md', [`${base}/**`], '## Purpose\nSource Talent search page.\n## Map\n- `Search/`: the old page.');
  const changed = [...jm.slice(0, 4), small[0], `${base}/index.jsx`];
  const r = doctor({ changedFiles: changed, notes: [mod], repoFiles });
  const v = r.violations.filter((x) => x.rule === 'note-uncovered');
  assert.equal(v.length, 1);
  assert.equal(v[0].from, '.reins/notes/candidates.md');
  assert.match(v[0].message, /^This task changed `src\/pages\/candidates\/JobMatches\/` \(12 files\), but the note never names it/);
  assert.doesNotMatch(v[0].message, /Tiny/, 'below uncovered_min_files');
  // named in the note (any case), covered by a part note, a small task, or turned off: no warning
  const named = note(mod.file, mod.paths, `${mod.body}\n- \`jobMatches/\`: filters.`);
  assert.ok(!rules(doctor({ changedFiles: changed, notes: [named], repoFiles })).includes('note-uncovered'));
  const part = note('.reins/notes/candidates/JobMatches.md', [`${base}/JobMatches/**`]);
  assert.ok(!rules(doctor({ changedFiles: changed, notes: [mod, part], repoFiles })).includes('note-uncovered'));
  assert.ok(!rules(doctor({ changedFiles: jm.slice(0, 2), notes: [mod], repoFiles })).includes('note-uncovered'), 'small');
  const off = parseDoctorConfig('notes: { uncovered_min_files: 0 }\n');
  assert.ok(!rules(doctor({ config: off, changedFiles: changed, notes: [mod], repoFiles })).includes('note-uncovered'));
  assert.ok(DOCTOR_RULES.includes('note-uncovered'));
});

test('rankStaleNotes: commits to a note\'s paths since the note last changed, most behind first', () => {
  const notes = [note('.reins/notes/a.md', ['src/a/**']), note('.reins/notes/b.md', ['src/b/**']), note('.reins/notes/new.md', ['src/n/**'])];
  const history = [ // newest first
    { hash: '5', date: '2026-11-05', files: ['src/a/x.js', 'src/b/y.js'] },
    { hash: '4', date: '2026-11-04', files: ['src/a/x.js'] },
    { hash: '3', date: '2026-11-03', files: ['src/a/z.js', '.reins/notes/b.md'] },
    { hash: '2', date: '2026-11-02', files: ['.reins/notes/a.md', 'src/a/x.js'] },
    { hash: '1', date: '2026-11-01', files: ['src/a/old.js'] },
  ];
  const ranked = rankStaleNotes(notes, history);
  assert.deepEqual(ranked.map((e) => [e.file, e.commits, e.files, e.lastChange]), [
    ['.reins/notes/a.md', 3, 2, '2026-11-02'],
    ['.reins/notes/b.md', 1, 1, '2026-11-03'],
    ['.reins/notes/new.md', 0, 0, null],
  ]);
  const editing = rankStaleNotes(notes, history, { dirty: ['.reins/notes/a.md'] });
  assert.deepEqual(editing.find((e) => e.file === '.reins/notes/a.md'), { file: '.reins/notes/a.md', lastChange: '2026-11-02', commits: 0, files: 0, uncommitted: true });
});

test('triage log: status:closed marks a closed task; taskState reads the current task of a branch', () => {
  const line = formatTriageLine({ date: '2026-11-17', branch: 'feat/x', level: 'large', reason: 'closed', commit: 'abc', task: 'gtm', closed: true });
  assert.equal(line, '2026-11-17 | feat/x | large | closed | commit:abc | task:gtm | status:closed');
  const { entries } = parseTriageLog(`2026-11-16 | feat/x | medium | gtm page | commit:abc | task:gtm\n2026-11-16 | feat/x | large | grew | commit:abc | task:gtm\n${line}\n`);
  assert.deepEqual(entries.map((e) => e.closed), [false, false, true]);
  assert.deepEqual(taskState(entries.slice(0, 2), 'feat/x'), { level: 'large', task: 'gtm', closed: false, date: '2026-11-16', commit: 'abc' });
  assert.equal(taskState(entries, 'feat/x')?.closed, true);
  assert.equal(taskState(entries, 'main'), null);
});

test('domain-uncovered: a new folder next to domain folders, in none; shared folders and gaps inside domains are not reported', () => {
  const doms = [
    { name: 'jobs', paths: ['src/pages/jobs/**'], publicApi: [] },
    { name: 'talent', paths: ['src/pages/talent/**'], publicApi: [] },
    { name: 'reviews', paths: ['src/pages/reviews/**'], publicApi: [] },
  ];
  const repoFiles = ['src/pages/jobs/a.js', 'src/pages/talent/a.js', 'src/pages/reviews/a.js', 'src/pages/gtm/a.js', 'src/pages/gtm/parts/b.js', 'src/ui/Button.js', 'src/lib/date.js'];
  const notes = [{ file: '.reins/notes/talent.md', body: 'Also renders `pages/gtm/` widgets.' }];
  const changed = ['src/pages/gtm/a.js', 'src/pages/gtm/parts/b.js', 'src/ui/Button.js', 'src/pages/gtm/a.test.js'];
  const found = uncoveredFolders({ changedFiles: changed, repoFiles, domains: doms, notes, notCounted: DOCTOR_DEFAULTS.triage.not_counted });
  assert.deepEqual(found, [{ folder: 'src/pages/gtm', files: 2, changed: 2, parent: 'src/pages', notes: ['.reins/notes/talent.md'] }]);
  const r = doctor({ changedFiles: changed, domains: doms, repoFiles });
  const v = r.violations.find((x) => x.rule === 'domain-uncovered');
  assert.match(v?.message ?? '', /^src\/pages\/gtm\/ \(2 files, 2 changed\) is in no domain, unlike the other folders of src\/pages\/\.$/);
  assert.ok(DOCTOR_RULES.includes('domain-uncovered'));
  // siblings mostly not domains (only one domain folder next to it): shared code, silent
  assert.deepEqual(uncoveredFolders({ changedFiles: ['src/ui/Button.js'], repoFiles, domains: doms }), []);
  assert.deepEqual(uncoveredFolders({ changedFiles: ['src/pages/gtm/a.js'], repoFiles, domains: [] }), []);
});

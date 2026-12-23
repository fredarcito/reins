import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitNotebook, textSize } from '../src/index.js';

const long = 'and a long explanation of it '.repeat(8);
const notebook = [
  '# main · task: coupons · status: open · updated: 2026-12-22',
  '**Goal:** coupons in the cart.',
  '**Constraints:** the public API stays.',
  '**Subtasks:**',
  ...Array.from({ length: 12 }, (_, index) => `- [x] finished ${index} ${long}`),
  '- [~] in progress',
  '  with a second line of its own',
  ...Array.from({ length: 6 }, (_, index) => `- [ ] open ${index} ${long}`),
  '- [-] dropped — no longer needed',
  '',
  '**Next step:** write the test.',
  'Then run it twice.',
].join('\n');

test('fitNotebook: as written when it fits', () => {
  assert.deepEqual(fitNotebook(notebook, 100_000), { text: notebook, missing: 0 });
  assert.deepEqual(fitNotebook(notebook, textSize(notebook)), { text: notebook, missing: 0 });
});

test('fitNotebook: the finished items go first; header, next step, goal and item in progress stay, in their order', () => {
  const roomy = fitNotebook(notebook, 3000);
  assert.ok(textSize(roomy.text) <= 3000);
  assert.equal(roomy.text.match(/open \d/g)?.length, 6, 'every open item');
  assert.ok(roomy.missing >= 6);

  const tight = fitNotebook(notebook, 420);
  assert.ok(textSize(tight.text) <= 420);
  assert.match(tight.text, /^# main · task: coupons[^\n]*\n\*\*Goal:\*\* coupons in the cart\.\n[\s\S]*- \[~\] in progress\n {2}with a second line of its own\n[\s\S]*\*\*Next step:\*\* write the test\.\nThen run it twice\.$/);
  assert.doesNotMatch(tight.text, /finished/);
  assert.equal(tight.missing, notebook.split('\n').length - tight.text.split('\n').filter(Boolean).length - (tight.text.match(/\n\n/g)?.length ?? 0));
});

test('fitNotebook: one endless line is cut short, never the lines after it; CRLF and accents are fine', () => {
  const endless = `# main · status: open · updated: 2026-12-22\r\n**Goal:** ${'código ñandú '.repeat(900)}\r\n**Next step:** seguir.`;
  const { text, missing } = fitNotebook(endless, 2000);
  assert.ok(textSize(text) <= 2000);
  assert.match(text, /^\*\*Goal:\*\* código[^\n]*…$/m);
  assert.match(text, /\*\*Next step:\*\* seguir\.$/);
  assert.equal(missing, 1);
  assert.doesNotMatch(text, /�/);
});

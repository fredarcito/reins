import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteDigest, notePieces, textSize } from '../src/index.js';

const headingsOf = (piece) => piece.split('\n').filter((line) => /^##\s/.test(line)).map((line) => line.replace(/^##\s+/, ''));
/** Every character that is not a blank, sorted: equal before and after when a cut loses and invents nothing. */
const inkOf = (text) => [...text.replace(/\s+/g, '')].sort().join('');
const withoutRepeatedHeadings = (pieces) => pieces.map((piece) => piece.replace(/^## .* \(continued\)$/gm, '')).join('\n');

/** Each piece is within the limit, and together they hold the whole body. */
function assertWhole(body, maxBytes, label = '') {
  const pieces = notePieces(body, maxBytes);
  for (const piece of pieces) {
    assert.ok(textSize(piece) <= maxBytes, `${label}: a piece of ${textSize(piece)} bytes, limit ${maxBytes}`);
    assert.ok(piece.trim(), `${label}: an empty piece`);
    assert.doesNotMatch(piece, /�/, `${label}: half a character`);
  }
  assert.equal(inkOf(withoutRepeatedHeadings(pieces)), inkOf(body), `${label}: text lost or invented`);
  return pieces;
}

test('notePieces: a note that fits is one piece, exactly as written', () => {
  const body = '# cart\n\n## Map\n- a\n\n\n## Purpose\nThe cart.  \n';
  assert.deepEqual(notePieces(body, 1000), [body]);
  assert.deepEqual(notePieces(body, textSize(body)), [body], 'exactly at the limit');
  assert.ok(notePieces(body, textSize(body) - 1).length >= 1);
});

test('notePieces: what the code does not tell goes first, the newest decisions before the old ones, the Map last', () => {
  const items = (name, count) => Array.from({ length: count }, (_, index) => `- ${name} ${index} ${'word '.repeat(12)}`).join('\n');
  const body = [
    '# cart', '',
    '## Map', items('file', 8), '',
    '## Decisions', `- 2026-01-05: old ${'x '.repeat(40)}`, `- undated ${'x '.repeat(40)}`, `- 2026-11-20: new ${'x '.repeat(40)}`, `- 2026-06-01: middle ${'x '.repeat(40)}`, '',
    '## Glossary', items('term', 3), '',
    '## Traps', items('trap', 4), '',
    '## Purpose', 'The cart.', '',
    '## How it works', items('step', 4),
  ].join('\n');
  const pieces = assertWhole(body, 500);
  assert.ok(pieces.length > 3);
  assert.match(pieces[0], /^# cart\n\n## Purpose\nThe cart\.\n\n## Traps\n- trap 0/);
  const order = [...new Set(pieces.flatMap(headingsOf).map((heading) => heading.replace(' (continued)', '')))];
  assert.deepEqual(order, ['Purpose', 'Traps', 'How it works', 'Decisions', 'Glossary', 'Map']);
  const all = pieces.join('\n');
  const positions = ['2026-11-20: new', '2026-06-01: middle', '2026-01-05: old', 'undated'].map((text) => all.indexOf(text));
  assert.deepEqual(positions, [...positions].sort((one, other) => one - other));
  for (const piece of pieces.slice(1)) assert.match(piece, /^## /, 'every piece says which section it is in');
});

test('notePieces: list items keep their nested lines, and code blocks their fake headings', () => {
  const nested = `- parent ${'x'.repeat(60)}\n  - child one\n\n  a paragraph of the child\n  - child two`;
  const code = '```md\n## Not a heading\n\n- not an item\n```';
  const body = `## Purpose\nP.\n\n## Traps\n${nested}\n${nested}\n\n### Why\n- because ${'y'.repeat(60)}\n\n## Map\nText first.\n\n${code}`;
  const pieces = assertWhole(body, 200);
  const holds = (text) => pieces.some((piece) => piece.includes(text));
  assert.ok(holds('- child one\n\n  a paragraph of the child\n  - child two'), 'nested lines stay with their item');
  assert.ok(holds(code), 'the code block is not cut');
  assert.ok(holds('### Why\n- because'), 'a subheading is never left alone at the end of a piece');
  assert.ok(!pieces.flatMap(headingsOf).includes('Not a heading (continued)'));
});

test('notePieces: odd notes: no sections, one endless line, CRLF, accents, CJK, emoji, empty and endless headings', () => {
  const long = 'The cart keeps prices in integer cents. ';
  /** @type {Record<string, string>} */
  const bodies = {
    'no sections': Array.from({ length: 30 }, (_, index) => `- 2026-11-${String(index + 1).padStart(2, '0')}: ${long}`).join('\n'),
    'one line of sentences': `## Map\n- \`src/review/\`: ${long.repeat(60)}`,
    'one word without a space': `## Map\n${'x'.repeat(5000)}`,
    'windows line ends': `## Purpose\r\nThe cart.\r\n\r\n## Map\r\n${`- ${long}\r\n`.repeat(40)}`,
    accents: `## Trampas\n${`- El año pasado la acción falló: ñandú, pingüino. ${long}\n`.repeat(30)}`,
    cjk: `## Purpose\n${'カートの価格は整数で保存される。'.repeat(80)}`,
    emoji: `## Traps\n${'🛒👩‍💻🧾'.repeat(200)}`,
    'a section with only its heading': `## Purpose\n\n## Traps\n${`- ${long}\n`.repeat(40)}\n## Map\n`,
    'a table': `## Map\n| file | what |\n| --- | --- |\n${`| src/a.js | ${long}|\n`.repeat(40)}`,
    'a title like an object method': `## constructor\n${`- ${long}\n`.repeat(40)}\n## Purpose\nP.`,
    'an unclosed code block': `## Purpose\nP.\n\n\`\`\`js\n${'const a = 1;\n\n'.repeat(120)}`,
  };
  for (const [name, body] of Object.entries(bodies)) for (const maxBytes of [300, 700, 1500]) assertWhole(body, maxBytes, `${name}, ${maxBytes}`);

  const endless = `## ${'Heading '.repeat(60)}\n${`- ${long}\n`.repeat(20)}`;
  const pieces = notePieces(endless, 700);
  assert.ok(pieces.every((piece) => textSize(piece) <= 700));
  assert.ok(pieces.join('\n').includes('Heading '.repeat(59).trim()), 'written whole once, repeated short');
});

test('notePieces: 400 random notes, always whole and within the limit', () => {
  let seed = 20261222;
  const random = (limit) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % limit;
  };
  const pick = (list) => list[random(list.length)];
  const words = ['cart', 'price', 'cents,', '`src/a/b.js`', 'não', '価格', '🧾', 'x'.repeat(90), '**bold**', '2026-11-05:', 'e.g.', 'end.'];
  const sentence = () => Array.from({ length: 1 + random(60) }, () => pick(words)).join(' ');
  const line = () => pick([() => `- ${sentence()}`, () => sentence(), () => '', () => `  - ${sentence()}`, () => `### ${pick(words)}`, () => '```', () => `1. ${sentence()}`, () => `| ${sentence()} |`])();
  const titles = ['Purpose', 'Traps', 'Decisions', 'Map', 'How it works', 'Legacy', 'Other', 'Propósito'];
  for (let round = 0; round < 400; round++) {
    const sections = Array.from({ length: random(7) }, () => `## ${pick(titles)}\n${Array.from({ length: random(14) }, line).join('\n')}`);
    const body = [line(), ...sections].join(pick(['\n', '\n\n', '\r\n']));
    if (body.trim()) assertWhole(body, 260 + random(3000), `round ${round}`);
  }
});

test('noteDigest: purpose first, then traps; the whole note when it has neither', () => {
  assert.equal(noteDigest('# jobs\n\n## Traps\n- Cached.\n\n## Map\n- a\n\n## Purpose\nJob posts.\n'), '## Purpose\nJob posts.\n\n## Traps\n- Cached.');
  assert.equal(noteDigest('- 2026-11-01: prices are integer cents.'), '- 2026-11-01: prices are integer cents.');
  assert.equal(noteDigest('## Purpose\nP.\n```\n## Traps\n```\n'), '## Purpose\nP.\n```\n## Traps\n```', 'a heading inside a code block is not a section');
});

test('textSize: bytes, so never fewer than the characters a client counts', () => {
  for (const text of ['abc', 'año', '価格', '🧾']) assert.ok(textSize(text) >= text.length);
  assert.deepEqual([textSize('abc'), textSize('año'), textSize('価格'), textSize('🧾')], [3, 4, 6, 4]);
});

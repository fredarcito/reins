// A note cut to travel. What a hook adds to an agent's context has a limit: Claude Code replaces a text over 10,000
// characters with a file path and its first 2,000. A note that does not fit goes in pieces instead, one per call,
// starting with what the code does not tell.

/** UTF-8 bytes of a text: never fewer than the characters Claude Code counts, and what Codex counts. */
export const textSize = (text) => Buffer.byteLength(text);

/** Order of the sections of a note that goes in pieces: an agent can rebuild the Map from the code, never a trap. */
const SECTION_RANK = new Map([['', 0], ['purpose', 1], ['traps', 2], ['how it works', 3], ['decisions', 4], ['map', 6], ['legacy', 7]]);
const OTHER_SECTION_RANK = 5;
const DIGEST_SECTIONS = new Set(['purpose', 'traps']);

const FENCE = /^\s*(```|~~~)/;
const SECTION_HEADING = /^##\s+(.+?)\s*$/;
const ONLY_SUBHEADING = /^#{3,6}\s.*$/;
const LIST_ITEM = /^([-*+]|\d+[.)])\s/;
const DATE = /\b\d{4}-\d{2}-\d{2}\b/;
/** A longer heading is not repeated whole at the start of every piece. */
const MAX_REPEATED_HEADING = 120;

/**
 * @typedef {{ title: string, heading: string, text: string }} NoteSection `title` in lower case, '' for the text
 *   before the first `##`; `heading` is the line as written
 */

/**
 * The `##` sections of a note, in the order they are written. A `##` inside a code block is not a heading.
 * @param {string} body
 * @returns {NoteSection[]}
 */
export function noteSections(body) {
  const sections = [{ title: '', heading: '', lines: /** @type {string[]} */ ([]) }];
  let fenced = false;
  for (const line of body.replace(/\r\n/g, '\n').split('\n')) {
    const heading = fenced ? null : SECTION_HEADING.exec(line);
    if (heading) sections.push({ title: heading[1].toLowerCase(), heading: line.trimEnd(), lines: [] });
    else sections[sections.length - 1].lines.push(line);
    if (FENCE.test(line)) fenced = !fenced;
  }
  return sections
    .map(({ title, heading, lines }) => ({ title, heading, text: lines.join('\n').replace(/^\n+/, '').trimEnd() }))
    .filter((section) => section.heading || section.text);
}

const rankOf = (section) => SECTION_RANK.get(section.title) ?? OTHER_SECTION_RANK;
const byRank = (one, other) => rankOf(one) - rankOf(other);

/**
 * The Purpose and Traps of a note, or the whole body when it has neither.
 * @param {string} body
 */
export function noteDigest(body) {
  const sections = noteSections(body).filter((section) => DIGEST_SECTIONS.has(section.title)).sort(byRank);
  return sections.length ? sections.map((section) => `${section.heading}\n${section.text}`.trimEnd()).join('\n\n') : body;
}

/**
 * The list items and paragraphs of a section, each with its indented lines: what a cut never splits, unless one of
 * them is too big by itself. `spaced`: a blank line came before it.
 * @param {string} text
 * @returns {{ text: string, spaced: boolean }[]}
 */
function blocksOf(text) {
  const blocks = [];
  let fenced = false;
  let spaced = false;
  for (const line of text.split('\n')) {
    if (!fenced && !line.trim()) {
      spaced = true;
      continue;
    }
    const last = blocks[blocks.length - 1];
    const starts = !last || (!fenced && !/^\s/.test(line) && (spaced || LIST_ITEM.test(line)) && !ONLY_SUBHEADING.test(last.text));
    if (starts) blocks.push({ text: line, spaced });
    else last.text += `${spaced ? '\n' : ''}\n${line}`;
    spaced = false;
    if (FENCE.test(line)) fenced = !fenced;
  }
  return blocks;
}

/** The longest start of `text` that takes at most `maxBytes`, never half a character. */
const startOf = (text, maxBytes) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(Buffer.from(text).subarray(0, maxBytes), { stream: true });

/**
 * The text, or its start and a `…` when it takes more than `maxBytes`.
 * @param {string} text
 * @param {number} maxBytes
 */
export const clipText = (text, maxBytes) => (textSize(text) <= maxBytes ? text : `${startOf(text, maxBytes - textSize('…')).trimEnd()}…`);

/** Where to cut a text that is too long: the end of a line, else of a sentence, else a space. */
const CUT_AFTER = ['\n', '. ', ' '];

/**
 * A text in pieces of at most `maxBytes`, cut where it hurts least.
 * @param {string} text
 * @param {number} maxBytes
 */
function splitLong(text, maxBytes) {
  const pieces = [];
  let rest = text;
  while (textSize(rest) > maxBytes) {
    const start = startOf(rest, maxBytes);
    const cuts = CUT_AFTER.map((separator) => start.lastIndexOf(separator) + separator.length).filter((cut) => cut > start.length / 2);
    const cut = Math.max(cuts[0] ?? start.length, 1);
    pieces.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut);
  }
  return [...pieces, rest].filter((piece) => piece.trim());
}

/** Newest first; the ones without a date keep their order, last. */
const newestFirst = (blocks) => [...blocks].sort((one, other) => (DATE.exec(other.text)?.[0] ?? '').localeCompare(DATE.exec(one.text)?.[0] ?? ''));

/**
 * A note body in pieces of at most `maxBytes`. One that fits is a single piece, as written. A bigger one goes by
 * section: purpose, traps, how it works, decisions (newest first), the rest, and the map last. Nothing is left out.
 * @param {string} body
 * @param {number} maxBytes
 * @returns {string[]}
 */
export function notePieces(body, maxBytes) {
  if (textSize(body) <= maxBytes) return [body];
  const pieces = [];
  let lines = [];
  let size = 0;
  const add = (line) => {
    lines.push(line);
    size += textSize(line) + 1;
  };
  const close = () => {
    pieces.push(lines.join('\n'));
    lines = [];
    size = 0;
  };
  for (const section of noteSections(body).sort(byRank)) {
    const longHeading = section.heading.length > MAX_REPEATED_HEADING;
    const heading = longHeading ? `${section.heading.slice(0, MAX_REPEATED_HEADING)}…` : section.heading;
    const continued = heading && `${heading} (continued)`;
    const room = maxBytes - textSize(continued) - 3;
    const written = blocksOf(section.text);
    const blocks = [
      ...(longHeading ? [{ text: section.heading, spaced: false }] : []),
      ...(section.title === 'decisions' ? newestFirst(written) : written),
    ].flatMap((block) => splitLong(block.text, room).map((text, index) => ({ text, spaced: block.spaced && index === 0 })));
    if (!blocks.length) blocks.push({ text: '', spaced: false });
    let title = heading;
    for (const block of blocks) {
      const needed = textSize(block.text) + 2 + (title ? textSize(title) + 1 : 0);
      if (lines.length && size + needed > maxBytes) {
        close();
        title ||= continued;
      }
      if (title) {
        if (lines.length) add('');
        add(title);
      } else if (block.spaced && lines.length) add('');
      add(block.text);
      title = '';
    }
  }
  close();
  return pieces;
}

// A notebook cut to fit in what a hook may add to an agent's context.
import { clipText, textSize } from '../notes/pieces.js';

/** What stays when a notebook is cut. The next step is its last line, the first thing a blind cut loses. */
const KEPT_FIRST = [
  { pattern: /^#\s/, rank: 0 },
  { pattern: /^\*\*Next step/i, rank: 1 },
  { pattern: /^\*\*Goal/i, rank: 2 },
  { pattern: /^\s*- \[~\]/, rank: 3 },
  { pattern: /^\s*- \[ \]/, rank: 4 },
  { pattern: /^\s*- \[[xX-]\]/, rank: 6 },
];
const OTHER_RANK = 5;
/** A blank line or a `**Label:**` ends the item or paragraph above. */
const STARTS_ANEW = /^\s*$|^\*\*/;
const LINE_SIZE = 700;

/**
 * A notebook within `maxBytes`: as written when it fits; else its header, next step, goal, item in progress and open
 * items while there is room, so the finished items are the first to go.
 * @param {string} text
 * @param {number} maxBytes
 * @returns {{ text: string, missing: number }} `missing`: lines left out or cut short
 */
export function fitNotebook(text, maxBytes) {
  if (textSize(text) <= maxBytes) return { text, missing: 0 };
  let rank = OTHER_RANK;
  const lines = text.split(/\r?\n/).map((written, index) => {
    const own = KEPT_FIRST.find(({ pattern }) => pattern.test(written))?.rank;
    rank = own ?? (STARTS_ANEW.test(written) ? OTHER_RANK : rank);
    return { index, rank, written, text: clipText(written, LINE_SIZE) };
  });
  let room = maxBytes;
  const kept = [...lines].sort((one, other) => one.rank - other.rank).filter((line) => {
    const size = textSize(line.text) + 1;
    if (size > room) return false;
    room -= size;
    return true;
  });
  const whole = kept.filter((line) => line.text === line.written);
  return {
    text: kept.sort((one, other) => one.index - other.index).map((line) => line.text).join('\n').trim(),
    missing: lines.length - whole.length,
  };
}

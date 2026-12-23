// How notes reach an agent: whole while they fit in one answer, the rest with its next calls. A client cuts what is
// over its limit without telling the agent, so nothing here may ever be longer.
import { createHash } from 'node:crypto';
import { clipText, notePieces, textSize } from '@agentreins/core';
import { pieceKey } from './notes-seen.js';

/** Most bytes of one hook answer: Claude Code cuts at 10,000 characters (VERIFIED P15), Codex at about 10,000 bytes. */
export const HOOK_LIMIT = 9000;
/** Most bytes a command prints for an agent: Claude Code cuts at 30,000 characters. */
export const COMMAND_LIMIT = 25000;
/** What the hook keeps for its first line and its "still to come" line. */
const HOOK_LINES = 900;
/** The most a note's own header takes: its file, its paths and what it is given for. */
const HEADER_SIZE = 1000;
/**
 * A note over this goes in pieces of this size: with its header, one always fits in an empty hook answer. One size for
 * the hook and the commands, so piece 2 is the same text in both and the record can tell what is missing.
 */
const PIECE_SIZE = 7000;
/** A command has room for a longer note as it is written. */
const COMMAND_WHOLE_SIZE = 20000;
const LIST_SIZE = 300;
const NAME_SIZE = 200;

/**
 * Names in one line, as many as fit: `a, b, +3 more`.
 * @param {string[]} names
 */
export function listed(names, maxBytes = LIST_SIZE) {
  const shown = [];
  let size = 0;
  for (const name of names) {
    const short = clipText(name, NAME_SIZE);
    size += textSize(short) + 2;
    if (shown.length && size > maxBytes) break;
    shown.push(short);
  }
  const hidden = names.length - shown.length;
  return `${shown.join(', ')}${hidden ? `, +${hidden} more` : ''}`;
}

/**
 * @typedef {{ note: { file: string, paths: string[], body: string }, targets: string[] }} NoteEntry `targets`: the files
 *   or folders the note is given for
 */

/**
 * Picks the notes that fit in `room` bytes: each one whole, or the next pieces of one that is too big. The others wait.
 * @param {NoteEntry[]} entries in the order they should arrive
 * @param {(key: string) => boolean} has whether the reader has a note, or a piece of one
 * @param {{ room: number, wholeSize?: number }} size `wholeSize`: a note up to this size is not cut in pieces
 * @returns {{ blocks: string[], taken: string[], complete: string[], pending: string[], targets: string[] }} `taken`:
 *   keys for the record; `complete`: notes the reader now has whole; `pending`: what is still to come, in words
 */
export function packNotes(entries, has, { room, wholeSize = PIECE_SIZE }) {
  const picked = { blocks: [], taken: [], complete: [], pending: [], targets: [] };
  let left = room;
  for (const { note, targets } of entries) {
    if (has(note.file)) continue;
    const pieces = textSize(note.body) <= wholeSize ? [note.body] : notePieces(note.body, PIECE_SIZE);
    const version = createHash('sha1').update(note.body).digest('hex').slice(0, 8);
    const missing = pieces
      .map((text, index) => ({ text, number: index + 1, key: pieces.length > 1 ? pieceKey(note.file, version, index + 1) : note.file }))
      .filter((piece) => !has(piece.key));
    let sent = 0;
    for (const piece of missing) {
      const position = pieces.length > 1 ? `, piece ${piece.number} of ${pieces.length}` : '';
      const block = `Note ${note.file}${position} (applies to ${listed(note.paths)})${targets.length ? ` for ${listed(targets)}` : ''}:\n${piece.text}`;
      const size = textSize(block) + 2;
      if (size > left) break;
      left -= size;
      sent += 1;
      picked.blocks.push(block);
      picked.taken.push(piece.key);
    }
    if (sent) picked.targets.push(...targets.filter((target) => !picked.targets.includes(target)));
    if (sent === missing.length) {
      picked.taken.push(note.file);
      picked.complete.push(note.file);
    } else picked.pending.push(sent || missing.length < pieces.length ? `the rest of ${note.file}` : note.file);
  }
  return picked;
}

/**
 * What the notes hook adds to one tool call: the notes of its files, and before them one hint the agent has not seen, if
 * there is room for it.
 * @param {NoteEntry[]} entries
 * @param {{ key: string, text: string }[]} hints
 * @param {Set<string>} received
 * @returns {{ text: string, taken: string[] }}
 */
export function hookAnswer(entries, hints, received) {
  const notes = packNotes(entries, (key) => received.has(key), { room: HOOK_LIMIT - HOOK_LINES });
  const parts = [];
  if (notes.blocks.length) {
    parts.push(`Module notes for ${listed(notes.targets)} (from .reins/notes; start from them; the code wins if they disagree, and say so):`, ...notes.blocks);
  }
  if (notes.pending.length) parts.push(`Still to come, with your next calls on these files: ${listed(notes.pending)}.`);
  const text = parts.join('\n\n');
  const hint = hints.find((candidate) => !received.has(candidate.key));
  if (!hint || textSize(hint.text) + textSize(text) + 2 > HOOK_LIMIT) return { text, taken: notes.taken };
  return { text: [hint.text, text].filter(Boolean).join('\n\n'), taken: [...notes.taken, hint.key] };
}

/**
 * The notes a command prints for the agent that runs it, or for a person (`limit` is Infinity).
 * @param {NoteEntry[]} entries
 * @param {ReturnType<typeof import('./notes-seen.js').agentRunning>} agent
 * @param {number} limit
 * @returns {{ text: string, already: string[] }} `text` is '' when there is nothing new; `already`: not printed again
 */
export function printedNotes(entries, agent, limit) {
  const room = limit - LIST_SIZE * 2;
  // a note that would not fit as it is written goes in pieces: whole or nothing would be nothing
  const notes = packNotes(entries, agent.has, { room, wholeSize: limit === Infinity ? Infinity : Math.min(COMMAND_WHOLE_SIZE, room - HEADER_SIZE) });
  agent.record(notes);
  const parts = [...notes.blocks];
  if (notes.pending.length) parts.push(`Too long to print here: ${listed(notes.pending)}. Open those files to read them.`);
  return { text: parts.join('\n\n'), already: entries.map(({ note }) => note.file).filter((file) => agent.has(file)) };
}

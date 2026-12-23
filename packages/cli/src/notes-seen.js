// What each agent already received from reins, so the hooks give each note once per agent. The rule: a note counts as
// received only when all of it surely reached that agent. In doubt it is given again: a repeated note costs a few
// tokens, a note wrongly taken as received is never read. After a compaction or a /clear the agent keeps its id but
// loses the notes, so `reins resume --hook` forgets its record.
//
// The record is { [reader]: keys[] }. A reader is a session id or, for a subagent, `<session>/<agent id>`: it has a
// context of its own. A key is one of:
//   .reins/notes/cli.md               all of the note reached this agent
//   .reins/notes/cli.md#1a2b3c4d:2    piece 2 of that version of the note did; the others are still to come
//   printed:.reins/notes/cli.md       a command printed it, but who read it, or whether it was cut, is not known
//   running:<command>                 the last shell command of this agent, a reins one on its own: its output is for it
//   mixed:<command>                   a reins command of this agent that proves nothing: something else in its line may cut
//                                     or hide what it prints, or another command came after it before it ran
//   impact:…, untriaged:edit          a hint of the notes hook
//
// Parallel tool calls run their hooks at the same time: read, decide and write go under a short lock and the file is
// replaced atomically, or two hooks give the same note and interleaved writes corrupt the JSON.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { mainCheckout, REINS_DIR } from './context.js';
import { withFileLock, writeFileAtomic } from './local-state.js';

export const SEEN_FILE = `${REINS_DIR}/progress/.notes-seen.json`;
const MAX_SESSIONS = 50;

const PRINTED = 'printed:';
const RUNNING = 'running:';
const MIXED = 'mixed:';
/** Commands an agent can have announced: the ones about to run, and some that were denied. */
const MAX_ANNOUNCED = 10;
const isAnnouncement = (key) => key.startsWith(RUNNING) || key.startsWith(MIXED);
const PIECE_SUFFIX = /#[0-9a-f]{8}:\d+$/;

/** The key of one piece of a version of a note. */
export const pieceKey = (file, version, number) => `${file}#${version}:${number}`;

const sessionOf = (reader) => reader.split('/')[0];

/** One file for all the checkouts of a repo: a session may work in several, and what it received goes with it. */
function seenFile(root) {
  const main = mainCheckout(root);
  return path.join(existsSync(path.join(main, REINS_DIR)) ? main : root, SEEN_FILE);
}

/**
 * What is not a record reads as empty (no file yet, or one that something else broke): the notes are given again.
 * @returns {Record<string, string[]>}
 */
function read(root) {
  try {
    const isKeys = (keys) => Array.isArray(keys) && keys.every((key) => typeof key === 'string');
    return Object.fromEntries(Object.entries(JSON.parse(readFileSync(seenFile(root), 'utf8'))).filter(([, keys]) => isKeys(keys)));
  } catch {
    return {};
  }
}

/** Keeps the last sessions, each with all its agents. */
function write(root, record) {
  const sessions = [...new Set(Object.keys(record).map(sessionOf))];
  const old = new Set(sessions.slice(0, Math.max(0, sessions.length - MAX_SESSIONS)));
  const kept = Object.fromEntries(Object.entries(record).filter(([reader]) => !old.has(sessionOf(reader))));
  try {
    writeFileAtomic(seenFile(root), JSON.stringify(kept));
  } catch {
    /* read-only checkout: notes may repeat, which is harmless */
  }
}

/** Whether a key says less than another one there: a piece, or a doubtful print, of a note that arrived whole. */
function isSuperseded(key, keys) {
  const file = key.replace(PRINTED, '').replace(PIECE_SUFFIX, '');
  return file !== key && keys.has(file);
}

/**
 * Who a hook call gives notes to, from its payload: the session's main agent, or one of its subagents.
 * @param {any} input
 * @returns {string | null}
 */
export function readerOf(input) {
  if (typeof input?.session_id !== 'string' || !input.session_id) return null;
  return typeof input.agent_id === 'string' && input.agent_id ? `${input.session_id}/${input.agent_id}` : input.session_id;
}

/**
 * Decides what a reader gets with its record at hand, and adds the keys in `taken` to it. Without a reader (no session
 * id) nothing is known and nothing is recorded.
 * @template {{ taken: string[] }} T
 * @param {string} root
 * @param {string | null} reader
 * @param {(received: Set<string>) => T} decide
 * @returns {T}
 */
export function deliver(root, reader, decide) {
  if (!reader) return decide(new Set());
  return withFileLock(seenFile(root), () => {
    const record = read(root);
    const keys = new Set(record[reader] ?? []);
    const result = decide(new Set(keys));
    if (!result.taken.length) return result;
    for (const key of result.taken) keys.add(key);
    record[reader] = [...keys].filter((key) => !isSuperseded(key, keys));
    write(root, record);
    return result;
  });
}

/**
 * Forgets what a reader received, because its context was emptied. For a session, its subagents' too. The commands they
 * announced stay: they may still run.
 * @param {string} root
 * @param {string | null} reader
 */
export function forget(root, reader) {
  if (!reader) return;
  withFileLock(seenFile(root), () => {
    const record = read(root);
    const emptied = Object.keys(record).filter((other) => other === reader || other.startsWith(`${reader}/`));
    if (!emptied.length) return;
    for (const other of emptied) {
      const announced = record[other].filter(isAnnouncement);
      if (announced.length) record[other] = announced;
      else delete record[other];
    }
    write(root, record);
  });
}

/**
 * The hook saw this agent about to run a shell command. If it prints notes, the command itself finds out who runs it
 * with `agentRunning`: from its environment, a subagent's shell looks the same as the main agent's (VERIFIED P15).
 * @param {string} root
 * @param {string | null} reader
 * @param {{ command: string, alone: boolean } | null} printing null when it prints no notes; `alone`: nothing else in
 *   that command line can cut, hide or add to what it prints
 */
export function announceCommand(root, reader, printing) {
  if (!reader) return;
  // most commands print no notes and leave nothing to change: no need to write
  if (!printing && !read(root)[reader]?.some((key) => key.startsWith(RUNNING))) return;
  withFileLock(seenFile(root), () => {
    const record = read(root);
    const keys = record[reader] ?? [];
    // an earlier one was denied, or runs at the same time as this one: it proves nothing any more. It stays because it
    // still says that this agent, and not only another one, may be the one running that command
    const earlier = keys.filter(isAnnouncement).map((key) => (key.startsWith(RUNNING) ? MIXED + key.slice(RUNNING.length) : key));
    const announced = printing ? [...earlier, `${printing.alone ? RUNNING : MIXED}${printing.command}`] : earlier;
    record[reader] = [...keys.filter((key) => !isAnnouncement(key)), ...announced.slice(-MAX_ANNOUNCED)];
    write(root, record);
  });
}

/**
 * Takes the announcements of the command with these arguments, and says whose it is. Null in doubt: nobody announced
 * it, it was announced twice, or it did not run alone.
 */
function claimReader(root, session, argv) {
  return withFileLock(seenFile(root), () => {
    const record = read(root);
    const isThis = (key) => argv.length > 0 && isAnnouncement(key) && argv.every((word) => key.includes(word));
    const found = Object.entries(record).filter(([reader]) => sessionOf(reader) === session).flatMap(([reader, keys]) => keys.filter(isThis).map((key) => ({ reader, key })));
    if (!found.length) return null;
    for (const { reader } of found) record[reader] = record[reader].filter((key) => !isThis(key));
    write(root, record);
    const [{ reader, key }] = found;
    return found.length === 1 && key.startsWith(RUNNING) ? reader : null;
  });
}

/**
 * The agent running this command, as far as its notes go.
 * @param {string} root
 * @param {{ session: string | null, argv?: string[], piped?: boolean }} command `piped`: another program reads the
 *   output first (`| head`, a wrapper that shortens it) and may cut it
 * @returns {{ has: (key: string) => boolean, record: (printed: { taken: string[], complete: string[] }) => void }}
 *   `has`: no need to print this note, or this piece, again; `record`: what `packNotes` picked was printed
 */
export function agentRunning(root, { session, argv = [], piped = false }) {
  if (!session) return { has: () => false, record: () => {} };
  const claimed = claimReader(root, session, argv);
  const reader = piped ? null : claimed;
  const keys = new Set(read(root)[reader ?? session] ?? []);
  return {
    has: (key) => keys.has(key) || (!reader && keys.has(`${PRINTED}${key}`)),
    record: ({ taken, complete }) => {
      deliver(root, reader ?? session, () => ({ taken: reader ? taken : complete.map((file) => `${PRINTED}${file}`) }));
    },
  };
}

/**
 * The note files this session received or had printed (doctor's note-unseen); null without a session id, where nothing
 * is known. A note that arrived only in part is not there. The hints' keys are, and match no note.
 * @param {string} root
 * @param {string | null} session
 * @returns {string[] | null}
 */
export function seenBy(root, session) {
  return session ? (read(root)[session] ?? []).map((key) => key.replace(PRINTED, '')) : null;
}

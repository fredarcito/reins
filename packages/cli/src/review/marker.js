// The summary comment's marker: what the last review covered, so the next push reviews only what changed.
// It holds the reviewed head SHA, a hash per file of that file's PR diff and the findings still open.
import { createHash } from 'node:crypto';

export const MARKER_PREFIX = '<!-- reins:review ';
const MARKER_RE = /<!-- reins:review (\{.*?\}) -->/s;

/**
 * Splits a `git diff` into one chunk per file, keyed by the new path (the old one for deletions).
 * @param {string} diff
 * @returns {Map<string, string>}
 */
export function splitDiff(diff) {
  const chunks = new Map();
  let current = null;
  let lines = [];
  const flush = () => {
    if (current) chunks.set(current, (chunks.get(current) ?? '') + lines.join('\n') + '\n');
  };
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      flush();
      current = pathOfHeader(line);
      lines = [line];
    } else if (current) {
      lines.push(line);
    }
  }
  flush();
  for (const [file, text] of chunks) chunks.set(file, text.replace(/\n+$/, '\n'));
  return chunks;
}

/** `diff --git a/x b/y` → y (git quotes paths with special characters). */
function pathOfHeader(line) {
  const rest = line.slice('diff --git '.length);
  const quoted = rest.match(/"b\/((?:[^"\\]|\\.)*)"$/);
  if (quoted) return unquoteGitPath(quoted[1]);
  const middle = rest.lastIndexOf(' b/');
  return middle === -1 ? rest : rest.slice(middle + 3);
}

const C_ESCAPES = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 };

/**
 * A path git quoted (C escapes; a non-ASCII byte as octal, `café` → `caf\303\251`), back to its UTF-8 text.
 * @param {string} text the inside of the quotes
 */
export function unquoteGitPath(text) {
  const bytes = [];
  const chars = Array.from(text); // by code point: an emoji stays whole
  for (let index = 0; index < chars.length; index++) {
    const char = chars[index];
    if (char !== '\\') {
      bytes.push(...Buffer.from(char));
      continue;
    }
    const octal = chars.slice(index + 1, index + 4).join('').match(/^[0-7]{3}/);
    if (octal) {
      bytes.push(parseInt(octal[0], 8));
      index += 3;
    } else {
      const next = chars[++index];
      bytes.push(C_ESCAPES[next] ?? next.charCodeAt(0));
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

/**
 * Hash of what a file's diff changes: only added/removed lines and renames, so line numbers, context lines and
 * index lines (which move when the base branch is merged in) do not change it.
 * @param {string} chunk
 */
export function hashFileDiff(chunk) {
  const meaningful = chunk
    .split('\n')
    .filter((line) => (line.startsWith('+') && !line.startsWith('+++ ')) || (line.startsWith('-') && !line.startsWith('--- ')) || /^(rename (from|to)|deleted file mode|new file mode) /.test(line));
  return createHash('sha256').update(meaningful.join('\n')).digest('hex').slice(0, 12);
}

/**
 * `spent` adds up every review of the pull request (the comment is rewritten on each push, so the cost of earlier
 * pushes lives only here): `cost` in US dollars at opencode's list price, `reviews` the runs that called a priced model,
 * `unpriced` the runs whose model has no price in models.dev (their cost is unknown, not 0).
 * @typedef {{ cost: number, reviews: number, unpriced?: number }} Spent
 * @typedef {{ v: 1, sha: string, files: Record<string, string>, open: object[], dismissed?: { id: string, title?: string, file?: string, kind?: string, reason: string, by?: string }[], spent?: Spent }} MarkerState
 */

/** @param {MarkerState} state */
export function renderMarker(state) {
  // `--` inside a JSON string is escaped so the HTML comment can never be closed early.
  const json = JSON.stringify(state).replace(/--/g, '-\\u002d');
  return `${MARKER_PREFIX}${json} -->`;
}

/**
 * Reads the marker from a previous summary comment. Anything unreadable means "no previous review".
 * @param {string | null | undefined} body
 * @returns {MarkerState | null}
 */
export function parseMarker(body) {
  const match = body?.match(MARKER_RE);
  if (!match) return null;
  try {
    const state = JSON.parse(match[1]);
    if (!state || typeof state.sha !== 'string' || typeof state.files !== 'object' || !Array.isArray(state.open)) return null;
    const marker = { v: 1, sha: state.sha, files: state.files ?? {}, open: state.open, dismissed: Array.isArray(state.dismissed) ? state.dismissed : [] };
    const spent = state.spent;
    const isCount = (value) => Number.isFinite(value) && value >= 0;
    if (spent && isCount(spent.cost) && isCount(spent.reviews)) {
      marker.spent = { cost: spent.cost, reviews: Math.floor(spent.reviews) };
      if (isCount(spent.unpriced) && spent.unpriced >= 1) marker.spent.unpriced = Math.floor(spent.unpriced);
    }
    return marker;
  } catch {
    return null;
  }
}

/**
 * Which files to review: all of them the first time (or with --full), otherwise only those whose PR diff changed.
 * A base-branch merge or a rebase changes no file's PR diff, so it reviews nothing.
 * @param {{ previous: MarkerState | null, hashes: Record<string, string>, full?: boolean }} options
 * @returns {{ incremental: boolean, review: string[], unchanged: string[], since: string | null }}
 */
export function planRange({ previous, hashes, full = false }) {
  const files = Object.keys(hashes).sort();
  if (!previous || full) return { incremental: false, review: files, unchanged: [], since: null };
  const review = files.filter((file) => previous.files[file] !== hashes[file]);
  const unchanged = files.filter((file) => previous.files[file] === hashes[file]);
  return { incremental: true, review, unchanged, since: previous.sha };
}

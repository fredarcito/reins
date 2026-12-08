// Inline comments of the AI review: which findings get a comment on their line, where, and which threads to resolve.
// The CLI knows nothing of GitHub: it returns the comments and ids; the workflow posts and resolves them.
import { agentPrompt, findingBlock } from './render.js';

export const FINDING_TAG = (id) => `<!-- reins:finding ${id} -->`;
const MAX_SUGGESTION_LINES = 10;

/**
 * The hunks of a file's diff as ranges of lines of the new version (context and added lines): the lines GitHub
 * accepts a review comment on (side RIGHT).
 * @param {string} chunk one file's diff
 * @returns {{ start: number, end: number }[]}
 */
export function hunksOf(chunk) {
  const hunks = [];
  let line = 0;
  let current = null;
  for (const text of chunk.split('\n')) {
    const header = text.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (header) {
      line = Number(header[1]);
      current = Number(header[2] ?? 1) > 0 ? { start: line, end: line - 1 } : null;
      if (current) hunks.push(current);
      continue;
    }
    if (!current) continue;
    if (text.startsWith('+') || text.startsWith(' ')) {
      current.end = line;
      line++;
    }
  }
  return hunks.filter((h) => h.end >= h.start);
}

/**
 * Where a finding can be commented: its anchor inside a hunk, with anchor_start in the same hunk for a range. Without an
 * anchor (small models often leave it out), its line when that line is in the diff; then no suggestion, whose range
 * the anchor defines.
 * A suggestion is kept only when its range is valid and it has at most 10 lines.
 * @returns {{ line: number, startLine: number | null, suggestion: string | null } | null}
 */
export function placeAnchor(finding, hunks) {
  const anchored = Boolean(finding.anchor);
  const line = finding.anchor || finding.line;
  const hunk = line ? hunks.find((h) => line >= h.start && line <= h.end) : null;
  if (!hunk) return null;
  const start = anchored ? finding.anchor_start : null;
  const startValid = start && start < line && start >= hunk.start;
  let suggestion = anchored && typeof finding.suggestion === 'string' ? finding.suggestion : null;
  if (suggestion !== null && (suggestion.split('\n').length > MAX_SUGGESTION_LINES || (start && start !== line && !startValid) || suggestion.includes('```'))) suggestion = null;
  return { line, startLine: startValid ? start : null, suggestion };
}

/** Body of an inline comment: the finding's alert block, the one-click suggestion, the agent prompt and the hidden id. */
export function commentBody(finding, suggestion) {
  return [
    ...findingBlock(finding, { extra: ['reins review'], prompt: false }),
    ...(suggestion !== null ? ['```suggestion', suggestion, '```', ''] : []),
    ...agentPrompt(finding),
    FINDING_TAG(finding.id),
  ].join('\n');
}

/**
 * New comments and threads to resolve. A finding is commented once: while it stays open its thread stays (GitHub
 * moves it or marks it outdated); when it is fixed, rejected, gone or downgraded below `inline`, its thread is resolved.
 * @param {object[]} findings the review's findings (active ones have status confirmed or plausible)
 * @param {{ inline: string[], severities: string[], hunks: Map<string, { start: number, end: number }[]>, previousOpen: object[] }} options
 * @returns {{ comments: { path: string, line: number, start_line?: number, side: 'RIGHT', start_side?: 'RIGHT', body: string, id: string }[], resolve: string[] }}
 */
export function inlinePlan(findings, { inline, severities, hunks, previousOpen }) {
  // a problem that was already there (origin touched) or not verified never gets a thread: it is listed in the summary
  const onLine = (finding) => finding.origin !== 'touched' && !finding.unverified && inline.includes(finding.severity) && severities.includes(finding.severity);
  const comments = [];
  const active = new Map();
  for (const finding of findings) {
    if (finding.status !== 'confirmed' && finding.status !== 'plausible') continue;
    active.set(finding.id, finding);
    if (finding.posted || !onLine(finding)) continue;
    const place = placeAnchor(finding, hunks.get(finding.file) ?? []);
    if (!place) continue;
    finding.posted = true;
    comments.push({
      path: finding.file,
      line: place.line,
      ...(place.startLine ? { start_line: place.startLine, start_side: 'RIGHT' } : {}),
      side: 'RIGHT',
      body: commentBody(finding, place.suggestion),
      id: finding.id,
    });
  }
  // a thread closes when its finding is fixed, rejected or gone, or no longer important enough for a line (only what
  // matters stays on the code; the finding itself stays in the summary)
  const resolve = previousOpen.filter((f) => f.posted && (!active.has(f.id) || !onLine(active.get(f.id)))).map((f) => f.id);
  return { comments, resolve };
}

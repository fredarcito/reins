// The git pre-commit hook in a repo: reins' script, the line of the hook manager that calls it, and the versions of the
// script that reins has shipped.
import { createHash } from 'node:crypto';

export const HOOK_FILE = '.reins/hooks/pre-commit.sh';
export const HOOK_LINE = `sh ${HOOK_FILE}`;
export const HUSKY_FILE = '.husky/pre-commit';

/**
 * The scripts reins shipped before the current one, by sha256. A repo that still has one never edited it, so `sync`
 * replaces it. When the template changes, its old hash goes here (a test asks for it).
 */
const FORMER_SCRIPTS = new Set([
  '13a05942c172fa593452d86c1855e29942476e303a3125028f7103fb4bef81b6', // 0.1.0 to 0.30.0
  '977688271419e77aa26fbc278eac4bad69ab81d11b1159f1cb50e80e777dbafd', // main, 2026-12-22; never published
  'd853d074145bec76668317acf5b7327f46d6a15933916be8c170dd243c480a4d', // 0.31.0 to 0.32.1
]);

export const scriptHash = (text) => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');

/** True when `text` is a script reins shipped before, with no edits. */
export const isFormerScript = (text) => FORMER_SCRIPTS.has(scriptHash(text));

/** True when an edited copy still checks the files on disk, by names joined with commas: it misses some. */
export const checksFilesOnDisk = (text) => /\breins\b.*\bcheck\b.*--files/.test(text);

/** A line that ends the hook: nothing after it runs. An `exec` that only redirects (`exec >&2`) does not end it. */
const ENDS_HOOK = /^\s*(?:exit\b|exec\s+[^\s<>&\d])/;
/** An `exit` that gives back the result of the line above it. */
const GIVES_BACK_RESULT = /^\s*exit\s*(?:"?\$\?"?)?\s*(?:[;#].*)?$/;
/** A command that goes on in the next line (`npm test || \`): that line is part of it, not one of its own. */
const GOES_ON = /(?:\\|\||&&)\s*$/;

const isCode = (line) => line.trim() !== '' && !line.trim().startsWith('#');

/** Index of the `exit` or `exec` a hook ends with; -1 when it just runs to its last line. */
function finalExit(lines) {
  const last = lines.findLastIndex(isCode);
  const above = lines.slice(0, Math.max(last, 0)).findLast(isCode) ?? '';
  return last !== -1 && ENDS_HOOK.test(lines[last]) && !GOES_ON.test(above) ? last : -1;
}

/** reins' line for a hook that ends with the result of its last command: a failure of the team's own one still counts. */
const LINE_KEEPING_RESULT = `[ $? = 0 ] && ${HOOK_LINE}`;

/**
 * A Husky hook with reins' line added where it runs. Husky runs hooks with `sh -e`, so any command that fails stops
 * them. Without it (git pointed at `.husky`, or an `exit` at the end) the line has to stop the hook itself, and must not
 * hide that the team's own command failed.
 * @param {string} hook
 * @param {{ husky?: boolean }} [opts] `husky`: false when Husky may not be what runs it
 */
export function addHookLine(hook, { husky = true } = {}) {
  if (!hook.trim()) return `${HOOK_LINE}\n`;
  const lines = hook.replace(/\n$/, '').split('\n');
  const end = finalExit(lines);
  if (end === -1) lines.push(husky ? HOOK_LINE : LINE_KEEPING_RESULT);
  else lines.splice(end, 0, GIVES_BACK_RESULT.test(lines[end]) ? LINE_KEEPING_RESULT : `${HOOK_LINE} || exit $?`);
  return `${lines.join('\n')}\n`;
}

/**
 * True when the hook ends before it reaches reins' line, which reins 0.30.0 and earlier always wrote last.
 * @param {string} hook
 */
export function endsBeforeReins(hook) {
  const lines = hook.split('\n');
  const last = lines.findLastIndex(isCode);
  return lines[last]?.trim() === HOOK_LINE && finalExit(lines.slice(0, last)) !== -1;
}

/** The same hook with reins' line moved to where it runs. @param {string} hook */
export function moveHookLine(hook) {
  return addHookLine(hook.split('\n').filter((line) => line.trim() !== HOOK_LINE).join('\n'));
}

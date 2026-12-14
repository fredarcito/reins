// Prints the GitHub release notes of one version: "# Changelog", a blank line and the
// version's "## <version> · <date>" section of CHANGELOG.md, as written, up to the next "## ".
// Used by .github/workflows/release.yml. Usage: node scripts/release-notes.mjs <version> [changelog]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/;
const VERSION_HEADING = /^## \d+\.\d+\.\d+.* · \d{4}-\d{2}-\d{2}\s*$/;

/**
 * @param {string} changelog CHANGELOG.md contents
 * @param {string} version e.g. "0.26.0" (a leading "v" is dropped)
 * @returns {string | null} the notes, or null when the version has no section
 * @throws when a code fence swallows the next version's heading (a fence left open)
 */
export function releaseNotes(changelog, version) {
  const wanted = version.replace(/^v/, '');
  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((line) => line.startsWith(`## ${wanted} · `) || line === `## ${wanted}`);
  if (start === -1) return null;
  // A "## " line inside a fenced code block (a shell comment, say) is not a heading. A fence closes
  // only with its own character, at least as long, and nothing after it (CommonMark).
  /** @type {string | null} */
  let openFence = null;
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index++) {
    const line = lines[index];
    if (openFence) {
      const closer = FENCE_CLOSE.exec(line)?.[1];
      if (closer && closer[0] === openFence[0] && closer.length >= openFence.length) openFence = null;
      else if (VERSION_HEADING.test(line)) {
        throw new Error(`the "## ${wanted}" section has a code fence (${openFence}) that is never closed before "${line}"`);
      }
      continue;
    }
    const opener = FENCE_OPEN.exec(line);
    if (opener && !(opener[1][0] === '`' && opener[2].includes('`'))) openFence = opener[1];
    else if (line.startsWith('## ')) {
      end = index;
      break;
    }
  }
  const section = lines.slice(start, end).join('\n').trimEnd();
  return `# Changelog\n\n${section}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, file = 'CHANGELOG.md'] = process.argv.slice(2);
  if (!version) {
    console.error('Usage: node scripts/release-notes.mjs <version> [changelog]');
    process.exit(2);
  }
  let notes;
  try {
    notes = releaseNotes(readFileSync(file, 'utf8'), version);
  } catch (error) {
    console.error(`${file}: ${error instanceof Error ? error.message : error}. Close it, then tag.`);
    process.exit(1);
  }
  if (notes === null) {
    console.error(`${file} has no "## ${version.replace(/^v/, '')} · <date>" section: add it before tagging.`);
    process.exit(1);
  }
  process.stdout.write(notes);
}

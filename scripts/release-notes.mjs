// Prints the GitHub release notes of one version: "# Changelog", a blank line and the
// version's "## <version> · <date>" section of CHANGELOG.md, as written, up to the next "## ".
// Used by .github/workflows/release.yml. Usage: node scripts/release-notes.mjs <version> [changelog]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/;
const VERSION_HEADING = /^## \d+\.\d+\.\d+.* · \d{4}-\d{2}-\d{2}\s*$/;

/**
 * Splits the "## " lines into real headings and lines inside fenced code blocks. A fence closes
 * only with its own character, at least as long, and nothing after it (CommonMark).
 * @param {string[]} lines
 */
function scanHeadings(lines) {
  /** @type {number[]} */
  const real = [];
  /** @type {number[]} */
  const fenced = [];
  /** @type {{ marker: string, line: number } | null} */
  let openFence = null;
  lines.forEach((line, index) => {
    if (openFence) {
      const closer = FENCE_CLOSE.exec(line)?.[1];
      if (closer && closer[0] === openFence.marker[0] && closer.length >= openFence.marker.length) openFence = null;
      else if (line.startsWith('## ')) fenced.push(index);
      return;
    }
    const opener = FENCE_OPEN.exec(line);
    if (opener && !(opener[1][0] === '`' && opener[2].includes('`'))) openFence = { marker: opener[1], line: index };
    else if (line.startsWith('## ')) real.push(index);
  });
  return { real, fenced, openAtEnd: openFence };
}

/**
 * @param {string} changelog CHANGELOG.md contents
 * @param {string} version e.g. "0.26.0" (a leading "v" is dropped)
 * @returns {string | null} the notes, or null when the version has no section
 * @throws when a code fence left open swallows a version's heading
 */
export function releaseNotes(changelog, version) {
  const wanted = version.replace(/^v/, '');
  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const { real, fenced, openAtEnd } = scanHeadings(lines);
  const isWanted = (/** @type {number} */ index) => lines[index].startsWith(`## ${wanted} · `) || lines[index] === `## ${wanted}`;
  const start = real.find(isWanted);
  const unclosed = (/** @type {string} */ heading) => new Error(`a code fence is never closed before "${heading}"`);
  if (start === undefined) {
    const swallowed = fenced.find(isWanted);
    if (swallowed !== undefined) throw unclosed(lines[swallowed]);
    return null;
  }
  const end = real.find((index) => index > start) ?? lines.length;
  // A version heading inside a fence is an example when that version also has a real heading;
  // when it has none, a fence left open (or closed too late) swallowed the version's section.
  const realHeadings = new Set(real.map((index) => lines[index].trimEnd()));
  const swallowed = fenced.find((index) => index > start && index < end && VERSION_HEADING.test(lines[index]) && !realHeadings.has(lines[index].trimEnd()));
  if (swallowed !== undefined) throw unclosed(lines[swallowed]);
  if (openAtEnd && openAtEnd.line > start && openAtEnd.line < end) {
    throw new Error(`the "## ${wanted}" section has a code fence (${openAtEnd.marker}) that is never closed`);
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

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
 * A version heading inside a code block is always an error: a fence left open or closed too late
 * swallows the next version's section, and an example of a heading has the same shape, so no rule
 * tells the two apart. The CHANGELOG writes no version heading inside a code block.
 * @param {string} changelog CHANGELOG.md contents
 * @param {string} version e.g. "0.26.0" (a leading "v" is dropped)
 * @returns {string | null} the notes, or null when the version has no section
 * @throws when a version heading of the section's range is inside a code block, or a fence of the section is never closed
 */
export function releaseNotes(changelog, version) {
  const wanted = version.replace(/^v/, '');
  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const { real, fenced, openAtEnd } = scanHeadings(lines);
  const isWanted = (/** @type {number} */ index) => lines[index].startsWith(`## ${wanted} · `) || lines[index] === `## ${wanted}`;
  const insideCode = (/** @type {number} */ index) => new Error(
    `line ${index + 1}: the version heading "${lines[index].trimEnd()}" is inside a code block. `
    + 'Close the code block before it; if it is an example, write it another way (indented, or without the "## ")',
  );
  const start = real.find(isWanted);
  if (start === undefined) {
    const swallowed = fenced.find(isWanted);
    if (swallowed !== undefined) throw insideCode(swallowed);
    return null;
  }
  const end = real.find((index) => index > start) ?? lines.length;
  const swallowed = fenced.find((index) => index > start && index < end && VERSION_HEADING.test(lines[index]));
  if (swallowed !== undefined) throw insideCode(swallowed);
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
    console.error(`${file}: ${error instanceof Error ? error.message : error}. Fix it, then create the release.`);
    process.exit(1);
  }
  if (notes === null) {
    console.error(`${file} has no "## ${version.replace(/^v/, '')} · <date>" section: add it before tagging.`);
    process.exit(1);
  }
  process.stdout.write(notes);
}

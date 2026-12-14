// Prints the GitHub release notes of one version: "# Changelog", a blank line and the
// version's "## <version> · <date>" section of CHANGELOG.md, as written, up to the next "## ".
// Used by .github/workflows/release.yml. Usage: node scripts/release-notes.mjs <version> [changelog]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * @param {string} changelog CHANGELOG.md contents
 * @param {string} version e.g. "0.26.0" (a leading "v" is dropped)
 * @returns {string | null} the notes, or null when the version has no section
 */
export function releaseNotes(changelog, version) {
  const wanted = version.replace(/^v/, '');
  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((line) => line.startsWith(`## ${wanted} · `) || line === `## ${wanted}`);
  if (start === -1) return null;
  // A "## " line inside a fenced code block (a shell comment, say) is not a heading.
  let insideFence = false;
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index++) {
    if (/^\s*(```|~~~)/.test(lines[index])) insideFence = !insideFence;
    else if (!insideFence && lines[index].startsWith('## ')) {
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
  const notes = releaseNotes(readFileSync(file, 'utf8'), version);
  if (notes === null) {
    console.error(`${file} has no "## ${version.replace(/^v/, '')} · <date>" section: add it before tagging.`);
    process.exit(1);
  }
  process.stdout.write(notes);
}

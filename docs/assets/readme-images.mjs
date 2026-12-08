#!/usr/bin/env node
// Generates the hero image of the README (docs/assets/readme/): a terminal showing a commit that reins stops, in a light
// and a dark version (the README picks one with <picture>). The logo above it is the review's rider, docs/assets/reins-mascot.svg.
// The terminal text is the real output of `reins check` on examples/vite-react (docs/walkthrough.md, step 7), shortened.
// Run: node docs/assets/readme-images.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const outDir = path.join(import.meta.dirname, 'readme');

/** GitHub's own palette (Primer), so the images sit well on both themes. */
const THEMES = {
  light: { page: '#ffffff', bar: '#f6f8fa', border: '#d0d7de', text: '#1f2328', muted: '#59636e', red: '#cf222e', green: '#1a7f37', prompt: '#8c959f' },
  dark: { page: '#0d1117', bar: '#161b22', border: '#30363d', text: '#e6edf3', muted: '#9198a1', red: '#ff7b72', green: '#3fb950', prompt: '#6e7681' },
};
const MONO = "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// [style, text]: each line of the terminal
const LINES = [
  ['cmd', 'git commit -m "money helper"'],
  ['err', '✖ error layer-direction  src/lib/money.js → src/features/cart/index.js'],
  ['muted', '    Why: src/lib/money.js (shared) imports src/features/cart/index.js (features),'],
  ['muted', '         but features is above shared.'],
  ['fix', '    Fix: Move what src/lib/money.js needs from features down to shared or a lower'],
  ['fix', '         layer, or invert the dependency (pass it in as props or callbacks).'],
  ['err', 'Result: FAIL (new errors)'],
];
const CHAR = 7.8; // width of one character at 13px in a monospace font; every line is drawn at exactly that width
const LINE_HEIGHT = 21;
const PAD = 20;
const BAR = 30;

/** A terminal window with the output of a commit reins stops. */
function hero(theme) {
  const colors = THEMES[theme];
  const width = Math.ceil(Math.max(...LINES.map(([, text]) => text.length)) * CHAR + PAD * 2);
  const height = BAR + PAD + LINES.length * LINE_HEIGHT + PAD - 6;
  const fill = { cmd: colors.text, err: colors.red, muted: colors.muted, fix: colors.green };
  const rows = LINES.map(([style, text], index) => {
    if (style === 'blank') return '';
    const y = BAR + PAD + index * LINE_HEIGHT + 10;
    const body = style === 'cmd' ? `<tspan fill="${colors.prompt}">$ </tspan>${escape(text)}` : escape(text);
    const length = (style === 'cmd' ? text.length + 2 : text.length) * CHAR;
    const weight = style === 'err' ? ' font-weight="700"' : '';
    return `  <text x="${PAD}" y="${y}" fill="${fill[style]}"${weight} textLength="${length.toFixed(1)}" lengthAdjust="spacingAndGlyphs" xml:space="preserve">${body}</text>`;
  }).filter(Boolean);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="A commit stopped by reins check: the rule it breaks, why, and how to fix it">
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="8" fill="${colors.page}" stroke="${colors.border}"/>
  <path d="M0.5 ${BAR} H${width - 0.5} V8.5 a8 8 0 0 0 -8 -8 H8.5 a8 8 0 0 0 -8 8 Z" fill="${colors.bar}" stroke="${colors.border}"/>
  <circle cx="18" cy="15" r="5" fill="#ff5f57"/><circle cx="34" cy="15" r="5" fill="#febc2e"/><circle cx="50" cy="15" r="5" fill="#28c840"/>
  <text x="${width / 2}" y="19" text-anchor="middle" font-family="${SANS}" font-size="12" fill="${colors.muted}">pre-commit · reins check</text>
  <g font-family="${MONO}" font-size="13">
${rows.join('\n')}
  </g>
</svg>
`;
}

mkdirSync(outDir, { recursive: true });
for (const theme of Object.keys(THEMES)) {
  const suffix = theme === 'light' ? '' : '-dark';
  writeFileSync(path.join(outDir, `hero${suffix}.svg`), hero(theme));
}
console.log(`Wrote ${Object.keys(THEMES).length} images to ${path.relative(process.cwd(), outDir)}/`);

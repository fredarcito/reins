#!/usr/bin/env node
// Generates the small images of the AI review comment (docs/assets/review/): one pill per severity and kind, each in a
// light and a dark version (the comment picks one with <picture>), and the robot icon of the coding-agent prompt.
// Served from the main branch like the rider (render.js, ASSETS_URL). Run: node docs/assets/review-badges.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const outDir = path.join(import.meta.dirname, 'review');

/** GitHub's own palette (Primer), so the pills sit well next to the alerts: [light, dark]. */
const BADGES = {
  critical: ['#cf222e', '#ff7b72'],
  major: ['#bc4c00', '#ffa657'],
  minor: ['#0969da', '#58a6ff'],
  maintainability: ['#8250df', '#d2a8ff'], // purple like its IMPORTANT alert: green is fixed
  security: ['#bf3989', '#db61a2'],
  performance: ['#9a6700', '#e3b341'],
  // the collapsed sections at the end of the summary
  fixed: ['#1a7f37', '#3fb950'],
  rejected: ['#59636e', '#9198a1'],
  closed: ['#59636e', '#9198a1'],
};
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
/**
 * Each label's width in 11px semibold system font, measured in a browser (canvas measureText, macOS). The text is drawn
 * at exactly that length (textLength), so a wider fallback font on another system is squeezed instead of overflowing.
 */
const TEXT_WIDTH = { critical: 37.6, major: 31, minor: 31.4, maintainability: 80.8, security: 44.5, performance: 70.5, fixed: 27.1, rejected: 45.2, closed: 36.1 };
const HEIGHT = 18;

function pill(label, color) {
  const textWidth = TEXT_WIDTH[label];
  const width = Math.ceil(18 + textWidth + 8);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${HEIGHT}" viewBox="0 0 ${width} ${HEIGHT}" role="img" aria-label="${label}">`,
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${HEIGHT - 1}" rx="${(HEIGHT - 1) / 2}" fill="${color}" fill-opacity="0.12" stroke="${color}" stroke-opacity="0.45"/>`,
    `<circle cx="10" cy="${HEIGHT / 2}" r="3.5" fill="${color}"/>`,
    `<text x="18" y="12.8" font-family="${FONT}" font-size="11" font-weight="600" fill="${color}" textLength="${textWidth}" lengthAdjust="spacingAndGlyphs">${label}</text>`,
    '</svg>',
    '',
  ].join('\n');
}

/** A robot head, 16 px, stroked in the muted text color of each theme. */
function robot(color) {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" role="img" aria-label="coding agent" fill="none" stroke="${color}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">`,
    '<line x1="8" y1="1.8" x2="8" y2="4"/><circle cx="8" cy="1.6" r="0.6" fill="' + color + '"/>',
    '<rect x="2.5" y="4" width="11" height="8.5" rx="2.2"/>',
    '<circle cx="5.8" cy="8" r="0.9" fill="' + color + '"/><circle cx="10.2" cy="8" r="0.9" fill="' + color + '"/>',
    '<line x1="6.2" y1="10.6" x2="9.8" y2="10.6"/><line x1="1" y1="7.5" x2="1" y2="9.5"/><line x1="15" y1="7.5" x2="15" y2="9.5"/>',
    '</svg>',
    '',
  ].join('\n');
}

/**
 * The likelihood meter under each finding: three signal bars, as many filled as the step is likely (very rare: none).
 * Drawn in the text color of each theme, so it reads next to the grey line without competing with the severity pills.
 */
const LIKELIHOOD_BARS = { likely: 3, uncommon: 2, rare: 1, 'very-rare': 0 };
function meter(filled, color) {
  const bars = [0, 1, 2].map((i) => `<rect x="${i * 5}" y="${8 - i * 4}" width="3.2" height="${4 + i * 4}" rx="0.8" fill="${color}" fill-opacity="${i < filled ? 0.9 : 0.4}"/>`);
  return [`<svg xmlns="http://www.w3.org/2000/svg" width="14" height="12" viewBox="0 0 14 12" role="img" aria-label="likelihood">`, ...bars, '</svg>', ''].join('\n');
}

mkdirSync(outDir, { recursive: true });
for (const [name, filled] of Object.entries(LIKELIHOOD_BARS)) {
  writeFileSync(path.join(outDir, `likelihood-${name}.svg`), meter(filled, '#1f2328'));
  writeFileSync(path.join(outDir, `likelihood-${name}-dark.svg`), meter(filled, '#e6edf3'));
}
for (const [label, [light, dark]] of Object.entries(BADGES)) {
  writeFileSync(path.join(outDir, `${label}.svg`), pill(label, light));
  writeFileSync(path.join(outDir, `${label}-dark.svg`), pill(label, dark));
}
writeFileSync(path.join(outDir, 'robot.svg'), robot('#59636e'));
writeFileSync(path.join(outDir, 'robot-dark.svg'), robot('#9198a1'));
console.log(`wrote ${(Object.keys(BADGES).length + Object.keys(LIKELIHOOD_BARS).length) * 2 + 2} images to ${path.relative(process.cwd(), outDir)}/`);

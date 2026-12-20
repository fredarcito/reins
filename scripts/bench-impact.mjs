#!/usr/bin/env node
// Benchmark of `reins impact` (file level) on a small Next.js/TypeScript app with known answers.
// The app and the expected results live in packages/cli/test/fixtures/impact-bench/ (cases.json was written before
// the first run). Each case simulates a change to one file; this runs `reins impact <file> --json` on a fresh copy of
// the app and compares the consumers it reports with the files the change really reaches.
// With --export, each case runs `reins impact <file> --export <its first changed symbol>` (experimental): only the
// importers that use that export.
// Usage: pnpm bench:impact [--export] [--json]
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '@agentreins/cli';

const root = fileURLToPath(new URL('..', import.meta.url));
const benchDir = path.join(root, 'packages/cli/test/fixtures/impact-bench');
const cliDir = path.join(root, 'packages/cli');
const SYMBOLS_NOT_MEASURABLE = 'not measurable with the current output';

/** Fresh copy of the app in a git repo with one commit (what `reins impact` expects of a consumer repo). */
function copyApp() {
  const dir = mkdtempSync(path.join(tmpdir(), 'reins-impact-bench-'));
  cpSync(path.join(benchDir, 'app'), dir, { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'bench@example.com');
  git('config', 'user.name', 'bench');
  git('add', '-A');
  git('commit', '-qm', 'bench');
  return dir;
}

/** Runs `reins impact <target> --json` in `dir` with the adapter from this monorepo. */
async function impactJson(dir, target, exportName) {
  let stdout = '';
  let stderr = '';
  const code = await run(['impact', target, '--json', ...(exportName ? ['--export', exportName] : [])], {
    cwd: dir,
    out: (text) => (stdout += `${text}\n`),
    err: (text) => (stderr += `${text}\n`),
    adapterSearchPaths: [cliDir],
    env: {},
  });
  if (code !== 0) throw new Error(`reins impact ${target} exited ${code}: ${stderr || stdout}`);
  return JSON.parse(stdout);
}

/** Does the observed edge kind match the expected impact? A type-only consumer should be seen as `type`. */
function kindVerdict(expectedImpact, observedKinds) {
  if (!observedKinds) return 'not reported';
  const seenAsTypeOnly = observedKinds.length === 1 && observedKinds[0] === 'type';
  return (expectedImpact === 'type') === seenAsTypeOnly ? 'ok' : `expected ${expectedImpact}, kinds ${observedKinds.join('+')}`;
}

/** Scores one case: file-level hits, misses and false positives, and which false positives are the file graph's design. */
function score(benchCase, report) {
  // what impact reports as reached: direct consumers, the second hop (--export) and files that may load the target
  const reported = [
    ...report.consumers.map((consumer) => ({ file: consumer.file, kinds: consumer.kinds, ...(consumer.export ? { export: consumer.export } : {}) })),
    ...(report.export?.indirect ?? []).map((entry) => ({ file: entry.file, kinds: [`via ${entry.via.map(short).join(', ')}`], ...(entry.export === 'unknown' ? { export: 'unknown' } : {}) })),
    ...(report.possible ?? []).map((entry) => ({ file: entry.file, kinds: ['maybe, run-time path'] })),
  ];
  const observed = new Map(reported.map((entry) => [entry.file, entry.kinds]));
  const expected = new Set(benchCase.affected.map((entry) => entry.file));
  const acceptable = new Set(benchCase.passThrough.map((entry) => entry.file));
  const sharesFile = new Set(benchCase.notAffected.filter((entry) => entry.sharesFile).map((entry) => entry.file));
  const hits = [...expected].filter((file) => observed.has(file));
  const misses = [...expected].filter((file) => !observed.has(file));
  const falsePositives = [...observed.keys()].filter((file) => !expected.has(file) && !acceptable.has(file));
  return {
    id: benchCase.id,
    title: benchCase.title,
    target: benchCase.target,
    change: benchCase.change,
    changedSymbols: benchCase.changedSymbols,
    expected: benchCase.affected.map((entry) => ({ file: entry.file, impact: entry.impact, symbols: entry.symbols })),
    observed: reported,
    export: report.export ?? null,
    hits,
    misses,
    falsePositives,
    // reachable through the file graph as designed (they import the target file), but they use another export
    tooBroadByDesign: falsePositives.filter((file) => sharesFile.has(file)),
    kinds: benchCase.affected.map((entry) => ({ file: entry.file, verdict: kindVerdict(entry.impact, observed.get(entry.file)) })),
    symbols: report.export ? `filtered by ${report.export.name}` : SYMBOLS_NOT_MEASURABLE,
    level: report.level,
    warnings: report.warnings,
  };
}

const short = (file) => file.replace(/^src\//, '');
const list = (files) => (files.length ? files.map(short).join(', ') : '—');

function markdown(results) {
  const lines = [
    '| Case | Target | Expected (impact) | Observed (kinds) | Hits | Misses | False positives | Too broad by design | Symbols |',
    '|---|---|---|---|---|---|---|---|---|',
  ];
  for (const result of results) {
    const expected = result.expected.map((entry) => `${short(entry.file)} (${entry.impact})`).join(', ');
    const observed = result.observed.length
      ? result.observed.map((entry) => `${short(entry.file)} (${entry.kinds.join('+')}${entry.export === 'unknown' ? ', unknown' : ''})`).join(', ')
      : '—';
    lines.push(
      `| ${result.id} ${result.title} | ${short(result.target)} | ${expected} | ${observed} | ${result.hits.length}/${result.expected.length} | ${list(result.misses)} | ${list(result.falsePositives)} | ${list(result.tooBroadByDesign)} | ${result.symbols} |`,
    );
  }
  const total = (key) => results.reduce((sum, result) => sum + result[key].length, 0);
  const expectedTotal = results.reduce((sum, result) => sum + result.expected.length, 0);
  const observedTotal = results.reduce((sum, result) => sum + result.observed.length, 0);
  lines.push(
    '',
    `Files: ${total('hits')}/${expectedTotal} expected found, ${total('misses')} missed, ${total('falsePositives')} false positive(s) ` +
      `(${total('tooBroadByDesign')} of them import the target but use another export), ${observedTotal} consumer(s) reported in all.`,
    results.some((result) => result.export)
      ? 'Symbols: each case asked for its first changed export (`--export`); the output is still files, filtered by the names their imports use.'
      : `Symbols: ${SYMBOLS_NOT_MEASURABLE} (\`reins impact --json\` lists files and edge kinds, no symbols).`,
  );
  const kindIssues = results.flatMap((result) => result.kinds.filter((kind) => kind.verdict !== 'ok').map((kind) => `${result.id} ${short(kind.file)}: ${kind.verdict}`));
  lines.push(`Edge kinds of the expected files: ${kindIssues.length ? kindIssues.join('; ') : 'all match (type-only consumers reported as type)'}.`);
  /** @type {Map<string, string[]>} warning -> cases that printed it (the graph is shared, so most repeat) */
  const warned = new Map();
  for (const result of results) for (const warning of result.warnings) warned.set(warning, [...(warned.get(warning) ?? []), result.id]);
  lines.push(
    warned.size
      ? `Warnings:\n${[...warned].map(([warning, ids]) => `- ${ids.length === results.length ? 'every case' : ids.join(', ')}: ${warning}`).join('\n')}`
      : 'Warnings: none.',
  );
  return lines.join('\n');
}

const byExport = process.argv.includes('--export');
const { cases } = JSON.parse(readFileSync(path.join(benchDir, 'cases.json'), 'utf8'));
const dir = copyApp();
try {
  const results = [];
  for (const benchCase of cases) results.push(score(benchCase, await impactJson(dir, benchCase.target, byExport ? benchCase.changedSymbols[0] : undefined)));
  if (process.argv.includes('--json')) console.log(JSON.stringify(results, null, 2));
  else console.log(`${byExport ? 'Mode: reins impact --export <first changed symbol> (experimental)\n\n' : ''}${markdown(results)}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

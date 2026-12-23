import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lint, importSpecifiers } from './lint.mjs';
import { renameScope } from './rename-scope.mjs';
import { releaseNotes } from './release-notes.mjs';

/** Builds a minimal fake repo. files: { relativePath: content } */
function fakeRepo(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'reins-scripts-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}

const base = () => ({
  'packages/core/package.json': { name: '@h/core', type: 'module' },
  'packages/core/src/index.js': "export const x = 1;\n",
  'packages/cli/package.json': { name: '@h/cli', type: 'module', bin: { reins: './src/bin.js' }, dependencies: { '@h/core': 'workspace:^' } },
  'packages/cli/src/main.js': "import { x } from '@h/core';\nexport default x;\n",
  'packages/adapters/js/package.json': { name: '@h/adapter-js', type: 'module', peerDependencies: { '@h/core': 'workspace:^' }, reins: { contract: 1 } },
  'packages/adapters/js/src/index.js': "import { CONTRACT_VERSION } from '@h/core/contract';\nexport default CONTRACT_VERSION;\n",
  'AGENTS.md': '# repo\n',
});

test('texts run reins by its package name: `npx reins …` would look on npm for a package that is not ours', () => {
  // history keeps the commands of its time; tests and their fixtures cover repos that still have the old one
  const history = ['CHANGELOG.md', 'docs/VERIFIED.md', 'docs/decisions', 'docs/proposals', 'scripts', 'packages/*/test/*'];
  const root = fileURLToPath(new URL('..', import.meta.url));
  const search = spawnSync('git', ['grep', '-nE', 'npx (-[a-z-]+ )*reins [a-z-]', '--', '.', ...history.map((file) => `:!${file}`)], { cwd: root, encoding: 'utf8' });
  assert.equal(search.stdout, '', 'write `npx @agentreins/cli …` (docs/decisions/2026-12-22-npx-names-the-package.md)');
  assert.equal(search.status, 1, `git grep ran and found nothing: ${search.stderr}`);
});

test('importSpecifiers finds static, re-export, side-effect and dynamic imports', () => {
  const src = `import a from 'a';\nexport { b } from "b";\nimport 'c';\nconst d = await import('d');\nimport {\n  e,\n} from 'e';`;
  assert.deepEqual(importSpecifiers(src).sort(), ['a', 'b', 'c', 'd', 'e']);
});

test('lint passes on a clean repo', () => {
  assert.deepEqual(lint(fakeRepo(base())), []);
});

test('lint flags core importing the cli and adapters importing core internals', () => {
  const files = base();
  files['packages/core/src/index.js'] = "import { run } from '@h/cli';\nexport default run;\n";
  files['packages/adapters/js/src/index.js'] = "import x from '@h/core';\nexport default x;\n";
  const rules = lint(fakeRepo(files)).map((p) => `${p.rule}:${p.file}`);
  assert.deepEqual(rules.sort(), [
    'import-boundary:packages/adapters/js/src/index.js',
    'import-boundary:packages/core/src/index.js',
  ]);
});

test('lint flags adapter metadata, scope mismatch and syntax errors', () => {
  const files = base();
  files['packages/adapters/js/package.json'] = { name: '@other/adapter-js', dependencies: { '@h/core': '1' } };
  files['packages/cli/package.json'] = { name: '@h/cli', type: 'module', bin: { other: './src/bin.js' } };
  files['packages/cli/src/broken.js'] = 'export const = ;\n';
  const rules = lint(fakeRepo(files)).map((p) => p.rule);
  assert.equal(rules.filter((r) => r === 'packages').length, 6); // scope, not ESM, no peer, in dependencies, no contract; cli bin is not "reins"
  assert.ok(rules.includes('syntax'));
});

test('lint flags long and nested AGENTS.md/CLAUDE.md', () => {
  const files = base();
  files['AGENTS.md'] = Array.from({ length: 46 }, (_, i) => `line ${i}`).join('\n');
  files['packages/core/CLAUDE.md'] = '@AGENTS.md\n';
  files['templates/AGENTS.md'] = '# template\n';
  files['examples/vite-react/AGENTS.md'] = '# example\n';
  const found = lint(fakeRepo(files)).map((p) => `${p.rule}:${p.file}`);
  assert.deepEqual(found.sort(), ['agents-md:AGENTS.md', 'agents-md:packages/core/CLAUDE.md']);
});

test('lint flags mermaid diagrams GitHub would fail to render', () => {
  const files = base();
  files['docs/a.md'] = '# a\n\n```mermaid\nflowchart LR\n    a["ok<br/>fine"] --> b["say &quot;hi&quot;"]\n    graph["x"] --> c["a | b"]\n```\n';
  const found = lint(fakeRepo(files)).filter((p) => p.rule === 'diagrams').map((p) => p.message);
  assert.equal(found.length, 3);
  assert.match(found[0], /^line 5: HTML entity/);
  assert.match(found[1], /^line 6: label contains/);
  assert.match(found[2], /^line 6: reserved word used as a node id/);
});

test('lint does not read a mermaid %%{init}%% directive as a label', () => {
  const files = base();
  files['docs/a.md'] = '# a\n\n```mermaid\n%%{init: {"theme": "base", "themeVariables": {"fontFamily": "Arial, sans-serif"}}}%%\nflowchart LR\n    a("`**ok**`") --> b\n```\n';
  assert.deepEqual(lint(fakeRepo(files)).filter((p) => p.rule === 'diagrams'), []);
});

test('renameScope rewrites names and imports, skips history and longer scopes', () => {
  const files = base();
  files['README.md'] = 'npm i -D @h/cli @h/adapter-js\nnot @h-other/x\n';
  files['packages/cli/test/a.test.js'] = 'assert.match(s, /@h\\/adapter-js/);\n';
  files['docs/VERIFIED.md'] = 'tested @h/core\n';
  const root = fakeRepo(files);
  const dry = renameScope(root, '@acme', { dryRun: true });
  assert.equal(readFileSync(path.join(root, 'README.md'), 'utf8').includes('@acme'), false);
  const r = renameScope(root, '@acme');
  assert.deepEqual(r.files, dry.files);
  assert.equal(r.from, '@h');
  assert.equal(JSON.parse(readFileSync(path.join(root, 'packages/core/package.json'), 'utf8')).name, '@acme/core');
  assert.match(readFileSync(path.join(root, 'packages/adapters/js/src/index.js'), 'utf8'), /'@acme\/core\/contract'/);
  assert.equal(readFileSync(path.join(root, 'README.md'), 'utf8'), 'npm i -D @acme/cli @acme/adapter-js\nnot @h-other/x\n');
  assert.equal(readFileSync(path.join(root, 'docs/VERIFIED.md'), 'utf8'), 'tested @h/core\n');
  assert.equal(readFileSync(path.join(root, 'packages/cli/test/a.test.js'), 'utf8'), 'assert.match(s, /@acme\\/adapter-js/);\n');
  assert.deepEqual(lint(root), []);
});

test('renameScope rejects invalid scopes', () => {
  assert.throws(() => renameScope(fakeRepo(base()), 'acme'), /Invalid scope/);
});

test('releaseNotes copies the version section as written, up to the next "## "', () => {
  const changelog = '# Changelog\n\n## Unreleased\n\n- next\n\n## 0.2.0 · 2026-12-14\n\nSummary.\n\n### Fixed\n- a\n\n## 0.1.0 · 2026-12-01\n\n- first\n';
  assert.equal(releaseNotes(changelog, 'v0.2.0'), '# Changelog\n\n## 0.2.0 · 2026-12-14\n\nSummary.\n\n### Fixed\n- a\n');
  assert.equal(releaseNotes(changelog, '0.1.0'), '# Changelog\n\n## 0.1.0 · 2026-12-01\n\n- first\n');
  assert.equal(releaseNotes(changelog, '0.1'), null);
  assert.equal(releaseNotes(changelog, '0.3.0'), null);
});

test('releaseNotes keeps a "## " line inside a fenced code block', () => {
  const changelog = '## 0.2.0 · 2026-12-14\n\n```bash\n## install\nnpx reins update\n```\n\n- a\n\n## 0.1.0 · 2026-12-01\n';
  assert.equal(releaseNotes(changelog, '0.2.0'), '# Changelog\n\n## 0.2.0 · 2026-12-14\n\n```bash\n## install\nnpx reins update\n```\n\n- a\n');
});

test('releaseNotes closes a fence only with the same character and at least its length', () => {
  const longer = '## 0.2.0 · 2026-12-14\n\n````markdown\n```\n## not a heading\n````\n\n## 0.1.0 · 2026-12-01\n\n- old\n';
  assert.equal(releaseNotes(longer, '0.2.0'), '# Changelog\n\n## 0.2.0 · 2026-12-14\n\n````markdown\n```\n## not a heading\n````\n');
  const mixed = '## 0.2.0 · 2026-12-14\n\n```bash\n~~~\n## install\n```\n\n## 0.1.0 · 2026-12-01\n';
  assert.equal(releaseNotes(mixed, '0.2.0'), '# Changelog\n\n## 0.2.0 · 2026-12-14\n\n```bash\n~~~\n## install\n```\n');
});

test('releaseNotes refuses a fence left open over the next version', () => {
  const unclosed = '## 0.2.0 · 2026-12-14\n\n```bash\nnpx reins update\n\n## 0.1.0 · 2026-12-01\n\n- old\n';
  assert.throws(() => releaseNotes(unclosed, '0.2.0'), /line 6: the version heading "## 0\.1\.0 · 2026-12-01" is inside a code block/);
  const atEnd = '## 0.2.0 · 2026-12-14\n\n```bash\nnpx reins update\n';
  assert.throws(() => releaseNotes(atEnd, '0.2.0'), /never closed/);
  const closedTooLate = '## 0.2.0 · 2026-12-14\n\n```\nx\n\n## 0.1.0 · 2026-12-01\n\n```bash\nnpx reins update\n```\n\n## 0.0.1 · 2026-11-01\n';
  assert.throws(() => releaseNotes(closedTooLate, '0.2.0'), /"## 0\.1\.0 · 2026-12-01" is inside a code block/);
  assert.throws(() => releaseNotes(closedTooLate, '0.1.0'), /"## 0\.1\.0 · 2026-12-01" is inside a code block/);
});

test('releaseNotes refuses a version heading shown as an example in a code block, and says how to write it', () => {
  // the same shape as a fence closed too late: refused whatever the example's version or date
  const example = '## 0.2.0 · 2026-12-14\n\n```markdown\n## 0.1.0 · 2026-01-01\n```\n\n- Current change.\n\n## 0.1.0 · 2026-12-01\n\n- Previous change.\n';
  assert.throws(() => releaseNotes(example, '0.2.0'), /line 4: the version heading "## 0\.1\.0 · 2026-01-01" is inside a code block\. Close the code block before it; if it is an example, write it another way/);
  assert.equal(releaseNotes(example, '0.1.0'), '# Changelog\n\n## 0.1.0 · 2026-12-01\n\n- Previous change.\n', 'other sections still work');
  const onlyExample = '## 0.2.0 · 2026-12-14\n\n```markdown\n## 0.9.0 · 2026-01-01\n```\n';
  assert.throws(() => releaseNotes(onlyExample, '0.9.0'), /line 4: the version heading "## 0\.9\.0 · 2026-01-01" is inside a code block/);
  const written = '## 0.2.0 · 2026-12-14\n\n```markdown\n    ## 0.1.0 · 2026-01-01\n```\n\n- Current change.\n';
  assert.equal(releaseNotes(written, '0.2.0'), '# Changelog\n\n## 0.2.0 · 2026-12-14\n\n```markdown\n    ## 0.1.0 · 2026-01-01\n```\n\n- Current change.\n', 'an indented example is fine');
});

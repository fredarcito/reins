import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { graph } from '@agentreins/adapter-js';
import { typeScriptProblem } from '../src/graph.js';
import { computedImportPrefixes } from '../src/source.js';
import { validateEdges } from '@agentreins/core/contract';

const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));
const edgesOf = (result) => result.edges.map((edge) => `${edge.kind} ${edge.from} -> ${edge.to}`).sort();

test('Vite TS: aliases from tsconfig.app.json and vite.config.ts resolve; type and dynamic kinds', async () => {
  const result = await graph(path.join(fixtures, 'vite-ts-refs'), { preset: 'vite-react' });
  assert.deepEqual(edgesOf(result), [
    'dynamic src/main.tsx -> src/Lazy.tsx',
    'static src/main.tsx -> src/App.tsx',
    'static src/main.tsx -> src/config.ts',
    'static src/main.tsx -> src/shared/helper.ts',
    'type src/main.tsx -> src/types.ts',
  ]);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(validateEdges(result.edges), []);
  assert.ok(result.entries.includes('src/main.tsx'));
});

test('Next pages router (JSX, baseUrl): bare imports resolve, every page is an entry, orphans are not', async () => {
  const result = await graph(path.join(fixtures, 'next-pages'));
  assert.deepEqual(edgesOf(result), ['static pages/_app.jsx -> components/Header.jsx', 'static pages/index.jsx -> hooks/useUser.js']);
  assert.deepEqual(result.entries, ['next.config.mjs', 'pages/_app.jsx', 'pages/api/ping.js', 'pages/index.jsx']);
  assert.ok(result.files.includes('components/Orphan.jsx'));
  assert.deepEqual(result.warnings, [], 'the bare "react" import is not a local import');
});

test('unresolved local imports are reported, npm packages are not', async () => {
  const result = await graph(path.join(fixtures, 'vite-alias-array'));
  assert.deepEqual(edgesOf(result), ['static src/main.js -> src/a.js', 'static src/main.js -> src/b.js']);
  assert.equal(result.warnings.length, 2);
  assert.match(result.warnings[0], /regular expression in "find"/);
  assert.match(result.warnings[1], /^1 local import\(s\) could not be resolved.+'@\/does-not-exist' in src\/main\.js/);
});

test('TypeScript files without the typescript package fail loudly instead of being skipped', () => {
  const tsRepo = mkdtempSync(path.join(tmpdir(), 'reins-ts-'));
  writeFileSync(path.join(tsRepo, 'a.ts'), 'export const a = 1;');
  assert.match(typeScriptProblem(tsRepo, false), /has TypeScript files, but the "typescript" package is not available/);
  assert.equal(typeScriptProblem(tsRepo, true), null);
  const jsRepo = mkdtempSync(path.join(tmpdir(), 'reins-js-'));
  writeFileSync(path.join(jsRepo, 'a.jsx'), 'export const a = 1;');
  writeFileSync(path.join(jsRepo, 'types.d.ts'), 'export {};');
  assert.equal(typeScriptProblem(jsRepo, false), null, 'plain JS projects (even with .d.ts files) need no TypeScript');
  assert.equal(typeScriptProblem(tsRepo, false, (file) => file === 'a.ts'), null, 'nor do files the plan leaves out');
});

test('monorepo workspaces: imports of "exports"-only packages resolve to their real path (regression)', async () => {
  const { mkdirSync, symlinkSync } = await import('node:fs');
  const ws = mkdtempSync(path.join(tmpdir(), 'reins-ws-'));
  const write = (relativePath, content) => {
    mkdirSync(path.dirname(path.join(ws, relativePath)), { recursive: true });
    writeFileSync(path.join(ws, relativePath), content);
  };
  write('package.json', '{ "private": true }');
  write('packages/lib/package.json', JSON.stringify({ name: '@w/lib', type: 'module', exports: { '.': './src/index.js', './sub': './src/sub.js' } }));
  write('packages/lib/src/index.js', 'export const a = 1;\n');
  write('packages/lib/src/sub.js', 'export const b = 1;\n');
  write('packages/app/src/main.js', "import { a } from '@w/lib';\nimport { b } from '@w/lib/sub';\nexport default [a, b];\n");
  mkdirSync(path.join(ws, 'packages/app/node_modules/@w'), { recursive: true });
  symlinkSync('../../../lib', path.join(ws, 'packages/app/node_modules/@w/lib')); // what pnpm/npm workspaces do
  const result = await graph(ws, {});
  assert.deepEqual(edgesOf(result), ['static packages/app/src/main.js -> packages/lib/src/index.js', 'static packages/app/src/main.js -> packages/lib/src/sub.js']);
});

test('links that leave the repo: a file keeps the name of the link that leads to it; a linked package is not part of the repo', async () => {
  const folder = (files) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'reins-links-'));
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), text);
    }
    return dir;
  };
  const outside = folder({
    'shared/util.js': "import './deep/part.js';\nimport 'linked';\n", 'shared/deep/part.js': '', 'shared/icons/star.js': '',
    'shared-package/package.json': '{ "name": "linked", "main": "index.js" }', 'shared-package/index.js': "require('./inner');\n", 'shared-package/inner.js': '',
  });
  const shared = path.join(outside, 'shared');
  const linked = path.join(outside, 'shared-package'); // its name starts like the one of the linked folder: it is not in it
  const single = folder({ 'star.js': '' });
  const dir = folder({ 'package.json': '{ "type": "module" }', 'src/main.js': "import './shared/util.js';\nimport './star.js';\nimport './icons/star.js';\nimport 'linked';\n", 'src/other.js': '' });
  symlinkSync(shared, path.join(dir, 'src/shared'), 'junction');
  symlinkSync(path.join(shared, 'icons'), path.join(dir, 'src/icons'), 'junction'); // inside the target of the other link
  symlinkSync(path.join(single, 'star.js'), path.join(dir, 'src/star.js'));
  symlinkSync(path.join(dir, 'missing'), path.join(dir, 'src/broken'));
  mkdirSync(path.join(dir, 'node_modules'));
  symlinkSync(linked, path.join(dir, 'node_modules/linked'), 'junction');

  const result = await graph(dir);
  assert.deepEqual(validateEdges(result.edges), []);
  assert.deepEqual(edgesOf(result).filter((edge) => edge.includes('src/main.js ->')), ['static src/main.js -> src/icons/star.js', 'static src/main.js -> src/shared/util.js', 'static src/main.js -> src/star.js']);
  assert.ok(edgesOf(result).includes('static src/shared/util.js -> src/shared/deep/part.js'));
  assert.deepEqual(result.files.filter((file) => file.includes('..')), []);
  assert.deepEqual(result.warnings, []);
  const ignoring = await graph(dir, { ignore: ['src/shared/**'] });
  assert.deepEqual(edgesOf(ignoring).filter((edge) => edge.includes('shared')), [], '"ignore" sees the name in the repo');
});

test('ignore: files matching architecture.yml "ignore" leave the graph, warnings included', async () => {
  const result = await graph(path.join(fixtures, 'vite-alias-array'), { ignore: ['src/main.js'] });
  assert.deepEqual(result.edges, []);
  assert.ok(!result.files.includes('src/main.js'));
  assert.ok(!result.warnings.some((warning) => warning.includes('could not be resolved')));
});

/** A temporary repo with these files. */
function repo(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'reins-graph-'));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
  return dir;
}

test('ignore: a whole folder is not even opened, and the rest is the same as without it', async () => {
  const own = { 'package.json': '{ "type": "module" }', 'src/main.js': "import './part.js';\nimport '../a.b/[id]/old.js';\n", 'src/part.js': '', 'a-b/[id]/near.js': '', 'a.b/[id]-old/near.js': '' };
  const dir = repo({ ...own, 'a.b/[id]/old.js': "import '../../src/main.js';\n", 'a.b/[id]/closed/x.js': '' });
  const closed = path.join(dir, 'a.b/[id]/closed');
  chmodSync(closed, 0o000); // reading it would throw
  try {
    const { edges, files, warnings } = await graph(dir, { ignore: ['a.b/[id]/**'] });
    assert.deepEqual(edges.map(({ from, to }) => `${from} -> ${to}`), ['src/main.js -> src/part.js']);
    assert.deepEqual(files, ['a-b/[id]/near.js', 'a.b/[id]-old/near.js', 'src/main.js', 'src/part.js'], 'the name of the folder is no pattern, and it is whole');
    assert.deepEqual(warnings, []);
  } finally {
    chmodSync(closed, 0o755);
  }
});

test('ignore: a link in a folder left out gives no name to the files outside the repo', async () => {
  const outside = repo({ 'util.js': '' });
  const dir = repo({ 'src/main.js': "import './shared/util.js';\n", 'other/readme.md': '' });
  for (const folder of ['other', 'src']) symlinkSync(outside, path.join(dir, folder, 'shared'), 'junction');
  assert.deepEqual(edgesOf(await graph(dir, { ignore: ['other/**'] })), ['static src/main.js -> src/shared/util.js'], 'other/shared comes first, and it is left out');
});

test('React Native: platform files resolve and every variant is linked; ios/ and android/ are skipped', async () => {
  const result = await graph(path.join(fixtures, 'react-native'));
  assert.deepEqual(edgesOf(result), [
    'static index.js -> src/App.jsx',
    'static src/App.jsx -> src/screens/Home.jsx',
    'static src/components/Button.android.jsx -> src/components/buttonShared.js',
    'static src/components/Button.android.jsx -> src/components/ripple.js',
    'static src/components/Button.ios.jsx -> src/components/buttonShared.js',
    'static src/screens/Home.jsx -> src/components/Button.android.jsx',
    'static src/screens/Home.jsx -> src/components/Button.ios.jsx',
    'static src/screens/Home.jsx -> src/components/haptics.js',
    'static src/screens/Home.jsx -> src/components/haptics.native.js',
  ]);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(validateEdges(result.edges), []);
  assert.deepEqual(result.entries, ['index.js', 'src/App.jsx']);
  assert.ok(!result.files.some((file) => file.startsWith('android/')));
});

test('platform files are not special outside React Native presets', async () => {
  const result = await graph(path.join(fixtures, 'react-native'), { preset: 'vite-react' });
  assert.ok(result.warnings.some((warning) => warning.includes("'../components/Button' in src/screens/Home.jsx")));
});

test('computedImportPrefixes: the fixed start of import()/require() paths built at run time', () => {
  const source = [
    'const messages = await import(`../locales/${locale}`);',
    "const plugin = require('./plugins/' + name);",
    "const chart = import('./Chart');",
    'const page = import(`./pages/home`);',
    'const mod = await import(pathToFileURL(entry).href);',
    'loader.import(`./x/${y}`);',
    '// import(`./commented/${z}`)',
  ].join('\n');
  assert.deepEqual(computedImportPrefixes(source), ['../locales/', './plugins/']);
});

test('dynamic imports with a computed local path are reported; literal or non-local ones are not', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'reins-computed-'));
  const files = {
    'package.json': '{"name":"t","type":"module"}',
    'vite.config.js': 'export default {}\n',
    'src/locales/es.js': 'export default { hi: "hola" };\n',
    'src/i18n.js': 'export const load = (locale) => import(`./locales/${locale}`);\n',
    'src/lazy.js': "export const chart = () => import('./locales/es.js');\n",
    'src/plugins.js': 'export const load = (url) => import(url);\n',
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  const result = await graph(dir, { preset: 'vite-react' });
  assert.equal(result.warnings.length, 1, result.warnings.join('\n'));
  assert.match(result.warnings[0], /^1 dynamic import\(s\) build their path at run time.+src\/i18n\.js \(`\.\/locales\/…`\)/);
  assert.deepEqual(result.dynamicLoads, [{ from: 'src/i18n.js', prefix: 'src/locales/' }]);
});

test('dynamicLoads: an alias to the repo root resolves; a computed path at the root is not a repo-wide prefix', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'reins-prefix-'));
  const files = {
    'package.json': '{"name":"t","type":"module"}',
    'vite.config.js': 'export default {}\n',
    'jsconfig.json': '{"compilerOptions":{"baseUrl":".","paths":{"@/*":["./*"]}}}',
    'locales/es.js': 'export default {};\n',
    'i18n.js': 'export const load = (locale) => import(`@/locales/${locale}`);\n',
    'any.js': 'export const load = (name) => import(`./${name}`);\n',
    '.themes/dark.js': 'export default {};\n',
    'theme.js': 'export const load = (name) => import(`./.themes/${name}`);\n',
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  const result = await graph(dir, { preset: 'vite-react' });
  assert.deepEqual(result.dynamicLoads, [{ from: 'i18n.js', prefix: 'locales/' }, { from: 'theme.js', prefix: '.themes/' }], 'a dot-folder keeps its dot');
  assert.match(result.warnings.join('\n'), /3 dynamic import\(s\)/, 'all still warned about');
});

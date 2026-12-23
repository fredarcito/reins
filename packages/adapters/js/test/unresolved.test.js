// An import of the repo's own code that leads nowhere is an edge no rule will see: `graph` has to say it, whatever its alias
// is called, and stay quiet about packages, which are not in the graph.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { graph } from '@agentreins/adapter-js';
import { importsOfThisRepo } from '../src/unresolved.js';

const FILES = ['src/main.js', 'src/ui/Button.js', 'src/ui/index.js', 'src/ui-kit/Card.js', 'src/@core/theme.js', 'src/_parts/Row.js', 'src/utils/history.js', 'src/trpc/react.js'];

function repo(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'reins-unresolved-'));
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}

/** The imports that count as code of the repo, of the ones `from` has. */
const ofTheRepo = (dir, specifiers, from = 'src/main.js') =>
  importsOfThisRepo(dir, FILES, specifiers.map((specifier) => ({ from, specifier })), ['config']).map(({ specifier }) => specifier);

test('an import that names the path of a file of the repo is of the repo, whatever its alias is called', () => {
  const dir = repo({ 'package.json': { name: 'app' } });
  const named = [
    '@ui/Button', '@ui/Button.js', '@ui/Button.js?raw', '$ui/Button', '%ui/Button', '_ui/Button', 'ui/Button', 'src/ui/Button', // the alias is the folder
    '@core/theme', '_parts/Row', // and the folder has the symbol too
    '@app/ui/Button', '$lib/ui/Button', 'app/ui/Button', '@app/src/ui/Button.jsx', // the alias is above the folder
    '@ui', '$ui', '@app/src/ui', // the index of the folder
  ];
  assert.deepEqual(ofTheRepo(dir, named), named);
  const byItsLook = ['./gone', '../gone', '/src/gone', '~/gone', '~gone', '#gone', '@/gone', '@@/gone', 'config', 'config/gone'];
  assert.deepEqual(ofTheRepo(dir, byItsLook), byItsLook, 'these need no file: no package can have such a name, or the alias is known');
});

test('packages are not of the repo, also when a file here is called like them', () => {
  const dir = repo({
    'package.json': { name: 'app', dependencies: { ui: '1' }, devDependencies: { '@types/app': '1', '@types/acme__ui': '1' }, peerDependencies: { '@peer/ui': '1' }, optionalDependencies: { '@app/ui': '1' } },
    'apps/web/package.json': { name: 'web', dependencies: { src: '1' } },
    'apps/broken/package.json': '{ not json',
    'apps/kit/package.json': { name: '@kit/src', exports: './main.js' },
    'apps/shop/package.json': { name: 'shop' },
  });
  const notDeclared = ['history', 'react', '@lingui/react', '@acme/history', 'ui-kit', 'next/navigation', '@scope/Button', 'gone/Button', 'kit/Card'];
  assert.deepEqual(ofTheRepo(dir, notDeclared), [], 'one word that is also the name of a file, or the end of a folder\'s name, proves nothing');
  const declared = ['ui/Button', 'app/ui/Button', '@acme/ui/Button', '@peer/ui/Button', '@app/ui/Button'];
  assert.deepEqual(ofTheRepo(dir, declared), [], 'package.json says it is a package, or its types are there');
  assert.deepEqual(ofTheRepo(dir, ['virtual:ui/Button', 'https://esm.sh/ui/Button.js', 'bun:ui/Button', 'npm:ui/ui/Button']), []);

  assert.deepEqual(ofTheRepo(dir, ['src/ui/Button', 'ui/Button'], 'apps/web/page.js'), [], 'the package.json of its folder and the ones above count');
  assert.deepEqual(ofTheRepo(dir, ['src/ui/Button', 'ui/Button'], 'apps/broken/page.js'), ['src/ui/Button'], 'another app does not declare it for this one');
  assert.deepEqual(ofTheRepo(dir, ['@kit/src/ui/Button'], 'apps/kit/page.js'), [], 'with "exports", a package can import itself by its name');
  assert.deepEqual(ofTheRepo(dir, ['shop/ui/Button'], 'apps/shop/page.js'), ['shop/ui/Button'], 'without it, that name is an alias (Ember apps have one)');
});

const importing = (specifier, more = {}) => repo({
  'package.json': { name: 'app', type: 'module' }, 'src/ui/Button.js': '', 'src/main.js': `import '${specifier}';\nimport 'react';\n`, ...more,
});
const warningsOf = async (dir) => (await graph(dir)).warnings;

test('graph: an alias reins does not know is said, with the file that has the import', async () => {
  const warnings = await warningsOf(importing('@ui/Button.js'));
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0], "1 local import(s) could not be resolved, so they are not checked: '@ui/Button.js' in src/main.js. " +
    'If they use an alias, declare it in the root jsconfig.json/tsconfig.json "paths" or in vite.config resolve.alias.');
  const paths = { compilerOptions: { paths: { '@ui/*': ['./src/ui/*'] } } };
  const known = await graph(importing('@ui/Button.js', { 'jsconfig.json': paths }));
  assert.deepEqual([known.edges.length, known.warnings.length], [1, 0]);
});

test('graph: in React Native, an import names a file by its platform versions too', async () => {
  const native = { 'package.json': { name: 'app', dependencies: { 'react-native': '1' } }, 'src/ui/Row.ios.js': '', 'src/ui/Row.android.js': '', 'src/ui/List/index.native.js': '' };
  for (const specifier of ['@ui/Row', '@ui/Row.ios', '@ui/List']) {
    const warnings = await warningsOf(importing(specifier, native));
    assert.ok(warnings.length === 1 && warnings[0].includes(`'${specifier}' in src/main.js`), `${specifier}: ${warnings}`); // its alias is only in babel.config.js
  }
  assert.deepEqual(await warningsOf(importing('react-native/Row', native)), [], 'a declared package');
});

test('graph: a config file that others name and is missing is the likely cause, so the warning names it', async () => {
  const paths = { compilerOptions: { paths: { '@ui/*': ['../src/ui/*'] } } };
  const cases = {
    extends: [{ extends: './.nuxt/tsconfig.json' }, 'tsconfig.json extends .nuxt/tsconfig.json, which does not exist'],
    'extends without .json': [{ extends: './.nuxt/tsconfig' }, 'tsconfig.json extends .nuxt/tsconfig.json, which does not exist'],
    'one of several extends': [{ extends: ['./base.json', './.nuxt/tsconfig.json'] }, 'tsconfig.json extends .nuxt/tsconfig.json, which does not exist'],
    'the one it extends': [{ extends: './base.json' }, 'base.json extends .nuxt/tsconfig.json, which does not exist', { extends: './.nuxt/tsconfig.json' }],
    references: [{ files: [], references: [{ path: './.nuxt/tsconfig.json' }] }, 'tsconfig.json refers to .nuxt/tsconfig.json, which does not exist'],
    'several, like Nuxt 4': [{ files: [], references: ['tsconfig', 'server', 'node'].map((name) => ({ path: `./.nuxt/${name}.json` })) }, 'tsconfig.json refers to .nuxt/tsconfig.json, which does not exist (nor 2 more)'],
  };
  for (const [title, [tsconfig, cause, base = {}]] of Object.entries(cases)) {
    const dir = importing('@ui/Button.js', { 'tsconfig.json': tsconfig, 'base.json': base });
    const warnings = await warningsOf(dir);
    assert.equal(warnings.length, 1, title);
    assert.ok(warnings[0].includes(`in src/main.js. ${cause}: if their alias is declared there, create it before running reins, in CI too`), `${title}: ${warnings[0]}`);
    mkdirSync(path.join(dir, '.nuxt'));
    writeFileSync(path.join(dir, '.nuxt/tsconfig.json'), JSON.stringify(paths));
    const whole = await graph(dir);
    assert.deepEqual([whole.edges.length, whole.warnings], [1, []], `${title}: once it is there, the alias resolves`);
  }
  const nothingLost = importing('./ui/Button.js', { 'tsconfig.json': { extends: './.nuxt/tsconfig.json' } });
  assert.deepEqual(await warningsOf(nothingLost), [], 'a missing config that no import needs is no news');
});

test('graph: the folder a framework generates gives its aliases and is not code of the repo', async () => {
  for (const folder of ['.nuxt', '.svelte-kit', '.wxt']) {
    const dir = importing('@ui/Button.js', {
      'tsconfig.json': { extends: `./${folder}/tsconfig.json` },
      [`${folder}/tsconfig.json`]: { compilerOptions: { paths: { '@ui/*': ['../src/ui/*'] } } },
      [`${folder}/app.js`]: "import '../src/ui/Button.js';\nimport './gone.js';\n",
      '.output/server.js': "import './gone.js';\n",
    });
    const { files, edges, warnings } = await graph(dir);
    assert.deepEqual([files, edges.map(({ from, to }) => `${from} -> ${to}`), warnings], [['src/main.js', 'src/ui/Button.js'], ['src/main.js -> src/ui/Button.js'], []], folder);
  }
});

test('graph: a reference comment has no alias, so only one that looks local is said', async () => {
  const warnings = await warningsOf(importing('./ui/Button.js', {
    'types/app.d.ts': '', 'types/refs.ts': '/// <reference path="types/app.d.ts" />\n/// <reference types="@acme/types/app" />\n/// <reference path="./gone.d.ts" />\nexport {};\n',
  }));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^1 local import\(s\) could not be resolved, so they are not checked: '\.\/gone\.d\.ts' in types\/refs\.ts\./);
});

test('graph: many unresolved imports are counted, and only the first ones are named', async () => {
  const lines = Array.from({ length: 7 }, (_, index) => `import './gone${index}.js';`).join('\n');
  const [warning] = await warningsOf(importing('./ui/Button.js', { 'src/more.js': lines }));
  assert.match(warning, /^7 local import\(s\) could not be resolved, so they are not checked: '\.\/gone0\.js' in src\/more\.js, .+'\.\/gone4\.js' in src\/more\.js, and 2 more\. If they use an alias, declare/);
});

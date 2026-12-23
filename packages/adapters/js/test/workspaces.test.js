// Imports between the packages of a monorepo whose package.json leads to their build. Each case is read four times: with
// the build on disk and without it, with the packages linked as an install does and without: the answer has to be one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { graph } from '@agentreins/adapter-js';

/** @param {Record<string, string | object>} files an object is written as JSON */
function repoWith(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'reins-monorepo-'));
  for (const [file, content] of Object.entries({ 'package.json': { name: 'root', private: true }, ...files })) {
    mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(root, file), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}

function link(root, name, folder) {
  const place = path.join(root, 'node_modules', name);
  mkdirSync(path.dirname(place), { recursive: true });
  symlinkSync(path.relative(path.dirname(place), path.join(root, folder)), place);
}

const read = async (root, config) => {
  const { edges, files, warnings } = await graph(root, config);
  return { edges: [...new Set(edges.map(({ kind, from, to }) => `${kind} ${from} -> ${to}`))].sort(), files, warnings };
};

const APP = 'packages/app/src/main.ts';
const appWith = (code) => ({ 'packages/app/package.json': { name: '@acme/app' }, [APP]: code });
const EMPTY = 'export {};\n';

/**
 * @param {{ files: Record<string, string | object>, built: string[], edges: string[], warning?: RegExp, linked?: Record<string, string> }} example
 */
async function sameAnswer({ files, built, edges, warning, linked = { '@acme/ui': 'packages/ui' } }) {
  for (const isBuilt of [false, true]) {
    for (const isLinked of [false, true]) {
      const root = repoWith({ ...files, ...(isBuilt ? Object.fromEntries(built.map((file) => [file, EMPTY])) : {}) });
      if (isLinked) for (const [name, folder] of Object.entries(linked)) link(root, name, folder);
      const result = await read(root);
      const when = `${isBuilt ? 'built' : 'not built'}, ${isLinked ? 'linked' : 'not linked'}`;
      assert.deepEqual(result.edges, [...edges].sort(), when);
      if (warning) assert.match(result.warnings.join('\n'), warning, when);
      else assert.deepEqual(result.warnings, [], when);
      assert.deepEqual(result.files.filter((file) => /(^|\/)dist\//.test(file)), [], `${when}: a build is not code of the repo`);
      for (const edge of result.edges) assert.ok(result.files.includes(edge.split(' -> ')[1]), `${when}: ${edge} leads to a listed file`);
    }
  }
}

test('a package whose "main" is its build is followed to its source', () => sameAnswer({
  files: { ...appWith("import { ui } from '@acme/ui';\n"), 'packages/ui/package.json': { name: '@acme/ui', main: 'dist/index.js', types: 'dist/index.d.ts' }, 'packages/ui/src/index.ts': EMPTY },
  built: ['packages/ui/dist/index.js', 'packages/ui/dist/index.d.ts'],
  edges: [`static ${APP} -> packages/ui/src/index.ts`],
}));

test('a type, a dynamic import and a require keep their kind', () => sameAnswer({
  files: {
    ...appWith("import type { Ui } from '@acme/ui';\nexport const load = () => import('@acme/ui/lazy');\n"),
    'packages/app/src/old.cjs': "require('@acme/ui/old');\n",
    'packages/ui/package.json': { name: '@acme/ui', exports: { '.': './dist/index.js', './*': './dist/*.js' } },
    'packages/ui/src/index.ts': EMPTY, 'packages/ui/src/lazy.tsx': EMPTY, 'packages/ui/src/old/index.ts': EMPTY,
  },
  built: ['packages/ui/dist/index.js', 'packages/ui/dist/lazy.js', 'packages/ui/dist/old.js'],
  edges: [`type ${APP} -> packages/ui/src/index.ts`, `dynamic ${APP} -> packages/ui/src/lazy.tsx`, 'static packages/app/src/old.cjs -> packages/ui/src/old/index.ts'],
}));

test('"exports": conditions, formats of the build, the longest pattern, and a name that is not the one of its file', () => sameAnswer({
  files: {
    ...appWith("import '@acme/ui/cart';\nimport '@acme/ui/icons/x';\nimport '@acme/ui/button';\n"),
    'packages/ui/package.json': { name: '@acme/ui', exports: {
      './cart': { import: { types: './dist/types/cart.d.ts', default: './dist/esm/cart.js' }, require: './dist/cjs/cart.cjs' },
      './*': './dist/*.js',
      './icons/*': './dist/icons/svg/*.js',
      './button': './dist/components/Button.js',
    } },
    'packages/ui/src/cart.ts': EMPTY, 'packages/ui/src/icons/svg/x.tsx': EMPTY, 'packages/ui/src/icons/x.ts': EMPTY, 'packages/ui/src/components/Button.tsx': EMPTY, 'packages/ui/src/button.ts': EMPTY,
  },
  built: ['packages/ui/dist/types/cart.d.ts', 'packages/ui/dist/esm/cart.js', 'packages/ui/dist/cjs/cart.cjs', 'packages/ui/dist/icons/svg/x.js', 'packages/ui/dist/components/Button.js'],
  edges: [`static ${APP} -> packages/ui/src/cart.ts`, `static ${APP} -> packages/ui/src/icons/svg/x.tsx`, `static ${APP} -> packages/ui/src/components/Button.tsx`],
}));

test('a source that package.json declares wins over the name of the build', () => sameAnswer({
  files: {
    ...appWith("import '@acme/ui';\nimport '@acme/ui/cart';\n"),
    'packages/ui/package.json': { name: '@acme/ui', source: './src/entry.ts', main: './dist/index.js', exports: { '.': './dist/index.js', './cart': { source: './src/shop/basket.ts', default: './dist/cart.js' } } },
    'packages/ui/src/entry.ts': EMPTY, 'packages/ui/src/index.ts': EMPTY, 'packages/ui/src/shop/basket.ts': EMPTY, 'packages/ui/src/cart.ts': EMPTY,
  },
  built: ['packages/ui/dist/index.js', 'packages/ui/dist/cart.js'],
  edges: [`static ${APP} -> packages/ui/src/entry.ts`, `static ${APP} -> packages/ui/src/shop/basket.ts`],
}));

test('a door to the build (a root index.js that requires it) is not the source; a package without src is read from its root', () => sameAnswer({
  files: {
    ...appWith("import '@acme/ui';\nimport '@acme/flat/cart';\n"),
    'packages/ui/package.json': { name: '@acme/ui', main: 'index.js', module: 'dist/ui.esm.js' }, 'packages/ui/index.js': "module.exports = require('./dist/ui.cjs.js');\n", 'packages/ui/src/index.ts': EMPTY,
    'packages/flat/package.json': { name: '@acme/flat', exports: { './cart': './dist/cart.js' } }, 'packages/flat/cart.ts': EMPTY,
  },
  linked: { '@acme/flat': 'packages/flat' },
  built: ['packages/ui/dist/ui.esm.js', 'packages/ui/dist/ui.cjs.js', 'packages/flat/dist/cart.js'],
  edges: [`static ${APP} -> packages/ui/src/index.ts`, `static ${APP} -> packages/flat/cart.ts`],
}));

test('a "lib" with TypeScript is the source, not a build', () => sameAnswer({
  files: { ...appWith("import '@acme/ui/lib/cart';\n"), 'packages/ui/package.json': { name: '@acme/ui' }, 'packages/ui/lib/cart.ts': EMPTY, 'packages/ui/src/cart.ts': EMPTY },
  built: [],
  edges: [`static ${APP} -> packages/ui/lib/cart.ts`],
}));

test('the names of "imports" (#src/…) are followed too, each in its own package', () => sameAnswer({
  files: {
    ...appWith("import '#src/cart.js';\nimport type { User } from '#models/user';\n"),
    'packages/app/package.json': { name: '@acme/app', imports: { '#src/*': './build/*', '#models/*': './src/models/*.js' } },
    'packages/app/src/cart.ts': EMPTY, 'packages/app/src/models/user.ts': EMPTY,
    'packages/api/package.json': { imports: { '#src/*': { types: './dist/*.d.ts', default: './dist/*' } } }, 'packages/api/src/main.ts': "export const load = () => import('#src/cart.js');\n", 'packages/api/src/cart.ts': EMPTY,
  },
  linked: {},
  built: ['packages/app/build/cart.js', 'packages/api/dist/cart.js'],
  edges: [`static ${APP} -> packages/app/src/cart.ts`, `type ${APP} -> packages/app/src/models/user.ts`, 'dynamic packages/api/src/main.ts -> packages/api/src/cart.ts'],
}));

test('a source that nothing tells is said, not guessed; a style sheet is not code', () => sameAnswer({
  files: {
    ...appWith("import { ui } from '@acme/ui';\nimport type { Ui } from '@acme/ui';\nimport '@acme/ui/theme.css';\n"),
    'packages/ui/package.json': { name: '@acme/ui', exports: { '.': './dist/bundle.js', './theme.css': './dist/theme.css' } }, 'packages/ui/src/one.ts': EMPTY,
  },
  built: ['packages/ui/dist/bundle.js', 'packages/ui/dist/theme.css'],
  edges: [],
  warning: /^1 import\(s\) of packages of this repo lead to no file, so they are not checked: '@acme\/ui' in packages\/app\/src\/main\.ts\. .*"source"/,
}));

// [what it shows, the name in package.json, where it leads, the import, the file it is, others that it could be taken for]
const CHOICES = [
  ['a lib inside the build is a folder of the source', './a', './dist/lib/a.js', 'a', 'src/lib/a.ts', ['src/a.ts']],
  ['the path that most formats agree on', './api', { node: './dist/node.js', import: './dist/client.mjs', default: './dist/client.js' }, 'api', 'src/client.ts', ['src/node.ts']],
  ['the path that is also the name', './types/d', './dist/types/d.js', 'types/d', 'src/types/d.ts', ['src/d.ts']],
  ['the usual conditions before the others', './run', { browser: './dist/web.js', worker: './dist/web.mjs', default: './dist/server.js' }, 'run', 'src/server.ts', ['src/web.ts']],
  ['a folder, as it was written before patterns', './icons/', './dist/svg/', 'icons/x.js', 'src/svg/x.ts', ['src/icons/x.ts']],
  ['the build by its path, which "exports" does not name', '.', './dist/index.js', 'dist/deep', 'src/deep.ts', []],
];
for (const [title, name, target, specifier, source, others] of CHOICES) {
  test(`the source is chosen by: ${title}`, () => sameAnswer({
    files: { ...appWith(`import '@acme/ui/${specifier}';\n`), 'packages/ui/package.json': { name: '@acme/ui', exports: { [name]: target } }, ...Object.fromEntries([source, ...others].map((file) => [`packages/ui/${file}`, EMPTY])) },
    built: [],
    edges: [`static ${APP} -> packages/ui/${source}`],
  }));
}

test('of two patterns, the one with more before its star', () => sameAnswer({
  files: { ...appWith("import '@acme/ui/ab.js';\n"), 'packages/ui/package.json': { name: '@acme/ui', exports: { './*.js': './dist/any/*.js', './a*': './dist/a/*' } }, 'packages/ui/src/a/b.ts': EMPTY, 'packages/ui/src/any/ab.ts': EMPTY },
  built: ['packages/ui/dist/a/b.js'],
  edges: [`static ${APP} -> packages/ui/src/a/b.ts`],
}));

test('a package with only a door and its build: the door is what there is to follow', () => sameAnswer({
  files: { ...appWith("import '@acme/ui';\n"), 'packages/ui/package.json': { name: '@acme/ui', main: 'door.js', module: 'dist/ui.js' }, 'packages/ui/door.js': EMPTY },
  built: ['packages/ui/dist/ui.js'],
  edges: [`static ${APP} -> packages/ui/door.js`],
}));

test('a # name takes its usual condition; one that stands for a package is not a file of the repo', async () => {
  const root = repoWith({ ...appWith("/// <reference types=\"@acme/none/types\" />\nimport '#engine';\nimport '#dep';\n"), 'packages/none/package.json': { name: '@acme/none' },
    'packages/app/package.json': { imports: { '#engine': { workerd: './src/worker.js', default: './src/node.js' }, '#dep': 'some-dep' } }, 'packages/app/src/worker.ts': EMPTY, 'packages/app/src/node.ts': EMPTY });
  const { edges, warnings } = await read(root);
  assert.deepEqual(edges, [`static ${APP} -> packages/app/src/node.ts`]);
  assert.doesNotMatch(warnings.join('\n'), /packages of this repo/);
});

test('two packages with one name: not linked, nothing tells which; linked, it is the one of the link', async () => {
  const files = { ...appWith("import '@acme/ui';\n") };
  for (const folder of ['packages/ui', 'examples/ui']) Object.assign(files, { [`${folder}/package.json`]: { name: '@acme/ui', main: 'dist/index.js' }, [`${folder}/src/index.ts`]: EMPTY, [`${folder}/dist/index.js`]: EMPTY });
  const root = repoWith(files);
  const alone = await read(root);
  assert.deepEqual(alone.edges, []);
  assert.match(alone.warnings.join('\n'), /1 import\(s\) of packages of this repo lead to no file/);
  link(root, '@acme/ui', 'examples/ui');
  assert.deepEqual(await read(root).then(({ edges, warnings }) => ({ edges, warnings })), { edges: [`static ${APP} -> examples/ui/src/index.ts`], warnings: [] });
});

test('a copy from npm with the name of a package of the repo, and an alias to its source, stay as the resolver found them', async () => {
  const ui = { 'packages/ui/package.json': { name: '@acme/ui', main: 'dist/index.js' }, 'packages/ui/src/index.ts': EMPTY, 'packages/ui/src/public.ts': EMPTY };
  const fromNpm = repoWith({ ...appWith("import '@acme/ui';\n"), ...ui, 'packages/app/node_modules/@acme/ui/package.json': { name: '@acme/ui', main: 'index.js' }, 'packages/app/node_modules/@acme/ui/index.js': EMPTY });
  assert.deepEqual((await read(fromNpm)).edges, []);
  const withAlias = repoWith({ ...appWith("import '@acme/ui';\n"), ...ui, 'tsconfig.json': { compilerOptions: { paths: { '@acme/ui': ['./packages/ui/src/public.ts'] } } } });
  assert.deepEqual((await read(withAlias)).edges, [`static ${APP} -> packages/ui/src/public.ts`]);
});

test('a package that the plan leaves out is not followed, and a broken package.json stops nothing', async () => {
  const root = repoWith({ ...appWith("import '@acme/ui';\n"), 'packages/ui/package.json': { name: '@acme/ui', main: 'dist/index.js' }, 'packages/ui/src/index.ts': EMPTY, 'templates/app/package.json': '{ "name": "{{name}}", }' });
  assert.deepEqual((await read(root, { ignore: ['packages/ui/**'] })).edges, []);
  assert.deepEqual((await read(root)).edges, [`static ${APP} -> packages/ui/src/index.ts`]);
});

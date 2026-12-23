import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import adapter, { graph, prepareCheckout } from '../src/index.js';

const mk = (...segments) => mkdirSync(path.join(...segments), { recursive: true });
const tmp = () => realpathSync(mkdtempSync(path.join(tmpdir(), 'reins-checkout-')));

/** A pnpm-like monorepo (main checkout) and a bare checkout of another commit with the same folders. */
function setup() {
  const main = tmp();
  const checkout = tmp();
  const outside = tmp();
  for (const root of [main, checkout]) {
    mk(root, 'packages/a');
    mk(root, 'packages/b');
    writeFileSync(path.join(root, 'packages/b/WHO'), root === main ? 'head' : 'base');
  }
  mk(main, 'packages/c/node_modules/plain'); // npm/hoisted layout: a real folder
  mk(checkout, 'packages/c');
  mk(main, 'packages/d/node_modules'); // package that does not exist at the other commit
  mk(main, 'node_modules/.pnpm/dep@1/node_modules/dep');
  mk(main, 'node_modules/.bin');
  mk(main, 'packages/a/node_modules/@t');
  mk(main, 'packages/a/node_modules/@ext');
  mk(main, 'packages/a/node_modules/.bin');
  mk(outside, 'lib');
  const packageModules = path.join(main, 'packages/a/node_modules');
  symlinkSync('../../../node_modules/.pnpm/dep@1/node_modules/dep', path.join(packageModules, 'dep')); // into the store
  symlinkSync('../../../b', path.join(packageModules, '@t/b')); // pnpm workspace link: relative
  symlinkSync(path.join(main, 'packages/b'), path.join(packageModules, '@t/abs')); // workspace link written as absolute
  symlinkSync(path.join(outside, 'lib'), path.join(packageModules, '@ext/lib')); // outside the repo (npm link)
  symlinkSync(path.join(main, 'packages/b'), path.join(main, 'node_modules/b-root')); // root node_modules
  return { main, checkout, outside };
}

test('prepareCheckout: workspace links resolve to the checkout (base version), everything else to the main install', () => {
  const { main, checkout, outside } = setup();
  const { warnings } = prepareCheckout(checkout, main);
  assert.deepEqual(warnings, []);
  const packageModules = path.join(checkout, 'packages/a/node_modules');

  // pnpm relative workspace link: recreated with the same relative target → the checkout's own package
  assert.equal(readlinkSync(path.join(packageModules, '@t/b')), '../../../b');
  assert.equal(realpathSync(path.join(packageModules, '@t/b')), path.join(checkout, 'packages/b'));
  // absolute workspace link: pointed at the checkout's copy, not at the main checkout
  assert.equal(realpathSync(path.join(packageModules, '@t/abs')), path.join(checkout, 'packages/b'));
  // root node_modules is mirrored too
  assert.equal(realpathSync(path.join(checkout, 'node_modules/b-root')), path.join(checkout, 'packages/b'));
  // a link into the pnpm store (inside the repo but under node_modules) and one outside the repo: absolute, main's install
  assert.equal(realpathSync(path.join(packageModules, 'dep')), path.join(main, 'node_modules/.pnpm/dep@1/node_modules/dep'));
  assert.equal(realpathSync(path.join(packageModules, '@ext/lib')), path.join(outside, 'lib'));
  // a real folder (npm layout) and the pnpm store itself: absolute links to the main checkout
  assert.equal(realpathSync(path.join(checkout, 'packages/c/node_modules/plain')), path.join(main, 'packages/c/node_modules/plain'));
  assert.equal(realpathSync(path.join(checkout, 'node_modules/.pnpm')), path.join(main, 'node_modules/.pnpm'));
});

test('prepareCheckout: @scope folders and node_modules are real directories, whole folders are never linked', () => {
  const { main, checkout } = setup();
  prepareCheckout(checkout, main);
  for (const dir of ['packages/a/node_modules', 'packages/a/node_modules/@t', 'packages/a/node_modules/@ext', 'node_modules']) {
    const stats = lstatSync(path.join(checkout, dir));
    assert.ok(stats.isDirectory() && !stats.isSymbolicLink(), `${dir} is a real directory`);
  }
});

test('prepareCheckout: skips .bin, packages that do not exist at that commit, and never overwrites', () => {
  const { main, checkout } = setup();
  prepareCheckout(checkout, main);
  assert.ok(!existsSync(path.join(checkout, 'packages/a/node_modules/.bin')));
  assert.ok(!existsSync(path.join(checkout, 'node_modules/.bin')));
  assert.ok(!existsSync(path.join(checkout, 'packages/d')), 'no folder is invented for a package the commit does not have');
  assert.doesNotThrow(() => prepareCheckout(checkout, main), 'running it twice is harmless');
});

test('prepareCheckout: Yarn Plug\'n\'Play has no node_modules: it warns that imports between packages are not followed, and links nothing', () => {
  const { main, checkout } = setup();
  writeFileSync(path.join(main, '.pnp.cjs'), '');
  const { warnings } = prepareCheckout(checkout, main);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Plug'n'Play has no node_modules, so in a copy of the repo .* imports between its packages are not followed/);
  assert.ok(!existsSync(path.join(checkout, 'node_modules')));
});

test('prepareCheckout: follows a root node_modules that is a link; skips build and cache folders', () => {
  const { main, checkout } = setup();
  const store = tmp();
  mk(store, 'dep');
  mk(main, 'packages/a/dist/node_modules/junk');
  mk(checkout, 'packages/a/dist');
  mk(main, 'packages/b/node_modules');
  symlinkSync(store, path.join(main, 'packages/b/node_modules/via'));
  // replace the root node_modules by a link to a folder elsewhere
  const linked = tmp();
  mk(linked, '.pnpm');
  symlinkSync(path.join(main, 'packages/b'), path.join(linked, 'ws'));
  rmSync(path.join(main, 'node_modules'), { recursive: true });
  symlinkSync(linked, path.join(main, 'node_modules'));
  const { warnings } = prepareCheckout(checkout, main);
  assert.deepEqual(warnings, []);
  assert.equal(realpathSync(path.join(checkout, 'node_modules/ws')), path.join(checkout, 'packages/b'), 'a workspace link inside a linked node_modules still resolves to the checkout');
  assert.equal(realpathSync(path.join(checkout, 'node_modules/.pnpm')), path.join(linked, '.pnpm'));
  assert.ok(!existsSync(path.join(checkout, 'packages/a/dist/node_modules')), 'build folders are skipped');
});

test('prepareCheckout: a config that a tool generated and git ignores is linked, so its aliases lead to the code of the copy', async () => {
  const main = path.join(tmp(), 'main');
  const write = (root, files) => {
    for (const [file, content] of Object.entries(files)) {
      mk(root, path.dirname(file));
      writeFileSync(path.join(root, file), typeof content === 'string' ? content : JSON.stringify(content));
    }
  };
  const config = (up) => ({ compilerOptions: { paths: { '@ui/*': [`${up}/src/ui/*`], '#made': ['./made.js'] } } });
  write(main, { '../outside.json': {}, '.nuxt/made.js': '', '.nuxt/tsconfig.json': config('..'), '.nuxt/tsconfig.node.json': config('..'), 'config/made/made.js': '', 'config/made/tsconfig.json': config('../..'), 'made.js': '', 'tsconfig.made.json': config('.') });
  const cases = [
    [['.nuxt/tsconfig.json', '.nuxt/tsconfig.node.json'], ['src/ui/Row.js'], []],
    [['config/made/tsconfig.json'], ['config/made/made.js', 'src/ui/Row.js'], []], // its whole folder is there, with the other files it names
    [['tsconfig.made.json'], ['src/ui/Row.js'], ["1 local import(s) could not be resolved, so they are not checked: '#made' in src/main.js."]],
  ];
  for (const [named, imported, said] of cases) {
    const checkout = path.join(tmp(), 'copy');
    const code = {
      'package.json': {}, 'config/app.json': {}, 'src/ui/Row.js': '', 'src/main.js': "import '@ui/Row.js';\nimport '#made';\n",
      'tsconfig.json': { extends: ['../outside.json', './nowhere.json'], files: [], references: named.map((file) => ({ path: `./${file}` })) },
    };
    for (const root of [main, checkout]) write(root, code);
    assert.deepEqual(prepareCheckout(checkout, main).warnings, [], named[0]);
    const { edges, warnings } = await graph(checkout);
    assert.deepEqual(edges.map(({ from, to }) => `${from} -> ${to}`).sort(), imported.map((file) => `src/main.js -> ${file}`), named[0]);
    assert.deepEqual(warnings.map((text) => text.split('main.js.')[0] + 'main.js.'), said, named[0]);
    assert.ok(!existsSync(path.join(checkout, '../outside.json')), 'nothing is written outside the copy');
    assert.ok(!readdirSync(checkout).includes('nowhere.json'), 'nor a link to a file that nobody has');
  }
});

test('the adapter exposes prepareCheckout (optional contract field)', () => {
  assert.equal(adapter.prepareCheckout, prepareCheckout);
});

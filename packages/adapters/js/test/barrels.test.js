import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { graph, exportsCarrying } from '@agentreins/adapter-js';
import { parseBarrel, importedNames, declaredExports, namesUsed } from '../src/barrels.js';

test('parseBarrel: only files that do nothing but re-export', () => {
  assert.deepEqual(parseBarrel("'use client';\n// all of them\nexport * from './Button';\nexport { Modal, Dialog as Popup } from './Modal'\nexport * as icons from './icons';\nexport type { Props } from './types';\n"), [
    { star: true, names: [], spec: './Button' },
    { star: false, names: [['Modal', 'Modal'], ['Popup', 'Dialog']], spec: './Modal' },
    { star: false, names: [['icons', '*']], spec: './icons' },
    { star: false, names: [['Props', 'Props']], spec: './types' },
  ]);
  assert.equal(parseBarrel("export * from './a';\nexport const b = 1;\n"), null, 'declares something of its own');
  assert.equal(parseBarrel("import x from './a';\nexport { x };\n"), null);
  assert.equal(parseBarrel('export const a = 1;\n'), null);
});

test('importedNames: named imports only; anything else means "uses everything"', () => {
  const src = "import { A, B as Bee } from '@/components'\nimport x from './x'\nimport type { T } from '@/components';\n";
  assert.deepEqual(importedNames(src, '@/components'), ['A', 'B', 'T'], 'no semicolons: one import never swallows the next');
  assert.equal(importedNames("import UI from '@/components';", '@/components'), null);
  assert.equal(importedNames("import * as UI from '@/components';", '@/components'), null);
  assert.equal(importedNames("import { A } from '@/components';\nconst lazy = () => import(`@/components`);", '@/components'), null, 'template import() loads it all');
  assert.equal(importedNames("import X, { A } from '@/components';", '@/components'), null);
  assert.equal(importedNames("import { A } from '@/components';\nconst B = await import('@/components');", '@/components'), null);
  assert.equal(importedNames("// import { A } from '@/components'\n", '@/components'), null, 'commented out');
});

test('namesUsed: import and re-export clauses, default as `default`; null when it cannot tell', () => {
  const src = "import { A, B as Bee } from '@/lib'\nimport type { T } from '@/lib'\nimport Chart, { type P } from './Chart';\n";
  assert.deepEqual(namesUsed(src, '@/lib'), ['A', 'B', 'T'], 'original names, type-only included, no semicolons needed');
  assert.deepEqual(namesUsed(src, './Chart'), ['P', 'default']);
  assert.deepEqual(namesUsed("export { computeTax as tax } from './tax';", './tax'), ['computeTax']);
  assert.deepEqual(namesUsed("import * as ui from '@/ui';\nexport const A = () => <ui.Card />;\nconst b = ui?.Badge;", '@/ui'), ['Badge', 'Card'], 'namespace members');
  assert.equal(namesUsed("import * as ui from '@/ui';\nconsole.log(ui);", '@/ui'), null, 'namespace used whole');
  assert.equal(namesUsed("import * as ui from '@/ui';\nconst c = ui[name];", '@/ui'), null);
  assert.deepEqual(namesUsed("export const x = 1\nimport { formatDate } from './dates'\n", './dates'), ['formatDate'], 'no semicolons: an export never swallows the next import');
  assert.equal(namesUsed("import './dates';\nconst code = \"import { a } from './dates'\";", './dates'), null, 'side-effect import: unknown, whatever a string says');
  assert.equal(namesUsed("export * from './Badge';", './Badge'), null);
  assert.equal(namesUsed("import './styles';", './styles'), null, 'side effect');
  assert.equal(namesUsed("const Chart = dynamic(() => import('./Chart'));", './Chart'), null);
  assert.equal(namesUsed("import { A } from './a';\nconst lazy = () => import('./a');", './a'), null);
  assert.equal(namesUsed("import { A } from './a';\nconst lazy = () => import(`./a`);", './a'), null, 'template without substitutions');
  assert.equal(namesUsed("import * as ui from '@/ui';\nconst a = ui.Card;\nexport const all = { ...ui };", '@/ui'), null, 'namespace spread: every member');
  assert.deepEqual(namesUsed("import * as ui from '@/ui';\nconst a = ui.Card;\nconst b = theme.ui;", '@/ui'), ['Card'], 'a property named like the binding is not the binding');
});

test('declaredExports: declarations, export lists and default', () => {
  const names = declaredExports('export const A = 1;\nexport function B() {}\nexport default class C {}\nconst d = 1;\nexport { d as D };\nexport type E = 1;\n');
  assert.deepEqual([...names].sort(), ['A', 'B', 'C', 'D', 'E', 'default']);
});

function repo(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'reins-barrels-'));
  for (const [relativePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, relativePath)), { recursive: true });
    writeFileSync(path.join(dir, relativePath), content);
  }
  return dir;
}

test('graph: what each importer really uses through barrels, nested and with export *', async () => {
  const dir = repo({
    'package.json': '{"name":"t","type":"module"}',
    'vite.config.js': 'export default {}\n',
    'jsconfig.json': '{"compilerOptions":{"baseUrl":".","paths":{"@/*":["src/*"]}}}',
    'src/components/index.js': "export * from './JobBoard';\nexport { Button } from './Button';\nexport * from './widgets';\n",
    'src/components/JobBoard/index.js': "export { JobBoard } from './JobBoard';\n",
    'src/components/JobBoard/JobBoard.jsx': 'export const JobBoard = 1;\n',
    'src/components/Button.jsx': 'export const Button = 1;\n',
    'src/components/widgets/index.js': "export * from './Rating';\n",
    'src/components/widgets/Rating.jsx': 'export function Rating() {}\n',
    'src/routes/jobs/Jobs.jsx': "import { JobBoard, Button } from '@/components'\nexport const Jobs = [JobBoard, Button];\n",
    'src/routes/profile/Profile.jsx': "import { Rating } from '@/components';\nexport const Profile = Rating;\n",
    'src/routes/admin/Admin.jsx': "import * as UI from '@/components';\nexport const Admin = UI;\n",
  });
  const result = await graph(dir, { preset: 'vite-react' });
  assert.deepEqual(result.barrels, ['src/components/JobBoard/index.js', 'src/components/index.js', 'src/components/widgets/index.js']);
  const uses = result.uses.map((use) => `${use.from} -> ${use.to}`);
  assert.deepEqual(uses, [
    'src/routes/admin/Admin.jsx -> src/components/Button.jsx',
    'src/routes/admin/Admin.jsx -> src/components/JobBoard/JobBoard.jsx',
    'src/routes/admin/Admin.jsx -> src/components/widgets/Rating.jsx',
    'src/routes/jobs/Jobs.jsx -> src/components/Button.jsx',
    'src/routes/jobs/Jobs.jsx -> src/components/JobBoard/JobBoard.jsx',
    'src/routes/profile/Profile.jsx -> src/components/widgets/Rating.jsx',
  ]);
  assert.ok(result.edges.some((edge) => edge.from === 'src/routes/jobs/Jobs.jsx' && edge.to === 'src/components/index.js'), 'the real edges are untouched');
});

test('graph: names, the exports each importer uses of each file, through barrels and renames', async () => {
  const dir = repo({
    'package.json': '{"name":"t","type":"module"}',
    'vite.config.js': 'export default {}\n',
    'jsconfig.json': '{"compilerOptions":{"baseUrl":".","paths":{"@/*":["src/*"]}}}',
    'src/lib/dates.js': 'export function formatDate() {}\nexport function parseDate() {}\n',
    'src/lib/tax.js': 'export function computeTax() {}\n',
    'src/lib/index.js': "export { computeTax as tax } from './tax';\n",
    'src/pages/Post.jsx': "import { formatDate } from '@/lib/dates';\nexport const Post = formatDate;\n",
    'src/pages/Events.jsx': "import { parseDate } from '../lib/dates';\nexport const Events = parseDate;\n",
    'src/pages/Checkout.jsx': "import { tax } from '@/lib';\nexport const Checkout = tax;\n",
    'src/pages/All.jsx': "import * as lib from '@/lib';\nexport const All = lib;\n",
    'src/pages/Members.jsx': "import * as lib from '@/lib';\nexport const Members = lib.tax;\n",
  });
  const result = await graph(dir, { preset: 'vite-react' });
  const names = Object.fromEntries(result.names.map((pair) => [`${pair.from} -> ${pair.to}`, pair.names]));
  assert.deepEqual(names['src/pages/Post.jsx -> src/lib/dates.js'], ['formatDate']);
  assert.deepEqual(names['src/pages/Events.jsx -> src/lib/dates.js'], ['parseDate']);
  assert.deepEqual(names['src/pages/Checkout.jsx -> src/lib/tax.js'], ['computeTax'], 'behind the barrel, by its own name');
  assert.deepEqual(names['src/lib/index.js -> src/lib/tax.js'], ['computeTax']);
  assert.equal(names['src/pages/All.jsx -> src/lib/tax.js'], null, 'namespace of the barrel used whole: unknown');
  assert.deepEqual(names['src/pages/Members.jsx -> src/lib/tax.js'], ['computeTax'], 'namespace members, through the barrel');
});

test('exportsCarrying: which exports of a consumer depend on the changed export, through barrels and helpers', async () => {
  const dir = repo({
    'package.json': '{"name":"t","type":"module"}',
    'vite.config.js': 'export default {}\n',
    'jsconfig.json': '{"compilerOptions":{"baseUrl":".","paths":{"@/*":["src/*"]}}}',
    'src/lib/currency.js': 'export const toCents = (n) => n * 100;\nexport const rate = 1;\n',
    'src/lib/index.js': "export { toCents as cents } from './currency';\n",
    'src/lib/price.js': "import { toCents } from './currency';\nconst helper = (n) => toCents(n);\nexport const formatPrice = (n) => helper(n);\nexport const label = 'USD';\n",
    'src/lib/viaBarrel.jsx': "import * as lib from '@/lib';\nexport default function () { return lib.cents(1); }\nexport const other = 1;\n",
    'src/lib/effect.js': "import { toCents } from './currency';\nconsole.log(toCents(1));\nexport const x = 1;\n",
    'src/lib/again.js': "export * from './currency';\n",
    'src/lib/other.js': 'export const other = 1;\n',
    'src/lib/more/index.js': "export * from '../other';\n",
    'src/lib/mixed.js': "export * from './more';\nexport { toCents } from './currency';\n",
    'src/main.js': "import { formatPrice } from './lib/price';\nimport run from './lib/viaBarrel';\nimport { x } from './lib/effect';\nimport { toCents } from './lib/again';\nimport { other } from './lib/mixed';\nexport default [formatPrice, run, x, toCents, other];\n",
  });
  await graph(dir, { preset: 'vite-react' });
  const files = ['src/lib/price.js', 'src/lib/viaBarrel.jsx', 'src/lib/effect.js', 'src/lib/again.js', 'src/lib/mixed.js'];
  const answers = await exportsCarrying(dir, files.map((file) => ({ file, target: 'src/lib/currency.js', names: ['toCents'] })));
  assert.deepEqual(Object.fromEntries(answers.map((answer) => [answer.file, answer.exports])), {
    'src/lib/price.js': ['formatPrice'],
    'src/lib/viaBarrel.jsx': ['default'],
    'src/lib/effect.js': null,
    'src/lib/again.js': ['toCents'],
    'src/lib/mixed.js': ['toCents'], // `export *` of a barrel that doesn't reach the name: no crash, not carried
  });
});

test('exportsCarrying: unknown or carried when a consumer passes the change on in ways it cannot list', async () => {
  const dir = repo({
    'package.json': '{"name":"t","type":"module"}',
    'vite.config.js': 'export default {}\n',
    'src/lib/currency.js': 'export const toCents = (n) => n * 100;\nexport const rate = 1;\n',
    'src/lib/index.js': "export { toCents as cents } from './currency';\nexport * as currency from './currency';\n",
    'src/lib/star.js': "export * from './index';\n",
    'src/lib/required.cjs': "const { toCents } = require('./currency.js');\nexports.f = () => toCents(1);\n",
    'src/lib/namespace.js': "import * as api from './currency';\nexport { api };\nexport const unrelated = 1;\n",
    'src/lib/throughNs.js': "import { currency } from './index';\nexport const f = () => currency.toCents(1);\nexport const g = 1;\n",
    'src/lib/outer/index.js': "export { currency as money } from '../index';\n",
    'src/lib/twoLevels.js': "import { money } from './outer';\nexport const h = () => money.toCents(1);\n",
    'src/main.js': "import { cents } from './lib/star';\nimport r from './lib/required.cjs';\nimport { api } from './lib/namespace';\nimport { f } from './lib/throughNs';\nimport { h } from './lib/twoLevels';\nexport default [cents, r, api, f, h];\n",
  });
  await graph(dir, { preset: 'vite-react' });
  const files = ['src/lib/star.js', 'src/lib/required.cjs', 'src/lib/namespace.js', 'src/lib/throughNs.js', 'src/lib/twoLevels.js'];
  const answers = await exportsCarrying(dir, files.map((file) => ({ file, target: 'src/lib/currency.js', names: ['toCents'] })));
  assert.deepEqual(Object.fromEntries(answers.map((answer) => [answer.file, answer.exports])), {
    'src/lib/star.js': null, // `export *` of a barrel that renames the change: the names aren't listed here
    'src/lib/required.cjs': null, // require() then module-level `exports.f =`: every export
    'src/lib/namespace.js': ['api'], // a re-exported namespace carries its changed members
    'src/lib/throughNs.js': ['f'], // `export * as currency` in the barrel holds the change
    'src/lib/twoLevels.js': ['h'], // the same namespace, renamed by a second barrel
  });
});

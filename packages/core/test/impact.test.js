import { test } from 'node:test';
import assert from 'node:assert/strict';
import { impactOf, indirectConsumers } from '@agentreins/core';

// A small but representative graph: two domains (orders, billing), a shared folder, app pages.
const e = (from, to, kind = 'static') => ({ from, to, kind });
const domains = [
  { name: 'orders', paths: ['src/features/orders/**'], publicApi: ['src/features/orders/index.ts'] },
  { name: 'billing', paths: ['src/features/billing/**'], publicApi: ['src/features/billing/index.ts'] },
];
const edges = [
  e('src/app/page.tsx', 'src/features/orders/index.ts'),      // outside the domain, through the public API
  e('src/features/billing/Invoice.tsx', 'src/lib/date.ts'),   // shared code: no domain, no crossing
  e('src/features/orders/queries.ts', 'src/lib/date.ts'),
  e('src/lib/time.ts', 'src/lib/date.ts'),                    // shared code importing shared code
  e('src/app/orders/page.tsx', 'src/features/billing/tax.ts'),// bypasses billing's public API
  e('src/app/orders/page.tsx', 'src/features/billing/tax.ts', 'type'), // same pair, second kind
  e('src/features/orders/index.ts', 'src/features/orders/queries.ts'), // internal import of the domain
];

test('consumers: outside files that import the target, with their domain and deduped kinds', () => {
  const r = impactOf('src/lib/date.ts', edges, domains);
  assert.deepEqual(r.consumers, [
    { file: 'src/features/billing/Invoice.tsx', domain: 'billing', kinds: ['static'] },
    { file: 'src/features/orders/queries.ts', domain: 'orders', kinds: ['static'] },
    { file: 'src/lib/time.ts', domain: null, kinds: ['static'] },
  ]);
  assert.deepEqual(r.domains, [
    { domain: 'billing', files: ['src/features/billing/Invoice.tsx'] },
    { domain: 'orders', files: ['src/features/orders/queries.ts'] },
    { domain: null, files: ['src/lib/time.ts'] },
  ]);
  assert.equal(r.owner, null);
  assert.deepEqual(r.targets, ['src/lib/date.ts']);
  assert.deepEqual(r.publicApi, []);
  assert.deepEqual(r.crossings, []);
});

test('crossings: an import that bypasses a domain public API, one entry per importer and file', () => {
  const r = impactOf('src/features/billing/tax.ts', edges, domains);
  assert.deepEqual(r.crossings, [{ from: 'src/app/orders/page.tsx', to: 'src/features/billing/tax.ts', domain: 'billing', kinds: ['static', 'type'] }]);
  assert.deepEqual(r.consumers, [{ file: 'src/app/orders/page.tsx', domain: null, kinds: ['static', 'type'] }]);
  assert.equal(r.owner, 'billing');
  assert.deepEqual(r.publicApi, []);
});

test('public API file: named as such even when nobody imports it; no crossing through it', () => {
  const r = impactOf('src/features/orders/index.ts', edges, domains);
  assert.equal(r.owner, 'orders');
  assert.deepEqual(r.publicApi, ['src/features/orders/index.ts']);
  assert.deepEqual(r.crossings, []); // the importer goes through the public API
  assert.deepEqual(r.consumers.map((c) => c.file), ['src/app/page.tsx']);
});

test('internal imports of a domain are not consumers', () => {
  const r = impactOf('src/features/orders/queries.ts', edges, domains);
  assert.deepEqual(r.consumers, [{ file: 'src/features/orders/index.ts', domain: 'orders', kinds: ['static'] }]);
});

test('folder target: everything inside is the target, only outside importers are consumers', () => {
  const r = impactOf('src/lib', edges, domains);
  assert.deepEqual(r.targets, ['src/lib/date.ts', 'src/lib/time.ts']);
  assert.deepEqual(r.consumers.map((c) => c.file), ['src/features/billing/Invoice.tsx', 'src/features/orders/queries.ts']);
  // the trailing "/" of a folder target is ignored
  assert.deepEqual(impactOf('src/lib/', edges, domains).targets, r.targets);
});

test('barrels: importers behind a barrel are consumers of the file it re-exports, never crossings', () => {
  const g = [
    e('src/lib/index.ts', 'src/lib/date.ts'),
    e('src/features/orders/queries.ts', 'src/lib/index.ts'),
    e('src/app/page.tsx', 'src/features/billing/index.ts'), // billing's public API barrel
    e('src/features/billing/index.ts', 'src/features/billing/tax.ts'),
  ];
  const uses = [
    { from: 'src/features/orders/queries.ts', to: 'src/lib/date.ts' },
    { from: 'src/app/page.tsx', to: 'src/features/billing/tax.ts' },
  ];
  // without `uses` the barrel hides the real importer
  assert.deepEqual(impactOf('src/lib/date.ts', g, domains).consumers.map((c) => c.file), ['src/lib/index.ts']);
  assert.deepEqual(impactOf('src/lib/date.ts', g, domains, uses).consumers, [
    { file: 'src/features/orders/queries.ts', domain: 'orders', kinds: ['barrel'] },
    { file: 'src/lib/index.ts', domain: null, kinds: ['static'] },
  ]);
  const tax = impactOf('src/features/billing/tax.ts', g, domains, uses);
  assert.deepEqual(tax.consumers.map((c) => c.file), ['src/app/page.tsx', 'src/features/billing/index.ts']);
  assert.deepEqual(tax.crossings, []); // through the public API barrel: legal
  // a use from inside a folder target is internal
  assert.deepEqual(impactOf('src', g, domains, uses).consumers, []);
});

test('folder target: owned by a domain when all its files are, even though the folder never matches `dir/**`', () => {
  assert.equal(impactOf('src/features/billing', edges, domains).owner, 'billing');
  assert.equal(impactOf('src/features/orders/', edges, domains).owner, 'orders');
  assert.equal(impactOf('src/features', edges, domains).owner, null); // spans two domains
  assert.equal(impactOf('src/lib', edges, domains).owner, null);
});

test('a target with no importers at all still reports its owner and public API', () => {
  const r = impactOf('src/features/billing/tax.ts', [e('src/app/page.tsx', 'src/features/orders/index.ts')], domains);
  assert.deepEqual(r.consumers, []);
  assert.deepEqual(r.domains, []);
  assert.equal(r.owner, 'billing');
  assert.deepEqual(r.targets, []);
});

test('no domains configured: consumers still work, nothing is a crossing', () => {
  const r = impactOf('src/lib/date.ts', edges, []);
  assert.deepEqual(r.consumers.map((c) => c.file), ['src/features/billing/Invoice.tsx', 'src/features/orders/queries.ts', 'src/lib/time.ts']);
  assert.deepEqual(r.crossings, []);
  assert.equal(r.owner, null);
});

test('exportName: keeps the importers that use the export, drops the others, keeps unknown ones marked', () => {
  const graphEdges = [
    e('src/app/post/page.tsx', 'src/lib/dates.ts'),
    e('src/app/api/events/route.ts', 'src/lib/dates.ts'),
    e('src/app/all/page.tsx', 'src/lib/dates.ts'),
    e('src/app/other/page.tsx', 'src/lib/dates.ts'),
  ];
  const names = [
    { from: 'src/app/post/page.tsx', to: 'src/lib/dates.ts', names: ['formatDate'] },
    { from: 'src/app/api/events/route.ts', to: 'src/lib/dates.ts', names: ['parseDate'] },
    { from: 'src/app/all/page.tsx', to: 'src/lib/dates.ts', names: null },
    // src/app/other/page.tsx not listed: unknown too
  ];
  const r = impactOf('src/lib/dates.ts', graphEdges, domains, [], { names, exportName: 'formatDate' });
  assert.deepEqual(r.consumers.map((c) => [c.file, c.export]), [
    ['src/app/all/page.tsx', 'unknown'],
    ['src/app/other/page.tsx', 'unknown'],
    ['src/app/post/page.tsx', 'uses'],
  ]);
  assert.deepEqual(r.dropped, ['src/app/api/events/route.ts']);
  assert.equal(impactOf('src/lib/dates.ts', graphEdges, domains, [], { names }).dropped, undefined, 'no export, no filter');
  assert.equal(impactOf('src/lib/dates.ts', graphEdges, domains, [], { names }).consumers[0].export, undefined);
});

test('possible: files that build a path at run time under the target count as maybe, never as consumers', () => {
  const loads = [{ from: 'src/lib/i18n.ts', prefix: 'src/locales/' }, { from: 'src/lib/other.ts', prefix: 'src/plugins/' }];
  const r = impactOf('src/locales/es.ts', [], domains, [], { dynamicLoads: loads });
  assert.deepEqual(r.possible, [{ file: 'src/lib/i18n.ts', domain: null, prefix: 'src/locales/' }]);
  assert.deepEqual(r.consumers, []);
  assert.deepEqual(impactOf('src/locales', [], domains, [], { dynamicLoads: loads }).possible.map((p) => p.file), ['src/lib/i18n.ts'], 'folder target');
});

test('indirectConsumers: the second hop follows only the exports that carry the change', () => {
  const graph = {
    edges: [
      e('src/lib/price.ts', 'src/lib/currency.ts'),
      e('src/app/pricing/page.tsx', 'src/lib/price.ts'),
      e('src/app/about/page.tsx', 'src/lib/price.ts'),
      e('src/app/all/page.tsx', 'src/lib/price.ts'),
      e('src/lib/index.ts', 'src/lib/price.ts'),
      e('src/x.ts', 'src/lib/legacy.ts'),
    ],
    uses: [{ from: 'src/app/shop/page.tsx', to: 'src/lib/price.ts' }],
    names: [
      { from: 'src/app/pricing/page.tsx', to: 'src/lib/price.ts', names: ['formatPrice'] },
      { from: 'src/app/about/page.tsx', to: 'src/lib/price.ts', names: ['label'] },
      { from: 'src/app/all/page.tsx', to: 'src/lib/price.ts', names: null },
      { from: 'src/app/shop/page.tsx', to: 'src/lib/price.ts', names: ['formatPrice'] },
    ],
    barrels: ['src/lib/index.ts'],
  };
  const carried = new Map([['src/lib/price.ts', ['formatPrice']]]);
  const r = indirectConsumers('src/lib/currency.ts', ['src/lib/price.ts', 'src/lib/legacy.ts'], carried, graph, domains);
  assert.deepEqual(r.indirect.map((x) => [x.file, x.exports, x.export]), [
    ['src/app/all/page.tsx', [], 'unknown'],
    ['src/app/pricing/page.tsx', ['formatPrice'], 'uses'],
    ['src/app/shop/page.tsx', ['formatPrice'], 'uses'],
  ]);
  assert.deepEqual(r.notFollowed, ['src/lib/legacy.ts'], 'no answer from the adapter: not followed, not guessed');
  const unknown = indirectConsumers('src/lib/currency.ts', ['src/lib/price.ts'], new Map([['src/lib/price.ts', null]]), graph, domains);
  assert.equal(unknown.indirect.length, 4, 'null: every importer but the barrel, marked unknown');
  assert.ok(unknown.indirect.every((x) => x.export === 'unknown'));
});

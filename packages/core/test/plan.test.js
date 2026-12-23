import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseConfig, planFit } from '../src/index.js';

const plan = (text) => parseConfig(`version: 1\nadapters: [js]\n${text}`, { file: 'architecture.yml' });
const PLAN = `layers:
  - { name: ui, paths: ["src/ui/**"] }
  - { name: old, paths: ["src/ui/legacy/**"] }
  - { name: data, paths: ["src/data/**"] }
domains:
  cart: { paths: ["src/ui/cart/**"], public_api: ["src/ui/cart/index.js"] }
  user: { paths: ["src/ui/user/**"], public_api: ["src/ui/user/index.js"] }
`;
const names = (parts) => parts.map(({ kind, name }) => `${kind} ${name}`);

test('planFit: the layers and domains without a file; a file belongs to the first one that matches it', () => {
  const fit = planFit(plan(PLAN), ['src/ui/legacy/Page.js', 'src/ui/cart/Cart.js', 'src/other.js']);
  assert.deepEqual(names(fit.empty), ['layer old', 'layer data', 'domain user'], 'every file of "old" is already in "ui"');
  assert.deepEqual(fit.empty[1], { kind: 'layer', name: 'data', paths: ['src/data/**'] });
  assert.deepEqual([fit.active, fit.covered], [true, 2]);
});

test('planFit: only what a rule that is on uses counts', () => {
  const onlyLayers = planFit(plan(`${PLAN}rules:\n  - { id: layer-direction, severity: warn }\n`), []);
  assert.deepEqual(names(onlyLayers.empty), ['layer ui', 'layer old', 'layer data']);
  const onlyDomains = planFit(plan(`${PLAN}rules:\n  - { id: layer-direction, severity: "off" }\n  - { id: domain-boundary, severity: error }\n`), []);
  assert.deepEqual(names(onlyDomains.empty), ['domain cart', 'domain user']);
  assert.deepEqual(planFit(plan(`${PLAN}rules:\n  - { id: no-cycles, severity: error }\n`), []), { active: false, covered: 0, empty: [] });
});

test('planFit: a plan without layers or domains is active and covers nothing', () => {
  assert.deepEqual(planFit(plan(''), ['src/a.js']), { active: true, covered: 0, empty: [] });
});

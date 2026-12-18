import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAliases, parseJsonc, detectFramework, loadPreset, PRESETS } from '@agentreins/adapter-js';

const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));
const examples = fileURLToPath(new URL('../../../../examples/', import.meta.url));

/** Aliases with absolute paths turned into repo-relative ones. */
function relAliases(repo) {
  const info = readAliases(repo);
  const toRepoRelative = (absolutePath) => path.relative(repo, absolutePath).split(path.sep).join('/');
  return {
    alias: Object.fromEntries(Object.entries(info.alias).map(([name, targets]) => [name, targets.map(toRepoRelative)])),
    modules: info.modules.map(toRepoRelative),
    sources: info.sources,
    warnings: info.warnings,
  };
}

function tempRepo(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'reins-adapter-'));
  for (const [relativePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, relativePath)), { recursive: true });
    writeFileSync(path.join(dir, relativePath), content);
  }
  return dir;
}

test('parseJsonc: comments, trailing commas, and "/*" inside strings', () => {
  const text = '{\n  // c\n  "paths": { "@/*": ["src/*"], /* block */ },\n  "url": "http://x//y",\n}';
  assert.deepEqual(parseJsonc(text), { paths: { '@/*': ['src/*'] }, url: 'http://x//y' });
});

test('aliases: Vite JS example reads jsconfig.json and vite.config.js', () => {
  assert.deepEqual(relAliases(path.join(examples, 'vite-react')), {
    alias: { '@': ['src'] }, modules: [''], sources: ['jsconfig.json', 'vite.config.js'], warnings: [],
  });
});

test('aliases: Next TS example reads tsconfig.json paths without baseUrl', () => {
  assert.deepEqual(relAliases(path.join(examples, 'next-app')), { alias: { '@': ['src'] }, modules: [], sources: ['tsconfig.json'], warnings: [] });
});

test('aliases: Vite TS template follows references and extends, exact keys, and vite.config.ts with fileURLToPath', () => {
  assert.deepEqual(relAliases(path.join(fixtures, 'vite-ts-refs')), {
    alias: { '@': ['src'], '@config$': ['src/config.ts'], '~': ['src/shared'] },
    modules: [''],
    sources: ['tsconfig.app.json', 'vite.config.ts'],
    warnings: [],
  });
});

test('aliases: vite.config array form, "/src" means the project root, regex finds are reported', () => {
  const result = relAliases(path.join(fixtures, 'vite-alias-array'));
  assert.deepEqual(result.alias, { '@': ['src'], '#root': ['src'] });
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /regular expression in "find"/);
});

test('aliases: baseUrl alone becomes a module folder (pages router fixture)', () => {
  assert.deepEqual(relAliases(path.join(fixtures, 'next-pages')), { alias: {}, modules: [''], sources: ['jsconfig.json'], warnings: [] });
});

test('aliases: unsupported patterns and non-literal vite aliases are reported, broken JSON too', () => {
  const repo = tempRepo({
    'tsconfig.json': '{ "compilerOptions": { "paths": { "*": ["src/*"], "@x/*": ["src/x"] } } }',
    'jsconfig.json': '{ broken',
    'vite.config.js': "const aliases = {}; export default { resolve: { alias: aliases } };",
  });
  const { warnings } = readAliases(repo);
  assert.equal(warnings.length, 4);
  assert.match(warnings.join('\n'), /paths pattern "\*" is not supported/);
  assert.match(warnings.join('\n'), /"@x\/\*" maps to targets without "\/\*"/);
  assert.match(warnings.join('\n'), /jsconfig\.json: could not be parsed/);
  assert.match(warnings.join('\n'), /resolve\.alias is not a literal object or array/);
});

test('detectFramework: vite, next app, next pages, both routers, nothing', () => {
  assert.deepEqual(detectFramework(path.join(examples, 'vite-react')), { framework: 'vite', configFile: 'vite.config.js', suggestedPreset: 'vite-react' });
  assert.deepEqual(detectFramework(path.join(examples, 'next-app')), { framework: 'next', configFile: 'next.config.ts', router: 'app', suggestedPreset: 'next-app' });
  assert.equal(detectFramework(path.join(fixtures, 'next-pages')).suggestedPreset, 'next-pages');
  const both = tempRepo({ 'next.config.js': '', 'app/page.js': '', 'pages/old.js': '' });
  assert.deepEqual(detectFramework(both), { framework: 'next', configFile: 'next.config.js', router: 'both', suggestedPreset: 'next-app' });
  assert.equal(detectFramework(tempRepo({ 'package.json': '{}' })), null);
});

test('detect: React Native and Expo apps from package.json; expo-router suggests its preset', () => {
  const bare = tempRepo({ 'package.json': JSON.stringify({ dependencies: { react: '19', 'react-native': '0.80' } }) });
  assert.deepEqual(detectFramework(bare), { framework: 'react-native', configFile: 'package.json', suggestedPreset: 'react-native' });
  const expo = tempRepo({ 'package.json': JSON.stringify({ dependencies: { expo: '54', 'expo-router': '6' } }) });
  assert.deepEqual(detectFramework(expo), { framework: 'react-native', configFile: 'package.json', router: 'expo-router', suggestedPreset: 'expo-router' });
  assert.equal(detectFramework(tempRepo({ 'package.json': '{ not json' })), null);
});

test('detect: Node servers from package.json; Nest gets its own preset; a Next or Vite config wins', () => {
  const express = tempRepo({ 'package.json': JSON.stringify({ dependencies: { express: '5' } }) });
  assert.deepEqual(detectFramework(express), { framework: 'node', configFile: 'package.json', suggestedPreset: 'node-api' });
  const nest = tempRepo({ 'package.json': JSON.stringify({ dependencies: { '@nestjs/core': '11', express: '5' } }) });
  assert.equal(detectFramework(nest).suggestedPreset, 'nest');
  const customServer = tempRepo({ 'next.config.js': '', 'app/page.js': '', 'package.json': JSON.stringify({ dependencies: { next: '16', express: '5' } }) });
  assert.equal(detectFramework(customServer).suggestedPreset, 'next-app');
});

test('presets: every preset loads with layers and entries', () => {
  for (const name of PRESETS) {
    const preset = loadPreset(name);
    assert.ok(preset.description && preset.layers.length >= 3 && preset.entries.length >= 3, name);
  }
  assert.throws(() => loadPreset('remix'), /unknown preset "remix"/);
});

test('detect: Vite inside a Rails app suggests the inertia-react preset', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'reins-inertia-'));
  writeFileSync(path.join(dir, 'vite.config.ts'), 'export default {};\n');
  assert.equal(detectFramework(dir).suggestedPreset, 'vite-react');
  mkdirSync(path.join(dir, 'config'));
  writeFileSync(path.join(dir, 'Gemfile'), "gem 'rails'\n");
  writeFileSync(path.join(dir, 'config/application.rb'), '');
  assert.deepEqual(detectFramework(dir), { framework: 'vite', configFile: 'vite.config.ts', rails: true, suggestedPreset: 'inertia-react' });
});

test('presets: every preset declares what init needs to know about JS; inertia-react has no index files', () => {
  for (const name of PRESETS) {
    const preset = loadPreset(name);
    assert.ok(preset.sources.length && preset.tests.length && preset.orphans_ignore.length && preset.layers.length && preset.entries.length, name);
    assert.equal(preset.ignore_kinds[0].kind, 'type', name);
  }
  assert.ok(loadPreset('vite-react').index_files.includes('index.ts'));
  assert.deepEqual(loadPreset('inertia-react').index_files, []);
});

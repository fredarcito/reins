import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const VITE_CONFIGS = ['vite.config.js', 'vite.config.mjs', 'vite.config.cjs', 'vite.config.ts', 'vite.config.mts', 'vite.config.cts'];
const NEXT_CONFIGS = ['next.config.js', 'next.config.mjs', 'next.config.cjs', 'next.config.ts', 'next.config.mts'];
/**
 * Projects without a config file of their own, recognized by a dependency in package.json, first row first: Metro and
 * app.json are optional in React Native, and a Node server has no config at all. A Next or Vite config wins over
 * these (a Next app with a custom Express server is a Next app).
 */
const BY_DEPENDENCY = [
  { packages: ['expo-router'], detection: { framework: 'react-native', router: 'expo-router', suggestedPreset: 'expo-router' } },
  { packages: ['react-native', 'expo'], detection: { framework: 'react-native', suggestedPreset: 'react-native' } },
  { packages: ['@nestjs/core'], detection: { framework: 'node', suggestedPreset: 'nest' } },
  { packages: ['express', 'fastify', 'koa', 'hono', '@hapi/hapi', 'restify'], detection: { framework: 'node', suggestedPreset: 'node-api' } },
];

/**
 * @typedef {{ framework: 'vite' | 'next' | 'react-native' | 'node', configFile: string, router?: 'app' | 'pages' | 'both' | 'expo-router', rails?: boolean, suggestedPreset: string }} Detection
 */

/**
 * The names of the root package.json's dependencies and devDependencies (empty when there is none or it is not JSON).
 * @param {string} repoPath
 * @returns {Set<string>}
 */
function packageDependencies(repoPath) {
  try {
    const manifest = JSON.parse(readFileSync(path.join(repoPath, 'package.json'), 'utf8'));
    return new Set([...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.devDependencies ?? {})]);
  } catch {
    return new Set();
  }
}

/**
 * Finds out whether the repo is a Vite, Next, React Native or Node server project. Vite inside a Rails app
 * (vite_rails, usually with Inertia) keeps its frontend in app/frontend or app/javascript instead of src/. An Expo app
 * with the `expo-router` package keeps its screens as routes in app/.
 * @param {string} repoPath
 * @returns {Detection | null}
 */
export function detectFramework(repoPath) {
  const has = (name) => existsSync(path.join(repoPath, name));
  const next = NEXT_CONFIGS.find(has);
  if (next) {
    const app = has('app') || has('src/app');
    const pages = has('pages') || has('src/pages');
    const router = app && pages ? 'both' : pages ? 'pages' : 'app';
    return { framework: 'next', configFile: next, router, suggestedPreset: router === 'pages' ? 'next-pages' : 'next-app' };
  }
  const vite = VITE_CONFIGS.find(has);
  if (vite) {
    const rails = has('Gemfile') && has('config/application.rb');
    return { framework: 'vite', configFile: vite, ...(rails ? { rails } : {}), suggestedPreset: rails ? 'inertia-react' : 'vite-react' };
  }
  const dependencies = packageDependencies(repoPath);
  const match = BY_DEPENDENCY.find((row) => row.packages.some((name) => dependencies.has(name)));
  return match ? /** @type {Detection} */ ({ configFile: 'package.json', ...match.detection }) : null;
}

/** @param {string} repoPath */
export function detect(repoPath) {
  return detectFramework(repoPath) !== null;
}

export { VITE_CONFIGS, NEXT_CONFIGS };

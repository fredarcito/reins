import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const VITE_CONFIGS = ['vite.config.js', 'vite.config.mjs', 'vite.config.cjs', 'vite.config.ts', 'vite.config.mts', 'vite.config.cts'];
const NEXT_CONFIGS = ['next.config.js', 'next.config.mjs', 'next.config.cjs', 'next.config.ts', 'next.config.mts'];
/** React Native and Expo apps are recognized by their dependencies: Metro and app.json are optional. */
const REACT_NATIVE_PACKAGES = ['react-native', 'expo'];

/**
 * @typedef {{ framework: 'vite' | 'next' | 'react-native', configFile: string, router?: 'app' | 'pages' | 'both' | 'expo-router', rails?: boolean, suggestedPreset: string }} Detection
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
 * Finds out whether the repo is a Vite, Next or React Native project. Vite inside a Rails app (vite_rails, usually
 * with Inertia) keeps its frontend in app/frontend or app/javascript instead of src/. An Expo app with the
 * `expo-router` package keeps its screens as routes in app/.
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
  if (REACT_NATIVE_PACKAGES.some((name) => dependencies.has(name))) {
    const expoRouter = dependencies.has('expo-router');
    return {
      framework: 'react-native',
      configFile: 'package.json',
      ...(expoRouter ? { router: 'expo-router' } : {}),
      suggestedPreset: expoRouter ? 'expo-router' : 'react-native',
    };
  }
  return null;
}

/** @param {string} repoPath */
export function detect(repoPath) {
  return detectFramework(repoPath) !== null;
}

export { VITE_CONFIGS, NEXT_CONFIGS };

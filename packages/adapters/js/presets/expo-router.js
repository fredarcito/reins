// Preset for an Expo app with Expo Router: every file under app/ (or src/app/) is a route, `(tabs)` groups and
// `[id]` parameters as in Next. Platform files (Button.ios.tsx, Button.android.tsx) are handled by the graph.
// `reins init` uses `layers` as a starting point and keeps only the folders that exist.
import { CONVENTIONS } from '../src/conventions.js';

export default {
  ...CONVENTIONS,
  description: 'Expo app with Expo Router',

  layers: [
    { name: 'app', paths: ['app/**', 'src/app/**'] },
    // No root modules/: in React Native it holds local native modules (Expo Modules API), each its own package.
    { name: 'features', paths: ['features/**', 'src/features/**', 'src/modules/**'] },
    { name: 'components', paths: ['components/**', 'src/components/**', 'ui/**', 'src/ui/**'] },
    { name: 'shared', paths: ['{hooks,lib,utils,services,api,store,types,constants,context,config,theme}/**', 'src/{hooks,lib,utils,services,api,store,types,constants,context,config,theme}/**'] },
  ],

  domains_from: ['features/*', 'src/features/*', 'src/modules/*'],
  // With no domain folder above, each route folder becomes a domain: `(tabs)` groups and `[id]` parameters are
  // looked through, as with Next's app router.
  route_domains_from: ['app/*', 'src/app/*'],

  // Expo Router loads every file under app/ by its path (_layout, +not-found, +html, API routes included), so
  // nothing imports them: never reported as orphans.
  entries: [
    '{,src/}app/**',
    'index{,.ios,.android,.native,.web}.{js,jsx,ts,tsx}',
    '{metro,babel,app}.config.*',
    '**/*.{test,spec}.{js,jsx,ts,tsx}',
    '**/*.stories.{js,jsx,ts,tsx}',
  ],
};

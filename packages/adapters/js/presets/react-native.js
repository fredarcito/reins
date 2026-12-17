// Preset for a React Native app without file-based routing (React Native CLI, or Expo with React Navigation), plain
// JS/JSX or TypeScript, with or without src/. Platform files (Button.ios.tsx, Button.android.tsx) are handled by the
// graph. `reins init` uses `layers` as a starting point and keeps only the folders that exist.
import { CONVENTIONS } from '../src/conventions.js';

export default {
  ...CONVENTIONS,
  description: 'React Native app (React Navigation or no router)',

  layers: [
    { name: 'app', paths: ['App{,.ios,.android,.native,.web}.{js,jsx,ts,tsx}', 'src/App{,.ios,.android,.native,.web}.{js,jsx,ts,tsx}', '{screens,navigation,navigators}/**', 'src/{screens,navigation,navigators,routes,app}/**'] },
    // No root modules/: in React Native it holds local native modules (Expo Modules API), each its own package.
    { name: 'features', paths: ['features/**', 'src/features/**', 'src/modules/**'] },
    { name: 'components', paths: ['components/**', 'src/components/**', 'ui/**', 'src/ui/**'] },
    { name: 'shared', paths: ['{hooks,lib,utils,services,api,store,types,constants,context,config,theme}/**', 'src/{hooks,lib,utils,services,api,store,types,constants,context,config,theme}/**'] },
  ],

  domains_from: ['features/*', 'src/features/*', 'src/modules/*'],
  // With no domain folder above, each screen folder becomes a domain, as with routes.
  route_domains_from: ['screens/*', 'src/screens/*'],

  // Metro starts at index.js (AppRegistry.registerComponent) or at App.* in Expo, each maybe per platform (Expo's web
  // build starts at index.web.ts): never reported as orphans.
  entries: [
    'index{,.ios,.android,.native,.web}.{js,jsx,ts,tsx}',
    '{,src/}App{,.ios,.android,.native,.web}.{js,jsx,ts,tsx}',
    '{metro,babel,app,react-native}.config.*',
    '**/*.{test,spec}.{js,jsx,ts,tsx}',
    '**/*.stories.{js,jsx,ts,tsx}',
  ],
};

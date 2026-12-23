---
paths: ["packages/adapters/js/presets/**", "packages/adapters/js/src/{presets,conventions,detect}.js"]
---
# adapter-js: presets and framework detection

## Purpose
Which framework a repo uses, and the layers, domains, entries and rules that go with it.

## Map
- `src/detect.js`: Vite vs Next (and which router) from config files and folders, React Native/Expo and Node servers from `package.json` dependencies (the `BY_DEPENDENCY` table, first row first); suggests a preset.
- `src/presets.js` + `presets/*.js` (one JS module per preset since 2026-11-10; they spread `CONVENTIONS` from `src/conventions.js`): `vite-react`, `next-app`, `next-pages`, `inertia-react`, `react-native`, `expo-router`, `node-api`, `nest` (layers, `domains_from`, `route_domains_from`, `entries`, `default_rules`).
- `CONVENTIONS` (`src/conventions.js`, 2026-11-10) is spread by every preset: `sources`, `tests`, `index_files`, `orphans_ignore`, `ignore_kinds`, `route_segments` (Next's `(group)`, `[param]`, `[...rest]`, `_private`, as regular expressions) and `source_roots` (what `reins init` used to hardcode; changing a glob changes every JS repo's draft).

## Decisions
- 2026-12-18: Node servers. `node-api` sets `route_domains_from: []` (a server's `routes/v1` is an API version, not an area). `nest` takes layers from file names (`**/*.service.ts`), since each module folder holds every layer, and domains from `src/modules/*`, else each `src/*` folder through the route-domain path (it drops small folders; globs have no negation to exclude `src/shared`). Tried on node-express-boilerplate and nestjs-realworld-example-app (see STATUS).
- 2026-12-17: React Native is detected from `package.json` dependencies (`react-native` or `expo`), not from `metro.config`/`app.json`, which are optional; checked after Next and Vite. Root `modules/` is not a feature folder in the React Native presets: there it holds local native modules (Expo Modules API), seen on Bluesky. Platform resolution only applies with a React Native preset, so a `Foo.web.js` in a web repo changes nothing. `babel-plugin-module-resolver` aliases are not read (would mean parsing babel.config as text too); the unresolved-import warning covers them.
- 2026-11-10: presets are JS modules, not YAML (replaces 2026-11-04 "presets are YAML data"): the same layout in every adapter, the shared fields visible as `...CONVENTIONS`, and no `yaml` dependency. See `docs/decisions/2026-11-10-presets-are-js-modules.md`. `next-server-client` is opt-in.

## Traps
- `inertia-react` (Vite inside a Rails app, suggested by `detectFramework` when Rails markers exist) sets `index_files: []` because `pages/users/index.tsx` is a page.

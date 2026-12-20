---
paths: ["packages/adapters/js/**"]
---
# adapter-js

## Purpose
Language adapter for JavaScript/TypeScript repos (Vite + React, Next app and pages router, React Native and Expo, Node servers and Nest): turns the repo into dependency edges for the core, and provides presets and the `next-server-client` rule. Loaded by the CLI at runtime from the consumer repo.

## Map
- Files: 11. Used by: nothing outside the module (the CLI resolves it dynamically). Depends on: domain core, only through `@agentreins/core/contract`
- `src/index.js`: the adapter object (`name: 'js'`, `contract`, `detect`, `graph`, `rules`, `evaluate`, presets).
- `src/graph.js`: runs dependency-cruiser, filters to local files, classifies edge kinds, computes entries, collects warnings.
- `src/aliases.js`: reads aliases from tsconfig/jsconfig `paths`/`baseUrl` (following `extends`/`references`) and `vite.config.*` `resolve.alias`, as text.
- `src/detect.js`: Vite vs Next (and which router) from config files and folders, React Native/Expo and Node servers from `package.json` dependencies (the `BY_DEPENDENCY` table, first row first); suggests a preset.
- `src/presets.js` + `presets/*.js` (one JS module per preset since 2026-11-10; they spread `CONVENTIONS` from `src/conventions.js`): `vite-react`, `next-app`, `next-pages`, `inertia-react`, `react-native`, `expo-router`, `node-api`, `nest` (layers, `domains_from`, `route_domains_from`, `entries`, `default_rules`). 2026-11-10: `CONVENTIONS` (`src/conventions.js`) is spread by every preset: `sources`, `tests`, `index_files`, `orphans_ignore`, `ignore_kinds`, `route_segments` (Next's `(group)`, `[param]`, `[...rest]`, `_private`, as regular expressions) and `source_roots` (what `reins init` used to hardcode; changing a glob changes every JS repo's draft). `inertia-react` (Vite inside a Rails app, suggested by `detectFramework` when Rails markers exist) sets `index_files: []` because `pages/users/index.tsx` is a page.
- `rules/next-server-client.js`: a `'use client'` file must not reach a module importing `server-only` or `next/headers`.
- `src/barrels.js`: finds `index.*` files that only re-export and what each importer uses through them (`barrels`, `uses` for `init` and `impact`; `names` for `impact --export`). `src/source.js`: `stripComments` (shared with the rule) and `computedImportPrefixes`.
- `src/exports.js`: `exportsCarrying`, the second hop of `impact --export`: parses only the requested files with the TypeScript parser; reads the specifiers and barrels of the last `graph()` of the same root (`lastAnalysis` in `graph.js`).

## How it works
`graph(repoPath, config)` resolves the real root, refuses to run if there are TS files but no `typescript`, reads aliases, and calls dependency-cruiser with them. It keeps edges between local, non-ignored files, tags each as `static`/`dynamic`/`type`, warns about local-looking imports that did not resolve, and marks entry files from the preset (configured or detected). With a React Native preset (`react-native`, `expo-router`) it also resolves platform files in Metro's order (`.ios`, `.android`, `.native`, `.web`, then plain), skips top-level `ios/`, `android/`, `.expo/`, and `linkPlatformVariants` adds an edge to every other variant of an imported module. `evaluate` runs `next-server-client` on the normalized graph when it is enabled in `architecture.yml`.

## Decisions
- 2026-12-20: a computed `import()`/`require()` whose path starts like a local import (template with `${…}` or string + `…`) is a warning (`computedImportPrefixes` in `source.js`, `computedLocalImports` in `graph.js`): dependency-cruiser drops it without a trace. Non-local starts (`import(url)`, plugin loaders) stay quiet, or every repo that loads plugins gets a warning on each check.
- 2026-12-20: namespace imports give names when every use is `ns.Member` (`namespaceMembers`); a namespace used whole stays null. `uses` stays conservative, so `init` doesn't move. `graph()` returns `dynamicLoads` (computed local paths resolved to a repo prefix). `exportsCarrying` uses the TypeScript parser, not regex: declarations reach each other through helpers, and a wrong answer there would hide a consumer.
- 2026-12-20: `graph()` also returns `names` (experimental, for `reins impact --export`): per importer and imported file, direct or behind barrels, the exports it uses by their name in the target (`namesUsed` in `barrels.js`; `resolveName` now returns file and original name). `null` whenever it can't tell (namespace, `export *`, side-effect, `import()`, `require`): never guess a name. `importedNames` is unchanged, so `init`'s `uses` doesn't move. Measured with `pnpm bench:impact --export`.
- 2026-11-04: config files are never executed; aliases are parsed as text. Executing `vite.config` would need Vite and run user code. Anything unreadable becomes a warning pointing to `paths`.
- 2026-11-04: `typescript` is an optional peer; `graph()` throws when TS files exist and it is missing, because dependency-cruiser would skip them silently (zero edges, green check).
- 2026-11-04: `exportsFields`/`conditionNames` passed to dependency-cruiser and the root is a real path, so `exports`-only workspace packages and symlinked workspaces keep their edges (bug found in phase 9).
- 2026-11-10: presets are JS modules, not YAML (replaces 2026-11-04 "presets are YAML data"): the same layout in every adapter, the shared fields visible as `...CONVENTIONS`, and no `yaml` dependency. See `docs/decisions/2026-11-10-presets-are-js-modules.md`. `next-server-client` is opt-in, and `'use server'` files are allowed targets.
- 2026-11-08: `prepareCheckout` recreates workspace links (target inside the repo, not under `node_modules`) with their relative target so they resolve to the worktree's copy, and links everything else by absolute path to the main install. Whole-folder links would give the base the head's packages. Yarn PnP only warns.

- 2026-11-14: code style pass (descriptive names everywhere, no single letters), no behavior change. The character state machines (`stripComments`, `parseJsonc`) stay as `if` chains: each branch does different work, a table would read worse.

- 2026-12-17: React Native is detected from `package.json` dependencies (`react-native` or `expo`), not from `metro.config`/`app.json`, which are optional; checked after Next and Vite. Root `modules/` is not a feature folder in the React Native presets: there it holds local native modules (Expo Modules API), seen on Bluesky. Platform resolution only applies with a React Native preset, so a `Foo.web.js` in a web repo changes nothing. `babel-plugin-module-resolver` aliases are not read (would mean parsing babel.config as text too); the unresolved-import warning covers them.
- 2026-12-18: Node servers. `node-api` sets `route_domains_from: []` (a server's `routes/v1` is an API version, not an area). `nest` takes layers from file names (`**/*.service.ts`), since each module folder holds every layer, and domains from `src/modules/*`, else each `src/*` folder through the route-domain path (it drops small folders; globs have no negation to exclude `src/shared`). Tried on node-express-boilerplate and nestjs-realworld-example-app (see STATUS).

## Traps
- Silent edge loss is the main risk: an unresolved alias or missing TS just removes edges and `check` passes. Keep the loud failure and the unresolved-import warning.
- Import nothing from core except `@agentreins/core/contract`.
- Only `prefix/*` and exact `paths` keys are supported; others warn. Vite `/src` means `<root>/src`.
- `next-server-client` and `barrels.js` read source text: always match on `stripComments(source)`, never the raw text, or commented-out imports count. Clause regexes must not cross quotes, or one import swallows the next in code without semicolons.
- `stripComments` has no regex literals: a `//` inside one hides the rest of its line, so an import on that line loses its names for `--export` (accepted, rare; a parser would be needed).
- `uses` must stay conservative: when an import through a barrel can't be resolved to names, it counts as using every file behind the barrel.
- Overriding `extensions` for React Native replaces dependency-cruiser's default list: keep every JS/TS extension in `REACT_NATIVE_EXTENSIONS`, or those files stop resolving silently.
- Edge paths must be repo-relative POSIX (`validateEdges` rejects anything else).
- Tests run `node --test "test/**/*.test.js"` explicitly so fixtures under `test/fixtures/` are not executed.

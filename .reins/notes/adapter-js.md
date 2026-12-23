---
paths: ["packages/adapters/js/**"]
---
# adapter-js

## Purpose
Language adapter for JavaScript/TypeScript repos (Vite + React, Next app and pages router, React Native and Expo, Node servers and Nest): turns the repo into dependency edges for the core, and provides presets and the `next-server-client` rule. Loaded by the CLI at runtime from the consumer repo.

## Map
- Used by: nothing outside the module (the CLI resolves it dynamically). Depends on: domain core, only through `@agentreins/core/contract`
- `src/index.js`: the adapter object (`name: 'js'`, `contract`, `detect`, `graph`, `rules`, `evaluate`, presets).
- `src/graph.js`: runs dependency-cruiser, filters to local files, classifies edge kinds, computes entries, collects warnings.
- `src/aliases.js`: reads aliases from tsconfig/jsconfig `paths`/`baseUrl` (following `extends`/`references`) and `vite.config.*` `resolve.alias`, as text.
- `src/links.js` (2026-12-23): `namesInRepo`: a file reached through a link that leaves the repo keeps the link's name; any other file outside is a package. `check --staged` needs it: its copy links ignored code.
- `src/unresolved.js` (2026-12-23): which unresolved imports are of the repo's own code (`importsOfThisRepo`), and the warning about them.
- `src/workspaces.js` (2026-12-23): `readWorkspaces`: an import of a package of the repo (or a `#` name) that leads to a build, or to nothing → its source.
- `src/checkout.js`: `prepareCheckout` (packages, and the generated configs that `readAliases` finds missing in the copy).
- Two areas have their own note in `.reins/notes/adapter-js/`: `presets` (also what detects the framework) and `exports` (names through barrels, source text, the Next rule).

## How it works
`graph(repoPath, config)` resolves the real root, refuses to run if there are TS files but no `typescript`, reads aliases, and calls dependency-cruiser with them. It keeps edges between local, non-ignored files, tags each as `static`/`dynamic`/`type`, warns about local-looking imports that did not resolve, and marks entry files from the preset (configured or detected). With a React Native preset (`react-native`, `expo-router`) it also resolves platform files in Metro's order (`.ios`, `.android`, `.native`, `.web`, then plain), skips top-level `ios/`, `android/`, `.expo/`, and `linkPlatformVariants` adds an edge to every other variant of an imported module. `evaluate` runs `next-server-client` on the normalized graph when it is enabled in `architecture.yml`.

## Decisions
- 2026-12-23: what the resolver finds outside a build is never changed; only what would be lost is looked up, and an unknown source is said, not guessed. `graph()` then reads those files a second time: an unresolved import has no kind (type, dynamic). See `docs/decisions/2026-12-23-imports-that-lead-to-a-build.md`.
- 2026-12-23: an unresolved import with an unknown alias counts as the repo's when no package.json declares it and its path is the one of a file; one word never does (`history`, `@lingui/react`). `readAliases` returns the config files others name and are `missing`, for the warning. What a framework generates is in `IGNORED_DIRS`. A folder that `ignore` leaves out whole goes to dependency-cruiser's `exclude`, so it is not opened. Measured on public repos: see `docs/decisions/2026-12-23-check-says-what-it-cannot-follow.md` before changing the rule.
- 2026-12-20: a computed `import()`/`require()` whose path starts like a local import (template with `${…}` or string + `…`) is a warning (`computedImportPrefixes` in `source.js`, `computedLocalImports` in `graph.js`): dependency-cruiser drops it without a trace. Non-local starts (`import(url)`, plugin loaders) stay quiet, or every repo that loads plugins gets a warning on each check. `graph()` returns `dynamicLoads` (computed local paths resolved to a repo prefix).
- 2026-11-14: code style pass (descriptive names everywhere, no single letters), no behavior change. The character state machines (`stripComments`, `parseJsonc`) stay as `if` chains: each branch does different work, a table would read worse.
- 2026-11-08: `prepareCheckout` recreates workspace links (target inside the repo, not under `node_modules`) with their relative target so they resolve to the worktree's copy, and links everything else by absolute path to the main install. Whole-folder links would give the base the head's packages. Yarn PnP only warns.
- 2026-11-04: config files are never executed; aliases are parsed as text. Executing `vite.config` would need Vite and run user code. Anything unreadable becomes a warning pointing to `paths`.
- 2026-11-04: `typescript` is an optional peer; `graph()` throws when TS files exist and it is missing, because dependency-cruiser would skip them silently (zero edges, green check).
- 2026-11-04: `exportsFields`/`conditionNames` passed to dependency-cruiser and the root is a real path, so `exports`-only workspace packages and symlinked workspaces keep their edges (bug found in phase 9).

## Traps
- Silent edge loss is the main risk: an unresolved alias or missing TS just removes edges and `check` passes. Keep the loud failure and the unresolved-import warning. An import of a build by its path (`../dist/cli.js`) is still silent.
- Builds (`BUILD_DIRS`) go in `doNotFollow`, never in `exclude`: dependency-cruiser drops an excluded import without a trace.
- Import nothing from core except `@agentreins/core/contract`.
- Only `prefix/*` and exact `paths` keys are supported; others warn. Vite `/src` means `<root>/src`.
- Overriding `extensions` for React Native replaces dependency-cruiser's default list: keep every JS/TS extension in `REACT_NATIVE_EXTENSIONS`, or those files stop resolving silently.
- Edge paths must be repo-relative POSIX (`validateEdges` rejects anything else).
- Tests run `node --test "test/**/*.test.js"` explicitly so fixtures under `test/fixtures/` are not executed.

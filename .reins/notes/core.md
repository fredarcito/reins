---
paths: ["packages/core/src/**"]
---
# core

## Purpose
Framework-agnostic engine of reins: validates `architecture.yml`, runs `check` (rules + baseline + integrity), `doctor`, notes, backlog and notebook parsing, and defines the adapter contract. Used by the CLI and, through `contract/` only, by adapters.

## Map
- Public API: `packages/core/src/index.js` (for the CLI), `packages/core/src/contract/index.js` (the only entry adapters may import; enforced by `exports`)
- Used by: packages/cli, packages/adapters. Depends on: nothing outside the module (Node, git, `yaml`)
- `contract/index.js`: `CONTRACT_VERSION`, `Edge`/`Adapter`/`Preset` typedefs, `validateAdapter`, `validateEdges`, `normalizeGraph`; re-exports `matchesAny`.
- `glob.js`: own glob matcher (`*`, `**`, `?`, `{a,b}`), shared with adapters.
- `backlog/`, `report/`: audit backlog lines, text/JSON report format.
- The rest has a note per area in `.reins/notes/core/`: `check` (also config and impact), `doctor`, `notes`, `prmap`.

## How it works
The CLI reads files, git state and the adapter's graph, and passes them in. `evaluate` drops `ignore`d edges, merges duplicates (one edge per from/to with all its kinds) and runs each rule; `runCheck` adds `extra` violations (integrity, adapter rules), compares keys with the baseline and returns `ok` = no new error. `report/` formats the result. `doctor` and the notes/backlog/progress helpers follow the same pattern: pure functions over text the caller loads.

## Decisions
- 2026-11-04: the core never opens source files and knows no framework; it only sees `{ from, to, kind }` edges. Anything JS/Vite/Next lives in adapters.
- 2026-11-04: own glob matcher instead of a dependency (`path.matchesGlob` is experimental in Node 22). First matching layer/domain wins.
- 2026-11-04: contract grew with optional fields (`files`, `entries`, `warnings`, `rules`/`evaluate`, presets) while staying at version 1. 2026-11-05: `barrels` and `uses`, read by `init`; `impact` reads `uses` too (importers behind a barrel).
- 2026-11-10: the `Preset` typedef in `contract/index.js` documents the optional fields that tell `reins init` about a language (`sources`, `tests`, `index_files`, `orphans_ignore`, `ignore_kinds`, `route_domains_from`, `route_segments`, `source_roots`). Types only: the core never reads a preset, the CLI does (`init/conventions.js`). Contract still version 1.

## Traps
- Keep `check` and `doctor` pure: no fs/git reads there (except `check/integrity.js` and `git.js`). The CLI does the I/O.
- Never import from `cli` or adapters. Anything adapters need must be exported from `contract/` (that is why `matchesAny` is re-exported there).

---
paths: ["packages/cli/src/{adapter,base,pr-map}.js", "packages/cli/src/commands/{check,impact,scope}.js", "packages/cli/test/{base,check,impact,multi-adapter,pr-map,rails,rust}.test.js"]
---
# cli: adapters, the graph and what it is compared with

## Purpose
Loads the language adapters, builds the import graph once for every command that needs it, and chooses the commit a change is compared with.

## Map
- `src/adapter.js`: resolves `@agentreins/adapter-<x>` / `reins-adapter-<x>` from the repo root, checks `reins.contract`, validates it. `guessAdapterNames` (for `init`), from the `LANGUAGE_MARKERS` table in order: Rails markers → `rails`, root `Cargo.toml` → `rust`, `package.json` → `js`, `src-tauri/Cargo.toml` → `rust` (a Tauri app is `js` + `rust`, 2026-11-14); it ignores a package.json that only declares reins and a hook tool. `init` requires the first and adds the others only when installed and `detect` is true.
- `src/commands/check.js` `analyze()`: the one place that loads adapters (`adapters: [...]`) and builds the graph; `check`, `impact`, `notes new`, `init` and the PR map all go through it. Returns `{ config, loaded: [{ adapter, packageName }], graph, extra }`; `knownRulesOf(loaded)` refuses rule ids two adapters share.
- `src/base.js` (2026-11-11): what every command compares with. `baseBranch` (`--base` → `REINS_BASE` → `origin/$GITHUB_BASE_REF` → `base:` → `origin/HEAD`…; a missing `REINS_BASE`/`base:` always warns), `branchStart` (the reflog's `branch: Created from`, the parent from HEAD's `checkout: moving from`), `comparison` (`--base` → triage anchor → branch start, moved up to the newest merge base with its parent → base branch; returns `commit`, `ref`, `label`, `mark`, `warnings`), `suggestBase` for `init`/`sync`. `taskFiles` (`triage-log.js`), `check`, `review`, `pr-map.js`, `doctor`, `resume` all go through it; `check`/`review`/map never pass the triage anchor.
- `src/pr-map.js`: `review --map`: `buildPrMap` (merge base, head adapter reused for the base graph, changed files with `--name-status -M`, head and base graphs, new violations, `impactOf` per changed file, then core's `prStructure` + `renderPrMap`; with several adapters it passes `zones` from `analyze()`'s `byAdapter`, head and base files), `withCheckout` (a temporary git worktree under the gitignored .reins/tmp folder, always removed), `parseNameStatus` (git -z, so names are never quoted); each process uses its own worktree folder and removes the ones of dead processes.

## Decisions
- 2026-11-09: each adapter's `evaluate` gets only its own graph, and `preset` only reaches the adapter that lists it (adapter-js throws on unknown presets; `checkPreset` refuses a preset no adapter lists, else a typo is dropped silently). `init` drafts for every adapter since 2026-11-10 (one preset each, joined); `sync` migrates `adapter: js` (`migrateAdapterKey`, the only edit it makes to the plan; see `docs/decisions/2026-11-09-several-adapters-in-one-repo.md`).
- 2026-11-08: `review --map` builds the base graph in a git worktree and calls the adapter's optional `prepareCheckout` first (a bare worktree reports every pnpm workspace import as new; VERIFIED P14). Exit 0 even with violations, 2 when it could not run.
- 2026-11-06: `impact` passes the adapter's `uses` to `impactOf` so importers behind a barrel count as consumers; without it a re-exported util shows only the barrel and the level comes out too low. 2026-12-20: it also passes `dynamicLoads` ("Maybe loaded by"), and `--export` (experimental, files only) passes `names`; `secondHop` asks each adapter's optional `exportsCarrying` about at most `SECOND_HOP_LIMIT` (200) direct consumers (each is a parse), the rest is reported as not followed. The level counts the second hop and the maybe-loaders.
- 2026-12-22: a missing adapter prints the command for the repo's package manager: install when package.json lists it, add otherwise. The CLI never installs it.

## Traps
- Adapter resolution starts at the consumer repo, not the CLI folder: with pnpm the CLI can't see packages it doesn't declare.
- The branch start is skipped in CI (`CI` or `GITHUB_BASE_REF` set), where a checkout's reflog could empty the diff and hide an integrity finding; tests pass `env: {}`.
- `review --map` leaves nothing behind: the worktree is removed in `finally` and on SIGINT/SIGTERM, and a leftover from a killed run is removed first. The .reins/tmp folder is gitignored here; consumer repos see an untracked folder only while it runs.
- A test that needs an adapter that is not installed must use a made-up name (`cobol`), not a real language.

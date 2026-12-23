---
paths: ["packages/core/src/{check,config,impact}/**", "packages/core/src/git.js"]
---
# core: `check`, the config and `impact`

## Purpose
Reads and validates `architecture.yml`, applies the rules to the import graph, and finds who is affected by a change to a file.

## Map
- `config/index.js`: parses and validates `architecture.yml`, collects every problem with its field path; rule defaults. `adapters: [js, rust]` (written by `init` as `adapters: [js]`); the older `adapter: js` is refused with the fix (`sync` migrates it); `adapterNamesOf(raw)` lets the CLI load adapters before validating. 2026-11-11: optional `base` (a branch name, used as written; the CLI reads it, the core only validates it).
- `check/index.js`: `evaluate` (core rules on merged edges) and `runCheck` (marks violations new/baseline, stale entries, `--files` filter).
- `check/rules/*.js`: `layer-direction`, `domain-boundary`, `no-cycles`; each exports `id` and `run(edges, config)`.
- `check/plan.js`: `planFit(config, files)`, the layers and domains no file belongs to (first match wins, only those a rule that is on uses); the CLI words the warning.
- `check/baseline.js`, `check/integrity.js`: baseline file format; integrity compares with the merge base via `git.js`, or with `since` when the CLI already chose the commit (the branch start), named by `label`; `currentRoot` when the current files are in a copy (`check --staged`).

## Decisions
- 2026-12-20: `impactOf(file, edges, domains, uses, { names, exportName })` (experimental): with `exportName`, consumers whose known names exclude it go to `dropped`; unknown ones (null or unlisted pair) stay, marked `export: 'unknown'`. Crossings are not filtered. `impactOf` also returns `possible` (`dynamicLoads` whose prefix covers the target); adapters never send an empty prefix (adapter-js returns none for a repo-wide path like `./${x}` at the root), since `startsWith('')` would list that loader for every file. `indirectConsumers` is the second hop: only consumers the adapter answered for (`exportsCarrying`) are followed, the rest go to `notFollowed`; barrels are never a hop. The CLI exposes it as `reins impact <file> --export <name>` (folders refused; JSON gains `export` and `consumers[].export` only with the flag). `GraphResult.names` is optional, contract 1 unchanged. See `docs/proposals/2026-12-20-symbol-level-impact.md`.
- 2026-12-02: integrity ignores a change limited to the top-level `base:` line. See `docs/decisions/2026-12-02-precision-over-noise.md`.
- 2026-11-04: baseline is sorted, has no timestamps, keys are `rule|from|to` (cycles: `no-cycles|<sorted files>`), so diffs in PRs are clean and a growing cycle counts as new. 2026-12-23: what is left of a frozen cycle that lost files is not new (`alreadyIn` in `baseline.js`: compare violations with it, never by key alone); its old entry stays stale, so `--update-baseline` tightens it.
- 2026-11-04: integrity only makes changes visible (warn by default); it reports a changed `architecture.yml` and a growing baseline, never first adoption or shrinking.

## Traps
- Integrity findings never go into the baseline and are never marked `baseline`.
- With `rules:` present, unlisted rules are off except `integrity` (stays `warn` unless explicitly `off`). Unknown config keys are errors on purpose.
- With `files` (pre-commit) no stale entries are computed; cycles still use the full graph.

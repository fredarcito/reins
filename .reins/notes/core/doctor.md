---
paths: ["packages/core/src/doctor/**"]
---
# core: `doctor`, the process rules

## Purpose
The rules about how a task is done (triage, notebook, notes, AGENTS.md size) and the parsing of the triage log and the notebooks they read.

## Map
- `triage.js`: `parseTriageLog` (optional trailing `commit:`/`task:`/`session:`/`status:closed` fields; `session:` since 2026-11-14, `status:closed` written by `progress close` since 2026-11-17), `formatTriageLine`, `taskAnchor`, `taskState` (the branch's current task: level of its start commit's lines, name, closed), `checkTriage` (with an `anchor`, only the lines with that commit count).
- `domains.js` (2026-11-17, DEV-8914): `uncoveredFolders` / rule `domain-uncovered`: a folder the task put code in with no file in a domain, whose siblings are at least 2 and 3/4 fully-domain folders (shared code next to shared code stays silent; a gap inside a domain is not this rule); also used by `scope`.
- `progress.js`: `notebookFile(branch, task?)`, `taskFolder`, `HEADER_RE` with optional `task:`/`session:`, `summarizeNotebook`, pure `cleanupPlan` (7-day margin). `progress-edit.js` edits the notebook safely. `progress-fit.js`: `fitNotebook`, a notebook within a size, finished items out first (2026-12-22).
- `notes.js`: the `note-*` rules.

## Decisions
- 2026-12-22: `note-size` also counts bytes (`notes.max_bytes`, 6,000): a note of 59 lines took 37,000 and never reached the agent. The limit leaves room for a module's note and one of its parts in one hook answer.
- 2026-12-02 (DEV-9103): `scopeSignals` takes optional `importers` (file → importing files, from the CLI's impact map): a public API file imported only by its domain and at most one file in no domain (its mount point) goes to `publicApiInternal` (medium), else `publicApi` (large); without importers every public API is large. See `docs/decisions/2026-12-02-precision-over-noise.md`.
- 2026-11-17: `note-unseen`: the task changed a module whose note is not in `seenNotes` (the session's received notes, passed by the CLI). Every level; `seenNotes: null` (no session) skips it. The only rule that sees edits made by scripts, which no hook can.
- 2026-11-12: `note-uncovered`: a medium/large diff changed a direct subfolder of a note's `<dir>/**` with ≥ `notes.uncovered_min_files` files (default 10, 0 = off) that the note never names (case-insensitive) and no part note covers. Only touched folders, so it never floods a fresh `init`.
- 2026-11-10: `scopeSignals` takes `notCounted` globs (`triage.not_counted` in doctor.yml; default: Markdown and usual test names): docs and tests that come along with a change count neither as files nor as domains. `parseDoctorConfig` accepts that one list (a list replaces the default). `impact-map` still counts every importer.
- 2026-11-09: `note-missing` also fires, at any level, for every domain without a note when `architecture.yml` changed (`planChanged`): domains added to the plan have no changed code, so they never got a note. Coverage uses `repoFiles` when given, else note globs overlapping the domain's.
- 2026-11-07: default `agents_md.max_lines` is 45 (was 30): the managed reins rules block (~19 lines) must fit next to a repo's own rules and the notes index.

## Traps
- `note-dead-refs` only checks backticked paths whose first folder exists at the repo root: paths relative to a module (`src/main.js` in a package's note) are skipped, not checked.

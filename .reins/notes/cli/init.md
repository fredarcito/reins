---
paths: ["packages/cli/src/init/**", "packages/cli/src/{coverage,notes-draft}.js", "packages/cli/src/commands/init.js", "packages/cli/test/{init,adapter-infer}.test.js"]
---
# cli: `init`, the draft of the plan and its notes

## Purpose
Drafts `architecture.yml` and the module notes of a repo from its import graph.

## Map
- `infer.js`: layers, domains, rules from the graph and preset. `render.js`: YAML and init report. `src/notes-draft.js`: drafts a note.
- `conventions.js` (2026-11-10): what is source, a test, an index file, which kinds to ignore, how route folders are named (`routes`) and where the code lives (`folderOf`), built from the adapters' presets. `presetsOf` picks each adapter's preset; `mergePresets` in `commands/init.js` joins them for a draft with several adapters.

## How it works
1. Domains: `domains_from` first; only if it finds none, `route_domains_from` (one domain per route folder; `[param]` and `(group)` looked through; fewer than 2 source files and no owned folder → left out, listed in the report). 2026-11-09: every route folder competes in `inferOwnedFolders` first, because a repo with thin `routes/x/index.jsx` and the code in `components/pages/x` lost all its modules (repvue-employer: 3 domains of 26 routes); then `mergeSmallRoutes` joins the small routes that share a feature folder only they use into one domain.
2. Route domains then take feature folders by imports (`inferOwnedFolders`: never by names, through barrels via the adapter's `uses`; whole folders at 2/3 of imports inside folders organized by feature, 100% right under a layer root; never the lowest layer or a shared container) and, in their notes only, the loose files only they use (`loose`).
3. Notes are drafted per domain, so no domains means no notes. A domain's note is skipped only when a note named after it exists, or a top-level note whose paths all lie inside it (then its parts go in that note's folder); a broader note never blocks it.
4. Route domains also get one note per part (`inferSubmodules`: looks through `(group)`/`[param]` and single-folder chains, 2+ source files, max 12), named `<domain>/<part>` and written to `.reins/notes/<domain>/<part>.md`; parts are notes, never domains. `loadNotes` reads note folders; `sync` puts parts on their module's line in the AGENTS.md index; `notes new <folder inside a domain>` drafts a part.

## Decisions
- 2026-11-10: `infer.js` and `coverage.js` know no language and take it as `lang`. Never add an extension or a file name to the CLI: add a preset field. See `docs/decisions/2026-11-10-init-knows-no-language.md`.

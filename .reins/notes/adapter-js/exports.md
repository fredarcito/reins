---
paths: ["packages/adapters/js/rules/**", "packages/adapters/js/src/{barrels,exports,source}.js"]
---
# adapter-js: export names, source text and the Next rule

## Purpose
What each importer uses of a file, by name and through barrels, and the rule that reads source text (`next-server-client`).

## Map
- `src/barrels.js`: finds `index.*` files that only re-export and what each importer uses through them (`barrels`, `uses` for `init` and `impact`; `names` for `impact --export`).
- `src/source.js`: `stripComments` (shared with the rule) and `computedImportPrefixes`.
- `src/exports.js`: `exportsCarrying`, the second hop of `impact --export`: parses only the requested files with the TypeScript parser; reads the specifiers and barrels of the last `graph()` of the same root (`lastAnalysis` in `graph.js`).
- `rules/next-server-client.js`: a `'use client'` file must not reach a module importing `server-only` or `next/headers`. `'use server'` files are allowed targets.

## Decisions
- 2026-12-20: `graph()` also returns `names` (experimental, for `reins impact --export`): per importer and imported file, direct or behind barrels, the exports it uses by their name in the target (`namesUsed` in `barrels.js`; `resolveName` now returns file and original name). `null` whenever it can't tell (namespace, `export *`, side-effect, `import()`, `require`): never guess a name. `importedNames` is unchanged, so `init`'s `uses` doesn't move. Measured with `pnpm bench:impact --export`.
- 2026-12-20: namespace imports give names when every use is `ns.Member` (`namespaceMembers`); a namespace used whole stays null. `uses` stays conservative, so `init` doesn't move. `exportsCarrying` uses the TypeScript parser, not regex: declarations reach each other through helpers, and a wrong answer there would hide a consumer.

## Traps
- `next-server-client` and `barrels.js` read source text: always match on `stripComments(source)`, never the raw text, or commented-out imports count. Clause regexes must not cross quotes, or one import swallows the next in code without semicolons.
- `stripComments` has no regex literals: a `//` inside one hides the rest of its line, so an import on that line loses its names for `--export` (accepted, rare; a parser would be needed).
- `uses` must stay conservative: when an import through a barrel can't be resolved to names, it counts as using every file behind the barrel.

# Proposal: symbol-level `reins impact`, measured first

- **Date:** 2026-12-20
- **Status:** Benchmark built and run; the experiment of section 4 implemented on 2026-12-20 as `reins impact <file> --export <name>` (experimental, section 5). Without `--export` the output is unchanged.
- **Why now:** the decision of 2026-11-06 (`docs/decisions/2026-11-06-reins-impact-the-reverse-of-scope.md`) kept `impact` at file level and rejected `names[]` on edges, leaving symbol questions to grep. That was a judgment without numbers. This benchmark gives the numbers, and SpannerCG (a symbol graph for agents) gives a point of comparison.

## 1. What `reins impact` takes and returns today

- Input: one repo-relative file or folder (`reins impact <file-or-folder> [--json]`, `packages/cli/src/commands/impact.js`). No symbol argument.
- Graph: the adapter's `graph()` (`packages/adapters/js/src/graph.js`): dependency-cruiser edges `{ from, to, kind }` between local files, `kind` = `static` | `dynamic` | `type` (`kindOf`), plus `uses` from `packages/adapters/js/src/barrels.js` (`resolveBarrels`): importer → file behind an `index.*` barrel, resolved by the imported names when it can tell them, every file behind the barrel when it can't (namespace or default import of the barrel, `import()`, `require`).
- Computation: `impactOf` (`packages/core/src/impact/index.js`) keeps edges whose `to` is the target and whose `from` is outside it: **one hop**, no transitive closure. `uses` adds barrel importers with kind `barrel`.
- Output (`--json`): `consumers[{ file, domain, kinds }]`, `domains`, `publicApi`, `crossings`, existing `violations`, `notes`, `level`, `reasons`, `warnings`. **No symbols.** The adapter resolves names inside `resolveBarrels` but drops them before returning `uses`.

## 2. The benchmark

Fixture and cases: `packages/cli/test/fixtures/impact-bench/` (app, `cases.json` with the expectations written before the first run, README). Rerun: `pnpm bench:impact` (`--json` for raw results).

Scoring: hit = an affected file listed as a consumer; miss = an affected file not listed; false positive = a listed consumer that is neither affected nor a pass-through barrel. "Too broad by design" = a false positive that does import the target file, but another export of it.

| Case | Change simulated | Expected (impact) | Observed (kinds) | Files: hit / miss / FP | Gap |
|---|---|---|---|---|---|
| C01 direct import | `slugify` gets a required param | blog/page (runtime+type) | blog/page (static) | 1/1 · 0 · 0 | none |
| C02 two hops | `toCents` rounds down, same signature | lib/price (runtime), pricing/page (runtime, 2 hops) | lib/price (static) | 1/2 · 1 · 0 | pricing/page missed: impact is one hop by design |
| C03 two tsconfig aliases | `getSession` returns another shape | account/page (runtime+type), api/me/route (runtime) | both (static) | 2/2 · 0 · 0 | none: `@/` and `@auth/*` resolve |
| C04 barrel, named re-exports | `Button` prop renamed | app/page (runtime+type) | app/page (barrel), dashboard/page (barrel), ui/index (static) | 1/1 · 0 · 1 | dashboard/page: `import * as ui` but uses only `ui.Card` (too broad by design) |
| C05 `export *` + namespace import | `Badge` prop renamed | status/page (runtime+type) | status/page (barrel), dashboard/page (barrel), ui/index (static) | 1/1 · 0 · 1 | dashboard/page, same reason |
| C06 `next/dynamic` literal import | `Chart` prop renamed | reports/page (runtime+type) | reports/page (dynamic) | 1/1 · 0 · 0 | none |
| C07 computed `import()` | key renamed in `locales/es.ts` | lib/i18n (runtime) | nothing | 0/1 · 1 · 0 | missed **silently**: dependency-cruiser returns no dependency for `` import(`../locales/${locale}`) `` and there is no warning |
| C08 type-only imports | `Order.total` renamed (type only) | OrderTable (type) | OrderTable (type), OrderLineRow (type), StatusFilter (static) | 1/1 · 0 · 2 | OrderLineRow uses another type, StatusFilter a runtime value of the same file (too broad by design) |
| C09 two exports, two consumers | `formatDate` gets a required param | blog/[slug]/page (runtime+type) | blog/[slug]/page (static), api/events/route (static) | 1/1 · 0 · 1 | api/events/route uses only `parseDate` (too broad by design) |
| C10 renamed + default re-exports via public API | `computeTax` gets a param | checkout/page (runtime+type) | checkout/page (barrel), billing/index (static) | 1/1 · 0 · 0 | none: `computeTax as tax` resolved, invoices/page (only `InvoiceCard`) left out |

Totals (file level): **10/12 affected files found, 2 misses, 5 false positives; all 5 import the target file but use another export.** Symbol level: **not measurable with the current output** (`--json` has no symbols).

What else the run showed:

- Edge kinds are right where they apply: `import type { X }` and `import { type X }` both come out as `type`, `next/dynamic(() => import(...))` as `dynamic`. A reader can already tell a type-only consumer from a runtime one; the kind is per import statement, not per symbol.
- Named barrel resolution works: C04/C05 leave out pages that import a sibling export, and C10 follows `export { computeTax as tax }` and `export { default as InvoiceCard }`. The over-breadth through barrels comes only from the conservative fallback (namespace import of the barrel).
- The over-breadth moves the level: C04, C05 and C08 come out `medium` because the extra consumers count as files.

### Where the file graph works as designed but is too broad

C04, C05, C08 and C09. In each one the false positive really imports the target file; the file graph can't say which export it uses. These are the only cases a symbol answer would change today, and they are all decidable from the import clause (C08, C09: named imports) or from the import clause plus member accesses on a namespace (C04, C05: `ui.Card`).

### Where it misses

- C02 is the documented scope: consumers are importers, one hop. A transitive file closure would have found pricing/page here, but in a real repo it grows to most of the app; deciding whether `formatPrice` really carries the change needs to know that `formatPrice` calls `toCents`, which is a call graph, not an import graph.
- C07 is a silent edge loss, the trap the adapter-js note warns about: nothing in the output says the graph is incomplete.

## 3. Comparison with SpannerCG

SpannerCG (`cloudspannerecosystem/spannercg`, read at commit `b4f3013`, 2026-12-17). Paths below are in that repo. Google's published figures are not used here: they measure other things on other repos.

### How each one builds, stores and queries the graph

| | reins impact | SpannerCG |
|---|---|---|
| Extraction | dependency-cruiser resolves import statements to files (`packages/adapters/js/src/graph.js`, `graph()`); barrels read as text (`barrels.js`, `resolveBarrels`) | tree-sitter per file (`src/extraction/tree-sitter.ts`, `extractFromSource`; wasm grammars committed in `src/extraction/wasm/`, optional Rust kernel `codegraph-kernel/src/tsjs/`), then a resolution pass (`src/resolution/index.ts`, `resolveAll`) |
| Nodes | files | 22 kinds (`src/types.ts`, `NODE_KINDS`): file, function, class, interface, type_alias, constant, import, export, route, component… Id = kind + sha256 of path, kind, name and line (`src/extraction/tree-sitter-helpers.ts`) |
| Edges | `{ from, to, kind }`, kind `static` / `dynamic` / `type`, plus barrel `uses` | 12 kinds (`src/types.ts`, `EDGE_KINDS`): contains, calls, imports, exports, references, type_of, instantiates…, with `provenance` (`tree-sitter` / `scip` / `heuristic`) and a `confidence` in metadata |
| Storage | none: recomputed on every run, like `check` | local SQLite (`src/db/sqlite-adapter.ts`, `.spannercg/spannercg.db`), pushed to Cloud Spanner or Spanner Omni for sharing (`src/db/schema.spanner.sql`, property graph `cg_graph`) |
| Query | `impactOf` (`packages/core/src/impact/index.js`): importers of the target, one hop | `getImpactRadius` (`src/graph/traversal.ts`): BFS over incoming edges of a symbol, any kind, depth 2 by default in the MCP tool (`src/mcp/tools.ts`, `spannercg_impact`) |
| tsconfig aliases | `readAliases` (`aliases.js`), passed to dependency-cruiser | `loadProjectAliases` / `applyAliases` (`src/resolution/path-aliases.ts`), then a hard-coded fallback (`@/`, `~/`, `src/`) in `resolveAliasedImport` (`src/resolution/import-resolver.ts`) |
| Re-exports | `parseBarrel` / `resolveName`: only `index.*` files that do nothing but re-export, depth 4; names dropped after resolving | re-export refs from extraction plus `extractReExports` in `import-resolver.ts`, depth 8, any file |
| Type-only imports | distinguished: edge kind `type` (`kindOf`) | not distinguished in extraction (no `import type` handling in `tree-sitter.ts`) |
| Unresolved references | a local-looking import that doesn't resolve → warning; a non-literal `import()` → nothing (C07) | stored in `unresolved_refs` with status `failed`; before that, a name-matching ladder (`src/resolution/name-matcher.ts`): exact name 0.4–0.7, fuzzy 0.3–0.5, one best candidate by directory proximity |
| Cost in a repo | one dev dependency (adapter-js + dependency-cruiser + typescript); no service, no index to keep fresh | Node ≥ 22.16, a committed `spannercg.json`, a local index kept fresh by `sync`, watcher or git hooks; Cloud Spanner / Spanner Omni + Terraform to share it. ~26k lines of extraction, ~24k of resolution, ~24k of Rust kernel to maintain upstream |

### Measured: SpannerCG on the same fixtures

It runs without any service: install with `npm ci --ignore-scripts`, build with `tsc`, copy the assets, then call the library on a copy of `app/` (`CodeGraph.init` + `indexAll`, local SQLite). Driver: `packages/cli/test/fixtures/impact-bench/spannercg-driver.mjs` (wasm path, no Rust kernel). It took 37 files and produced 105 nodes, 103 edges and no errors. For each case the driver asks `getImpactRadius` about the changed symbol, and about the target's file node.

| Case | reins impact (file) | SpannerCG, changed symbol, depth 1 | depth 3 |
|---|---|---|---|
| C01 | ✓ | ✓ | ✓ |
| C02 two hops | misses pricing/page | misses pricing/page | ✓ both |
| C03 aliases | ✓ | ✓ | ✓ |
| C04 barrel | +dashboard (FP) | ✓ | +dashboard (FP, through the barrel) |
| C05 `export *` | +dashboard (FP) | ✓ | ✓ |
| C06 `next/dynamic` | ✓ (`dynamic` edge) | ✓, but through a heuristic `calls` edge with `synthesizedBy: jsx-render` (`src/resolution/callback-synthesizer.ts`): `<Chart>` matched by name, not by the `import()` | same |
| C07 computed `import()` | miss, silent | miss, silent (`src/mcp/dynamic-boundaries.ts` only flags non-literal arguments that don't start with a quote or a backtick) | miss |
| C08 type-only | +2 FP | ✓ | +orders/index.ts (re-exports OrderTable) |
| C09 two exports | +1 FP | ✓ | ✓ |
| C10 renamed re-export | ✓ | ✓ | ✓ |
| **Files** | 10/12, 2 misses, 5 FP | 10/12, 2 misses, 0 FP | 11/12, 1 miss, 2 FP |

Also measured:
- Asked about the file node, SpannerCG returns nothing in all ten cases: no edges point at file nodes, so its answer starts from a symbol, which the person or agent has to name.
- Several right answers rest on guesses: `OrderLine` is bound to OrderLineRow by `exact-match` at 0.5, not through the import; the barrel's re-export of `Card` too. `<ui.Card>` in dashboard/page has no edge to `Card` at all: a change to `Card` would miss it. That is a false negative, the opposite of reins' conservative false positive.

Inferred from the code, not measured: the shared Spanner mode, incremental sync, the SCIP overlay and the Rust kernel path.

### What the cases say

- **Both get right:** direct imports, both aliases, named barrel re-exports including `as` renames and default re-exports, and literal dynamic imports (reins through the import, SpannerCG through the JSX name).
- **Where reins is broader than needed:** C04, C05, C08, C09. Each extra consumer imports the target file and uses another export. SpannerCG's depth-1 symbol answer has none of them.
- **What a symbol graph does better:** C09 and C08 only need the names in the import clause. C02 needs more than that: it needs to know that `formatPrice` *calls* `toCents`. Only a call/reference graph (SpannerCG at depth ≥ 2) finds pricing/page without also pulling in every importer of price.ts.
- **Neither one:** C07.

## 4. Recommendation

**One experiment: filter direct consumers by the export they import.**

Add `reins impact <file> --export <name>` behind an experimental flag. adapter-js already computes the names each importer takes: `importedNames` and `resolveName` in `barrels.js`, today only for barrels and dropped afterwards. The experiment would keep those names for direct edges too, in an optional field of the graph result. Core would keep only the consumers whose import names the export, and would mark as `unknown` (and keep) those it cannot tell: namespace, default-of-barrel, `require`, `import()`.

- Concrete case, C09: `--export formatDate` should list `blog/[slug]/page.tsx` and drop `api/events/route.ts`. Today both are listed, and an agent following `impact` edits or rereads a route that does not care.
- How to judge it with this benchmark: it should remove the 3 false positives in C08 and C09 (named imports) with **zero new misses**. C04 and C05 (namespace import plus `ui.Card`) stay as `unknown` in a first version. Following member accesses on the namespace would be a second step, only if the first one pays off.
- Why this and not more: it answers the cases where reins was too broad, reuses parsing reins already has, needs no persistent index, and keeps the property that matters most: when reins can't tell, it says so and keeps the consumer.

**What I would not copy from SpannerCG:**

- **Heuristic name matching and synthesized edges.** C06 came out right because two names matched. `<ui.Card>` was missed with no signal. reins measures instead of guessing, and a confident wrong edge is worse than a consumer listed too broadly. That is the trap the adapter-js note already names (silent edge loss).
- **A persistent, shared graph database.** The 2026-11-06 decision keeps the graph fresh on every run; the benchmark gave no reason to change that. Spanner adds infrastructure and a sync job to every repo.
- **A full call graph to reach C02 now.** It is the only case that needs one. Getting it means tens of thousands of lines of extraction and resolution, which is a different product. Revisit only if real tasks show two-hop misses mattering.

**Outside the experiment:** C07 shows a silent gap in both tools. A warning from adapter-js when an `import()` or `require()` argument is not a literal would make it visible. It is small and fits the adapter's existing warning, but it is a separate decision.

## 5. Result of the experiment (2026-12-20)

Implemented as proposed: adapter-js returns `names` (`namesUsed` and the barrel resolution in `packages/adapters/js/src/barrels.js`), the contract documents it as an optional graph field (contract 1 unchanged), `impactOf` takes `{ names, exportName }` (`packages/core/src/impact/index.js`), and the CLI adds `--export` (`packages/cli/src/commands/impact.js`). Crossings, violations and the impact map don't use it.

`pnpm bench:impact --export` (each case asks for its first changed symbol):

| | without `--export` | with `--export` |
|---|---|---|
| Expected files found | 10/12 | 10/12 |
| Misses | 2 (C02, C07) | 2 (C02, C07) |
| False positives | 5 | 2 |
| Consumers reported | 18 | 15 |

- C08 and C09 lose all their false positives: `OrderLineRow`, `StatusFilter` and `api/events/route` are listed as left out because they use other exports.
- C04 and C05 keep `dashboard/page.tsx`, marked `unknown` (`import * as ui`). Following `ui.Card` would be the next step, only if real use asks for it.
- C06's consumer is kept as `unknown` (dynamic import), so the filter never hides it.
- C10 follows `computeTax as tax` through the domain's public API.

C07 (2026-12-20): adapter-js now warns when a dynamic import builds a local path at run time, so the benchmark shows `src/lib/i18n.ts (`../locales/…`)` in its warnings. The file is still missed; the gap is no longer silent.

Not done: trying `--export` on a real repo.

## 6. The three follow-ups (2026-12-20)

After the comparison, three capabilities were added, each one measured on the same fixtures:

1. **Namespace members.** `import * as ui` followed by `ui.Card` gives the name `Card` (`namespaceMembers` in `barrels.js`), also through barrels; a namespace used whole stays unknown. `uses` is unchanged, so `init` and plain `impact` don't move.
2. **Where the graph can't see, as data.** adapter-js returns `dynamicLoads` (`{ from, prefix }`) for computed local paths; `impactOf` lists the loaders whose prefix covers the target as `possible` ("Maybe loaded by"). C07 is now reported as a possible consumer instead of missed.
3. **Second hop through the affected export.** The optional adapter method `exportsCarrying` says which exports of a direct consumer depend on the changed export; `indirectConsumers` (core) lists who uses those. adapter-js parses only the files asked about with the TypeScript parser, through helpers and barrels. C02 now finds pricing/page through `formatPrice`.

`pnpm bench:impact --export`:

| | first run | after `--export` | after the three follow-ups |
|---|---|---|---|
| Expected files found | 10/12 | 10/12 | **12/12** |
| False positives | 5 | 2 | **0** |
| Silent misses | 1 (C07) | 0 (warning) | 0 (C07 listed as maybe) |

Without `--export`, the only change is C07 listed as "maybe loaded by" (11/12, the same 5 false positives).

One expectation changed after measuring, said here so the numbers can be judged: C08 gained `src/features/orders/index.ts` as pass-through. It re-exports `OrderTable`, whose props type changes; the first expectations only looked at direct importers.

Still not done: trying it on a real repo; names and the second hop for adapters other than adapter-js.

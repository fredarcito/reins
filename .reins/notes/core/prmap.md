---
paths: ["packages/core/src/prmap/**"]
---
# core: the PR map

## Purpose
The architecture map of a PR (`review --map`): a plain model of what the PR changes, and its Markdown and Mermaid. Spec: `docs/proposals/pr-map.md`.

## Map
- `prmap/index.js`: `prStructure` (nodes, edges new/removed/mutual/forbidden/affected, touched, affected, structural or not) → plain model; `prmap/render.js`: `renderPrMap` (Markdown, Mermaid, caps, size limit).
- The three examples in `docs/proposals/pr-map-examples/` are the snapshot targets of `prmap-render.test.js`.

## Decisions
- 2026-11-17: the model keeps edges in import direction (`from` uses `to`); only the Mermaid drawing reverses them (`to → from`, the arrow follows the change).
- 2026-11-10: optional `zones` (`{ name, files }[]`, one per adapter from the CLI) make a node a domain in a zone (`name` `billing (rails)`, `label`, `zone`) and the map one `subgraph` per zone; an import between two zones of one domain is an edge. Without zones the output is unchanged (the snapshots prove it).
- 2026-11-09 (first real PR): the context line counts every changed file, like GitHub, with one short note for the ones off the map (`34 files (21 not on the map: they don't change the architecture)`); a reviewer could not reconcile `13 files` with GitHub's 34, and listing extensions and folders was rejected as noise. `touched:`/`affected:` appear only when there is no map: with one they are its boxes. See `docs/decisions/2026-11-08-architecture-map-comment-on-prs.md`.
- 2026-11-08: the PR map model is pure data and the renderer pure templates, so the CLI does all I/O and tests build models by hand. Only files the adapter analyzes become nodes; new violations are head's minus the merge base's. See `docs/decisions/2026-11-08-architecture-map-comment-on-prs.md`.

## Traps
- `renderPrMap` output is fixed byte for byte by the examples: change a template and update the example and the docs together. Node ids are `n1…` in render order, so `linkStyle` indexes are computed, never written by hand. A map with no edges is `flowchart TB` on purpose: in `LR` Mermaid stacks loose boxes in one tall column (seen on GitHub, 2026-11-09).

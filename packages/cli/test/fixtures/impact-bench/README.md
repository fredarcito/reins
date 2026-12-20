# impact-bench

A benchmark of `reins impact` on a small Next.js (app router) + TypeScript app with known answers. It measures today's file-level graph, so that a symbol-level change can be judged against numbers.

- `app/`: the app. Ten cases share it, each built around one target file: direct import, two-hop import, two tsconfig aliases, a barrel with named re-exports, `export *` plus a namespace import, `next/dynamic`, a computed `import()`, type-only imports, two exports of one file with different consumers, and renamed/default re-exports through a domain's public API.
- `cases.json`: per case, the simulated change, the files it really affects (with `runtime`, `type` or both, and the symbols they use), pass-through re-export files, and the files it should not reach. Written before the first run.
- `scripts/bench-impact.mjs` (repo root): copies `app/` to a temp git repo, runs `reins impact <target> --json` per case with this monorepo's CLI and adapter, and prints one row per case.

Run it from the repo root:

```sh
pnpm bench:impact          # markdown table and totals
pnpm bench:impact --json   # raw results per case
```

How it scores: a hit is an affected file `reins impact` lists as a consumer; a miss is one it does not list; a false positive is a listed consumer that is neither affected nor pass-through. "Too broad by design" marks the false positives that import the target file but use another export: the file graph is right that they depend on the file, it can't say which export. Symbols are reported as not measurable: the command lists files and edge kinds only.

Results and what they mean for symbol-level impact: `docs/proposals/2026-12-20-symbol-level-impact.md`.

The app is never built or installed (`next` and `react` don't need to resolve: external imports are not part of the graph). The root `architecture.yml` already ignores `packages/*/test/fixtures/**`, so the app doesn't enter this repo's own check.

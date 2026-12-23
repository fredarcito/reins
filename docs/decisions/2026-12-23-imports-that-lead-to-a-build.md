# Imports that lead to a build are followed to its source

2026-12-23

## Problem

In a monorepo the `package.json` of a package often leads to its build: `"main": "dist/index.js"`, or `"#src/*": "./build/*"` for its own files. The build is not code of the repo, so those imports were left out of the graph, and nothing said so: in Excalidraw's repo, none of the imports between packages was followed, and `check` passed.

## Decision

- **What the resolver finds outside a build stays as it is.** Only an import that names a package of the repo (or one of its own `#` names), and that leads to a build or to nothing, is looked up in `packages/adapters/js/src/workspaces.js`.
- **Its source** is, in this order: a source that `package.json` declares (`"source"`, a path to code); `src/` plus the path of the build without the build's folders (`dist/esm/cart.js` → `src/cart.ts`); the same without `src/`; the file next to the build that only opens it.
- **When nothing tells which file it is, it is not guessed.** `check` says it, with what to do. The same with two packages of one name and no link that chooses.
- **The answer is one**, with the build on disk or without it, in the copy that the pre-commit hook reads and in the base of a pull request.

New violations can appear in a repo that passes today: they were there, unseen.

## Measured

Public monorepos, not installed, their own packages linked. No edge was lost in any of them, and the list of files is the same.

| Repo | Edges before | Now |
| --- | --- | --- |
| Astro | 3,962 | 6,008 |
| Excalidraw | 3,591 | 5,025 |
| Logto | 8,403 | 17,830 |
| React Router | 1,586 | 1,846 |
| TanStack Query | 2,907 | 4,269 |
| Vercel AI SDK | 15,659 | 27,246 |
| Vue | 1,467 | 1,869 |

Lexical, Radix and Bluesky do not change; tRPC, Documenso and create-t3-turbo gain a few. With fake builds written where each `package.json` leads, Excalidraw, TanStack Query and Vue give the same edges; Logto gains 321, of scripts that import a built `lib/` by its path, which was read before too.

Is it the right file? 72 packages declare their source: with that hidden, 308 of 309 names led to it. The other led to a file that the declared one re-exports.

It takes longer when packages are not built, because those files are read twice: from 10.8 to 13.3 s in Logto (7,578 files), from 4.2 to 5.2 s in Excalidraw.

## Discarded

- **An alias per package, computed before reading the repo:** the same edges, except 400 that led to a worse file (389 of them, in Vue, to the `index.js` that only opens the build).
- **`fallback` of the resolver:** it is not used when `exports` leads to a file that is missing.
- **Reading the config of the bundler:** there are many, and reins never runs the project's code.

## Not covered

- An import of a build by its path (`../dist/cli.js`): not followed, not said, as before. Almost all are tests of the build.
- The `paths` of each package's own `tsconfig.json`: said, not followed.
- Code in a folder called `build`, `dist` or `out` is still not read.

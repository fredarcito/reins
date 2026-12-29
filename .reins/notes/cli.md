---
paths: ["packages/cli/**"]
---
# cli

## Purpose
The `reins` command line: wires the provider-neutral core and language adapter to a consumer repo's files and git, with an optional Claude Code adapter (`check`, `init`, `doctor`, `sync`, `notes`, `scope`, `impact`, `resume`, `audit`, `progress`, `triage`, `review`, `install`, `update`).

## Map
- Used by: nothing outside the module. Depends on: domain core, only through `@agentreins/core`; adapters are loaded at runtime, never imported.
- `src/main.js`: `run(argv, io)` — command table, `parseArgs`, repo root, `CliError` -> exit code. Everything in `io` is injectable for tests. `src/commands/*.js`: one file per command exporting `options`, `help` and the run function.
- `src/context.js`: `.reins/` file paths, repo root, the checkouts of a repo with git worktrees (`mainCheckout`, `checkoutOf`, `otherCheckoutsInside`), `pathArgument` (every path a person or agent gives to a command), package-manager commands, `CliError`.
- `src/project.js`: reads `architecture.yml` domains, `doctor.yml` and notes without loading the adapter; `listRepoFiles` (git ls-files, or a walk without git), `readHistory` and `dirtyFiles` for doctor's `note-dead-*` and `notes stale`; `changedFiles` (since a commit or the merge base); `liveBranches` (local + remote-tracking refs + the current branch).
- The rest has a note per area in `.reins/notes/cli/`: `delivery`, `notebooks`, `triage`, `check`, `sync`, `setup`, `init` and `review*`.

## How it works
`bin.js` calls `run`, which picks the command and passes a context (`root`, `cwd`, `values`, `out`, `err`, `env`, `confirm`, `today`). Commands do the I/O (files, git) and call pure core functions. `check` loads the config, resolves the adapter, builds the graph, adds integrity (git merge base) and generated-file divergences (`sync --check`), then runs `runCheck` and prints the report. Exit codes: 0 ok, 1 new errors, 2 could not run.

## Decisions
- 2026-11-04: no CLI framework, `node:util` `parseArgs`.
- The npm scope is derived from the package's own name (`scope.js`); only the commands that texts show write it out: `npx @agentreins/cli …`, never `npx reins`, which is not our package (2026-12-22, `docs/decisions/2026-12-22-npx-names-the-package.md`; `pnpm rename-scope` rewrites them, a scripts test finds the old form).
- 2026-12-23: a git worktree inside the repo (Claude Code makes one per agent, in .claude/worktrees) is another branch's code: no command reads it (`otherCheckoutsInside` goes in the adapters' `ignore`; `isOtherRepo` filters git's lists) and a path in it is refused. `test/other-checkouts.test.js` runs every command with and without one: add new commands there.

## Traps
- `fstatSync(1)` without `{ bigint: true }` breaks module resolution in pnpm repos when the output is a pipe (Node reuses its stat buffer; `docs/VERIFIED.md`). A test of it needs reins installed inside the repo (`asPnpm` in `staged.test.js`).
- Commands read the session from `ctx.env`, never `process.env`: tests run inside Claude Code sessions that set `CLAUDE_CODE_SESSION_ID`.
- `cwd` and root are real paths on purpose: macOS `/var` -> `/private/var` would break `--files` repo-relative paths.
- `confirm` is undefined without a TTY (CI, hooks, agents): commands that would overwrite must refuse and suggest `--force`/`--dry-run`.
- Report goes to stdout (pass or fail); usage and setup errors to stderr.

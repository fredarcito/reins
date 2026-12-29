# Shared files hold only what the team shares, and one install serves every worktree (2026-12-29)

A team updated from 0.27.1 to 0.32.1 and found eight problems. Two of them had the same root in several places, so the rule is written here instead of a patch for each.

| Topic | Decision | Why |
| --- | --- | --- |
| What turns the Codex hooks on | A `.codex/` folder that git has, or `--codex`. One that is only on a machine writes nothing, and `sync` says so when nobody has chosen | `.reins/.generated.json` is everybody's. One person's folder turned Codex on for the whole team, and `sync` gave another answer on each machine |
| The `false` older versions saved | It stays, and means off. When git has a `.codex/` folder, `sync` says how to turn the hooks on or how to stop the message | It may be a default or a `--skip-codex`, and nothing tells which. Off with a message loses nothing; on would undo a person's choice |
| `--skip-codex` | Takes reins' hooks out of `.codex/hooks.json` and out of the manifest, and leaves the person's | "Off" with the hooks still there is not off |
| `sync` that changes only the manifest | It says so | "Nothing to do" next to a changed file is false |
| Where reins is looked for | In the checkout, then in the main checkout of the repo (`git rev-parse --git-common-dir`), for every git worktree, wherever it is. One script, `.reins/hooks/run.sh`, does it for the pre-commit script and for the hooks of Claude Code and of Codex; the adapters of `check` follow the same order | Each one had its own rule, and the pre-commit hook had none: it stopped every commit made in a worktree. Codex asks to trust a hook again when its text changes, and now that text does not say where reins is |
| Yarn Plug'n'Play | `run.sh` starts Node with `.pnp.cjs`, as Yarn does, when there is no `node_modules` | Every commit was stopped, and no note arrived. Through `yarn` each call would take about a second, and it does not work from a worktree |
| Reins installed nowhere | The notes hook says nothing and ends well; the session start hook tells the agent once; the pre-commit hook still stops the commit | The notes hook runs on every call, and an error each time tells nobody what to do. A commit that was not checked must not look checked |
| What the review could not confirm | At most minor, with what to check next to it | "Major" has to mean that someone should stop |
| AI review steps already in a workflow | `install --review` replaces the ones that are as a release wrote them (by hash) and only says so when they were edited | Before, it answered "kept" and an old step stayed for ever |

## The crash with a pipe

`check` failed with `ERR_MODULE_NOT_FOUND` when its output went to a pipe, in repos installed with pnpm, since 0.31.0. reins asked `fstatSync(1).isFIFO()`. Node reuses one buffer for the results of `stat`, and the cached `realpath` that resolves modules reads that buffer for folders it already knows: it found the pipe there, and stopped following links. With `{ bigint: true }` Node uses another buffer ([evidence](../VERIFIED.md#a-pipe-changes-how-node-resolves-modules-2026-12-29)).

Rejected:

- **`realpathSync` on the adapter's entry before `import()`:** it repairs one resolution. Every other `import` and `require` of the process, the adapter's own included, would still go wrong.
- **Saving the old `false` as `"off"`:** a default would become a choice, and a team that uses Codex would never be told that its hooks are off.
- **Ending well in the pre-commit hook without reins:** see above.
- **Rewriting an edited review step:** it is the team's file.

The cost: Codex asks once more to trust the hooks (`/hooks`), because their text changed. A team that wrote its own pre-commit script keeps it, and with it the old search.

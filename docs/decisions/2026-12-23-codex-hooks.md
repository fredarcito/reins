# Codex: its own hook command, on with a `.codex/` folder (2026-12-23)

> Changed on 2026-12-29: only a `.codex/` folder that git has counts, and an older `false` stays off. See [Shared files hold only what the team shares](2026-12-29-shared-files-hold-shared-facts.md).

reins had hooks for Codex since 0.18.0, built from its docs and never run with it. Run with the real one, nothing reached the agent, for three reasons, and none of them said a word:

- The ChatGPT app copies `.claude/` into `.codex/` when it imports a project, hooks included. Codex sets no `CLAUDE_PROJECT_DIR`, so those hooks look for reins at `/node_modules/.bin/reins` and fail.
- `sync` had saved "no Codex" by itself in every repo without a `.codex/` folder, and never looked again.
- In a git worktree, reins' own hook looked for `node_modules` in the worktree, which has none.

| Topic | Decision | Why |
| --- | --- | --- |
| When the hooks are written | When the repo has a `.codex/` folder. `--codex` and `--skip-codex` win, and only they are saved | A default saved as if someone had chosen it can't be told from a choice. The boolean older versions saved says nothing now |
| The command | It asks git for the worktree's folder and then for the main checkout, and runs the first reins installed | Codex gives hooks no folder of the project. With no reins in either, the session start hook tells the agent so: a hook that fails says nothing. In a branch without `.reins/` they do nothing. Claude Code's hooks do the same |
| Copies of Claude Code's hooks | `sync` takes out the ones that call reins and leaves the person's. Until it runs they work with the session's folder, because Codex sets no variable | They ask for tools Codex does not have, so an edit brings nothing, and next to reins' own they would run twice |
| The impact warning | The session start builds the map for every agent | It was built only when `CLAUDE_PROJECT_DIR` was set, so in Codex the warning could never come |
| A note printed by a command | Given again by the hook with the first file | Codex reads every output through a pipe, so reins can't know that it arrived whole. In doubt, again |

`scripts/verify/codex-notes.mjs` repeats it with the real Codex: 29 of 29 checks, and nothing arrives with 0.30.0 (`docs/VERIFIED.md`, P16).

The cost: Codex asks to trust the hooks again (`/hooks`), once, because their text changed.

Rejected:

- **Writing them in every repo**, like Cursor's: a `.codex/` folder in the repo of someone who never opens Codex.
- **An absolute path to the repo in the command:** the file is committed, and each person has another path.
- **Fixing the copied hooks where they are:** they belong to a file that the app may write again; reins' own entries are the ones `sync` keeps up to date.

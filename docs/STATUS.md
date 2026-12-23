# Status

A piece is **stable** when it passes these questions, with its evidence written here. The rest is **experimental**.

1. **Does it work?** It was checked with the real tool (git, GitHub, Claude Code, Codex…), and a test or a script repeats it.
2. **Does it hold?** Two weeks or more of daily use in a repo where several people work, with at least 24 changes merged there and no serious failure. What runs once, like `init`, holds when what it left is in use in three repos. After a rewrite or a serious failure it starts again.
3. **Does it help?** Asked only to what promises that the agent works better: the same real tasks have fewer mistakes with it than without it.

[Why this rule](decisions/2026-12-23-what-stable-means.md). "The team's app" is a React app where four people work, with reins since 2026-11-11 and 61 changes merged since. P2, P15 and the like are entries of [`VERIFIED.md`](VERIFIED.md). Numbers of 2026-12-23.

## Stable

| Piece | Package | Evidence |
| --- | --- | --- |
| Adapter contract (`detect`, `graph`, `validateAdapter`, `validateEdges`) | core | Tested. The three adapters go through it |
| `architecture.yml` loader and validation | core | Tested. Every command reads the plan with it |
| `check`: `layer-direction`, `domain-boundary`, `no-cycles`, baseline, integrity | core | Tested. No violation got in with the 61 changes of the team's app since it has reins, and none of its 118 runs in CI was a false alarm |
| Reports (text and JSON) | core | Tested |
| `adapter-js`: detect, aliases, graph, presets | adapters/js | Tested on both examples and 3 fixtures; an import of the repo with an unknown alias is reported since 2026-12-23, tuned on 12 public repos. The same imports as before its last change on 33 repos. It does not read `.vue` files, nor folders called `build` or `dist` |
| CLI `check`, `init`, adapter resolution | cli | Tested; installed from tarballs with npm and pnpm. The plan that `init` drafted is in use in three repos |
| CI job that runs `check` on every pull request | `install` + templates | Tested. 118 runs on GitHub Actions in the team's app: 116 passed, 2 were cancelled. `install` writes its workflow; not tried with npm, yarn or bun, nor on pull requests from forks |
| `sync`: the rules and notes index in `AGENTS.md`, `.reins/core/`, skills and agents, equal to the installed version | cli | Tested. It kept the team's app up to date from 0.15.0 to 0.27.1, and `check` says in CI when a file is behind |
| Comparison base: the branch start from git's reflog (newest merge base with the branch it came from), `base:` in `architecture.yml`, warnings for a missing `REINS_BASE`/`base:`, `resume --base`, `init`/`sync` suggest `base:` | cli (+ core config, integrity `since`) | Tested on temporary repos with git 2.54 (staging, feature branch, merge of newer staging, rebase, branch from its own remote, CI). In the team's app since 2026-11-12, with 58 changes merged |
| `impact`: who imports a file, in which domains, and the level that a change needs | core + cli | Tested; pure core function over the `check` graph, no new dependency. In the team's app since 2026-11-11, by hand and behind `triage --files`. In ten small cases (`pnpm bench:impact`) it finds 11 of the 12 files affected, the other is two imports away, and five that import the file but not what changed |
| `review --map`: architecture map comment on pull requests (model and Markdown in core, base graph through a git worktree and adapter `prepareCheckout`, CI step in both workflows) | core + cli + adapter-js + templates | Every one of the 51 pull requests opened in the team's app since 2026-11-12 has its map, edited in place. Tested: snapshots equal the three examples, temp-repo CLI tests, base = HEAD gives no edges on pnpm-style workspaces; Mermaid checked on GitHub in the dark theme only (P13); the CI step ran on a real PR (2026-11-09: comment posted, edited in place on the next push; P14); one frame per adapter in a plan with several (2026-11-10): tested, and run locally on a Rails + Inertia fixture, not yet seen rendered on GitHub; forks, the `reins:no-map` label, the light theme and a structural-change comment are still unverified; the map-skipped limit is an assumption |
| Notes drafted from the import graph (`init`, `notes new`) | core + cli | Tested on both examples. Three repos have their notes in use: 31, none still a draft |

## Experimental

Experimental doesn't mean broken: every piece here is tested, and most are used every day. It means that one of the three answers is missing. They are grouped by the one that is.

### Two weeks of use

They work. What is missing is time in the team's app, with the version that brings them.

| Piece | Package | Evidence so far | What is missing |
| --- | --- | --- | --- |
| Pre-commit hook: `check --staged` (what is staged, not the disk), and the line `install` adds to Husky, lefthook or overcommit | cli + templates | Written again on 2026-12-23: the one before read the disk, and let violations in. Tested with real commits in 61 situations. The old hook had been in the team's app since 2026-11-11 | Two weeks with the new hook. Windows, Git LFS, Yarn Plug'n'Play and a git app |
| What `check` says that it did not look at: layers and domains without files, imports it can't follow. Agents' worktrees left out | cli + adapters/js | New on 2026-12-23, tested; tuned on 33 repos, 12 of them public | Two weeks, with few warnings that ask for nothing |
| The record of what `check` catches (`caught.log`) | cli | New on 2026-12-23, tested | Two weeks |
| `triage --files`: the task's level, measured from the files it touches; each task anchored to its start commit; doctor and resume per task; `triage.log` cleaned by `resume` | core + cli | Yes (2026-11-08, backlog A2), tested on temporary repos. In real sessions, 22 measures outside this repo | Changed in 0.21.0, and the team's app has that version since 2026-12-17: 24 changes with it |
| Permissions asking before `git commit`/`git push` | cli (`sync`) | Tested. Claude Code never commits or pushes by itself in any of its five modes (P2). It can still be bypassed: branch protection and CI are the guarantee | The team's app has it since 2026-12-17: two weeks and 24 changes |
| Gitignored generated files (`.claude/`): never an integrity finding; `sync --local`, added by `sync` to package.json's `prepare` (`postinstall` with yarn) | cli (`sync`, `check`) | Yes (2026-11-13), tested on temporary repos and on a copy of the team's app; install scripts checked with npm 11, pnpm 11, yarn 4 and bun 1.3. In another repo its hooks stayed on disk in branches without reins, and failed 1,060 times without a word: fixed on 2026-12-23 (P18) | Two weeks since that fix. Windows `cmd` |
| Codex hooks: `.codex/hooks.json` (notes on shell commands and `apply_patch` edits, edit reminder, impact warning, notebook at session start), on with a `.codex/` folder or `--codex` | cli | Written from the docs on 2026-11-15 (0.18.0). Run with the real Codex on 2026-12-23, nothing arrived; fixed, and its 29 checks pass (P16) | Two weeks of use |
| `impact --export <name>`: importers filtered by the export they use (names, namespace members), plus a second hop through the exports that carry the change (`exportsCarrying`, TypeScript parser); "maybe loaded by" from `dynamicLoads` | core + cli + adapter-js | Yes (2026-12-20), tested; measured on `pnpm bench:impact --export` (10 fixture cases): 12/12 found, 0 false positives (before: 10/12, 5). Only adapter-js answers names and the second hop | Use: it came in 0.30.0, and no repo but this one has it yet |
| `review --executor opencode`: AI review, two passes (find, verify) plus the edge pass, incremental per push, one summary comment, CI step | cli + templates | Phases 1a and 1b (2026-12-07), tested against a fake opencode that replays JSON events (no model, no network); inline comments, `suggestion` blocks, thread resolution (workflow `jq` filters run on sample data) and `--findings` tested; the `pr-feedback` skill has not been run by an agent. `install --review` tested on temporary repos and on a copy of a team's workflow (only the step added, still valid YAML). Run in CI with Anthropic (Claude Haiku) on this repo's PRs #2 and #3 (2026-12-07/08): summary, inline comments, threads resolved; measured on real-bug and seeded PRs against plain Haiku and CodeRabbit ([proposal](proposals/ai-review.md), 3.5–3.7). opencode from the Actions cache (0.23.0): cache restored and no npm install seen in CI on PR #4 (2026-12-09); the 5-minute install limit, a PR pinning another version and `install --review` upgrading a real consumer workflow are tested, not yet seen in CI. `install --review --provider openai|google|groq` and other providers set by hand are not yet run end to end (backlog A14) | On in the team's app since 2026-12-16: two weeks and 24 changes. The open points of its [proposal](proposals/ai-review.md) |

### The comparison with and without reins

They promise that the agent works better, so the same real tasks have to go better with them. One comparison answers for all of them together. One task is done, and it decides nothing yet (P17).

| Piece | Package | Evidence so far | What is missing |
| --- | --- | --- | --- |
| Notes reach the agent whole: a hook on reads, edits, searches and shell commands, with one record per agent, also in git worktrees; purpose and traps at session start; `note-size` | core + cli (`notes --hook`, `resume --hook`, `doctor`) | Tested, with a random-agent property test. The 41 checks with the real Claude Code pass, and 0.30.0 fails 22: it lost every long note (P15). In real sessions outside this repo the hooks answered 66 times, in five repos | Two weeks, and the comparison |
| Notes before exploring: `triage "<reason>"` without files suggests notes (word matching), `--files` prints them, purpose in the AGENTS.md index, `note-uncovered` | core + cli + rules | Tested (0.17.0). With the title of 25 past changes it suggested a right note in 21, and the first one was right in 17; always the most used note would be right in 14 (P18) | The comparison |
| Shell edits and notes: `shellPaths` reads inline code (`python -c`), glued redirections, new files, patterns (`src/*.js`) and variables set in the command; AGENTS.md rule; doctor `note-unseen` (blocks `progress close`) | core + cli + rules | Yes (2026-11-17), tested. In this repo's sessions, notes came with inline code 15 times, with redirections 13 and with `sed -i` 8; outside it, only with commands that read | The comparison |
| Guards against skipping reins: notes hook on `Bash` (paths a command names), one reminder before the first edit of a session with no measured level (`session:` on triage lines), `progress new` warning, triage next-step line | cli + core | Yes (2026-11-14, backlog A6, 0.18.0), tested | Agents following it: the edit reminder came 7 times in real sessions, and 2 were followed |
| Impact warning in the notes hook (`impact --map` built in the background at session start) | cli | Tested, also with the real Claude Code and Codex. In real sessions it came 36 times and the agent measured its change after 5. Since 2026-12-23 it comes once per level, not once per file (P18) | Two weeks with the new timing, and the comparison |
| `resume` + `SessionStart` hook (notebook, and purpose and traps of the notes, back after a compaction) | cli | Yes (phase 10), tested; verified with Claude Code (P9, P15) and Codex (P16) | Two weeks, and the comparison |
| One notebook per task (several tasks and sessions on a branch): `progress new <task>`/`close`/`--task`, claim by session, read view and cleanup in `resume` | core + cli + policy | Phase 1 (2026-11-08), tested on temporary repos; session id verified (P11). In this repo, 12 notebooks from 5 sessions on one branch | Use: outside this repo, 2 notebooks. The comparison |
| `progress close` enforces the done steps: every item done or dropped, flagged module notes updated (`--notes-ok "<why>"` to override, reason recorded) | cli + done skill + policy | Yes (2026-11-09, 0.11.0), tested on a temp repo: open items, a flagged note, `--notes-ok` | Use, and the comparison |
| The task's state in the output: `resume` measures an untriaged branch, `progress close` without a notebook (`status:closed` in triage.log), "Ready to close" from `check`/`doctor`, doctor `domain-uncovered` and its `scope` warning | core + cli + done skill | Yes (2026-11-17, DEV-8914 feedback), tested on temporary repos | Agents following it: "Ready to close" was shown 12 times outside this repo, and 1 task was closed |
| `doctor` | core + cli | Tested with simulated logs, notebooks and diffs. Run 73 times in real sessions outside this repo | The comparison, and fewer warnings that ask for nothing |
| Doctor note rules: `note-missing` (also every domain without a note when `architecture.yml` changed, 0.13.0), `note-outdated`, `note-draft`, `note-size` | core + cli | Yes (phase 10), tested | The comparison |
| Templates: AGENTS.md, policies, notebook, skills, agents, pre-commit hook | templates | Shipped inside `reins`. It is text, and an agent may ignore it | The comparison |

### A team that uses them

| Piece | Package | Evidence so far | What is missing |
| --- | --- | --- | --- |
| `next-server-client` rule (optional, Next) | adapters/js | Tested. In use in one Next app, by one person | A Next app where several people work |
| `adapter-rails`: constant references (Prism, no Ruby needed), `require_relative`, associations, Inertia pages, preset `rails` | adapters/rails | Yes (2026-11-10, 0.14.0), tested on a fixture and, without Inertia, on a real Rails 8.1 app (4440 files, 1.5 s, one file spot-checked by hand). Not yet tried on a real Inertia app. Blind spots (run-time lookups, views, inherited constants) are listed in its README; `init` domains for Rails only cover `packs/`, `engines/`, `app/domains/` | A team that uses it, and a real Inertia app |
| `adapter-rust`: module tree from Cargo crate roots, `use` trees and paths (own tokenizer, no dependency), presets `cargo` and `tauri` | adapters/rust | Yes (2026-11-14, 0.18.0), tested on fixtures (workspace, Tauri) and on a real Tauri app (Lingora: 42 Rust files, 70 ms; `init` + `check` with `adapters: [js, rust]`; cycles and several edges checked by hand). Blind spots (`#[cfg]`, generated modules, `pub use` of items) are listed in its README | A team that uses it |
| React Native and Expo in `adapter-js`: detected from `package.json` (`react-native` or `expo`; `expo-router` picks its preset), presets `react-native` and `expo-router`, platform files (`.ios`, `.android`, `.native`, `.web`) resolved with every variant linked, `ios/` and `android/` skipped | adapters/js | Yes (2026-12-17), tested on a fixture, and `init` + `check` run on two open-source apps without installing them: Bluesky social-app (`react-native`, 2855 files, 14908 edges; every platform file reached except ones the app itself never imports) and obytes' Expo Router template (`expo-router`, 110 files). Aliases from `babel-plugin-module-resolver` are not read: they show as unresolved imports until declared in tsconfig/jsconfig `paths` | A team that uses it |
| Node servers in `adapter-js`: detected from `package.json` (`@nestjs/core` → `nest`; `express`, `fastify`, `koa`, `hono`, `@hapi/hapi`, `restify` → `node-api`), presets `node-api` (layers by folder) and `nest` (layers by file name, a domain per module folder) | adapters/js | Yes (2026-12-18), tested; `init` + `check` run on two open-source servers without installing them: hagopj13/node-express-boilerplate (`node-api`, 51 files, 4 left outside the layers, found a real `config` → `models` import) and lujakob/nestjs-realworld-example-app (`nest`, 36 files, 0 outside, 5 module domains). Monorepos with a frontend and a backend get one preset for the whole repo | A team that uses it |
| Several adapters in one repo (`adapters: [js, rust]`): graphs merged, each adapter's rules on its own graph, one baseline; `sync` migrates `adapter: js` | core + cli | Yes (2026-11-09, 0.12.0), tested with two fake adapters and, since 2026-11-10, with `js` + `rails` on a temporary Rails + Inertia repo (Rust is next, piloted on a Tauri repo) | A team with such a repo |
| `init` knows no language: each preset declares sources, tests, index files and ignored kinds; `init` drafts one plan for several adapters; preset `inertia-react` (Vite inside a Rails app) | cli + adapters | Yes (2026-11-10, 0.14.0), tested. `init --dry-run` gives byte-identical output before and after on both examples and 8 real JS/TS repos. The several-adapters draft and `inertia-react` were only run on a temporary Rails + Inertia repo | A team with such a repo |
| `init` on repos organized by routes: `(group)` look-through, lone pages left out (unless they own a folder elsewhere; one-file routes sharing a feature folder merged, 0.13.0), folders and loose files assigned to a route by imports, barrels resolved | cli + adapter-js | Tested on synthetic scenarios; not yet tried on real repos | Real repos |
| Notes for the parts of a module (`.reins/notes/<module>/<part>.md`), drafted by `init` for route domains; `note-layout` | core + cli | Tested. In use in this repo: `cli`, `core` and `adapter-js` | A team's repo |
| Cursor: runs the `.claude/settings.json` hooks; `sync` adds a no-op `sessionStart` to `.cursor/hooks.json`; session id from `CURSOR_CONVERSATION_ID` | cli | Yes (2026-11-08), tested; verified by hand in Cursor 3.29.9 (P12, few runs) | Someone who works in Cursor for two weeks, compactions included |
| `reins setup`: the installer (stack and package manager detected, asks before each step, installs the packages and a hook tool when there is none, then `install` and `init`; `--yes`, `--dry-run`, `--skip-hook-tool`; `--adapters` and `--package-manager` correct the detection; the `packageManager` field wins over lockfiles, and two package managers' lockfiles get a warning) | cli | Yes (2026-12-18), tested; run with `--yes` on two open-source repos: basecamp/once-campfire (Rails, no `package.json`: created, lefthook installed and wired) and node-express-boilerplate (Yarn 1, existing Husky; the machine's Yarn 4 migrated it to Plug'n'Play, which showed that the adapters' peer `@agentreins/core` must be declared and, later, that setup must run Yarn 1 itself in a Yarn 1 repo: fixed, tested with scripted commands). The pickers (languages, package manager, hook tool, go ahead, preselected with what it found) are tested with scripted answers and driven once in a pseudo-terminal (arrows, space, Enter, Ctrl+C); not yet tried by a person. overcommit: `reins install`'s `Reins` hook tried with overcommit 0.76.0 (2026-12-18): it needs both signatures, then it runs, blocks on failure and passes on success; `setup` signing it is tested with scripted commands only. The AI review question runs `reins install --review --provider <name>` (tried after `reins install` in a scratch repo, 2026-12-18) and offers `gh secret set`, tested with scripted commands only | Three repos installed with it, and a person who answers its questions |
| Skills `notes`, `arch`, `agent` and `check --coverage` | templates + cli | Yes, tested; each skill run once with Claude Code (haiku); in real use, `notes` in three repos, `arch` in three and `check --coverage` in three | What they leave has to be in use in three repos: the notes are, the plan that `arch` reviewed is in one |
| Skill `skill` (`/reins-skill`) | templates | Written on 2026-12-11. An agent followed it on 2026-12-23 and left a skill in its place, with nothing out of date (`scripts/verify/cc-pieces.mjs`) | A team that uses it |

Known limits of `init` on repos organized by routes:

- Inside a folder organized by feature, a subfolder joins the domain with 2/3 of its imports; the other imports are frozen in the baseline as violations (the report counts them).
- Directly under a layer root (`src/components/`), a component used by a single route today is still assigned to it; when a second route imports it, `check` fails until someone moves it or edits `architecture.yml`.
- Route folders are measured in files, not size: a route with one large `page.js` that owns no folder elsewhere is left out.
- Only when there is no `features/*` or `modules/*` folder: mixed repos get nothing from this.
- Barrels are read as text: named imports and `export … from` re-exports are resolved; default and namespace imports, `require` and dynamic `import()` of a barrel count as using everything behind it. Only `index.*` files are considered barrels.

### A fix

| Piece | Package | Evidence so far | What is missing |
| --- | --- | --- | --- |
| Imports between the packages of a monorepo whose `package.json` points to its build (`"main": "dist/index.js"`) | adapters/js | `check` does not follow them, and nothing says so: in Excalidraw's repo, none of 920. It follows them when `package.json` points to the source, or with the package in the root `tsconfig.json` `paths` | To follow them to their source |

### Keep, simplify or drop

Hardly used outside this repo in five weeks (P18).

| Piece | Package | Evidence so far | Use |
| --- | --- | --- | --- |
| `scope` | cli | Tested | Run once. `triage --files` says almost the same |
| Stale notes: doctor `note-dead-paths`, `note-dead-refs`; `notes stale`; `/reins-notes review` | core + cli + skill | Rules and ranking tested; thresholds none; an agent followed the review skill on 2026-12-23 and fixed what was old in a note, no more (`scripts/verify/cc-pieces.mjs`) | `notes stale`, never run |
| `audit` (local backlog) and `review` (the prompt to review a diff) | core + cli | Yes (phase 7), tested | `audit`: 3 runs, in one repo. `review`: 7, in two |

## Repo tooling

| Piece | Status |
| --- | --- |
| `scripts/lint.mjs` (syntax, import boundaries, AGENTS.md rules, mermaid diagrams GitHub can render, package metadata) | stable, tested |
| `scripts/rename-scope.mjs` | stable, tested |
| `scripts/pack.mjs` (`pnpm pack:all`) | used by the end-to-end scripts in `scripts/verify/` |
| `scripts/self-check.mjs` (`pnpm self-check`) | stable; in CI; checks this repo with dependency-cruiser alone and with `reins check` |
| `.reins/architecture.yml` of this repo | `cli` > `adapters` > `core`, no cycles, adapters use only the core contract |
| `.github/workflows/ci.yml` | runs on GitHub on every push and pull request |
| `site/` landing page + `.github/workflows/pages.yml` (GitHub Pages, plain HTML, no build step) | deployed at [fredarcito.github.io/reins](https://fredarcito.github.io/reins/) |

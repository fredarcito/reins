# Status

Each piece is either:

- **stable**: enforced by a tool and covered by tests.
- **experimental**: depends on the agent reading or writing files, or on tool behavior that is not verified (see [`VERIFIED.md`](VERIFIED.md)).

Version 0.15.0, on npm as `@agentreins/cli`, `@agentreins/core`, `@agentreins/adapter-js` and `@agentreins/adapter-rails`. Nothing is measured yet: the [pilot](team-adoption.md) is how we find out what pays off.

| Piece | Package | Planned status | Built |
| --- | --- | --- | --- |
| Adapter contract (`detect`, `graph`, `validateAdapter`, `validateEdges`) | core | stable | Yes (phase 2), tested |
| `architecture.yml` loader and validation | core | stable | Yes (phase 2), tested |
| `check`: `layer-direction`, `domain-boundary`, `no-cycles`, baseline, integrity | core | stable | Engine yes (phase 2), tested; no command until phase 4 |
| Reports (text and JSON) | core | stable | Yes (phase 2), tested |
| `adapter-js`: detect, aliases, graph, presets | adapters/js | stable | Yes (phase 3), tested on both examples and 3 fixtures |
| `next-server-client` rule (optional, Next) | adapters/js | stable | Yes (phase 3), tested |
| `adapter-rails`: constant references (Prism, no Ruby needed), `require_relative`, associations, Inertia pages, preset `rails` | adapters/rails | experimental | Yes (2026-11-10, 0.14.0), tested on a fixture and, without Inertia, on a real Rails 8.1 app (4440 files, 1.5 s, one file spot-checked by hand). Not yet tried on a real Inertia app. Blind spots (run-time lookups, views, inherited constants) are listed in its README; `init` domains for Rails only cover `packs/`, `engines/`, `app/domains/` |
| `adapter-rust`: module tree from Cargo crate roots, `use` trees and paths (own tokenizer, no dependency), presets `cargo` and `tauri` | adapters/rust | experimental | Yes (2026-11-14, 0.18.0), tested on fixtures (workspace, Tauri) and on a real Tauri app (Lingora: 42 Rust files, 70 ms; `init` + `check` with `adapters: [js, rust]`; cycles and several edges checked by hand). Blind spots (`#[cfg]`, generated modules, `pub use` of items) are listed in its README |
| `init` knows no language: each preset declares sources, tests, index files and ignored kinds; `init` drafts one plan for several adapters; preset `inertia-react` (Vite inside a Rails app) | cli + adapters | experimental | Yes (2026-11-10, 0.14.0), tested. `init --dry-run` gives byte-identical output before and after on both examples and 8 real JS/TS repos. The several-adapters draft and `inertia-react` were only run on a temporary Rails + Inertia repo |
| CLI `check`, `init`, adapter resolution | cli | stable | Yes (phase 4), tested; installed from tarballs with npm and pnpm |
| Git pre-commit hook and CI job running `check` | templates + `install` | stable | Yes (phase 8); hook and CI steps verified end to end locally; not yet run on GitHub |
| `doctor` | core + cli | experimental | Yes (phase 5), tested with simulated logs, notebooks and diffs |
| Codex hooks: `.codex/hooks.json` (notes on shell commands and `apply_patch` edits, edit reminder, notebook at session start), on with a `.codex/` folder or `--codex` | cli | experimental | Yes (2026-11-15, backlog A7, 0.18.0), tested with hand-built payloads only; **never run with Codex** (VERIFIED) |
| Guards against skipping reins: notes hook on `Bash` (paths a command names), one reminder before the first edit of a session with no measured level (`session:` on triage lines), `progress new` warning, triage next-step line | cli + core | experimental | Yes (2026-11-14, backlog A6, 0.18.0), tested with hand-built hook payloads, and the Bash notes seen live in Claude Code (VERIFIED, 1 run); the edit reminder only with hand-built payloads |
| `triage`: each task anchored to its start commit; doctor and resume per task; `triage.log` cleaned by `resume` | core + cli | experimental | Yes (2026-11-08, backlog A2), tested on temporary repos; not yet tried on a real long-lived branch |
| `sync`, `notes`, `scope` | cli | experimental | Yes (phase 6), tested; notes hook verified with Claude Code (2/2) |
| Comparison base: the branch start from git's reflog (newest merge base with the branch it came from), `base:` in `architecture.yml`, warnings for a missing `REINS_BASE`/`base:`, `resume --base`, `init`/`sync` suggest `base:` | cli (+ core config, integrity `since`) | experimental | Yes (2026-11-11), tested on temporary repos with git 2.54 (staging, feature branch, merge of newer staging, rebase, branch from its own remote, CI); not yet tried on the repo that reported it |
| Several adapters in one repo (`adapters: [js, rust]`): graphs merged, each adapter's rules on its own graph, one baseline; `sync` migrates `adapter: js` | core + cli | experimental | Yes (2026-11-09, 0.12.0), tested with two fake adapters and, since 2026-11-10, with `js` + `rails` on a temporary Rails + Inertia repo (Rust is next, piloted on a Tauri repo) |
| `impact` | core + cli | experimental | Yes (2026-11-06), tested; pure core function over the `check` graph, no new dependency |
| Cursor: runs the `.claude/settings.json` hooks; `sync` adds a no-op `sessionStart` to `.cursor/hooks.json`; session id from `CURSOR_CONVERSATION_ID` | cli | experimental | Yes (2026-11-08), tested; verified by hand in Cursor 3.29.9 (P12, few runs); compaction in Cursor not covered |
| Impact warning in the notes hook (`impact --map` built in the background at session start) | cli | experimental | Yes (2026-11-08), tested; background build checked by hand; not yet seen changing a real agent's behavior |
| Templates: AGENTS.md, policies, notebook, skills, agents, pre-commit hook | templates | experimental | Written (phase 6); shipped inside `reins` |
| Notes delivered by `PreToolUse` hook | cli (`notes --hook`) | experimental | Yes (phase 6); on `Read` and edits, once per session; verified 2/2. `Grep`/`Glob` (folder → its notes) added 0.17.0, tested, not yet run in Claude Code |
| Notes before exploring: `triage "<reason>"` without files suggests notes (word matching), `--files` prints them, purpose in the AGENTS.md index, `note-uncovered` | core + cli + rules | experimental | Tested (0.17.0); matching quality not yet measured on a real repo |
| Shell edits and notes: `shellPaths` reads inline code (`python -c`), glued redirections and new files; AGENTS.md rule; doctor `note-unseen` (blocks `progress close`) | core + cli + rules | experimental | Yes (2026-11-17), tested; not yet seen in a real session |
| Gitignored generated files (`.claude/`): never an integrity finding; `sync --local`, added by `sync` to package.json's `prepare` (`postinstall` with yarn) | cli (`sync`, `check`) | experimental | Yes (2026-11-13), tested on temporary repos and on a copy of repvue-employer; install scripts checked with npm 11, pnpm 11, yarn 4 and bun 1.3; Windows `cmd` not tried |
| Permissions asking before `git commit`/`git push` | cli (`sync`) | experimental | Yes (2026-12-07, was `deny` since phase 6), written by `sync`; `ask` not tested in every permission mode (P2) |
| The task's state in the output: `resume` measures an untriaged branch, `progress close` without a notebook (`status:closed` in triage.log), "Ready to close" from `check`/`doctor`, doctor `domain-uncovered` and its `scope` warning | core + cli + done skill | experimental | Yes (2026-11-17, DEV-8914 feedback), tested on temporary repos; not yet seen in a real session |
| `audit`, `progress`, `review` | core + cli | experimental | Yes (phase 7), tested; `progress` fuzzed with 500 random edit sequences |
| `review --executor opencode`: AI review, two passes (find, verify) plus the edge pass, incremental per push, one summary comment, CI step | cli + templates | experimental | Phases 1a and 1b (2026-12-07), tested against a fake opencode that replays JSON events (no model, no network); inline comments, `suggestion` blocks, thread resolution (workflow `jq` filters run on sample data) and `--findings` tested; the `pr-feedback` skill has not been run by an agent. `install --review` tested on temporary repos and on a copy of repvue-employer's workflow (only the step added, still valid YAML). Run in CI with Anthropic (Claude Haiku) on this repo's PRs #2 and #3 (2026-12-07/08): summary, inline comments, threads resolved; measured on real-bug and seeded PRs against plain Haiku and CodeRabbit ([proposal](proposals/ai-review.md), 3.5–3.7). opencode from the Actions cache (0.23.0): cache restored and no npm install seen in CI on PR #4 (2026-12-09); the 5-minute install limit, a PR pinning another version and `install --review` upgrading a real consumer workflow are tested, not yet seen in CI. `install --review --provider openai|google|groq` and other providers set by hand are not yet run end to end (backlog A14) |
| `install` in a consumer repo | cli | experimental | Yes (phase 8), tested; end-to-end with Husky |
| `notes new`: note drafted from the import graph | core + cli | experimental | Yes (phase 10), tested on both examples |
| `review --map`: architecture map comment on pull requests (model and Markdown in core, base graph through a git worktree and adapter `prepareCheckout`, CI step in both workflows) | core + cli + adapter-js + templates | experimental | Yes (2026-11-08), tested: snapshots equal the three examples, temp-repo CLI tests, base = HEAD gives no edges on pnpm-style workspaces; Mermaid checked on GitHub in the dark theme only (P13); the CI step ran on a real PR (2026-11-09: comment posted, edited in place on the next push; P14); one frame per adapter in a plan with several (2026-11-10): tested, and run locally on a Rails + Inertia fixture, not yet seen rendered on GitHub; forks, the `reins:no-map` label, the light theme and a structural-change comment are still unverified; the map-skipped limit is an assumption |
| Skills `notes`, `arch`, `agent` and `check --coverage` | templates + cli | experimental | Yes, tested; each skill run once with Claude Code (haiku) |
| Skill `skill` (`/reins-skill`) | templates | experimental | Written 2026-12-11; not yet run with an agent |
| `resume` + `SessionStart` hook (notebook and notes back after a compaction) | cli | experimental | Yes (phase 10), tested; verified with Claude Code (P9) |
| One notebook per task (several tasks and sessions on a branch): `progress new <task>`/`close`/`--task`, claim by session, read view and cleanup in `resume` | core + cli + policy | experimental | Phase 1 (2026-11-08), tested on temporary repos; session id verified (P11); not yet tried with real parallel Claude Code sessions |
| `progress close` enforces the done steps: every item done or dropped, flagged module notes updated (`--notes-ok "<why>"` to override, reason recorded) | cli + done skill + policy | experimental | Yes (2026-11-09, 0.11.0), tested on a temp repo: open items, a flagged note, `--notes-ok` |
| Doctor note rules: `note-missing` (also every domain without a note when `architecture.yml` changed, 0.13.0), `note-outdated`, `note-draft`, `note-size` | core + cli | experimental | Yes (phase 10), tested |
| Stale notes: doctor `note-dead-paths`, `note-dead-refs`; `notes stale`; `/reins-notes review` | core + cli + skill | experimental | Rules and ranking tested; thresholds none; the review skill untested with an agent |
| Notes for the parts of a module (`.reins/notes/<module>/<part>.md`), drafted by `init` for route domains; `note-layout` | core + cli | experimental | Tested; not yet tried on a real repo |
| React Native and Expo in `adapter-js`: detected from `package.json` (`react-native` or `expo`; `expo-router` picks its preset), presets `react-native` and `expo-router`, platform files (`.ios`, `.android`, `.native`, `.web`) resolved with every variant linked, `ios/` and `android/` skipped | adapters/js | experimental | Yes (2026-12-17), tested on a fixture, and `init` + `check` run on two open-source apps without installing them: Bluesky social-app (`react-native`, 2855 files, 14908 edges; every platform file reached except ones the app itself never imports) and obytes' Expo Router template (`expo-router`, 110 files). Not yet used by a team. Aliases from `babel-plugin-module-resolver` are not read: they show as unresolved imports until declared in tsconfig/jsconfig `paths` |
| `init` on repos organized by routes: `(group)` look-through, lone pages left out (unless they own a folder elsewhere; one-file routes sharing a feature folder merged, 0.13.0), folders and loose files assigned to a route by imports, barrels resolved | cli + adapter-js | experimental | Tested on synthetic scenarios; not yet tried on real repos |

Known limits of `init` on repos organized by routes:

- Inside a folder organized by feature, a subfolder joins the domain with 2/3 of its imports; the other imports are frozen in the baseline as violations (the report counts them).
- Directly under a layer root (`src/components/`), a component used by a single route today is still assigned to it; when a second route imports it, `check` fails until someone moves it or edits `architecture.yml`.
- Route folders are measured in files, not size: a route with one large `page.js` that owns no folder elsewhere is left out.
- Only when there is no `features/*` or `modules/*` folder: mixed repos get nothing from this.
- Barrels are read as text: named imports and `export … from` re-exports are resolved; default and namespace imports, `require` and dynamic `import()` of a barrel count as using everything behind it. Only `index.*` files are considered barrels.

## Repo tooling

| Piece | Status |
| --- | --- |
| `scripts/lint.mjs` (syntax, import boundaries, AGENTS.md rules, mermaid diagrams GitHub can render, package metadata) | stable, tested |
| `scripts/rename-scope.mjs` | stable, tested |
| `scripts/pack.mjs` (`pnpm pack:all`) | used by the end-to-end scripts in `scripts/verify/` |
| `scripts/self-check.mjs` (`pnpm self-check`) | stable; in CI; checks this repo with dependency-cruiser alone and with `reins check` |
| `.reins/architecture.yml` of this repo | `cli` > `adapters` > `core`, no cycles, adapters use only the core contract |
| `.github/workflows/ci.yml` | written, never run on GitHub |
| `site/` landing page + `.github/workflows/pages.yml` (GitHub Pages, plain HTML, no build step) | deployed at [fredarcito.github.io/reins](https://fredarcito.github.io/reins/) |

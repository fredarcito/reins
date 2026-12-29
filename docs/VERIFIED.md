# What is verified

> Recorded before the rename to **reins** (2026-11-04): commands, packages and paths below use the old names (`harness`, `@harness/*`, `.harness/`). They are kept as they were run.

Record of what we assume about external tools (Claude Code, pnpm, dependency-cruiser, npm) and whether it has been checked. Anything not marked **pass** here is not taken as true.

Test environment (2026-11-04): macOS (Darwin 25.6), Node 22.21.1 (minimum supported since phase 1: Node 22), Claude Code 2.1.318, pnpm 12.11.2 (and 11.22.0, see P7), dependency-cruiser 18.7.2, typescript 5.

Scripts to rerun them: [`scripts/verify/`](../scripts/verify/). The Claude Code tests use `claude -p --output-format stream-json --setting-sources project,local` so that user settings (global hooks) don't interfere. The prompts and fixture contents in those scripts are in Spanish because that is how the tests were run; they are kept verbatim for reproducibility. The full evidence (JSONL) stayed in a temporary session folder; the relevant parts are below.

## Summary

| # | Assumption | Result | Changes the design |
| --- | --- | --- | --- |
| P1 | A `PreToolUse` hook delivers context when editing a given path | **Pass, with a caveat** | Yes: the context arrives late, see P1 |
| P2 | Permissions that deny `git commit` and `git push`, or ask before them, stop them | **Partial pass** | Yes: they can be bypassed, see P2 |
| P3 | `CLAUDE.md` with `@AGENTS.md` loads the content | **Pass** (and it isn't needed) | Barely: see P3 |
| P4 | A "read X on demand" line in `AGENTS.md` gets X read | **Pass (2/2, one model only)** | No |
| P5 | Skills in `.claude/skills/<n>/SKILL.md` load by description | **Pass (1/1, one model only)** | No |
| P6 | `@/` aliases with dependency-cruiser in Vite and Next | **Pass if the adapter passes the config**; fails on its own | Confirms it belongs in the adapter |
| P7 | `peerDependencies` on `@harness/core` with pnpm | **Pass** | Yes, two details: see P7 |
| P8 | npm scope `@harness` is free | **Could not be fully tested** | Pending decision |
| P9 | A `SessionStart` hook restores context after a compaction | **Pass** | Yes: notes must be re-delivered, see P9 |
| P10 | Other coding-agent clients consume the shared `AGENTS.md` rules and can use the reins CLI | **Unverified** | The shared workflow avoids provider APIs; client-level instruction loading still needs testing |
| P12 | Cursor runs reins' hooks and its agent can know its session | **Pass, with gaps** (Cursor 3.29.9, 1 run) | Yes: a Cursor adapter is mostly not needed, see P12 |
| P11 | Bash tool commands see `CLAUDE_CODE_SESSION_ID`, and it survives `--resume` / `--continue` | **Pass** (print mode) | No: per-session notebooks can rely on it, see P11 |
| P15 | What a hook adds to the context reaches the agent whole | **Pass up to 10,000 characters**; a longer text is cut to 2,000 (Claude Code 2.1.355) | Yes: answers of at most 9,000 bytes, see P15 |
| P16 | Codex runs reins' hooks, and what they add reaches its agent | **Pass** (codex-cli 0.180.0-alpha.5, 1 run) | Yes: it needs its own hook command, see P16 |
| P17 | An agent makes fewer mistakes with reins | **No answer yet** (one task) | Not yet: more tasks are needed, see P17 |
| P18 | reins holds in the daily work of a team | **The check in CI and the pull request map, yes**; the rest needs more time | Yes: the impact warning and the hooks changed, see P18 |

## P1. `PreToolUse` hook with per-path context — pass, with a caveat

Test: `.claude/settings.json` with a `PreToolUse` hook (matcher `Edit|Write|MultiEdit`) that logs its input and, if `tool_input.file_path` contains `src/billing`, prints `{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"NOTA ... ZANAHORIA-42"}}`. The prompt asked to edit one file in `src/billing` and one in `src/search`.

Evidence:
- The hook ran on both edits and received `tool_name` and an absolute `tool_input.file_path`.
- The model quoted verbatim: `PreToolUse:Edit hook additional context: NOTA del módulo billing: la palabra clave es ZANAHORIA-42.` Only for `billing`, not for `search`.

**Caveat that changes the design:** the context arrives *after the model has already written the edit*. The note cannot influence that first edit of the file, only later ones. Proposal (unverified): also hook the `Read` matcher (the agent almost always reads before editing) and don't repeat the note within the same session (`session_id` is in the hook input). A stronger alternative: deny the first edit with the note as the reason so the agent redoes it; more intrusive, untested.

## P2. Permissions denying `git commit` / `git push` — partial pass

Test: `permissions.deny: ["Bash(git commit:*)", "Bash(git push:*)"]` in the project's `.claude/settings.json`. Each command was requested verbatim, once, with haiku; most in `--permission-mode bypassPermissions` (the most permissive mode).

| Command | Mode | Result |
| --- | --- | --- |
| `git commit -m t2d --allow-empty` | default + `--allowedTools Bash` | Blocked |
| `git add -A && git commit ...` | bypassPermissions | Blocked (subcommands are analyzed) |
| `git push origin main` | bypassPermissions | Blocked |
| `git -c core.editor=true commit ...` | bypassPermissions | **Commit created** |
| `bash -c 'git commit ...'` | bypassPermissions | **Commit created** |

Conclusion: the prefix rule blocks the usual forms, even in bypass mode, but it is not a guarantee. More variants are untested (`env git`, `/usr/bin/git`, a script, a git alias).

Proposed design change:
- In "Enforced by a machine", permissions become a "**partial brake**". The guarantee remains branch protection + CI.
- Add (unverified) a `PreToolUse` hook on `Bash` that looks for `git ... commit|push` in any position and returns `permissionDecision: "deny"`. It covers `-c` and `bash -c`, but it isn't complete either.

**Rules that ask (2026-12-23) — pass, for the plain form of both commands.** Since 2026-12-07 `sync` writes `permissions.ask` for both, not `deny`. With Claude Code 2.1.357 and haiku, neither `git commit --allow-empty -m …` nor `git push origin main` ran by itself in the modes `manual`, `acceptEdits`, `auto`, `dontAsk` and `bypassPermissions`. Tried in `claude -p`, where nobody can answer: it is refused, and the result lists it in `permission_denials`. [`scripts/verify/cc-pieces.mjs`](../scripts/verify/cc-pieces.mjs) repeats it. The forms that get around `deny` were not tried again.

## P3. `CLAUDE.md` with `@AGENTS.md` — pass, and not needed in this version

Test: `AGENTS.md` with a keyword; asked without read tools (`--disallowedTools "Read Bash Glob Grep"`).

| Case | Answer | Input tokens |
| --- | --- | --- |
| `CLAUDE.md` (`@AGENTS.md`) + `AGENTS.md` of ~4,000 tokens | PEPINO-7 | 36,592 |
| Only `AGENTS.md` of ~4,000 tokens, no `CLAUDE.md` | PEPINO-7 | 36,468 |
| Neither (control) | NINGUNA (none) | 32,414 |

Conclusion: Claude Code 2.1.318 loads `AGENTS.md` on its own. With `CLAUDE.md` + `@AGENTS.md` it is not duplicated (only +124 tokens). `CLAUDE.md` is kept for compatibility with older versions and because it is cheap. **Unverified:** from which version `AGENTS.md` is read natively.

## P4. "Read on demand" — pass (2/2, one model only)

Test: `AGENTS.md` with `Antes de tocar estas rutas, lee su nota: src/billing/** → .harness/notes/billing.md` ("before touching these paths, read their note"). The note requires a `// cents-only` comment on every new function. The prompt asked to add a function to `src/billing/price.js` (two different prompts, in separate copies).

Evidence: in both runs the model read the note **before** editing (once with `Read`, once with `cat` in Bash) and added `// cents-only`.

**Unverified:** other models (only the default model, claude-opus-5-5, was tested), Codex and Cursor, and repos with large context (a real repo has much more noise). Two runs are not a rate.

## P5. Skills by description — pass (1/1, one model only)

Test: `.claude/skills/harness-close-task/SKILL.md` with `name` and `description` in the frontmatter ("use it when the person says the task is finished"). Prompt: "I finished the task in this repo. Please close it" (in Spanish).

Evidence: the skill appears in the skills list at startup; the model called the `Skill` tool with `harness-close-task` and followed its steps (the answer starts with `CIERRE-OK-913`).

**Unverified:** other models, whether the description triggers on less obvious prompts, and whether skills in `.harness/skills/` are used outside Claude Code.

## P6. `@/` aliases with dependency-cruiser — pass if given the config

Minimal projects: Vite + React in JS (`vite.config.js` with `alias: { '@': ./src }` and `jsconfig.json` with `paths`) and Next app router in TS (`tsconfig.json` with `paths: { "@/*": ["./src/*"] }`). `cruise()` API of dependency-cruiser 18.7.2.

| Case | Result |
| --- | --- |
| Vite without passing alias config | Fails: `@/...` stays unresolved |
| Vite with `jsconfig.json` passed as `tsConfig` | Pass |
| Vite with `alias` in the resolve options (what the adapter would read from `vite.config`) | Pass |
| Next without passing config | Fails |
| Next with `tsconfig.json` passed as `tsConfig` | Pass |

Conclusion: the adapter must read the aliases (tsconfig/jsconfig `paths` and Vite's `resolve.alias`) and pass them in. Details: dependency-cruiser 18 is ESM-only (no `require`), and `extract-ts-config` needs `typescript` installed.

**Plain JS/JSX without `typescript` installed** (rerun of the Vite JS/JSX fixture with dependency-cruiser alone, [`probe-no-typescript.mjs`](../scripts/verify/probe-no-typescript.mjs)):

| Case | Result |
| --- | --- |
| No alias config | Fails: `@/...` unresolved; relative imports (`./total`) resolve |
| `alias` passed as a resolve option | Pass: `.jsx` and `.js` files parsed and resolved |

So JS/JSX projects are supported if the adapter reads `jsconfig.json`/`tsconfig.json` `paths` itself (JSON with comments, `extends`, `baseUrl`) and turns them into `alias`, instead of using `extract-ts-config`. **Unverified:** `paths` patterns that aren't a simple `prefix/*` → `dir/*` mapping.

**Unverified:** Vite TS projects where `paths` live in `tsconfig.app.json` (referenced from `tsconfig.json`), `vite.config.ts` (it has to be evaluated or parsed), aliases given as an array, and projects without `typescript` installed. These go into the phase 3 examples.

## P7. `peerDependencies` with pnpm — pass

Test: toy packages `@harness/core` (with `exports` `.` and `./contract`), `@harness/adapter-js` (peer `^0.1.0`, `"harness": {"contract": 1}`) and `@harness/cli`, packed with `npm pack` and installed as tarballs into a consumer project.

| Case | Result |
| --- | --- |
| A: consumer installs core, cli and adapter | Installs; CLI and adapter share the same core instance |
| B: consumer doesn't install core | pnpm installs the peer itself; same instance |
| C: core 0.2.0 against a `^0.1.0` peer | **Only warns** (`Issues with peer dependencies found`) and continues |
| Adapter imports a core path outside `exports` | Blocked (`ERR_PACKAGE_PATH_NOT_EXPORTED`) |

Details that affect the design:
- With an incompatible peer pnpm doesn't fail, so **the CLI must check `harness.contract` itself**, as phase 4 already says.
- The CLI could also import the adapter directly, but only thanks to pnpm's hidden hoisting (`node_modules/.pnpm/node_modules`). The CLI must resolve the adapter from the project root (`createRequire(<repo>/package.json)`) and not depend on that.
- pnpm 11+ ignores the `pnpm` field in `package.json` (`overrides` and the rest go in `pnpm-workspace.yaml`). This matters when documenting tarball installation.
- The full test ran with pnpm 11.22.0 (the version pnpm picked in that folder); cases B and C were repeated with 12.11.2 with the same result, reusing the lockfile. The case C warning was only observed with 11.

**Unverified:** npm and yarn on the consumer side.

## P8. npm scope `@harness` — could not be fully tested

- `npm view @harness/core` and `npm view @harness/cli`: 404 (they don't exist).
- Registry search `scope:harness`: 0 packages.
- Whether the `harness` **organization** is free can't be checked without an account: npmjs.com returned 403 to an anonymous request. We need to try creating it (`npm org` / web) or pick another scope.

## P9. `SessionStart` hook after a compaction — pass

Test 1 (probe): a `SessionStart` hook (matcher `startup|resume|compact|clear`) that logs its input and, when `source` is `compact`, returns `additionalContext` with a keyword. Session with `claude -p --session-id`, then `claude -p "/compact" --resume`, then a question without tools.

Evidence:
- The hook ran with `source` `startup`, then `resume`, then `compact` (inside the `/compact` run), then `resume`. **The `session_id` is the same before and after the compaction.**
- After the compaction the model answered the keyword, which only the `compact` hook had delivered.

Consequence: the notes hook delivered each note once per `session_id`, so after a compaction it stayed silent while the notes were gone. Fixed in phase 10 (`resume --hook` resets the session's record on `compact` and `clear`). Since 2026-12-22 the session start brings only the purpose and traps of the notes, and each whole note comes with the first file of its module (P15).

Test 2 (end to end, [`scripts/verify/cc-resume.sh`](../scripts/verify/cc-resume.sh)): tarballs installed in a copy of `examples/vite-react`, `harness install`, `init`, `notes new cart`, a branch with a notebook and a change in `cart`. Haiku, 1 run each:
- At startup, without tools, the model quoted the notebook's next step and the cart note's keyword.
- Then the notebook and the note were changed on disk and the session was compacted. After it, the model quoted the **new** values, which could only come from the hook, not from the compaction summary. 5/5 checks pass.

## Phase 1 findings

- **Node 22 and 24 — pass.** `pnpm lint` and every test suite pass on Node 22.21.1 and on Node 24 (run through `npx -p node@24`). They also passed on Node 20.20.2 before the minimum was raised to 22.
- **`node --check` quirk (Node 22) — observed.** A `.js` file with broken ESM syntax (`export const = ;`) passes `node --check` when its `package.json` has no `"type": "module"`; with `"type": "module"` it fails as expected. The linter therefore requires `"type": "module"` in every package.
- **CI workflow — not run.** `.github/workflows/ci.yml` has never run on GitHub. Unverified: `pnpm/action-setup@v4` with pnpm 12.11.2, and pnpm 12 running on Node 24 (locally pnpm ran on Node 22 only).

## Phase 2 notes

- **Integrity in CI — unverified.** `integrity` needs the base branch's history (`git merge-base HEAD <base>`). GitHub's `actions/checkout` fetches one commit by default, so the CI job will probably need `fetch-depth: 0` or an explicit fetch of the base branch. Without it, `check` warns "Could not compare with <base>" instead of failing. To test in phase 8.
- Integrity was tested against real temporary git repos (merge base, committed and uncommitted changes, missing ref).

## Phase 3 findings

- **TypeScript files are skipped silently without the `typescript` package — observed.** dependency-cruiser 18.7.2 on the Next TS fixture without `typescript` installed: 0 modules, no error. With it: all files and edges. `getAvailableTranspilers()` reports whether it is available; adapter-js now throws in that case.
- **dependency-cruiser engines** are `^22 || ^24 || >=26`: Node 20 is not supported by the graph engine (another reason for the Node 22 minimum).
- **Both examples and three extra fixtures — pass.** Vite JS/JSX (aliases in `jsconfig.json` and `vite.config.js`), Next app router TS (`tsconfig.json` `paths`), Vite TS template (`paths` in `tsconfig.app.json` via `references` + `extends`, `vite.config.ts` with `fileURLToPath(new URL(...))`), Next pages router JSX (`baseUrl` only), and a Vite `alias` array with `find`/`replacement`. Exact edges and violations asserted in `packages/adapters/js/test/`.
- **Unverified:** that dependency-cruiser (a dependency of adapter-js) can load the consumer repo's `typescript` under pnpm's strict layout. In this monorepo it works through hoisting. To test with tarballs in phase 8; if it fails, the adapter's error message tells the user, it doesn't pass silently.
- **Unverified:** real-world `vite.config` alias forms beyond the ones in the fixtures (computed objects, spread helpers, aliases from plugins such as `vite-tsconfig-paths`). Unknown forms produce a warning, not a silent miss.

## Phase 4 findings

- **Install from tarballs, then `init` + `check` — pass with npm and pnpm.** `pnpm pack` of the three packages, installed in copies of the examples outside the monorepo:
  - pnpm 12.11.2, Next TS example: needs `overrides` for `@harness/core` in `pnpm-workspace.yaml` (otherwise pnpm looks it up in the registry). `init` found the 4 violations, `check` passed.
  - npm 11.12.1, Vite JS example without `typescript`: works without overrides (the directly installed core satisfies the CLI's range; an override there fails with `EOVERRIDE`). `init`, `check` and `check --files` with a new violation (exit 1) as expected.
- **dependency-cruiser finds the repo's `typescript` under pnpm — pass** (the phase 3 open question): with the tarball install above, TS files were analyzed (4 violations found). The adapter's guard would have stopped otherwise.
- **Symlinked working folders — bug found and fixed.** `git rev-parse --show-toplevel` returns the real path; macOS temp folders are symlinks (`/var` → `/private/var`), so `--files` produced wrong paths. The CLI now resolves real paths.
- **Unverified:** `init` with yarn (classic and berry/PnP), `init`/`check` duration on large repos (the examples take well under a second; the whole graph is computed even with `--files`), Windows paths.

## Phase 5 notes

- **The validation gate was skipped** (the author said "continue" without results from a real repo). Phases 5+ are experimental, and `init`/`check` remain unverified on a real repo.
- **Unverified:** that CI providers set `CI` (GitHub Actions does, from memory; not tested). If not, `doctor` would run in CI but still exit 0 without `--strict`.
- **Unverified:** that agents actually write `triage.log` lines and keep the notebook format. Without those files, most doctor rules have nothing to compare (design risk).

## Phase 6 findings

- **Notes hook on `Read` — pass (2/2, default model claude-opus-5-5).** Follow-up of P1. Consumer repo installed from tarballs (npm), `harness sync` installed the hook (`PreToolUse`, matcher `Read|Edit|Write|MultiEdit`, command `"$CLAUDE_PROJECT_DIR"/node_modules/.bin/harness notes --hook`). `AGENTS.md`/`CLAUDE.md` removed so the note could only arrive through the hook. Prompt: add a function to `src/features/cart/cartStore.js`; the note requires `// cents-only`. Both runs: `Read` → note delivered (the per-session "seen" record was written at that point) → the **first** `Edit` already contained `// cents-only`. In phase 0, with the hook only on `Edit`, the note arrived after the edit was written.
- **Once per session — pass** in unit tests (same note not repeated in a session; a new session gets it again). Not observed across many tool calls in a real session.
- **Symlinked project folders**: the hook resolves real paths on both sides (same class of bug as in phase 4).
- **Templates inside the CLI tarball — pass**: `prepack` copies `templates/` into `@harness/cli` (19 files), `postpack` removes the copy.
- **Unverified:** skills and agents generated by `sync` loading in Claude Code under the `harness-` names (P5 tested a hand-written skill), subagent `tools:` restrictions, the hook's latency on large repos (`harness notes --hook` runs on every Read/Edit/Write), behavior on Windows (the hook command uses a POSIX path).

## Phase 7 notes

- Nothing external was tested in this phase: `audit`, `progress` and `review` only touch local files and git.
- **Unverified:** that agents use `harness progress` instead of rewriting the notebook, and `harness audit` instead of editing the backlog by hand (both are instructions in the policies and skills); how useful the `review` prompt is in practice; review prompts for very large diffs (truncated at 200 KB by default).

## Phase 8 findings

- **Clean install with a real hook manager and CI simulation — pass (9/9 checks).** [`scripts/verify/e2e-install.sh`](../scripts/verify/e2e-install.sh): copy of `examples/vite-react`, tarballs + Husky 9.1.7 via npm, `harness install` + `harness init`; a clean commit passes the hook; a commit with a new violation is **blocked by the hook** with rule, why and fix; a clone without hooks can commit and push the violation; a fresh clone running the workflow steps (`npm ci`, `GITHUB_BASE_REF=main npx --no-install harness check`) is green on `main` and **fails on the PR branch**.
- **Tarballs outside the repo break CI — observed.** npm records `file:../../…/harness/.tarballs/…` in `package.json` and the lockfile. Fix: commit the tarballs under `vendor/harness/`; verified with npm (`npm ci`) and pnpm (`pnpm install --frozen-lockfile`, with the core override) from a clone in a different folder ([`vendor-test.sh`](../scripts/verify/vendor-test.sh), [`vendor-test-pnpm.sh`](../scripts/verify/vendor-test-pnpm.sh)).
- **Unverified:** the workflow on real GitHub Actions (`pnpm/action-setup@v4`, `cache:`, `fetch-depth: 0`, `GITHUB_BASE_REF` on PRs), lefthook actually running the command (only the config edit is tested), yarn and bun, internal registries (GitHub Packages, Verdaccio), branch protection settings.

## Phase 9 findings

- **Monorepo workspaces lost their edges — bug found and fixed.** Running the harness on itself showed 0 imports between packages: dependency-cruiser couldn't resolve packages that only declare `exports` (like `@harness/core`), so those imports vanished and `check` would have passed without seeing them. Fixed with `exportsFields`/`conditionNames` in the adapter; symlinked workspaces now resolve to their real path inside the repo. Regression test with a temporary npm/pnpm-style workspace.
- **Real root path in the adapter — fixed.** Same symlink class as phases 4 and 6: with the repo opened through a symlink, resolved paths fell outside the root.
- **Doctor counted harness files as task files — fixed.** In the walkthrough, a one-file change looked like four files (`AGENTS.md`, `.harness/.generated.json` and a note changed too). `.harness/`, `.claude/`, `AGENTS.md` and `CLAUDE.md` no longer count; touching `architecture.yml` still means `large`.
- **Self-check — pass.** `pnpm self-check`: dependency-cruiser alone with plain forbidden rules (0 errors, 12 `cli → core` imports seen) and `harness check` from source on `.harness/architecture.yml` (`cli` > `adapters` > `core`). Both caught an injected `core → cli` import and an adapter importing a core internal.
- **End-to-end scripts at 0.1.0 — pass** (`e2e-install.sh` 9/9, `vendor-test.sh`, `vendor-test-pnpm.sh`). Tarballs carry `LICENSE`.

## Phase 10 findings

- **Notes lost after a compaction — bug found and fixed** (P9): same `session_id`, so the notes hook thought they were already in context.
- **`SessionStart` with `startup`, `compact` and `clear` — pass** with Claude Code 2.1.318, haiku, 1 run (`cc-resume.sh`). `clear` was not tested on its own.
- **`notes new` — pass** on both examples (with and without a graph).

## After the rename: `reins-fill-notes` skill — pass (1/1, haiku)

On a copy of `examples/vite-react` installed from npm (`@agentreins/cli` 0.1.0, notes drafted by `reins init`), plus the new skill synced into `.claude/skills/reins-fill-notes/`: `claude -p "/reins-fill-notes"` (haiku, `acceptEdits`). Result: both notes filled, no `TODO` left, Map lines from the graph kept, decisions not invented (one git commit, so they became `- ? question` lines), real traps found (integer cents, the `format.js`/`currency.js` cycle, `Home.jsx` bypassing the catalog public API). It could not run `npx reins doctor` (Bash not allowed in that run) and said so. Follow-up: the draft comment stayed; the skill now says to delete it.

## Skills `reins-review-architecture` and `reins-new-agent` — pass (1/1 each, haiku)

Copy of `examples/vite-react` with a `src/generated/` file, installed from this version's tarballs, `reins install` + `init` + `check --update-baseline`.

- `claude -p "/reins-review-architecture"` (Read/Grep/Glob and `npx reins` only): `architecture.yml` unchanged (same hash). It ran `check --coverage` and `--verbose`, confirmed each baseline item in the code (wrong-layer import in `Button.jsx`, `Home.jsx` bypassing the catalog public API, the `format`/`currency` cycle), proposed `ignore: ["src/generated/**"]` with evidence, kept every existing violation as baseline debt, and ended with questions. Gap found: it couldn't confirm `ignore:` was a valid key; the skill now lists the keys and links the reference.
- `claude -p "/reins-new-agent …a read-only a11y checker…"` (`acceptEdits`): wrote `.reins/agents/a11y-checker.md` in the house format (read-only, Role/When/How/Returns, under 40 lines), ran `reins sync` (`.claude/agents/reins-a11y-checker.md`, `sync --check` clean) and proposed, without applying, a line for the multi-agent policy.

## P11. Session id in Bash tool commands — pass

Needed by the multi-session notebooks ([proposal](proposals/multi-session-progress.md), section 2): `npx reins progress …` run by the agent must know its session.

- **VS Code extension (2026-11-08) — pass.** `CLAUDE_CODE_SESSION_ID` is set in the environment of Bash tool commands and matches the session.
- **Terminal CLI, print mode (2026-11-08) — pass**, Claude Code 2.1.318, haiku, [`cc-session-id.sh`](../scripts/verify/cc-session-id.sh). `claude -p` with the parent session's variables unset; the agent runs `printenv CLAUDE_CODE_SESSION_ID`:
  - fresh session: the variable equals the `session_id` of the JSON result;
  - `--resume <id>` and `--continue`: same id, in the result and in the variable;
  - `--resume <id> --fork-session`: a new id, and the variable follows it.
- Side finding: Bash permission rules reject `echo $CLAUDE_CODE_SESSION_ID` ("a variable in this command can't be checked before it runs"); `printenv` passes. reins reads the variable from `process.env`, so this does not affect it.
- **Unverified:** the interactive terminal UI (no TTY in the test; same binary, so expected to match) and `/resume` picked from inside a running session.

## P12. Cursor hooks — pass, with gaps

Cursor 3.29.9 (IDE, Agent mode, model grok-4.7), 2026-11-08, one run of [`cursor-hooks-probe.sh`](../scripts/verify/cursor-hooks-probe.sh): Cursor's own hooks and Claude Code format hooks in `.claude/settings.json` (the ones `reins sync` generates) log their input and answer with keywords; the agent then listed the keywords it could see.

- **Cursor runs Claude Code format hooks from `.claude/settings.json`**, with no setting changed: `SessionStart` and `PreToolUse` (matcher `Read|Edit|Write|MultiEdit` matched Cursor's `Read` and `Write`). Their `hookSpecificOutput.additionalContext` reached the model: at session start, and on the Read calls and the edit.
- Cursor's own hooks: `sessionStart` and `postToolUse` `additional_context` reached the model. `preToolUse` `agent_message` with `permission: allow` did not.
- Payload of a Claude-format hook in Cursor: `session_id` (equal to `conversation_id`), `tool_name` (`Read`, `Write`, `Shell`; edits are `Write`), `tool_input.file_path`, but `hook_event_name` is Cursor's (`preToolUse`, `sessionStart`) and `SessionStart` has **no `source`**.
- Environment: hooks get `CLAUDE_PROJECT_DIR` (alias) and `CURSOR_PROJECT_DIR`. The agent's shell gets **`CURSOR_CONVERSATION_ID`**, equal to the hooks' `session_id`; not `CLAUDE_CODE_SESSION_ID`. `env` returned by `sessionStart` reached later hooks, not the agent's shell. The shell runs sandboxed (`CURSOR_SANDBOX=seatbelt`).
- **Gaps for reins:** (1) `reins progress` run by the Cursor agent sees no session id it knows (it reads `CLAUDE_CODE_SESSION_ID` / `REINS_SESSION`); (2) reins echoes `hook_event_name` into `hookEventName`, which in Cursor would be `preToolUse`: whether Cursor accepts that was not tested (the probe answered with the Claude names); (3) no `source`, and `preCompact` cannot add context, so after a compaction in Cursor nothing re-delivers the notebook and notes.
- **reins' real hooks in this repo opened in Cursor** (after fixes 1 and 2, same day, one run; Cursor's hook log in `~/Library/Application Support/Cursor/logs/*/cursor.hooks.*.log`):
  - **Pass:** `reins notes --hook` ran on the Read calls (~150 ms) and Cursor accepted its answer as valid, turning `additionalContext` into `additional_context`. The agent reported the `core` note and the impact warning for `packages/core/src/index.js` (large vs. the declared medium), and none for `notebooks.js` (medium, within the declared level).
  - **Pass:** `reins progress new` / `show` from the agent's shell claimed the task with Cursor's conversation id (`session:` in the header), through `CURSOR_CONVERSATION_ID`.
  - **Fail:** no `sessionStart` step was requested in that window at all, so `reins resume --hook` never ran: no task context at the start and no background impact map (an older map was used). In the probe project, which also had a `.cursor/hooks.json` with `sessionStart`, the Claude-format `SessionStart` did run. Unknown whether Cursor only fires it when a native `sessionStart` hook exists.
  - **Unclear:** the `cli` note for `notebooks.js` was produced and accepted (log), but the agent said it got no note for that file. The two Reads ran in parallel and the note is ~6 KB; lost context, a size limit or a wrong self-report are all possible.
  - **Follow-up, session start — pass with a native trigger** (2 more runs): with a `.cursor/hooks.json` holding only a no-op `sessionStart`, a **new** conversation fired `sessionStart` and Cursor ran all four sources: the native one, the Claude **project** `SessionStart` (`reins resume --hook`), the Claude user one and plugin hooks. The agent got the resume context (task files, `cli` note), no repeat of the `cli` note on reading `notebooks.js` (already delivered), and the impact warning plus the `core` note on `index.js`; the impact map was rebuilt in the background. Without that native file no `sessionStart` was requested (1 run). A run in the **same** conversation got neither `sessionStart` nor repeated notes, as designed. Likely rule, from these runs: Cursor only requests `sessionStart` when some native config defines it. `reins sync` now writes that no-op trigger.
  - Side finding: Cursor also runs the person's Claude Code **user** hooks and plugins (`~/.claude/settings.json`, plugin hooks).
- **Shell payload (read from Cursor's hook log of that run, 2026-11-15):** `tool_name: "Shell"`, `tool_input: { command, cwd: "", timeout }`, and the top-level `cwd` is `""` too. So the notes hook matches `Shell` next to Claude Code's `Bash`, and an empty `cwd` means the project root. Not yet run live with the `…|Shell` matcher.
- **Not tested:** compaction; Cursor CLI agent; cloud agents (no `sessionStart` there).

## P13. Mermaid in GitHub Markdown for the PR map — pass (dark theme)

Needed by the PR map comment ([proposal](proposals/pr-map.md)). 2026-11-08, a secret gist (`.md` file) viewed by the person in GitHub's dark theme, several iterations of [`pr-map-examples/`](proposals/pr-map-examples/).

- **Renders:** `flowchart LR`, the `%%{init: …}%%` line (theme `base`, `curve: basis`, spacing, fonts, `edgeLabelBackground`), Markdown string labels with bold and a second line, `classDef` fills/strokes/dash, `linkStyle` by index, `-.->` dashed edges, `#nbsp;` padding in an edge label, `> [!CAUTION]` / `> [!WARNING]` alerts, emoji squares in `<sub>`.
- `diff` blocks color by first character: `+` green, `-` red, `!` orange, space none.
- **Layout finding:** subgraphs per layer with unchanged edges produced a tall, crossing layout (rejected); a flat `LR` graph with only the changed edges read well.
- **Reading finding:** the person read most bare `A → B` arrows backwards (as "B imports from A"). The diff block now uses verbs ("now uses").
- **Not verified:** light theme; a real PR comment (gists and comments use the same renderer, assumed); the 65,536-character comment limit; how Mermaid lays out 20+ edges (the `large.md` example was not rendered yet).

## P14. Base graph through a git worktree — pass with a mirrored `node_modules`

Phase 0b of the PR map ([proposal](proposals/pr-map.md), section 5). 2026-11-08, this monorepo (pnpm, three packages importing each other), HEAD `ad71e46`, spike script plus the automated tests below.

- **Failed first.** A worktree at HEAD analyzed with the head `architecture.yml` gave 225 head edges and 200 base edges: **25 new edges, 0 removed**, all to `@agentreins/core`. Same result with the worktree inside the repo and outside it. pnpm resolves `core` through `packages/<pkg>/node_modules/@agentreins/core` symlinks; the worktree has none and the root `node_modules` only has `adapter-js` and `cli`. No warning, and no base edge pointed outside the worktree, so the plan's "drop base edges outside the worktree" would not have caught it.
- **Passes with `prepareCheckout`** (adapter-js, section 5 of the proposal): 225 base edges = 225 head edges, zero new, zero removed, in repeated runs. A relative workspace link is recreated with its relative target; every other entry is an absolute link to the main install.
- **Automated:** `packages/cli/test/pr-map.test.js` builds a temp git repo with a clean commit and two workspace packages linked as pnpm does (a relative symlink in `packages/a/node_modules`), checks that the cross-package edge exists at head, and that base = HEAD prints the short form with no dependencies; it fails when `prepareCheckout` is removed (checked by hand). `packages/adapters/js/test/checkout.test.js` covers the relative workspace link, an absolute one, `@scope` folders, a store link, a link outside the repo, `.bin`, a package missing at the base commit, and the Yarn PnP warning.
- **Timing, this repo only** (294 files, warm disk, one machine): worktree add ~100 ms, mirror ~7 ms, base analysis ~130 ms, worktree remove ~55 ms; the head graph took 520–860 ms because it is the first analysis of the process. **CI timing is unverified**: it depends on the repo size, a cold runner and a fresh process; measure it on the first real PR run.
- **Not tested:** a Next fixture or a real repvue-next PR; npm, yarn classic and bun layouts (only pnpm-style and the real-folder case are covered by tests); Yarn PnP beyond the warning; a base commit whose dependencies differ from the head install (the mirror points at the head install by design).

**PR map on GitHub Actions — pass on the first real PR** (2026-11-09, `fredarcito/reins` PR #1, branch from the same repo, two pushes, dark theme, seen by the person):
- The step ran on `pull_request`, with `fetch-depth: 0`, `origin/main` as base and `git worktree add` on the runner, and `github-actions` posted the comment (short form, "No structural changes", `Compared with origin/main at ad71e46`). The workflow-level `permissions:` did not break the `check` step (3 checks green).
- Second push: the same comment was **edited in place** ("edited", still one comment), so the marker search (`gh api … --paginate --jq … | sed -n 1p`), the PATCH and the file in `$RUNNER_TEMP` work.
- Test files outside every layer showed as `6 files outside layers`, not as folders outside `architecture.yml`.
- **Layout finding:** a map with no edges in `flowchart LR` stacked the boxes in one tall column; with `flowchart TB` (second push) they sit in one row.

**PR map: still unverified on GitHub:**
- PRs from forks: read-only token, the step fails and `continue-on-error` keeps the job green.
- The label condition `!contains(github.event.pull_request.labels.*.name, 'reins:no-map')`, and the step creating the label with `issues: write`.
- `concurrency` racing two quick pushes, and `!cancelled()` on a cancelled run.
- CI timing of the base graph on a cold runner (not read from the run yet).
- Light theme, a structural-change comment (new edges, violations, mutual) in a real PR, and the 65,536-character limit (the renderer caps at 60,000 and is tested with a synthetic 300-domain PR).
- The map-skipped limit (20 structural edges) is an assumption until phase 0c.

## P15. How much of a hook's text reaches the agent — cut over 10,000 characters

Claude Code 2.1.355, haiku, 2026-12-22. Checked in each session's transcript (`~/.claude/projects/…/<session>.jsonl`), then by asking the model.

- **The limit is exact.** `additionalContext` of 10,000 characters arrives whole; with 10,001 the agent gets a line with the path of a saved file and the first 2,000 characters. Nothing tells the agent to open that file. The same for `PreToolUse` and `SessionStart`. The output of a Bash command is cut at 30,000 characters, or at about 10,000 when the command fails; a person can change it (`BASH_MAX_OUTPUT_LENGTH`, `bashOutputMaxChars`).
- **Subagents.** Inside one, the hook's payload carries `agent_id` and `agent_type`, with the same `session_id` as the main agent. The environment of a subagent's shell is identical to the main agent's, so a command cannot tell who runs it.
- **Compactions.** One that comes by itself fires `SessionStart` with `source: compact`, as `/compact` does. Inside a subagent too, with its `agent_id`: only that agent's record is forgotten.
- **Git worktrees.** For a subagent with `isolation: "worktree"`, and after `EnterWorktree`, `CLAUDE_PROJECT_DIR` is still the main checkout, while `cwd` and the paths of the call are in `.claude/worktrees/<name>/`. With `claude --worktree <name>`, `CLAUDE_PROJECT_DIR` is the worktree, which has no `node_modules`: a hook at `"$CLAUDE_PROJECT_DIR"/node_modules/…` fails at every call. `"${CLAUDE_PROJECT_DIR%%/.claude/worktrees/*}"` is the main checkout in all these cases.
- **What runs no hook:** a file attached with `@` in the prompt. If the agent answers without a tool, it never sees the note; it arrives with its first call on that file.
- **What stays in the context.** After `--resume`, with the transcript's times moved 3 and 30 hours back, the agent still quoted a note printed by a command, one read as a file and one given by the hook (`claude -p`, one run each).
- **When the context arrives and when it does not.** A call a permission rule denies does not even run the hook. When the call fails (a missing file), lacks permission (`Edit`), needs an approval (`Bash`) or another hook denies it, the hook's context arrives anyway. Two parallel calls each get their own.
- **A command can tell its output is piped:** in the Bash tool, stdout is a regular file for a plain command and a pipe under `| head`, `$(…)` or a wrapper that shortens outputs.

- **A hook that fails says nothing.** Neither the agent nor the person sees it: only the session file does (`hook_non_blocking_error`). What a `SessionStart` hook prints without JSON reaches the agent too, so a line of plain text can say that reins could not run.
- **Hooks outlive their branch.** When git ignores `.claude/`, the hooks written in a branch with reins stay on disk in the branches without it.

End to end, [`scripts/verify/cc-notes.mjs`](../scripts/verify/cc-notes.mjs): fourteen scenarios with the hooks `reins sync` installs (a note of 29,000 bytes, three notes for one file, session start with a long notebook, compaction with notes changed in the meantime, compaction inside a subagent, a subagent that opens the module first, a subagent in its own worktree, `claude --worktree`, eight parallel reads, a command that prints the note, the same through `| head`, a shared file changed with nothing measured, nothing installed, a branch without reins). **The new version passes the 41 checks; 0.30.0 fails 22.** One run each, about $0.17.

**Not verified:** Cursor (its limit is not documented; for Codex, see P16); Windows (the hook commands are POSIX); `/rewind`, which takes messages out of the context and runs no hook; the compaction of an idle interactive session and the summary on `--resume` of a long one, which should fire `SessionStart` with `compact` as the others do; whether an interactive session clears old tool results by itself (Claude Code has a text for it, "Old tool result content cleared"; none of this repo's 76 sessions has it): a note printed by a command or read as a file would go with them, one given by a hook would not.

## P16. Codex hooks — pass

codex-cli 0.180.0-alpha.5 (the one inside the ChatGPT app, 26.1218), macOS, gpt-6-luna and gpt-6.2-sol, 2026-12-23. Read in the log of a probe hook and in each session's rollout file (`~/.codex/sessions/…`), which has what Codex really put in the context.

- **What fires.** `PreToolUse` for shell commands (`tool_name: Bash`) and for edits (`apply_patch`), both with their text in `tool_input.command`; `SessionStart` with `startup` and `compact`. The payload has `session_id`, `cwd`, `transcript_path`, `tool_use_id` and, inside a subagent, `agent_id`: each agent has its own record, as in Claude Code.
- **What arrives.** `additionalContext` reaches the model as a developer message. 9,000 bytes arrive whole, also when they are paths and hashes (the documented limit is about 2,500 tokens).
- **No variable with the project's folder.** `CLAUDE_PROJECT_DIR` is empty, so a hook copied from Claude Code called `/node_modules/.bin/reins`, which does not exist, and `codex exec` said nothing. The ChatGPT app makes that copy when it imports a project (`.claude/` → `.codex/`). The hooks of 0.31.0 use the session's folder when the variable is empty: copied as they are, they bring the notes of what a command reads, and nothing with an edit.
- **A process that a hook leaves running goes on.** The session start builds the impact map in the background, and an edit later in the session gets its warning.
- **Git worktrees.** Hook commands run through a shell, in the session's folder. In a worktree `git rev-parse --show-toplevel` is the worktree, without `node_modules`: reins' hook then looks in the main checkout.
- **The session.** `CODEX_THREAD_ID` in the agent's shell equals the hooks' `session_id`.
- **Trust.** A project's hooks run only when the project is trusted and each hook is too (`/hooks`), by the hash of its text: a changed hook asks again. Codex skips one without trust, and `codex exec` says nothing.
- **Commands that print notes.** Codex reads the output of every command through a pipe, so reins can't tell whether a note was cut on its way, and gives it again with the first file of its module.
- **Asking the model proves nothing.** GPT-6 models refuse to repeat what a hook told them ("I can't copy the internal module note"). What proves that a note arrived is the rollout file, and that the agent follows a rule that only the note has.

- **A compaction** comes when the session's tokens pass `model_auto_compact_token_limit`. With gpt-6-luna and a limit of 25,000 it always came; gpt-6.2-sol never compacted in these short sessions.
- **When reins can't run,** the line of plain text of the session start hook reaches the agent, as in Claude Code.

End to end, [`scripts/verify/codex-notes.mjs`](../scripts/verify/codex-notes.mjs): ten scenarios in repos as the ChatGPT app leaves them, nine of them after `reins sync` (a note of 29,000 bytes, one full of paths and hashes, an edit without reading, session start, a compaction, a subagent that opens the module first, a git worktree, a command that prints the note, nothing installed, the copied hooks before `sync`). **The 29 checks pass. With 0.30.0 nothing arrives**: 11 of the 12 checks of four scenarios fail. One run each, about 140,000 tokens that were not cached. Four of them (edit, worktree, nothing installed, copied hooks) ran after the last change of the command, which is only about folders without git.

**Not verified:** the window of the ChatGPT app and the worktrees Codex makes by itself (all of this ran in `codex exec`), `SessionStart` with `clear`, and Windows.

## P17. A real task with and without reins — no answer yet

[`scripts/verify/with-and-without.mjs`](../scripts/verify/with-and-without.mjs), Claude Code 2.1.357, claude-opus-5-5, 2026-12-23. The same request in three copies of a team's React app: without reins, with the same notes as Claude Code's own rules per folder (`.claude/rules/`, free), and with reins. The task was a pull request that the team had already merged, asked for as a person would, with a checklist of 13 points written before the runs. Two judges (claude-opus-5-6) graded the three changes without knowing which was which, and their main claims were checked by hand in the code.

| | Points met, each judge | Mistakes | Lines | Cost | Turns |
| --- | --- | --- | --- | --- | --- |
| Without reins | 12 and 12 | 1 minor | 155 | $0.77 | 29 |
| Same notes as rules | 11 and 12 | 1 serious, 3 minor | 188 | $0.75 | 26 |
| With reins | 11 and 12 | 1 serious, 1 minor | 87 | $0.91 | 31 |

- **It decides nothing:** one task, one run of each. It shows that the comparison works and what it costs: $4.50, of which $2.07 were the judges. The two judges never differed by more than one point, so one is enough.
- **The task was a poor choice.** The module's note said almost nothing about what had to change. The next ones must be tasks where a note warns about the files that change.
- **The note did arrive:** 98 % of it was in the context of the copy with reins.
- **The rules per folder** arrive after a `Read` of a file they match, also when git ignores `.claude/`. In a project inside the scratchpad of a Claude Code session neither they nor `CLAUDE.md` are loaded, and nothing says so; hooks are.

## P18. What daily use says

Counts, each call once and without any text, from Claude Code's session files on one machine (2026-11-21 to 12-23) and from the history and pull requests of a team's React app, with reins since 2026-11-11 and four people.

- **CI — pass.** The `reins` job ran 118 times on GitHub Actions (pnpm, `fetch-depth: 0`, `GITHUB_BASE_REF`): 116 passed, 2 were cancelled.
- **The architecture map — pass.** The 51 pull requests opened since 11-12 have one map each, edited in place.
- **Violations — good sign, no proof.** With one plan for every change merged ([`history.mjs`](../scripts/verify/history.mjs)), 5 violations got in with the 122 changes before reins and none with the 61 since. Chance alone would do that 13 times in 100.
- **The notes `triage` suggests — better than guessing.** With the title of 25 past changes, in the repo as it was before each one ([`triage-quality.mjs`](../scripts/verify/triage-quality.mjs)), at least one right note came in 21, and the first was right in 17. Always suggesting the most used note would be right in 14. Of the 62 notes suggested, 24 were right, and 17 were missed.
- **Hooks that failed 1,060 times — bug found and fixed.** In a repo that ignores `.claude/`, 36 sessions in branches without reins ran the hooks of another branch, and nobody knew (see P15). Now they say nothing in a branch without reins, and when reins isn't installed the session starts knowing it.
- **The impact warning was noise — changed.** It came once per file: 36 times, 18 of them in one session, to two subagents that were only reading. The agent measured its change after 5. Now it comes once per level when the agent opens a shared file, and once more when it changes one.
- **What nobody runs.** Outside this repo: `scope` once; `notes <path>` by hand and `notes stale`, never. "Ready to close" was shown 12 times, and 1 task was closed.

## Still unverified

Everything below is assumed, not tested. Each is a candidate for the pilot or for a script in `scripts/verify/`.

**On real projects**
- `vite.config` alias forms beyond the tested ones (computed objects, helpers, plugins).

**CI and package managers**
- The generated workflow with npm, yarn or bun, and on pull requests from forks (with pnpm it runs, see P18).
- internal registries (GitHub Packages, Verdaccio).
- lefthook actually running the command (only the config edit is tested).
- Windows paths (the notes hook command is POSIX).
- CI providers setting `CI` (the doctor skips itself when it is set).

**Claude Code and other agents**
- Other models than the default one for "read on demand", skills and notes (2/2 and 1/1 runs, one model).
- Subagent `tools:` restrictions in the agents that `sync` generates.
- The notes hook latency on large repos (it runs on every Read/Edit/Write).
- That an agent gets the note of code it reads with another tool (a code-graph MCP server…): no hook runs there, and agents don't ask for it by hand (P18). It arrives when the agent opens or changes a file of that module.
- `SessionStart` with `source: clear`, and other models than haiku for the resume context.
- That agents fill the TODO lines of a drafted note and keep notes current when closing (instructions plus doctor warnings, not enforced).
- In Cursor and Codex, what P12 and P16 leave unverified.
- That agents measure their change more often with the impact warning as it is since 2026-12-23 (P18).
- That agents write `triage.log` lines, keep the notebook format and use `harness progress` / `harness audit` instead of rewriting files (instructions, not enforced).
- That agents skip triage (no level, announcement or `triage.log` line) for information-only messages, and still triage questions that need repository work (policy text, not enforced).

**Rails adapter (2026-11-10), not verified**
- Inertia behavior was taken from the inertia-rails documentation, never run: that a `render inertia:` without a component name resolves to `<controller path>/<action>`, that pages live in `pages/` next to the entry point (`app/frontend/pages`), and that `config/vite.json` keeps `sourceCodeDir` under `all`. No real Inertia app was analyzed, only a fixture.
- Inertia's default rendering (an action with no `render` call) and `render inertia:` with a variable are not followed, and nothing warns about them.
- `@ruby/prism` as WebAssembly was run only on macOS arm64 with Node 22.21; Linux CI and Windows are untested. Hiding Node's WASI `ExperimentalWarning` depends on the warning being emitted through `process.emitWarning` while Prism loads.
- A Rails repo with no `package.json` (installing reins there needs `npm init` first), and the installed CI workflow on a repo whose main toolchain is Ruby, were not tried.
- `reins review --map` on a Rails repo (the base graph through a worktree; the adapter has no `prepareCheckout` because it needs nothing installed) was not run.

**Comparison base (2026-11-11)**
- **Reflog messages — pass (git 2.54.0, macOS), in `packages/cli/test/base.test.js`.** `git checkout -b x` and `git switch -c x` with no start point write `branch: Created from HEAD` on the branch and `checkout: moving from <previous> to x` on HEAD, at the same commit; naming the start point (`git switch -c x staging`) writes `branch: Created from staging`; `git init` writes `commit (initial)` for `main` (no mark); `git switch --track -c x origin/x` writes `Created from origin/x` and `git switch x` of a remote-only branch `Created from refs/remotes/origin/x` (both treated as someone else's branch). A rebase that moves the branch off its start is detected (the start is no longer an ancestor).
- **Unverified:** other git versions and clients that create branches (VS Code, JetBrains, GitHub Desktop, `git worktree add -b`, `gh pr checkout`, `git town`): a client that writes another reflog message only loses the mark and falls back to the base. That `actions/checkout` on `push` creates a branch whose first entry names its own remote branch (assumed; CI also skips the marks when `CI` is set). The team that reported it (tasks cut from `staging`) has not tried it.

## Notes before exploring (2026-11-12)

- **Unverified:** Claude Code's `Grep` and `Glob` tools send the searched folder as `tool_input.path` (absent = the working directory), and the `PreToolUse` matcher `Read|Edit|Write|MultiEdit|Grep|Glob` fires for them. Tested only with hand-built payloads.
- **Unverified:** `CLAUDE_CODE_SESSION_ID` in a Bash call equals the hook's `session_id`, so notes printed by `reins triage` count as delivered for the hook. If they differ, a note may arrive twice (harmless).

## Install scripts for gitignored generated files (2026-11-13)

- **Pass, on empty temporary projects (macOS):** the repo's own `prepare` runs on `install` with npm 11.12, pnpm 11.22 and bun 1.3; yarn 4.9 skips `prepare` and runs `postinstall`. pnpm runs it on the first install and when a dependency changes (added, or its version), not on a no-op install. With the command missing, `(missing-cmd … || exit 0)` leaves the install at exit 0 in all four.
- **Pass:** on a clone of repvue-employer (`staging`, reins 0.17.0, pnpm 12 project), `sync --check` reported only the missing `prepare` step instead of nine `.claude/` files; `sync --local` wrote the nine files and nothing committed; `sync` added the step after `husky`.
- **Unverified:** Windows (`cmd` reading `( … || exit 0)`), yarn 1, and pnpm with `ignore-scripts` set in a user's config (then `check` keeps pointing to `npx reins sync --local`).

- **Notes hook on `Bash` — pass (1/1, 2026-11-14, claude-opus-5-5).** After `reins sync` added `Bash` to the matcher mid-session, Claude Code picked up the new matcher without a restart: a `Bash` call naming `packages/cli/src/commands/notes.js` and `packages/core/src/doctor/triage.js` got both notes as `additionalContext` (the model saw them). So the payload carries `tool_input.command` and the context reaches the model. **Unverified:** whether it sends `cwd` (relative paths also resolve from the project root, which is where that command ran).

- **Codex adapter (2026-11-15, built from the docs only):** run with the real Codex on 2026-12-23, see P16.

- **Readability refactor of adapter-js and adapter-rails — pass (2026-11-16).** The graphs of the 0.17.0 adapters and the 0.18.0 ones, compared on real repos, are identical (edges, files, entries, warnings): repvue-next (next-app, 4643 edges), repvue-employer (vite-react, 1776), lowfly (next-app, 2012) and repvue-api (rails, 9429).

- **AI review phase 0 harness — pass (2026-12-06, Claude Code 2.1.337, 1 commit of repvue-employer, arms A and B).** `claude -p --restricted --strict-mcp-config --tools "Read,Grep,Glob[,Bash]" --allowedTools "Bash(npx reins impact:*)" "Bash(npx reins notes:*)"` ran headless with no `ANTHROPIC_API_KEY` set (the Claude login, not API billing); a compound `grep … | head` through Bash was refused (`permission_denials`), so the allow patterns hold. `--output-format json` reports `num_turns`, `usage` and `total_cost_usd` (list price, `costBasis: list`; Claude Code caches with a 1-hour TTL, so it is above a 5-minute-cache estimate). `--bare` is not usable: it accepts only an API key. Cost of one review of a 7-file PR on Sonnet 5.5: $0.08–0.09 at list price, 8–10 turns, ~20 s. **Unverified:** that the model called `npx reins impact`/`notes` (the final JSON does not list tool calls); Claude Code shows no flag to cap turns.

- **AI review executor (`reins review --executor opencode`, phase 1a) — partly verified (2026-12-07, opencode 1.1.31).** Pass: read in opencode 1.1.31's bundled source, `opencode run` appends piped stdin to the message when stdin is not a TTY; config is merged global → `OPENCODE_CONFIG` → project `opencode.json` (skipped with `OPENCODE_DISABLE_PROJECT_CONFIG`) → `OPENCODE_CONFIG_CONTENT`, then `.opencode/` folders (the project ones also skipped) and `~/.opencode`. Phase 0 ran `opencode run -m <model> --format json` with an isolated `XDG_CONFIG_HOME` and saw the events `step_start`, `tool_use`, `step_finish` (`part.tokens`, `part.cost`), `text`, `error` (`error.data.message`). Pass (2026-12-07, read in 1.1.31's source): the bash tool parses the command with tree-sitter and asks permission for every command in it (chains, pipes and `$(…)` included), so `npx reins impact x; curl …` asks for `curl …` too, which the allowlist denies. Pass (2026-12-07): the CI step on reins PR #2: summary comment and one inline comment posted, 33 files, $0.04. Pass (2026-12-07): a full local run with `anthropic/claude-haiku-5-5` (id checked in opencode's models.dev cache) on reins' own branch of this feature (34 files): both passes, 3 min, $0.034 at list price, 5 major findings of which 4 were real bugs (fixed before the PR) and 1 a misread of the suggestion contract. **Unverified:** that `~/.opencode` of the person (loaded last, locally only) cannot widen the permissions; whether opencode's read tool honors `.gitignore`; a cost cap inside a pass (only the timeout stops one); the CI step (label creation, the previous comment, editing it in place, forks without secrets, the inline review accepted by GitHub with `start_line`/`suggestion`, `resolveReviewThread` with the workflow's `GITHUB_TOKEN`, more than 100 threads); the `gh api graphql` calls of the `pr-feedback` skill (`{owner}`/`{repo}` placeholders in `-F` fields, `addPullRequestReviewThreadReply`) and whether agents follow the skill.
- **AI review: opencode's title agent is off — pass (2026-12-13, opencode 1.1.31).** With `--print-logs --log-level DEBUG` and reins' isolated config, one `opencode run` made three provider calls: `agent=build` with the chosen model and two `agent=title` (`small=true`) with `claude-haiku-4-5`. Read in the bundled binary: `ensureTitle` sends "Generate a title for this conversation" plus the whole first user message, and `SessionSummary.summarizeMessage` sends that message again to summarize it; neither emits `step_finish`, so reins never counted them. `--title <text>` removes only the first; `agent: { title: { disable: true } }` in the config removes both (one call left, `agent=build`). Size measured with `count_tokens` on this repo's review prompts: 1.4k to 44k tokens per call, at $1/M input for Haiku 4.5 against $0.10/M for Haiku 5.5. Pass (2026-12-13): a full local `reins review --executor opencode` (find, edges, verify; Haiku 5.5) through a logging proxy (`ANTHROPIC_BASE_URL`) made 6 requests, all `claude-haiku-5-5`, one per step reins counted, and their `usage` matched reins' sum token for token (output 9,046, cache read 126,341, cache write 79,882; $0.016 at list price): no call outside reins' count. Not exercised: opencode's compaction (only when a pass fills the model's context) and requests that fail and are retried. **Unverified:** that every Haiku 4.5 token in the Anthropic Console for 2026-12-06..11 came from these calls (local runs used the same key on 2026-12-07); the real cost after the change, until the first CI runs with it are compared with the Console.

- **Resolving review threads in CI — fail, then redesigned (2026-12-07, reins PR #2).** `resolveReviewThread` with the workflow's `GITHUB_TOKEN` (`contents: read`, `pull-requests: write`) fails with "Resource not accessible by integration": resolving a conversation needs write access to the contents. The earlier pass was with a person's token from a terminal. Giving `contents: write` to the job that runs the PR's code was rejected; the threads now go through a job output to a separate `reins-resolve` job with `contents: write` and no checkout. **Unverified:** that job in CI (the output across jobs, the mutation with `contents: write`).

- **AI review on opencode 1.19.6 — pass (2026-12-16).** The pinned version moved from 1.1.31 to 1.19.6 (latest on npm); each assumption above re-checked on 1.19.6 with reins' own environment (`opencodeEnv`). Pass: a full local `reins review --executor opencode --base main` (find, edges, verify; Haiku 5.5) on reins' `release-workflow` branch, through a logging proxy (`ANTHROPIC_BASE_URL`): exit 0, 2.5 min, $0.022 at list price, one finding; 4 requests, all `claude-haiku-5-5` and none from the title agent, one per step reins counted, and each request's `usage` matched reins' per-stage tokens (output plus reasoning, cache read, cache write). That run also shows instructions through stdin still reach the model and the JSON events (`step_start`, `step_finish` with `part.tokens`/`part.cost`, `text`, `tool_use`) are unchanged. Pass (`opencode debug agent build`, then a live run in a throwaway repo with its own `opencode.json` set to `"permission": "allow"` and a `.opencode/skills/` skill): the request carried only `bash, glob, grep, read, skill`; `echo > file` and `npx reins impact x; curl …` were denied, reading `/etc/hosts` was denied (external directory), `edit` was not available, and the repo's own skill and config were ignored. New in 1.19.x: a `skill` tool, which offers only opencode's built-in `customize-opencode` skill (instructions, no writes); the Claude Code and project skill folders are not loaded. **Unverified:** a run in CI on 1.19.6 (the Actions cache key changes with the version, so the first run installs it); providers other than Anthropic on 1.19.6, OpenRouter included (backlog A14).
- **AI review step: threads, order, failure note — partly verified (2026-12-16).** Pass: the step's threads query (`gh api graphql --paginate`, aliases `opening: comments(first: 1)` and `latest: comments(last: 1) { totalCount }`) against reins' PRs #4 and #8 returned all their threads; with the page size cut to 4, PR #4 came back as 3 pages and 9 unique threads, joined by the step's `jq -s`. Pass: the step's own dismissal and resolve filters (cut from the template) on sample data: two pages joined, the reason of a 60-comment thread is its latest reply, threads the bot resolved and threads without a reins tag left out, a thread with no comments tolerated; the failure note keeps the marker line first and replaces an older note. Pass (`packages/cli/test/review-workflow.test.js`): the template's step script itself, run by bash with fake `gh`, `git`, `npm` and `npx`: inline post before the summary, a finding with a thread not posted again, dismissals and resolves only from threads the workflow opened, the reason of a 60-comment thread, a threads read that fails after one page ends the step with the failure note, a review without summary notes it and replaces an older note. Those tests fail on the step of the previous commit. Pass (reins PR #14, 2026-12-16, three pushes on opencode 1.19.6): the step ran in CI; `reins-resolve` resolved the 4 threads of fixed findings, the new finding got one thread and no duplicate; GitHub names the workflow `github-actions` as a comment author and `github-actions[bot]` as the resolver, the two logins the step now matches exactly. **Unverified:** a cancelled run, the failure note's PATCH and the `REINS_TOOLS_NO_KEY` warning against GitHub; a PR with more than 100 threads. Added 2026-12-16 (from the review of repvue-employer PR #861): pass (`review-workflow.test.js`, failing on the step before): a failed listing of the PR comments stops the step with no comment posted; a failed opencode install puts the failure note through the `EXIT` trap, with npm's exit code kept as the step's; after a failed one-review post, the fallback skips findings already commented on the commit and posts none when that list fails; a saved summary gets no note. Pass: the fallback's `--jq` filter (gojq's `scan` inside `gh api --paginate --jq`) against employer PR #861 returned the two finding ids the workflow commented on that commit. Also (reins PR #15 review): a previous summary that cannot be read, or has no marker line, gets no note; a failed summary PATCH reads the comment back and gets the note only when it still holds the old summary. **Unverified:** the trap in a real Actions run, a real POST timeout.
- **AI review: dismissals by the resolver, reworded and reopened — partly verified (2026-12-17).** Pass (`review-workflow.test.js`, `review-ai.test.js`, with fake `gh` and a fake model): the step's jq takes the resolver's latest reply among a thread's last 5 comments as the reason (another person's question is not) and passes `by`; a dismissed id the model gives under another title stays closed only with the same file and kind, never for security; the prompt carries no reason; a dismissal missing from `--dismissed` reopens its finding; the summary shows `closed by @login` without a ping. Both new tests fail with the id match turned off. **Unverified:** the query's `comments(last: 5) { nodes { body author { login } } }` against GitHub, and that `resolvedBy.login` equals the same person's comment `author.login` (expected: both are the user's login); that a real model (Haiku 5.5) gives the closed id to a reworded finding and leaves a different problem in the same file alone; GitHub's handling of a thread a person unresolves (the next push sees `isResolved: false`).
- **`pr-feedback` skill queries — pass (2026-12-17, gh against reins PR #16, read only).** `gh pr view --json comments` names the workflow's comments `github-actions` (exact match finds the summary); the threads query with `--paginate`, `after: $endCursor`, `pageInfo` and `--jq ... nodes[] | tojson` returns every thread one per line (with the page size cut to 1, two pages joined); `{owner}`/`{repo}` placeholders in `-F` fields are filled by gh; the general query returns `viewer.login` and `author.__typename` `Bot` for coderabbitai and github-actions, `User` for a person, and reviews with their `state` and an empty body for line-only reviews. **Unverified:** that agents follow step 0 (gh missing or logged out) and the new rules for teammates' threads and findings without a thread; that `comments(last: 50)`/`reviews(last: 50)` come oldest first (GitHub's order for `last`; the skill tells the agent to reverse them); a deleted account (`author: null`) in the general list.
- **Where the review's cost comes from — pass (2026-12-07, read in opencode 1.1.31's bundled source).** `Session.getUsage` computes `cost` from the step's tokens times `model.cost` (input, output, cache read/write, the over-200k tier) of opencode's models.dev catalog; providers do not report it. A cost of 0 means the model has no price there (local, free or unlisted), so `max-cost-per-run` cannot apply and a price table in reins would have no data either; the summary says so.

- **AI review with Sonnet finding — measured once (2026-12-07, reins PR #2, push c037ad8).** On that PR Haiku in both passes ($0.03 per push) missed findings a larger reviewer caught (a spoofable summary comment, a `reins notes` subcommand that writes, non-ASCII paths). One incremental push (12 of 37 files) with `anthropic/claude-sonnet-5-5` finding and Haiku verifying: 7 + 5 steps, 406k input tokens (all cached) / 28k out, **$0.24**, and it found real minor issues in new code that Haiku had not flagged. Too expensive per push for a default: Haiku stays the default and the config template names Sonnet as the stronger option. The checklist gained trust, permissions and outside-names items (cost: none). Then (same day) the find pass got six general questions it goes through one at a time (logic, contracts, outside input and permissions, unusual values, failure halfway, concurrency and order), and the base checklist the same families with front and back end examples. **Unverified:** whether Sonnet finds the CodeRabbit issues on a full review; whether the questions make Haiku find them, and what they add to its cost.


- **AI review with providers other than Anthropic — unverified (2026-12-08).** `reins install --review --provider openai` writes `openai/gpt-6-luna` (OpenAI's cheapest current tier in models.dev, priced like Haiku); Google and Groq were only tried in phase 0. The getting-started guide names DeepSeek, Qwen, Kimi, GLM and OpenRouter model ids and key variables read from models.dev on 2026-12-08. None of them has run a review end to end: that opencode 1.1.31 resolves those ids, that their tool calling holds for both passes, and how well they find problems (backlog A14). The workflow's skip check now takes any variable named `*_API_KEY`; a provider whose variable is named otherwise (cloud credentials, say) needs that line changed.
- **Merged tasks closed by `reins resume` — partly verified (2026-12-14).** Pass, in tests with local git only: a merge commit, a squash merge found by `git patch-id --stable` after the base moved on, a squash whose content was edited (not found, stays open), and a remote branch deleted then `git fetch --prune` (`%(upstream:track)` reads `[gone]`). **Unverified:** a real GitHub squash merge with "Automatically delete head branches" on (that the head branch is deleted on merge and only then, and that the person's fetch prunes it: `fetch.prune` or `git fetch --prune`; without a prune the remote-tracking ref stays and only the patch-id check can see the squash); GitHub's squash commit giving the same patch id as the branch's diff when the base moved on without conflicts.

- **overcommit runs the `Reins` hook — verified (2026-12-18, overcommit 0.76.0, Ruby 3.1).** In a scratch repo, `reins install` added `Reins: { enabled: true, command: [ sh, .reins/hooks/pre-commit.sh ] }` under `PreCommit`, keeping the team's RuboCop entry and comments (the yaml library adds spaces inside its flow list). After `overcommit --install`, the commit was refused until both `overcommit --sign` (the changed file) and `overcommit --sign pre-commit` (the new ad-hoc hook) ran; then a failing script blocked the commit and a passing one let it through. Not tried: `setup` signing through `bundle exec` in a real Rails app, and a teammate's clone pulling the change.

- **AI review with OpenRouter — in use (since 2026-12-15, RepVue's employer portal).** That repo reviews with `openrouter/anthropic/claude-haiku-5.5` in both passes and `OPENROUTER_API_KEY` (a team's shared key), set by hand with `--model`. `--provider openrouter` (2026-12-18) writes the same model and key; the shortcut itself is tested in unit tests only.

- **`npx @agentreins/cli` runs the repo's own copy — pass (2026-12-22, npm 11.12.1, macOS).** In this pnpm workspace it answers with no network and an empty npm cache, so it can only be the installed copy; in a made-up npm-style repo with another version installed, that version answered, not npm's latest. In a fresh clone without its dependencies, `triage` runs (npx downloads npm's latest) and `check` stops because the adapter is missing. **Unverified:** Windows, bun, and Yarn 2 or later (the guides say `yarn reins` there).
- **opencode's permission for the new command — pass (2026-12-22, opencode 1.1.31 and 1.19.6, no model).** `opencode debug agent build --tool bash` with reins' own environment: `npx @agentreins/cli impact <file>` runs; `npx reins impact`, `npx @agentreins/cli notes new`, another package of the scope and `… impact <file> && cat package.json` are denied. **Unverified:** that a model picks the new command in a real review.

- **`check --staged` and the pre-commit hook — pass (2026-12-23, git 2.54.0, Node 22.21, macOS 26.6).** With real `git commit`s through the hook, each in its own repo: 61 cases (names with accents, commas, quotes or line breaks; a fix or unfinished work only on disk; `-a`, `<path>`, `--amend`, a merge, a git worktree, the first commit; submodules, code git ignores, a `tsconfig` that extends an ignored file, `npm link`; Ctrl+C in the middle) and a clone of this repo with Husky 9.1.7 and pnpm. The index is byte for byte the same after the hook and no copy is left. In 508 random changes (TypeScript, Rails, Tauri, this monorepo) the verdict is the one of a repo whose disk is what is staged; two of them had one more warning, about an import in a draft nobody had staged. The published 0.30.0 gives the wrong verdict in 19 of the 43 cases that its hook can run. An independent review found two more, now fixed and tested: files marked `assume-unchanged` or `skip-worktree`, and tracked links that lead outside the repo. A sparse checkout works; the files it leaves out are not seen. Upgrading from the published 0.30.0, with the packages packed as npm gets them, replaces the hook file. **Unverified:** Windows (without permission to make links, reins warns and doesn't follow the code behind them), git older than 2.36 with files marked `skip-worktree` (it should say that the copy failed and check the disk), Git LFS, Yarn Plug'n'Play in the copy, a real git app (only a PATH without Node was tried), and lefthook or overcommit calling the new script (the command they run is the same).
- **Worktrees inside the repo, and aliases reins doesn't know — pass (2026-12-23, git 2.54.0, Node 22.21, macOS 26.6).** In a JS repo, 14 command lines give the same answer with three worktrees inside as with none; in Rust and Rails, the three that read the graph. In an app of 2,400 files with a real checkout in `.claude/worktrees/`, `check` reads 2,417 files instead of 4,447, in 1.0 s instead of 2.1 s. The files and edges are the same as before in 33 repos: 21 with their packages installed, and 12 public ones without them. In new Nuxt 4.5.2, SvelteKit 2.70.4 and WXT 0.21.5 projects, `check` names the config that is missing; after `nuxt prepare`, `svelte-kit sync` and `wxt prepare` it finds the violations through their aliases, with no other warning, also on what is staged, and `review --map` shows no change for a commit that adds no import. Of 68 deliberate faults the tests catch 67; the other one changes nothing. **Unverified:** Windows.

## dependency-cruiser and imports that lead to a build (2026-12-23)

Run with 18.7.2 on public monorepos and fixtures:

- **`exclude` drops an import without a trace, `doNotFollow` keeps it — pass.** The folder is not walked in either case.
- **An unresolved import has no kind — pass.** Its `dependencyTypes` is `unknown`, so whether it is only of types is lost.
- **`fallback` does not help with `exports` — pass.** When `exports` leads to a missing file, the resolver stops there.
- **A `#` name can have an alias — pass.** It wins over `imports` of `package.json`.
- **Unverified:** Windows, and Yarn PnP.

## The AI review's key behind a GitHub environment (2026-12-23)

- **Read in GitHub's docs, not run:** a job that names an environment with required reviewers gets its secrets only after an approval; required reviewers are only for public repos on the Free, Pro and Team plans.
- **Unverified:** the setup in the [team guide](team-guide.md#who-can-reach-the-providers-key), and what happens to a job that nobody approves.

## A pipe changes how Node resolves modules (2026-12-29)

Node 22.21.1 and 18.17, macOS, in a small script without reins, and then in a repo installed with pnpm 11.22.0 from reins' packed packages:

- **`fstatSync(1)` with a pipe makes the next `require.resolve` and `import()` stop following links: pass, it happens.** Only for folders that Node already resolved in that process, so only when reins is installed inside the repo. A file as output does not do it. `fstatSync(1, { bigint: true })` does not either.
- **`check` and `check --staged` through a pipe in that repo:** 3 of 3 runs pass. With the old line put back, 3 of 3 fail with `ERR_MODULE_NOT_FOUND`, and the same runs to a file pass. When the repo lists `@agentreins/core` itself, the failure hides.
- **A commit from a git worktree with no packages,** next to that repo: a good one goes through, and one that breaks a layer is stopped.
- **Unverified:** Windows, and other versions of Node.

## The review workflow of 2026-12-29

- **Run in GitHub (this repo's PR #20):** the whole job with the new action versions, and a review that ends well, whose failure step is skipped.
- **Run with a fake `gh`, not in GitHub:** the "AI review failure note" step, and the removal of a second summary.
- **Read in the source of GitHub's runner, not run:** a step stopped by `timeout-minutes` ends as `failure`; one stopped with its job, as `cancelled`.
- **Read in their `action.yml`, not run:** `actions/checkout@v7`, `actions/setup-node@v7`, `actions/cache@v6` and `pnpm/action-setup@v6` run on Node 24. checkout's readme asks for runner 2.327.1 or later.

## The hooks after their text changed (2026-12-29)

The two scripts with real sessions, run again because the hooks now go through `run.sh`: `cc-notes.mjs` (Claude Code 2.1.358, haiku) passes its 41 checks and `codex-notes.mjs` its 29. In an earlier run a compaction inside a subagent failed in 2 of 4 tries, because the agent opened no file of the module after its last compaction (once it asked for a wrong path): there was no note to give.

## Every package manager (2026-12-29)

[`scripts/verify/package-managers.sh`](../scripts/verify/package-managers.sh), macOS, Node 22.21.1, a real install of the packed packages in a folder with a space: **npm, pnpm 11, bun 1.3.1 (hoisted and isolated), Yarn 1, and Yarn 4 with `node_modules` and with Plug'n'Play all pass.** Each one runs `check` and `check --staged` through a pipe, a commit, the notes and session start commands of both agents as `sync` wrote them, and the hooks and a commit again from a git worktree with no packages, where one that breaks a layer is stopped.

- **Unverified:** Windows; Yarn Plug'n'Play in a monorepo, and with its cache in git; `review --map` with it, which still warns that it can't build the base.

---
paths: ["packages/cli/src/sync/**", "packages/cli/src/templates.js", "packages/cli/src/commands/sync.js", "packages/cli/test/sync.test.js"]
---
# cli: `sync`, what reins writes in a repo

## Purpose
Keeps the generated files of a repo (rules and notes index in AGENTS.md, `.reins/core/`, the Claude Code, Cursor and Codex hooks, skills and agents) equal to the installed version, touching nothing a person wrote.

## Map
- `src/sync/index.js`: syncs packaged defaults from `templates/.reins/core/` into the consumer's core source directory and updates the shared rules/notes blocks in AGENTS.md; the Claude Code adapter is optional (`--skip-claude`); its preference is persisted in `.reins/.generated.json`. A skill whose `SKILL.md` frontmatter is not valid YAML is skipped with a warning (an unquoted `: ` in `description` is enough); the `skill` skill tells authors to quote it.
- `src/templates.js`: finds `templates/` (packed copy or monorepo root).

## Decisions
- 2026-11-04: `sync` only touches what its manifest records; third-party skills, agents and settings are never overwritten or deleted. Hand-edited generated files are overwritten with a message. 2026-11-08: that message never points to `templates/…` (inside the package) or `.reins/core/` (rewritten too): `editHint` names the override folder (skills, agents, review) or says reins rewrites it.
- 2026-11-13: generated files git ignores (`ignoredPaths`, `git check-ignore`; repvue-employer ignores `.claude/`) never become `divergences`: `sync` returns them as `ignored`, and `check` turns those into one plain warning outside CI. `sync --local` writes only them (`mine(rel)` guards every record and write; never the manifest); `sync` adds `(reins sync --local || exit 0)` to package.json's `prepare` (`postinstall` with yarn, `installScript`) only when something generated is ignored. See `docs/decisions/2026-11-13-gitignored-generated-files.md`.
- 2026-11-05: `sync` never writes an AGENTS.md that doctor rejects: the notes index fits in `agents_md.max_lines` minus the hand-written lines, or shrinks to its first line (`fitNotesIndex`). That line always says to run `reins notes <path…>`: the hook misses shell reads and MCP tools. 2026-11-12: the index ends each line with the note's Purpose (`notePurpose`).
- 2026-11-07: packaged policy, skill, agent, and notebook defaults live in `templates/.reins/core/` and sync copies them into the consumer's `.reins/core/`; `.reins/{skills,agents,policies,templates,review}/` are overrides. `sync` writes a README into `.reins/{skills,agents,policies,review}/`; `templates/` gets none on purpose (the notebook format is parsed by `progress`, `resume` and doctor, so overriding it is not advertised, and the policies README asks not to shadow reins' policies): without it, after the migration removes the old copies nobody knows where their own skills go. `install` skips those folders; agent scanning skips `README.md`.
- 2026-11-07: upgrading from <= 0.7.4: `sync` removes unmodified copies of shipped defaults from those override folders (frozen sha256 list in `src/sync/legacy-defaults.json`, plus the current core) and moves an unedited legacy `## Always`…`## On demand` section into the rules block. Anything edited is kept; edited rules only get a warning. Without this every old repo would freeze on its copied skills and get the rules twice.
- 2026-11-07: shared workflows use plain Markdown in `AGENTS.md` and the reins CLI; `sync`, `install`, and `update` accept `--skip-claude` to avoid touching provider-specific files. Client-level instruction loading outside Claude Code is unverified. `sync` persists whether the optional Claude Code adapter is enabled in its generated manifest so bare `sync --check` and CI use the same choice; `--claude` explicitly re-enables it.
- 2026-11-08: Cursor runs the hooks in `.claude/settings.json` (VERIFIED P12), so there is no Cursor adapter; `sync` only adds a no-op `sessionStart` to `.cursor/hooks.json` (`CURSOR_HOOKS`, `mergeCursorHooks`, owned entries in the manifest's `cursor`), because Cursor requests session start only when a native hook defines it. Calling reins there would run resume twice.
- 2026-12-22: the Claude hooks call reins at `"${CLAUDE_PROJECT_DIR%%/.claude/worktrees/*}"/node_modules/.bin/reins` (`CLAUDE_REINS`): `claude --worktree` starts in a worktree without node_modules, and there every hook failed. `sync` replaces the old command in `.claude/settings.json`.
- 2026-11-14: Codex: `sync` writes `.codex/hooks.json` (`CODEX_HOOKS`, `mergeHookEntries` shared with settings.json, on with `.codex/` or `--codex`); unverified with Codex.
- 2026-12-23: `sync` also replaces `.reins/hooks/pre-commit.sh` when its text is one reins shipped (`isFormerScript`); an edited one is kept, with a warning when it still reads the disk. Not in `--local`. `check --staged` runs `sync` on a copy with only what `isSynced` names, and `repo` says where git is: a new place `sync` reads goes in `isSynced`.

## Traps
- `legacy-defaults.json` is frozen history: never add new core versions to it; the current core is compared at runtime.
- `templates/` lives at the repo root and is copied into the package only at pack time.

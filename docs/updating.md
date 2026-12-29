# Updating

> Part of the [README](../README.md): it has the short version, this page the detail.

```bash
# 1. Update the CLI and installed adapters, then sync the new core templates
npx @agentreins/cli update                   # preference persists; use --skip-claude or --claude to change it

# 2. Check the local workflow
npx @agentreins/cli doctor
npx @agentreins/cli check

# 3. Notes that fell behind their code (git history, no tokens);
#    review the top ones with /reins-notes review
npx @agentreins/cli notes stale
```

The shared workflow is provider-neutral: reins stores its rules in Markdown, exposes them through `AGENTS.md`, and gives any coding agent the same CLI commands. `reins update` uses the project's package manager (pnpm, yarn, bun, or npm), updates the CLI and installed `@agentreins/adapter-*` packages, then runs the newly installed `reins sync`. Use `--skip-claude` to update only the shared core and leave Claude Code files untouched.

`sync` never edits your `architecture.yml` except for format migrations, shown in the diff: so far one, `adapter: js` → `adapters: [js]` (after 0.11.0).

Then read the [changelog](../CHANGELOG.md) entry of each version you skipped: it says when something else is worth doing, such as running `reins init --dry-run` again to compare its proposal with your `architecture.yml`.

```mermaid
flowchart LR
    update["reins update"] --> pkg["latest CLI + installed adapters"]
    pkg --> sync["reins sync"]
    sync --> core[".reins/core/"]
    sync --> gen["managed AGENTS.md blocks<br/>read by compatible agents"]
    sync -. optional .-> claude["Claude Code adapter<br/>.claude/ · CLAUDE.md"]
    custom["your overrides in .reins/"] --> sync
```

What updates by itself and what doesn't:

| What | On update |
| --- | --- |
| `.reins/core/`, managed blocks in `AGENTS.md` | Refreshed by `reins sync` for the shared, provider-neutral workflow |
| `.claude/skills/reins-*`, `.claude/agents/reins-*`, reins hooks in `.claude/settings.json`, `CLAUDE.md` | Optional Claude Code adapter; use `reins sync --skip-claude` to leave it untouched |
| `.reins/skills/`, `.reins/agents/`, `.reins/policies/`, `.reins/templates/`, `.reins/review/` | Yours: `skills/`, `agents/`, `policies/` and `review/` each have a `README.md` (written by `sync`) saying what goes there. Kept as user overrides. Unmodified copies an older `reins install` put there are removed, so the new `.reins/core/` applies |
| The rules an older reins wrote in `AGENTS.md` (`## Always`, `## On demand`) | Moved into the managed rules block when unedited; if you edited them, `sync` warns and leaves them for you to move |
| An `AGENTS.md` you wrote yourself, with no reins rules block | Gets no rules from `update`: run `npx @agentreins/cli install` once to append the block (it keeps everything else), or add `<!-- reins:rules:start -->` and `<!-- reins:rules:end -->` where you want them |
| `.reins/hooks/run.sh` | Rewritten by `sync`: it finds the installed reins for the hooks |
| `.reins/hooks/pre-commit.sh` | Replaced with the new one while nobody edited it. One with your changes is kept, and `sync` warns when it still checks the files on disk instead of what is staged |
| The AI review steps in `.github/workflows/reins.yml` | Not by `update`: run `npx @agentreins/cli install --review`. It replaces them while nobody edited them, and says so when they have your changes |
| `AGENTS.md` outside the managed blocks, `architecture.yml`, `baseline.json`, your notes | Never touched |

When a version changes the templates, the changelog says so. Core templates sync automatically; review the changelog for behavior changes and compare any overrides you maintain:

```bash
diff -ru node_modules/@agentreins/cli/templates/.reins/core .reins/core
```

Finally, commit what changed: `.reins/`, `.claude/` and `AGENTS.md`.

# Install reins with your agent

**For the person:** paste this into your coding agent (Claude Code, Codex, Cursor or any other), from the root of your project:

```text
Install reins in this project. Follow https://raw.githubusercontent.com/fredarcito/reins/main/docs/install-with-an-agent.md
```

The agent runs every command. You don't type any, but you make the decisions: it stops four times to show you what it found and asks for your OK, with its recommendation. Those four are what to install, the architecture plan, the commit and pull request, and the GitHub settings.

**For the agent:** the rest of this page is for you. The person doesn't want to type commands: run every one yourself. The person does want to make the decisions: at each **Ask** below, show what you found, give your recommendation, and wait for their answer before going on. Ask nothing else, except when something fails or is ambiguous. Keep each question short, in the person's language, with the options and the consequence of each. When a step fails, read the error: reins errors say what to do. If you still can't go on, stop and tell the person what failed and what you tried.

## 1 · Check where you start

- `git rev-parse --show-toplevel`: work from that folder. Not a git repo → stop and tell the person.
- `git status --porcelain`: not empty → ask the person whether to go on (their changes would end up in the setup commit) or wait.
- `node -v`: 22 or newer. Older → stop and tell the person reins needs Node 22.
- `.reins/architecture.yml` already exists → reins is already installed: ask the person whether to update it (`npx @agentreins/cli update`, then `npx @agentreins/cli check`) instead.

## 2 · Find the stack

```bash
npx @agentreins/cli@latest setup --dry-run
```

reins finds the stack itself (JavaScript/TypeScript, Rails, Rust, Tauri) and the package manager, and prints which files it found them in and what it would install and change: the packages, a `package.json` when a Rails or Rust repo has none, and a git hook tool when the repo has none (Husky when the repo has JavaScript code, lefthook for Rails or Rust alone). It changes nothing. It says no supported language → stop and tell the person.

**Ask 1 · What to install.** Show the person that plan, and add that everything goes on a new branch `reins-setup` and nothing of theirs is overwritten. Ask for the OK, and whether they want the git hook tool when the plan offers one (without it only CI runs the check). When the plan says the repo already has one (Husky, lefthook or overcommit), tell them reins adds its check to it and nothing new is installed; with overcommit, add that each teammate signs the change once (the plan gives the command). The person says the stack or the package manager is wrong, or the plan warns that the repo has lockfiles of two package managers → run the dry run again naming the right ones, `--adapters js,rust` (`js`, `rails`, `rust`) and `--package-manager pnpm` (`npm`, `pnpm`, `yarn`, `bun`), show the new plan, and pass the same options to `setup --yes`. Leave the AI review out here (`setup --yes` keeps it off): Ask 4 offers it at the end, with its cost and key.

## 3 · Install and draft the plan

With the OK:

```bash
git switch -c reins-setup
npx @agentreins/cli@latest setup --yes    # installs, then runs reins install and reins init
npx @agentreins/cli triage "set up reins" --files .reins/architecture.yml   # logs the task and its level (gitignored); doctor asks for it at the end
```

`setup --yes` accepts every step, the hook tool included: add `--skip-hook-tool` if the person declined it. A step that fails stops setup and says what it was doing: fix it and run setup again.

Then check that the install only added packages: `git diff --stat` shows `package.json` and a few lockfile lines. A lockfile rewritten far beyond the new packages, or new package-manager files (`.pnp.cjs`, `.yarn/`), means the package manager migrated the repo: stop, tell the person, and offer to undo it (`git checkout` the lockfile, delete the new files) before going on.

From here on, run reins as `npx @agentreins/cli …`: with the packages installed, npx runs the repo's own copy (npm, pnpm and Yarn 1; with Yarn 2 or later use `yarn reins …`). Never `npx reins`: npx would look for a package called `reins`, which is not this one.

`triage` may measure the setup as a large task (it touches `architecture.yml`): the decisions are the Asks of this page. If `init` says the adapter did not recognize the repo, go on: the draft uses a default preset, and the plan review fixes what it can.

## 4 · Review the plan with the person

Read `.reins/init-report.md` and `.reins/architecture.yml`. The plan is enforced on every commit, so a person decides it.

Prepare the proposal: open the files involved to confirm each item, the way `.reins/core/skills/arch/SKILL.md` describes (in Claude Code it is also the `/reins-arch` skill):

- A folder under "Folders with source files outside every layer" marked **fits `<layer>`**: adding it to that layer.
- Generated code, fixtures or vendored code inside a layer: adding it to `ignore:`.
- Anything else that doesn't fit: the layer order, a domain without a real public API, missing domains. Include each with its evidence (files and imports).
- Never propose an `allow:` entry, or a wider glob, only to make a violation go away.

**Ask 2 · The plan.** Show the person the layers in order, the domains, the number of violations the code already has, by rule, and your numbered proposal: each change, its evidence and its effect on the check. Say what freezing means: those violations become the baseline, existing debt that doesn't block, and from then on only new ones fail. Ask which changes to apply and whether to freeze. They can also take the draft as it is.

Apply only what they approved, then:

```bash
npx @agentreins/cli check --update-baseline   # only with their OK
npx @agentreins/cli check                     # must end with: Result: pass
```

Never edit `.reins/baseline.json` by hand. Reference of the plan file: https://github.com/fredarcito/reins/blob/main/docs/architecture-yml.md

## 5 · Fill in the notes

No domains in the plan (`.reins/notes/` has only `_template.md`) → there is nothing to fill in: say so in Ask 3 and skip to step 6.

Each domain got a note in `.reins/notes/` with `TODO` lines. Fill them in following `.reins/core/skills/notes/SKILL.md` (in Claude Code it is also the `/reins-notes` skill): purpose, map, how it works and traps, from the code. Never invent decisions. What you can't tell from the code or the git history, such as why something is the way it is, goes as a question: list those questions for the person in Ask 3, where they can answer or skip them. An answer goes into the note as a decision; a skipped one stays as a `- ? question` line. Then run `npx @agentreins/cli doctor` and fix what it reports about the notes.

## 6 · Commit and open the pull request

**Ask 3 · Commit and pull request.** Show a short summary of what changed (files added, plan, baseline, notes and their open questions). The new files are all part of the setup and go in the commit: `.reins/`, `.github/workflows/reins.yml`, `AGENTS.md`, and the agents' files reins generates (`CLAUDE.md`, `.claude/`, `.cursor/`). Then ask for the OK to commit on `reins-setup` and, when the repo has a remote (`git remote get-url origin`) and `gh auth status` succeeds, to push and open a pull request. They may want only the commit.

With the OK:

```bash
git add -A
git commit -m "Add reins"     # the pre-commit hook runs reins check: never use --no-verify
```

Use the repo's commit message format when it has one (commitlint, or a history of `feat:`/`chore:` messages): `chore: add reins`. A hook that rejects the commit → read which line failed. reins' line (`sh .reins/hooks/pre-commit.sh`) → fix what it says and commit again. One of the repo's own hooks (lint-staged, a linter) → check whether it fails without reins too (on the commit before, or with `git stash`); if it does, it is not this change: stop and tell the person what failed and why, and let them decide.

If they approved the pull request:

```bash
git push -u origin reins-setup
gh pr create --title "Add reins" --body-file <the summary, as Markdown>
```

## 7 · GitHub settings

**Ask 4 · GitHub settings.** Two settings need GitHub permissions. Offer both and do only what the person accepts:

- Making the **reins** check required on the main branch (branch protection), so a pull request that breaks the plan can't merge.
- The optional AI review of pull requests: `npx @agentreins/cli install --review`, then a provider API key as a repo secret. The person must give you the key, or add the secret themselves.

## 8 · Close

Tell the person, in a few lines: what is installed, the pull request link (or the branch), and what they decided to leave for later. From now on they just talk to their agent, and the agent runs reins. What a day looks like: https://github.com/fredarcito/reins#-day-to-day

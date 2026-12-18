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
- `.reins/architecture.yml` already exists → reins is already installed: ask the person whether to update it (`npx reins update`, then `npx reins check`) instead.

## 2 · Find the stack

Read the root `package.json` and the files at the root. Every adapter that applies goes in the install:

| The project has | Adapter |
| --- | --- |
| `package.json` with JavaScript or TypeScript code (Vite, Next, React Native, Expo, Express, Fastify, Nest…) | `@agentreins/adapter-js` |
| `Gemfile` and `config/application.rb` (Ruby on Rails) | `@agentreins/adapter-rails` |
| `Cargo.toml` (Rust), or `src-tauri/Cargo.toml` (Tauri) | `@agentreins/adapter-rust` |

A Rails app with a Vite/Inertia frontend gets `adapter-rails` and `adapter-js`; a Tauri app gets `adapter-js` and `adapter-rust`. None of them applies → stop and tell the person reins doesn't read this language yet.

The package manager comes from the lockfile:

| Lockfile | Command |
| --- | --- |
| `pnpm-lock.yaml` | `pnpm add -D @agentreins/cli <adapters>` (add `-w` when there is a `pnpm-workspace.yaml`) |
| `yarn.lock` | `yarn add -D @agentreins/cli <adapters>` |
| `bun.lock` or `bun.lockb` | `bun add -d @agentreins/cli <adapters>` |
| `package-lock.json`, or none | `npm install -D @agentreins/cli <adapters>` |

TypeScript files and no `typescript` package → add `typescript` to the same command. A Rails or Rust project without a `package.json` needs one first (`npm init -y`): reins is a Node tool.

**Ask 1 · What to install.** Tell the person the stack you found, the packages and the command, and that everything goes on a new branch `reins-setup` (dev dependencies, a pre-commit hook, a GitHub workflow, `AGENTS.md` and a `.reins/` folder; nothing of theirs is overwritten). Ask for the OK.

## 3 · Install and draft the plan

With the OK, run these one after the other:

```bash
git switch -c reins-setup
<the install command of step 2>
npx reins install                 # hook, CI workflow, AGENTS.md, .reins/, agent files; never overwrites
npx reins triage "set up reins"   # logs the task (gitignored); doctor asks for it at the end
npx reins init                    # drafts .reins/architecture.yml, baseline, init-report.md, one note per domain
```

None of them asks questions. `triage` may measure the setup as a large task (it touches `architecture.yml`): the decisions are the Asks of this page. If `init` says the adapter did not recognize the repo, go on: the draft uses a default preset, and the plan review fixes what it can.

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
npx reins check --update-baseline   # only with their OK
npx reins check                     # must end with: Result: pass
```

Never edit `.reins/baseline.json` by hand. Reference of the plan file: https://github.com/fredarcito/reins/blob/main/docs/architecture-yml.md

## 5 · Fill in the notes

Each domain got a note in `.reins/notes/` with `TODO` lines. Fill them in following `.reins/core/skills/notes/SKILL.md` (in Claude Code it is also the `/reins-notes` skill): purpose, map, how it works and traps, from the code. Never invent decisions. What you can't tell from the code or the git history, such as why something is the way it is, goes as a question: list those questions for the person in Ask 3, where they can answer or skip them. An answer goes into the note as a decision; a skipped one stays as a `- ? question` line. Then run `npx reins doctor` and fix what it reports about the notes.

## 6 · Commit and open the pull request

**Ask 3 · Commit and pull request.** Show a short summary of what changed (files added, plan, baseline, notes and their open questions). Then ask for the OK to commit on `reins-setup` and, when the repo has a remote (`git remote get-url origin`) and `gh auth status` succeeds, to push and open a pull request. They may want only the commit.

With the OK:

```bash
git add -A
git commit -m "Add reins"     # the pre-commit hook runs reins check: never use --no-verify
```

Use the repo's commit message format when it has one (commitlint, or a history of `feat:`/`chore:` messages): `chore: add reins`. A hook that rejects the commit → fix what it says and commit again.

If they approved the pull request:

```bash
git push -u origin reins-setup
gh pr create --title "Add reins" --body-file <the summary, as Markdown>
```

## 7 · GitHub settings

**Ask 4 · GitHub settings.** Two settings need GitHub permissions. Offer both and do only what the person accepts:

- Making the **reins** check required on the main branch (branch protection), so a pull request that breaks the plan can't merge.
- The optional AI review of pull requests: `npx reins install --review`, then a provider API key as a repo secret. The person must give you the key, or add the secret themselves.

## 8 · Close

Tell the person, in a few lines: what is installed, the pull request link (or the branch), and what they decided to leave for later. From now on they just talk to their agent, and the agent runs reins. What a day looks like: https://github.com/fredarcito/reins#-day-to-day

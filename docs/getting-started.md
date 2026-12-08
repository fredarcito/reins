# Getting started: install reins and the AI review

The one guide to set reins up in a repo, from zero. Follow it top to bottom: part 1 installs reins (about 30 minutes, most of it reviewing what reins drafts), part 2 turns on the AI review of pull requests (about 5 minutes). Part 2 is optional.

Once it is set up, nobody on the team needs this guide again: people talk to their agent, and the agent runs reins. What changes for them is in the [team guide](team-guide.md).

```mermaid
flowchart LR
    install["1 · Install<br/>packages + wiring"] --> draft["2 · Draft<br/>the plan and notes"]
    draft --> review["3 · Review the draft<br/>with your agent"]
    review --> freeze["4 · Freeze today's<br/>problems"]
    freeze --> pr["5 · Commit<br/>and open a PR"]
    pr -. optional .-> ai["Part 2 · AI review<br/>of pull requests"]
```

## Before you start

| You need | Why |
| --- | --- |
| Node 22 or newer | reins is a Node command line tool |
| A git repo on GitHub | The check runs on every commit and on every pull request (GitHub Actions) |
| A supported project | Vite + React or Next (JS or TypeScript), Ruby on Rails (with or without Inertia), Rust (Cargo, or the Rust half of a Tauri app) |
| A coding agent | Claude Code, Codex, Cursor or any other. It reviews what reins drafts in step 4 |
| For part 2 only: an API key | From Anthropic (the default), Google or Groq. It is stored as a GitHub secret, never in the repo |

Work on a new branch: everything below ends in one pull request.

```bash
git checkout -b chore/reins
```

## Part 1 · Install reins

### 1. Install the packages

```bash
npm install -D @agentreins/cli @agentreins/adapter-js
```

- With pnpm: `pnpm add -D …`; with yarn: `yarn add -D …`.
- The adapter is the piece that reads your language. Use `@agentreins/adapter-rails` for Rails and `@agentreins/adapter-rust` for Rust. A repo with two (Rails + Inertia React, a Tauri app) installs both.

### 2. Make sure there is a git hook manager

reins blocks bad commits through a pre-commit hook, and it plugs into the one the repo already uses: Husky or lefthook. If the repo has neither:

```bash
npx husky init
```

Skipping this is allowed: CI still runs the check on every pull request, but problems show up later instead of at commit time.

### 3. Wire reins into the repo

```bash
npx reins install
```

It adds files and never overwrites yours: the `.reins/` folder, the pre-commit hook, `.github/workflows/reins.yml`, the reins section of `AGENTS.md`, and the Claude Code files. Not using Claude Code? Run `npx reins install --skip-claude`. To see what it would do first, add `--dry-run`.

Read the **Next** lines at the end of its output: they say what is still missing (see [When something goes wrong](#when-something-goes-wrong)).

### 4. Draft the plan and the notes

```bash
npx reins init
```

reins reads your code and drafts:

- **`.reins/architecture.yml`, the plan**: your layers (which code may import which) and your areas.
- **`.reins/notes/`**: one short note per area, to fill in.
- **`.reins/init-report.md`**: what it found and what it is unsure about.

The draft describes the code as it is, not as it should be. That is why the next step matters.

### 5. Review the draft with your agent

Two requests to your agent. Don't skip them.

| In Claude Code | With any other agent, ask |
| --- | --- |
| `/reins-arch` | *"Review .reins/init-report.md and propose changes to .reins/architecture.yml"* |
| `/reins-notes` | *"Fill in the TODO lines of the notes in .reins/notes/"* |

The agent proposes each change to the plan with its evidence and applies nothing until you approve it. The plan is the architecture the team will enforce, so review it with the people who know the code.

### 6. Freeze today's problems

```bash
npx reins check --update-baseline
npx reins check
```

The first command records the problems that already exist in `.reins/baseline.json`. They are tolerated: only new ones fail. The second must end in `Result: pass`.

### 7. Commit and open a pull request

```bash
git add -A
git commit -m "Add reins"
git push -u origin chore/reins
```

Commit only now: the pre-commit hook needs the plan from step 4. Open the pull request in GitHub; its description can be the [team guide](team-guide.md), with your own layers and areas.

On the pull request you will see a **reins** check and a comment with the architecture map of the change.

### 8. Protect the main branch

In GitHub: **Settings → Branches**, add a branch protection rule for `main`: require a pull request with an approval, and require the **reins** check to pass. This is what makes the check a rule and not a suggestion: a commit hook can be skipped, a required check cannot.

## Part 2 · Turn on the AI review (optional)

An AI reviewer that reads the repo's plan and notes and comments on every pull request: bugs, security and performance first, then maintainability, each with why and how to fix it. Do this after part 1, on the same branch or a new one.

### 1. Write the review config

```bash
npx reins install --review
```

It writes `.reins/review/config.yml` and makes sure the **AI review** step is in `.github/workflows/reins.yml`. The default provider is Anthropic (Claude Haiku). For another one:

```bash
npx reins install --review --provider google   # or groq
```

With Google or Groq, the output asks for one change in `.github/workflows/reins.yml`: replace the `ANTHROPIC_API_KEY` line of the AI review step with the line it prints.

### 2. Add the API key to GitHub

In GitHub: **Settings → Secrets and variables → Actions → New repository secret**.

| Provider | Secret name |
| --- | --- |
| Anthropic (default) | `ANTHROPIC_API_KEY` |
| Google | `GOOGLE_GENERATIVE_AI_API_KEY` |
| Groq | `GROQ_API_KEY` |

The value is the provider's API key. This is the only step an agent can't do for you, and the key never goes in the repo.

### 3. Commit and open a pull request

```bash
git add .reins/review .github/workflows/reins.yml
git commit -m "Turn on the reins AI review"
git push
```

That pull request gets the first review: one comment, edited on every push, plus a comment on the line of each serious finding. Drafts are skipped.

What it costs with the default model: a few cents a push (about $0.01–0.05; a push with nothing new costs nothing). To set a limit, a stronger model, the language of the review or the team's own checklist, ask your agent; every option is in [the team guide](team-guide.md#ai-review-of-each-pr-optional).

## Check that it works

| Check | Expected |
| --- | --- |
| `npx reins doctor` | `nothing to report`, or warnings that say how to fix them |
| `npx reins check` | `Result: pass` |
| The pull request | A green **reins** check and the architecture map comment |
| With part 2 | The AI review comment, a few minutes after each push |

## When something goes wrong

| You see | What to do |
| --- | --- |
| `No Husky or lefthook found, so no git hook was added` | Run `npx husky init`, then `npx reins install` again |
| `@agentreins/cli is not in package.json` | Step 1 is missing: install the packages as dev dependencies |
| The commit is blocked | Read the message: it names the rule, the reason and the fix. Your agent can fix it from that text |
| `reins check` fails on problems that were already there | Run `npx reins check --update-baseline` once (step 6) |
| No AI review comment on the pull request | The secret is missing or has another name (part 2, step 2), the pull request is a draft, or it has the `reins:skip-review` label |
| The review says `not completed` | The comment says why: usually no credit on the provider's account or a wrong key |

## Where to go next

- **The team's day to day**: [team guide](team-guide.md). Share it with everyone.
- **Updating reins** later: `npx reins update`, then commit what changed ([updating](updating.md)).
- **Everything else**: the [documentation map](README.md).

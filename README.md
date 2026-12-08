# reins

**Hold the reins of your coding agents.** reins makes the agents you already use (Claude Code, Codex, Cursor or any other) respect your architecture and remember your project:

- **Your architecture becomes a check.** A commit that breaks how the app is organized is blocked, with the reason and the fix, whatever agent wrote it.
- **Your agent remembers your project.** Each module has a short note (what it does, why it was built that way, its traps) that reaches the agent before it starts working.
- **Every pull request gets an AI review** (optional) that knows your plan and your notes.

Project site: **[fredarcito.github.io/reins](https://fredarcito.github.io/reins/)** · npm: [`@agentreins/cli`](https://www.npmjs.com/package/@agentreins/cli)

| You want to | Go to |
| --- | --- |
| **Install reins in your repo** | **[Install](#install)**, right below, or the full **[getting started guide](docs/getting-started.md)** |
| Work in a repo that already uses reins | The **[team guide](docs/team-guide.md)** |
| Find any other guide | The **[documentation map](docs/README.md)** |

## Install

In the root of your project, with Node 22 or newer. Works with Vite + React, Next, Ruby on Rails and Rust.

```bash
# 1. Install the packages (Rails: @agentreins/adapter-rails · Rust: @agentreins/adapter-rust)
npm install -D @agentreins/cli @agentreins/adapter-js

# 2. Wire it: git hook, CI job, AGENTS.md, .reins/ folder (never overwrites your files)
npx reins install

# 3. Draft the architecture plan and one note per area, from your code
npx reins init
```

4. **Review the draft with your agent.** In Claude Code: `/reins-arch`, then `/reins-notes`. With another agent: *"review .reins/init-report.md and propose changes to .reins/architecture.yml"*, then *"fill in the TODO lines of the notes in .reins/notes/"*.
5. **Freeze today's problems and commit.**

   ```bash
   npx reins check --update-baseline   # problems that already exist are tolerated; only new ones fail
   npx reins check                      # must say: Result: pass
   git add -A && git commit -m "Add reins"
   ```

6. **Protect `main` in GitHub**: require a pull request and the **reins** check.

**Turn on the AI review of pull requests** (optional, about 5 minutes):

```bash
npx reins install --review    # Anthropic by default; --provider google or groq
```

Then add the provider's API key in GitHub (**Settings → Secrets and variables → Actions**, named `ANTHROPIC_API_KEY`) and open a pull request. It costs a few cents a push.

→ Every step explained, with what to do when something fails: **[docs/getting-started.md](docs/getting-started.md)**

## What you get

| Without reins | With reins |
| --- | --- |
| A shared component imports from a feature. Someone spots it in review, or nobody does | The commit is blocked; the agent reads the fix and corrects it |
| A week later, the agent reads a whole module again to find out what it does and why | Its note reaches the agent before it starts exploring |
| A long conversation gets compacted and the task's decisions are lost | The task's notebook and notes come back right after the compaction |
| Architecture rules live in a long prompt the agent skims | They live in `architecture.yml`, checked by a tool |
| Adopting rules means fixing all the old debt first | Old debt is frozen in a baseline and can only shrink |
| Pull requests wait for a person to spot the bugs | The AI review comments on every push: bugs, security and performance first, each with the fix |

No lock-in: a Node command line tool and plain markdown files. No service, no telemetry, and every piece is optional.

## Day to day

After setup, **people talk to their agent and the agent runs reins**. Nobody needs to learn its commands.

```mermaid
flowchart LR
    ask["You ask your agent<br/>for a change"] --> notes["The agent reads<br/>the notes of the area"]
    notes --> code["It writes the code"]
    code --> hook{"reins check<br/>on commit"}
    hook -- "breaks a rule" --> code
    hook -- "ok" --> pr["Pull request"]
    pr --> ci["CI: the same check,<br/>the architecture map<br/>and the AI review"]
    ci --> main["Merge to main"]
```

| You want to | Ask your agent |
| --- | --- |
| Start a task | *"add a coupon field to the cart"* |
| Resume a task in a new session | *"continue the coupon task"* |
| See what a shared file affects | *"what uses `src/lib/money.js`?"* |
| Work through the pull request's comments | *"let's fix the PR comments"* · *"that one is a false positive"* |
| Close a task | `/reins-done` in Claude Code, or *"close the task"* |
| See what's pending | `/reins-backlog` |

More requests, the skills and how a task goes from start to PR: **[team guide](docs/team-guide.md)**.

## Updating

```bash
npx reins update    # updates the packages and reins' own files; never touches your notes, plan or baseline
npx reins doctor    # checks that everything is in place
```

Commit what changed (`.reins/`, `.claude/`, `AGENTS.md`). Details: [docs/updating.md](docs/updating.md) · [changelog](CHANGELOG.md).

## How it works

Everything in reins falls on one side of this line:

| Enforced by a tool | Guidance for the agent |
| --- | --- |
| `reins check` in the git hook and in CI | Module notes and task notebooks |
| `baseline.json`: today's problems frozen | Skills (`/reins-done`, `/reins-notes`…) and policies |
| Branch protection: pull request + approval + green CI | Sizing each task before starting |

The left side holds no matter what the agent does. The right side is short markdown that reaches the agent at the right moment: a module's note when it opens the module, the task's notebook after a compaction.

- **The check.** Four rules: `layer-direction` (lower layers never import upper ones), `domain-boundary` (areas talk only through their public entry), `no-cycles`, and `next-server-client` for Next. The hook can be skipped, so CI plus branch protection is the real guarantee.
- **The notes.** One `.reins/notes/<module>.md` per area, in git: purpose, map, decisions with their why, and traps. `reins init` drafts them; the agent fills them in and keeps them current when it closes a task.
- **The architecture map.** On every pull request, one comment with the new dependencies between areas and who imports the changed code.
- **The AI review.** Runs [opencode](https://opencode.ai) with the provider you choose, reads the plan and the notes, and comments once per push. Read-only: it never changes your code.

A module's note, as the agent receives it before editing `src/features/cart/cartStore.js`:

```markdown
## Purpose
Cart state and totals for the checkout.

## Decisions
- 2026-10-28: totals are integer cents. Why: float rounding broke the invoices.

## Traps
- `clear()` keeps the coupon on purpose: the coupon belongs to the session, not to the cart.
```

→ In depth: [how it works](docs/how-it-works.md) · [context between sessions](docs/context-between-sessions.md) · [every command](docs/commands.md) · [`architecture.yml` reference](docs/architecture-yml.md) · [a full tour with real output](docs/walkthrough.md)

## Commands

Your agent runs these; `npx reins --help` lists them all.

| Command | What it does |
| --- | --- |
| `reins install` | Wires the git hook, CI job, `AGENTS.md` and `.reins/`. `--review` turns on the AI review |
| `reins init` | Drafts the architecture plan, the baseline and a note per area from your code |
| `reins check` | Checks the rules; fails on new problems |
| `reins doctor` | Local warnings about the workflow; never blocks |
| `reins update` · `reins sync` | Updates reins · refreshes its generated files |
| `reins notes` · `reins scope` · `reins impact` | The notes of a path · its areas · who imports a file |
| `reins triage` · `reins resume` · `reins progress` | Size a task · pick it up again · its notebook |
| `reins audit` · `reins review` | The improvements backlog · a review of the diff (the AI review in CI) |

## Status

The check, `init`, the JavaScript adapter and the git hook and CI job are **stable**. The rest works and is tested, and is **experimental**: the team pilot decides what stays, what gets simpler and what goes. Piece by piece: [docs/STATUS.md](docs/STATUS.md).

## Developing this repo

Requirements: Node 22 or newer, pnpm.

```bash
pnpm install
pnpm lint       # syntax, import boundaries, AGENTS.md rules, mermaid diagrams, package metadata
pnpm test       # every package (node:test)
pnpm self-check # this repo's own architecture, checked by its own reins check
pnpm pack:all   # tarballs in .tarballs/ to install in another repo
```

Packages: `packages/core` (framework-agnostic checks), `packages/cli` (the `reins` command), `packages/adapters/*` (JavaScript, Rails, Rust). Templates copied into consumer repos live in `templates/`, test repos in `examples/`, the landing page in `site/`. Dependency direction: `cli` → `adapters` → `core`. How to contribute: [CONTRIBUTING.md](CONTRIBUTING.md). Rules for agents working here: [AGENTS.md](AGENTS.md). Every other document: [docs/README.md](docs/README.md).

License: [MIT](LICENSE).

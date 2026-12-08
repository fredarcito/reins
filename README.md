# reins

[![npm downloads](https://img.shields.io/npm/dt/@agentreins/cli?label=downloads)](https://www.npmjs.com/package/@agentreins/cli) [![npm version](https://img.shields.io/npm/v/@agentreins/cli)](https://www.npmjs.com/package/@agentreins/cli) [![ci](https://github.com/fredarcito/reins/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/fredarcito/reins/actions/workflows/ci.yml) [![reins check](https://github.com/fredarcito/reins/actions/workflows/reins.yml/badge.svg?branch=main)](https://github.com/fredarcito/reins/actions/workflows/reins.yml) [![license](https://img.shields.io/npm/l/@agentreins/cli)](LICENSE) [![node](https://img.shields.io/node/v/@agentreins/cli)](https://nodejs.org)

**Hold the reins of your coding agents.** reins makes the agents you already use (Claude Code, Codex, Cursor or any other) respect your architecture and work from what the team already knows about the code, and reviews every pull request they open.

**Who it is for:** teams that write code with AI agents, in a project with several areas or layers (a frontend with features and shared code, a Rails app, a Rust workspace), and that want those boundaries to hold no matter who or what writes the code.

What it does:

- **It turns your architecture into a check.** You write down which code may use which. A commit that breaks it is stopped, with the reason and the fix, whatever agent wrote it.
- **It keeps the project's context in files, in your repo.** Each area of the code gets a short note (what it does, why it was built that way, its traps), saved as Markdown in `.reins/notes/` and kept in git. When the agent works on that area, reins hands it the note first. There is no hidden memory: anyone can read and edit the notes.
- **It reviews every pull request with AI** (optional). One comment per push: what the change does, then the bugs, security and performance problems it found, most serious first, each with how to fix it and a prompt to paste into your agent. It reads your plan and your notes, so it knows your project's rules. It runs on your own AI provider (Anthropic, OpenAI, Google, DeepSeek…) and costs a few cents per push.

Project site: **[fredarcito.github.io/reins](https://fredarcito.github.io/reins/)** · npm: [`@agentreins/cli`](https://www.npmjs.com/package/@agentreins/cli)

| You want to | Go to |
| --- | --- |
| **Try reins in your repo** | **[Install](#install)**, right below. Every step explained: **[getting started guide](docs/getting-started.md)** |
| Work in a repo that already uses reins | The **[team guide](docs/team-guide.md)** |
| Find any other guide | The **[documentation map](docs/README.md)** |

## Install

In the root of your project, with Node 22 or newer. Works with Vite + React, Next, Ruby on Rails and Rust.

```bash
# 1. Install the packages (Rails: @agentreins/adapter-rails · Rust: @agentreins/adapter-rust)
npm install -D @agentreins/cli @agentreins/adapter-js

# 2. Connect it to the repo: a check before each commit, the same check on GitHub, a .reins/ folder
#    (it only adds files, never overwrites yours)
npx reins install

# 3. reins reads your code and drafts the plan (.reins/architecture.yml) and one note per area
npx reins init
```

4. **Review the draft with your agent.** The draft describes the code as it is today; you decide what it should be. In Claude Code: `/reins-arch`, then `/reins-notes`. With another agent, ask: *"review .reins/init-report.md and propose changes to .reins/architecture.yml"*, then *"fill in the TODO lines of the notes in .reins/notes/"*.
5. **Accept the problems that already exist, and commit.**

   ```bash
   npx reins check --update-baseline
   npx reins check                      # must say: Result: pass
   git add -A && git commit -m "Add reins"
   ```

   Your code probably breaks the plan in a few places already. You don't have to fix them today: the first command writes them down in `.reins/baseline.json` (the "baseline"). From then on those are tolerated, and only **new** problems stop a commit. When you fix an old one, it leaves the list.

6. **Make the check required on GitHub.** In the repo's settings, protect `main` so a pull request can only merge when the **reins** check passes. The check before each commit can be skipped on someone's computer; a required check on GitHub cannot.

→ Each step with what you should see and what to do when something fails: **[docs/getting-started.md](docs/getting-started.md)**

## What happens when a rule breaks

Say your plan puts `src/lib` (shared helpers) below `src/features`: helpers may not import features. An agent writes this helper and commits:

```js
// src/lib/money.js
import { CartSummary } from '@/features/cart';
```

The commit is stopped:

```console
✖ error layer-direction  src/lib/money.js → src/features/cart/index.js
    Why: src/lib/money.js (shared) imports src/features/cart/index.js (features), but features is above shared.
    Fix: Move what src/lib/money.js needs from features down to shared or a lower layer, or invert the dependency (pass it in as props or callbacks).

Result: FAIL (new errors)
```

The agent reads the **Why** and the **Fix**, moves the code, and commits again; this time it passes. You see the change only once it respects the plan. If someone skips the check on their computer, the pull request on GitHub fails with the same message.

## What you get

| Without reins | With reins |
| --- | --- |
| A shared helper imports from a feature. Someone spots it in review, or nobody does | The commit is stopped; the agent reads the fix and corrects it |
| A week later, the agent reads a whole module again to find out what it does and why | The module's note reaches the agent before it starts reading code |
| A long chat with the agent gets summarized to save space, and the task's decisions are lost | The task's notes are in a file, and come back to the agent by themselves |
| Architecture rules live in a long prompt the agent skims | They live in `.reins/architecture.yml`, checked by a tool |
| Adopting rules means fixing all the old problems first | Old problems are written down and tolerated; only new ones fail |
| Pull requests wait for a person to spot the bugs | The AI review comments on every push, before a person reviews: bugs first, each with the fix |

No lock-in: a Node command line tool and plain Markdown files in your repo. No service, no account, no telemetry.

## Day to day

After setup, **people talk to their agent, and the agent runs reins**. Nobody on the team needs to learn its commands.

```mermaid
flowchart LR
    ask["You ask your agent<br/>for a change"] --> notes["The agent reads<br/>the notes of the area"]
    notes --> code["It writes the code"]
    code --> hook{"reins check<br/>on commit"}
    hook -- "breaks a rule" --> code
    hook -- "ok" --> pr["Pull request:<br/>the same check on GitHub"]
    pr --> main["Merge to main"]
```

| You want to | Ask your agent |
| --- | --- |
| Start a task | *"add a coupon field to the cart"* |
| Pick a task up in a new session | *"continue the coupon task"* |
| Close a task | *"close the task"* (in Claude Code: `/reins-done`) |

More requests and how a task goes from start to pull request: **[team guide](docs/team-guide.md)**.

## Optional: AI review of pull requests

Once reins works for you, you can add an AI that reviews every pull request. It reads the change together with your plan and your notes, and leaves one comment: what the change does, then the problems it found (bugs, security, performance first), each with how to fix it. It never changes your code.

It runs on your own account with an AI provider (Anthropic, OpenAI, Google, Groq, DeepSeek, Qwen…), so it needs that provider's API key, saved as a secret on GitHub. With the default model it costs a few cents per push.

```bash
npx reins install --review    # Anthropic by default; --provider openai, google or groq
```

Then save the key on GitHub and open a pull request. Step by step, including other providers: **[getting started, part 2](docs/getting-started.md#part-2--turn-on-the-ai-review)**.

## More that comes with it

These pieces are there from the start; your agent uses them when they help. They are **experimental**: they work and are tested, and real use decides which stay.

| Piece | What it does |
| --- | --- |
| Task notebooks | A file per task with its goal, steps and next step, so a task can span several sessions |
| Impact | Before changing a shared file, the agent sees which areas use it |
| Architecture map | A comment on every pull request with the new dependencies between areas |
| Backlog | Improvements found in audits are kept in a list, so the next audit doesn't start from zero |
| Doctor | `npx reins doctor` warns when a note fell behind its code or something is not in place |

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
| `reins check`, before each commit and on GitHub | Module notes and task notebooks |
| The baseline: old problems tolerated, new ones fail | Skills (`/reins-done`, `/reins-notes`…) |
| The required **reins** check on `main` | Sizing each task before starting |

The left side holds no matter what the agent does. The right side is short Markdown that reaches the agent at the right moment: a module's note when it opens the module, the task's notebook when a session starts.

- **The check** has four rules: `layer-direction` (lower layers never import upper ones), `domain-boundary` (areas use each other only through their public entry file), `no-cycles` (no imports in a loop), and `next-server-client` for Next.
- **A note** is one `.reins/notes/<area>.md` in git: purpose, map, decisions with their why, and traps. For example, what the agent receives before editing the cart:

```markdown
## Purpose
Cart state and totals for the checkout.

## Decisions
- 2026-10-28: totals are integer cents. Why: float rounding broke the invoices.

## Traps
- `clear()` keeps the coupon on purpose: the coupon belongs to the session, not to the cart.
```

→ In depth: [how it works](docs/how-it-works.md) · [notes and notebooks](docs/context-between-sessions.md) · [every command](docs/commands.md) (or `npx reins --help`) · [`architecture.yml` reference](docs/architecture-yml.md) · [a full tour with real output](docs/walkthrough.md)

## Status

The check, `init`, the JavaScript adapter, and the check before each commit and on GitHub are **stable**. The rest works and is tested, and is **experimental**: real use decides what stays, what gets simpler and what goes. Piece by piece: [docs/STATUS.md](docs/STATUS.md).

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

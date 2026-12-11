<div align="center">

<img src="docs/assets/reins-mascot.svg" alt="reins: a rider holding the reins of a galloping horse" width="168" height="126">

# reins

**Hold the reins of your coding agents.**

Your project's knowledge in files your agents read, your architecture as a check, and an AI review of every pull request,<br>
for the agents you already use: Claude Code, Codex, Cursor or any other.

[![downloads](https://img.shields.io/npm/d18m/@agentreins/cli?style=flat-square&labelColor=30363d&logoColor=white&label=downloads&logo=npm&color=57606a)](https://www.npmjs.com/package/@agentreins/cli)
[![version](https://img.shields.io/npm/v/@agentreins/cli?style=flat-square&labelColor=30363d&logoColor=white&label=npm&logo=npm&color=57606a)](https://www.npmjs.com/package/@agentreins/cli)
[![ci](https://img.shields.io/github/actions/workflow/status/fredarcito/reins/ci.yml?branch=main&style=flat-square&labelColor=30363d&logoColor=white&label=ci&logo=githubactions)](https://github.com/fredarcito/reins/actions/workflows/ci.yml)
[![reins check](https://img.shields.io/github/actions/workflow/status/fredarcito/reins/reins.yml?branch=main&style=flat-square&labelColor=30363d&logoColor=white&label=reins%20check&logo=githubactions)](https://github.com/fredarcito/reins/actions/workflows/reins.yml)
[![node](https://img.shields.io/node/v/@agentreins/cli?style=flat-square&labelColor=30363d&logoColor=white&label=node&logo=nodedotjs&color=57606a)](https://nodejs.org)

**[Website](https://fredarcito.github.io/reins/)** · **[Getting started](docs/getting-started.md)** · **[Team guide](docs/team-guide.md)** · **[FAQ](docs/faq.md)** · **[Docs](docs/README.md)** · **[npm](https://www.npmjs.com/package/@agentreins/cli)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/hero-dark.svg">
  <img src="docs/assets/readme/hero.svg" alt="The same request twice: without reins the agent writes a new button and the app ends up with two styles; with the note of the ui area it uses the existing Button component" width="760">
</picture>

<br><sub>Your agent doesn't know your project's conventions. reins gives it the notes your team wrote, before it writes code.</sub>

</div>

## What it does

- 🧠 **Your project's context lives in files.** Each area of the code gets a short note (what it does, why, its traps) in `.reins/notes/`, kept in git. When the agent works on that area, reins hands it the note first. No hidden memory: anyone can read and edit the notes.
- 🤖 **A review that knows your project** *(optional)*. One comment per pull request push, checked against your notes, your plan and your team's own checklist: bugs, security and performance first, each with the fix. It runs on your own AI provider (Anthropic, OpenAI, Google, DeepSeek…) for a few cents per push.
- 🔒 **Your architecture becomes a check.** You write down which code may use which. A commit that breaks it is stopped, with the reason and the fix, whatever agent wrote it.

**Who it is for:** teams that write code with AI agents and are tired of explaining the same project to them every session: in a project with several areas or layers (a frontend with features and shared code, a Rails app, a Rust workspace), where the team's decisions and boundaries should hold no matter who or what writes the code.

## Install

In the root of your project, with Node 22 or newer. Works with Vite + React, Next, Ruby on Rails and Rust. The commands use pnpm, which we recommend; with npm, write `npm install -D` and `npx reins` instead.

```bash
# 1. Install the packages (Rails: @agentreins/adapter-rails · Rust: @agentreins/adapter-rust)
pnpm add -D @agentreins/cli @agentreins/adapter-js

# 2. Connect it to the repo: a check before each commit, the same check on GitHub, a .reins/ folder
#    (it only adds files, never overwrites yours)
pnpm reins install

# 3. reins reads your code and drafts the plan (.reins/architecture.yml) and one note per area
pnpm reins init
```

4. **Review the draft with your agent.** The draft describes the code as it is today; you decide what it should be. In Claude Code: `/reins-arch`, then `/reins-notes`. With another agent, ask: *"review .reins/init-report.md and propose changes to .reins/architecture.yml"*, then *"fill in the TODO lines of the notes in .reins/notes/"*.
5. **Accept the problems that already exist, and commit.**

   ```bash
   pnpm reins check --update-baseline
   pnpm reins check                     # must say: Result: pass
   git add -A && git commit -m "Add reins"
   ```

   Your code probably breaks the plan in a few places already. You don't have to fix them today: the first command writes them down in `.reins/baseline.json` (the "baseline"). From then on those are tolerated, and only **new** problems stop a commit. When you fix an old one, it leaves the list.

6. **Make the check required on GitHub.** In the repo's settings, protect `main` so a pull request can only merge when the **reins** check passes. The check before each commit can be skipped on someone's computer; a required check on GitHub cannot.

→ Each step with what you should see and what to do when something fails: **[docs/getting-started.md](docs/getting-started.md)**

## What your agent gets

### Your project's knowledge, before it writes code

Each area has a short note in `.reins/notes/`: what it does, the decisions with their why, and the traps. When the agent opens a file of that area, reins hands it the note first, in every session and with any agent. This is what it receives before editing the cart:

```markdown
## Purpose
Cart state and totals for the checkout.

## Decisions
- 2026-10-28: totals are integer cents. Why: float rounding broke the invoices.

## Traps
- `clear()` keeps the coupon on purpose: the coupon belongs to the session, not to the cart.
```

`reins init` drafts the notes from your code; your agent fills them in with you (`/reins-notes`), and closing a task (`/reins-done`) adds what was learned. The note is in git, so the next session, and the next teammate, start from it.

### A review that knows your project *(optional)*

Every push to a pull request gets one comment: what the change does, then the problems, bugs, security and performance first, each with the fix. It reads the change together with your notes, your plan and your team's checklist (`.reins/review/checklist.md`), so it catches what a generic reviewer can't: a decision the change goes against, a trap it walks into. It never changes your code.

It runs on your own AI provider (Anthropic, OpenAI, Google, Groq, DeepSeek, Qwen…): a few cents per push, not a seat per developer. It can be paused for a few days with one repository variable.

```bash
pnpm reins install --review    # Anthropic by default; --provider openai, google or groq; any other: --model deepseek/deepseek-v4-flash
```

Then save the provider's key as a GitHub secret and open a pull request. Step by step: **[getting started, part 2](docs/getting-started.md#part-2--turn-on-the-ai-review)**.

### A check for what must never slip

You write down which code may use which in `.reins/architecture.yml`. Say shared helpers in `src/lib` may not import features, and an agent writes `import { CartSummary } from '@/features/cart'` in `src/lib/money.js`. The commit is stopped:

```console
✖ error layer-direction  src/lib/money.js → src/features/cart/index.js
    Why: src/lib/money.js (shared) imports src/features/cart/index.js (features), but features is above shared.
    Fix: Move what src/lib/money.js needs from features down to shared or a lower layer, or invert the dependency (pass it in as props or callbacks).
```

The agent reads the **Why** and the **Fix**, corrects it and commits again. The same check runs on GitHub, so skipping it on a computer doesn't get the change merged.

## What you get

| Without reins | With reins |
| --- | --- |
| You explain the same conventions to the agent every session | They are in the area's note, and reach the agent before it writes code |
| A week later, the agent reads a whole module again to find out what it does and why | The module's note tells it in a few lines |
| A long chat with the agent gets summarized to save space, and the task's decisions are lost | The task's notes are in a file, and come back to the agent by themselves |
| A generic review flags style and misses that the change breaks a team decision | The review reads your notes and checklist, and costs cents per push |
| A shared helper imports from a feature. Someone spots it in review, or nobody does | The commit is stopped; the agent reads the fix and corrects it |
| Adopting rules means fixing all the old problems first | Old problems are written down and tolerated; only new ones fail |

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

## More that comes with it

These pieces are there from the start; your agent uses them when they help.

| Piece | What it does |
| --- | --- |
| Task notebooks | A file per task with its goal, steps and next step, so a task can span several sessions |
| Impact | Before changing a shared file, the agent sees which areas use it |
| Architecture map | A comment on every pull request with the new dependencies between areas |
| Backlog | Improvements found in audits are kept in a list, so the next audit doesn't start from zero |
| Doctor | `pnpm reins doctor` warns when a note fell behind its code or something is not in place |

## Updating

```bash
pnpm reins update    # updates the packages and reins' own files; never touches your notes, plan or baseline
pnpm reins doctor    # checks that everything is in place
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
- **A note** is one `.reins/notes/<area>.md` in git: purpose, map, decisions with their why, and traps ([example above](#your-projects-knowledge-before-it-writes-code)).

→ In depth: [how it works](docs/how-it-works.md) · [notes and notebooks](docs/context-between-sessions.md) · [every command](docs/commands.md) (or `pnpm reins --help`) · [`architecture.yml` reference](docs/architecture-yml.md) · [a full tour with real output](docs/walkthrough.md)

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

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

<table>
<tr>
<td width="33%" valign="top">

### 🧠 Knowledge

Every area of your code carries its own knowledge: what it does, its decisions and its traps. Your agent **knows it before** writing code, in every session, with any agent. Written once, kept in git, readable by anyone.

[How it works ↓](#-your-projects-knowledge-before-it-writes-code)

</td>
<td width="33%" valign="top">

### 🤖 Review

More precise reviews, because they start from **your project's knowledge**, not from guesses. Every push is checked against what your team decided: bugs, security and performance first, on your own AI provider, for cents. *Optional.*

[How it works ↓](#-a-review-that-knows-your-project)

</td>
<td width="33%" valign="top">

### 🔒 Architecture

You write down which code may use which. A commit that breaks it is stopped with **the reason and the fix**, before anyone reviews it, whoever or whatever wrote it. Old problems are tolerated; only new ones fail.

[How it works ↓](#-a-check-for-what-must-never-slip)

</td>
</tr>
</table>

**Who it is for:** teams that write code with AI agents and are tired of explaining the same project to them every session, in a project with several areas or layers (a frontend with features and shared code, a Node or Rails backend, a Rust workspace).

<br>

## 🚀 Install

**Let your agent do it.** Paste this into Claude Code, Codex, Cursor or any agent, from the root of your project. It runs every command for you, and stops to ask for your OK on each decision: what to install, the architecture plan, the commit and pull request ([what it does](docs/install-with-an-agent.md)):

```text
Install reins in this project. Follow https://raw.githubusercontent.com/fredarcito/reins/main/docs/install-with-an-agent.md
```

**Or by hand,** from the root of your project, with **Node 22** or newer. One command, which asks before each step:

```bash
npx @agentreins/cli setup
```

| Your stack | What it installs |
| --- | --- |
| Vite + React, Next, React Native, Expo, Node servers and Nest (JS / TS) | `@agentreins/adapter-js` |
| Ruby on Rails (with or without a `package.json`; Ruby is not needed) | `@agentreins/adapter-rails`, plus `adapter-js` with a Vite frontend |
| Rust, or a Tauri app | `@agentreins/adapter-rust`, plus `adapter-js` for Tauri |

It asks like `create-next-app`, with what it found already selected, so you mostly press Enter: which languages, which package manager, a git hook tool when the repo has none (Husky when the repo has JavaScript code, lefthook for Rails or Rust alone), and whether to review every pull request with AI (off unless you pick a provider; it then offers to add the key with `gh secret set`, which asks for it hidden). Then it installs the CLI and the adapters, connects reins to the repo (a check before each commit, the same check on GitHub, a `.reins/` folder; it never overwrites your files) and drafts the plan (`.reins/architecture.yml`) and one note per area. `--dry-run` shows the plan without changing anything. Each step by hand: [Getting started](docs/getting-started.md).

**Then open your agent and ask, one step at a time.** The draft describes the code as it is today; you decide what it should be. Your agent proposes, you approve. `setup` ends by printing these same steps.

| Step | In Claude Code | With any other agent, ask |
| --- | --- | --- |
| 1 · Review the architecture plan: which areas the code has and which may import which | `/reins-arch` | *"Review .reins/init-report.md and propose changes to .reins/architecture.yml"* |
| 2 · Fill in the knowledge of each area: what it is for, its decisions and traps | `/reins-notes` | *"Fill in the TODO lines of the notes in .reins/notes/"* |

**Accept the problems that already exist, and commit.**

```bash
pnpm reins check --update-baseline
pnpm reins check                     # must say: Result: pass
git add -A && git commit -m "Add reins"
```

Your code probably breaks the plan in a few places already. You don't fix them today: the first command writes them down in `.reins/baseline.json`, and from then on only **new** problems stop a commit.

**6 · Make the check required on GitHub.** Protect `main` so a pull request merges only when the **reins** check passes. The check before each commit can be skipped on a computer; a required check on GitHub cannot.

> [!TIP]
> With npm, write `npm install -D` and `npx reins`. Each step with what you should see, and what to do when something fails: **[getting started](docs/getting-started.md)**.

<br>

## 🎯 What your agent gets

### 🧠 Your project's knowledge, before it writes code

> Written once, read by every agent, every session.

Each area has a short note in `.reins/notes/`. When the agent opens a file of that area, reins hands it the note first. This is what it receives before editing the cart:

```markdown
## Purpose
Cart state and totals for the checkout.

## Decisions
- 2026-10-28: totals are integer cents. Why: float rounding broke the invoices.

## Traps
- `clear()` keeps the coupon on purpose: the coupon belongs to the session, not to the cart.
```

`reins init` drafts the notes from your code, your agent fills them in with you (`/reins-notes`), and closing a task (`/reins-done`) adds what was learned. The notes are in git: the next session, and the next teammate, start from them.

### 🤖 A review that knows your project

> One comment per push, checked against what your team knows. *Optional.*

It reads the change together with your notes, your plan and your team's checklist (`.reins/review/checklist.md`), so it catches what a generic reviewer can't: a decision the change goes against, a trap it walks into. Bugs, security and performance first, each with the fix. It never changes your code.

| 💸 Cost | 🔌 Providers | 🎛️ Control |
| --- | --- | --- |
| A few cents per push, on your own AI provider: not a seat per developer | Anthropic (default), OpenRouter, OpenAI, Google, Groq, DeepSeek, Qwen… | Skip one pull request with a label; pause it for a few days with one repository variable |

```bash
pnpm reins install --review    # then save the provider's key as a GitHub secret and open a pull request
```

Step by step, with other providers: **[getting started, part 2](docs/getting-started.md#part-2--turn-on-the-ai-review)**.

### 🔒 A check for what must never slip

> Your architecture, checked on every commit and pull request.

You write down which code may use which in `.reins/architecture.yml`. Say shared helpers in `src/lib` may not import features, and an agent writes `import { CartSummary } from '@/features/cart'` in `src/lib/money.js`. The commit is stopped:

```console
✖ error layer-direction  src/lib/money.js → src/features/cart/index.js
    Why: src/lib/money.js (shared) imports src/features/cart/index.js (features), but features is above shared.
    Fix: Move what src/lib/money.js needs from features down to shared or a lower layer, or invert the dependency (pass it in as props or callbacks).
```

The agent reads the **Why** and the **Fix**, corrects it and commits again. The same check runs on GitHub, so skipping it on a computer doesn't get the change merged.

<br>

## ⚖️ Without and with reins

| | Without reins | With reins |
| :---: | --- | --- |
| 🧠 | You explain the same conventions to the agent every session | They are in the area's note, and reach the agent before it writes code |
| 🧠 | A week later, the agent reads a whole module again to find out what it does and why | The module's note tells it in a few lines |
| 🧠 | A long chat gets summarized to save space, and the task's decisions are lost | The task's notes are in a file, and come back to the agent by themselves |
| 🤖 | A generic review flags style and misses that the change breaks a team decision | The review reads your notes and checklist, for cents per push |
| 🔒 | A shared helper imports from a feature. Someone spots it in review, or nobody does | The commit is stopped; the agent reads the fix and corrects it |
| 🔒 | Adopting rules means fixing all the old problems first | Old problems are written down and tolerated; only new ones fail |

No lock-in: a Node command line tool and plain Markdown files in your repo. No service, no account, no telemetry.

<br>

## 💬 Day to day

After setup, **people talk to their agent, and the agent runs reins**. Nobody on the team needs to learn its commands.

```mermaid
flowchart LR
    ask["You ask your agent<br/>for a change"] --> notes["The agent reads<br/>the notes of the area"]
    notes --> code["It writes the code"]
    code --> hook{"reins check<br/>on commit"}
    hook -- "breaks a rule" --> code
    hook -- "ok" --> pr["Pull request:<br/>check and AI review"]
    pr --> main["Merge to main"]
```

| You want to | Ask your agent |
| --- | --- |
| Start a task | *"add a coupon field to the cart"* |
| Pick a task up in a new session | *"continue the coupon task"* |
| Close a task | *"close the task"* (in Claude Code: `/reins-done`) |
| Go through the pull request's review comments | *"let's go through the PR comments"* (in Claude Code: `/reins-pr-feedback`) |
| Add a rule for the review | *"add to our review checklist: user-facing text goes through t()"* |

More requests, and how a task goes from start to pull request: **[team guide](docs/team-guide.md)** · short answers: **[FAQ](docs/faq.md)**.

<br>

## 🧰 More that comes with it

These pieces are there from the start; your agent uses them when they help.

| Piece | What it does |
| --- | --- |
| 📓 Task notebooks | A file per task with its goal, steps and next step, so a task can span several sessions |
| 🎯 Impact | Before changing a shared file, the agent sees which areas use it |
| 🗺️ Architecture map | A comment on every pull request with the new dependencies between areas |
| 📋 Backlog | Improvements found in audits are kept in a list, so the next audit doesn't start from zero |
| 🩺 Doctor | `pnpm reins doctor` warns when a note fell behind its code or something is not in place |

<br>

## 🔄 Updating

```bash
pnpm reins update    # updates the packages and reins' own files; never touches your notes, plan or baseline
pnpm reins doctor    # checks that everything is in place
```

Commit what changed (`.reins/`, `.claude/`, `AGENTS.md`). Details: [docs/updating.md](docs/updating.md) · [changelog](CHANGELOG.md).

<br>

## ⚙️ How it works

Everything in reins falls on one side of this line:

| Enforced by a tool | Guidance for the agent |
| --- | --- |
| `reins check`, before each commit and on GitHub | Module notes and task notebooks |
| The baseline: old problems tolerated, new ones fail | Skills (`/reins-done`, `/reins-notes`…) |
| The required **reins** check on `main` | Sizing each task before starting |

The left side holds no matter what the agent does. The right side is short Markdown that reaches the agent at the right moment: a module's note when it opens the module, the task's notebook when a session starts. The check has four rules: `layer-direction` (lower layers never import upper ones), `domain-boundary` (areas use each other only through their public entry file), `no-cycles` (no imports in a loop), and `next-server-client` for Next.

**In depth:** [how it works](docs/how-it-works.md) · [notes and notebooks](docs/context-between-sessions.md) · [every command](docs/commands.md) · [`architecture.yml` reference](docs/architecture-yml.md) · [a full tour with real output](docs/walkthrough.md)

<br>

<details>
<summary><b>🛠️ Developing this repo</b></summary>

<br>

Requirements: Node 22 or newer, pnpm.

```bash
pnpm install
pnpm lint       # syntax, import boundaries, AGENTS.md rules, mermaid diagrams, package metadata
pnpm test       # every package (node:test)
pnpm self-check # this repo's own architecture, checked by its own reins check
pnpm pack:all   # tarballs in .tarballs/ to install in another repo
```

Packages: `packages/core` (framework-agnostic checks), `packages/cli` (the `reins` command), `packages/adapters/*` (JavaScript, Rails, Rust). Templates copied into consumer repos live in `templates/`, test repos in `examples/`, the landing page in `site/`. Dependency direction: `cli` → `adapters` → `core`. How to contribute: [CONTRIBUTING.md](CONTRIBUTING.md). Rules for agents working here: [AGENTS.md](AGENTS.md). Every other document: [docs/README.md](docs/README.md).

</details>

<div align="center">

<sub>MIT licensed · [LICENSE](LICENSE)</sub>

</div>

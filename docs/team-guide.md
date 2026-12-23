<div align="center">

<img src="assets/reins-mascot.svg" alt="reins: a rider holding the reins of a galloping horse" width="120" height="90">

# Team guide

**Working in a repo that uses reins.**<br>
You don't need to learn its commands: you talk to your agent (Claude Code, Codex, Cursor…), and the agent runs reins.

[What is reins?](#what-is-reins) · [How a task works](#how-a-task-works) · [AI review](#ai-review-of-each-pr-optional) · [Cheat sheet](#cheat-sheet) · [10 questions](faq.md)

</div>

<br>

> [!NOTE]
> **Adopting reins?** You can paste this guide as the description of the adoption PR. Replace the examples (layers, areas, numbers) with the repo's own, from `.reins/architecture.yml` and `.reins/init-report.md`.

## What is reins?

A dev tool ([npm](https://www.npmjs.com/package/@agentreins/cli)) that does two things:

| | | |
| :---: | --- | --- |
| 🔒 | **It protects the architecture** | It blocks commits that break how the app is organized. Example: a helper in `src/lib` importing from a feature in `src/features` |
| 🧠 | **It gives coding agents memory** | Agents forget everything between sessions. reins keeps short notes per area and a notebook per task, and the agent reads them before working |

### Setup (once)

```bash
git pull && pnpm install      # or npm install / yarn
```

The pre-commit hook and the CLI come with the dev dependencies. That's all.

<br>

---

## Part 1 · What's in the repo

Almost all of it is config, not app code:

| File | What it is |
| --- | --- |
| `.reins/architecture.yml` | **The plan:** layers, areas and rules ([see below](#the-plan-how-the-app-is-organized)) |
| `.reins/baseline.json` | The problems that already existed when reins arrived. They're tolerated; only new ones fail |
| `.reins/notes/*.md` | One note per area ([see Notes](#notes)) |
| `.reins/agents/`, `.reins/skills/`, `.reins/review/` | Empty on purpose: the place for the team's own agents, skills and review checklist |
| `.reins/core/` | reins' own files |
| `AGENTS.md`, `.claude/` | Instructions, skills, agents and hooks for coding agents |
| The pre-commit hook, `.github/workflows/reins.yml` | The check on commit and on each PR |

> [!WARNING]
> **Don't edit `.reins/core/`**: every update rewrites it. To change one of its files, see [Customizing for the team](#customizing-for-the-team).

### The plan: how the app is organized

"The plan" is `.reins/architecture.yml`: a short file that says how the code is supposed to be organized. reins checks every commit and PR against it. It has three parts.

#### 1 · Layers: who can import whom

Imports only go down. For example:

| Layer | Folders | Can import |
| --- | --- | --- |
| app | `src/pages/**`, `src/App.jsx` | features, components, shared |
| features | `src/features/**` | components, shared |
| components | `src/components/**` | shared |
| shared | `src/lib/**`, `src/hooks/**` | only shared |

❌ **Fails:** a hook in `src/hooks` importing a page from `src/pages`.

#### 2 · Areas (domains): each feature keeps its internals to itself

An area groups the folders of one feature, for example **cart** = `src/features/cart/**`. Each area has a **public entry**, such as `src/features/cart/index.js`. Other areas use cart only through that file, never its internals.

❌ **Fails:** `catalog` importing `src/features/cart/cartStore.js` directly.

#### 3 · Rules

| Rule | What it checks |
| --- | --- |
| **Layers** | Imports only go down |
| **Areas** | Other areas only through the public entry |
| **No cycles** | No files importing each other in a loop |
| **Plan changes** | A PR that edits the plan, or adds problems to the baseline, gets an `integrity` warning so reviewers notice |

Problems that already existed are frozen in `.reins/baseline.json`. They don't fail; only new ones do.

> [!NOTE]
> **What the plan isn't:** it doesn't judge code style, naming or logic. It only looks at **who imports whom**.

#### Changing the plan

The plan describes today's app, and it changes when the app does. `/reins-arch` compares the plan with the code and proposes changes with evidence. It applies **only what you approve**.

| You type | What it does |
| --- | --- |
| `/reins-arch` | Checks that the plan still fits. Worth doing every few months |
| *"/reins-arch add a domain for the new billing pages and draft its note"* | Adds the area and its note |
| *"/reins-arch `src/components/checkout` belongs to cart"* | Moves the folder into the area |

> [!TIP]
> **When a rule doesn't fit.** Sometimes an import that breaks the plan is the right call. Don't skip the check: ask for an exception with its reason, for example *"allow catalog to import CartBadge from cart; it's shared until we move it"*. Plan changes go in a PR like any code, and the `integrity` warning is intended.

### Notes

A note is a short Markdown file about one area, for example `.reins/notes/cart.md`:

| Section | What it says |
| --- | --- |
| **Purpose** | What the area does |
| **Map** | Its key files |
| **How it works** | The main flow |
| **Decisions** | What was decided, and why |
| **Traps** | What looks wrong but is intentional |

The `paths:` line at the top says which files it covers. When the agent opens one of those files, the note reaches it first (automatic in Claude Code; other agents find it through `AGENTS.md`). Notes are also a good intro for people.

| You want to | Example |
| --- | --- |
| Fill in a note's empty parts from the code | `/reins-notes cart` |
| Update notes that fell behind the code | `/reins-notes review` |
| Add something you know | *"add to the cart note that totals are integer cents on purpose"* |
| Edit by hand | Edit the `.md`, then run `pnpm reins sync` |

Commit notes like code.

### Skills and agents

- **A skill** is a ready-made workflow. In Claude Code you start it with a slash: `/reins-done` closes the task step by step. With other agents, say it in words: *"close the task"*.
- **An agent** is a helper with one job that your main agent launches for you. reins ships two:

| Agent | What it does | When | How |
| --- | --- | --- | --- |
| **reviewer** | Reads your uncommitted changes like a teammate and lists problems. Only reads | Before committing medium or large tasks | Usually on its own at the end of large tasks; otherwise *"review my changes"* |
| **explorer** | Maps the code involved (files, areas, notes, risks) before a big change. Only reads | Before the plan of a large task | The agent launches it; you don't need to |

#### Your own: a skill or an agent?

The question that decides it: **does the work need what you already talked about with your agent, or can you hand it over in one sentence and wait for the result?**

| | **Skill** | **Agent** |
| --- | --- | --- |
| **What it is** | A recipe your main agent follows | A separate helper with one job |
| **Who runs it** | Your agent, in your conversation | Another instance, in a clean conversation of its own |
| **What it sees** | Everything you talked about | Only the job your agent hands it |
| **What reaches your conversation** | Every step | Only its result (a list, a plan) |
| **Use it when** | The work needs the task's context or your OK along the way | The work is self-contained, reads a lot, or needs fresh eyes |

**Skill examples:**

| Skill | What it does | Why a skill |
| --- | --- | --- |
| `new-component` | Creates a component the repo's way: its folder, `index.ts`, the component, a test | A recipe your agent follows with your names and decisions |
| `hotfix` | Branch from `main`, the smallest fix, a test that reproduces the bug, a PR with the incident template | Fixed steps, and you decide in between |
| `release` | Bumps the version, writes the changelog, shows you the summary before publishing | It needs to know what changed and your OK |

**Agent examples:**

| Agent | You hand it | It returns | Why an agent |
| --- | --- | --- | --- |
| `tester` | "these 4 files changed" | The missing tests, written | Long, self-contained work that doesn't need to fill your conversation |
| `security-auditor` | "check `src/api/auth`" | Risks with file and line | Reads a lot, only the conclusion matters; read-only |
| `a11y-checker` | "check the checkout components" | Buttons without a label, images without alt | Fresh eyes with a fixed standard |

They combine: a `release` skill can have a step that says *"launch the reviewer on the release's diff"*. The skill holds the procedure; the agent does the isolated part.

#### Creating one

| | Skill | Agent |
| --- | --- | --- |
| **Ask your agent** | `/reins-skill` + what it should do: *"/reins-skill new-component: a folder with index.ts, the component and a test"* | `/reins-agent` + what it should do: *"/reins-agent create a tester that writes missing tests for the files I changed"* |
| **Where it lives** | `.reins/skills/<name>/SKILL.md` | `.reins/agents/<name>.md` |
| **Then** | `pnpm reins sync` generates `.claude/skills/reins-<name>/` for Claude Code | `pnpm reins sync` generates `.claude/agents/reins-<name>.md` for Claude Code |
| **Using it** | `/reins-new-component PriceTag in cart`, or in words (*"create a PriceTag component for the cart"*): the agent loads it when the request matches its `description` | *"use the tester on the files I changed"*; Claude Code may also launch it on its own when the task matches its `description` |

Commit the `.reins/` file and the whole team has it, with its Claude Code copy if the repo commits `.claude/`. A repo that gitignores `.claude/` gets the copy on each machine with `pnpm reins sync --local` (installing dependencies usually runs it, and `reins check` says when it is missing); one installed with `--skip-claude` gets none until `pnpm reins sync --claude`. The `description` line in the file's frontmatter matters most: it is how the agent decides when to use it, so say what it does **and when**.

> [!TIP]
> **Should it run at a fixed moment** (the tester after every medium task, say)? `/reins-agent` proposes one line for your part of `AGENTS.md` (*"Before committing → launch the tester agent"*, with a fallback for agents without sub-agents) and waits for your OK.

> [!NOTE]
> Agents without sub-agents (Codex, Cursor…) follow an agent's file themselves, like a skill: *"follow .reins/agents/tester.md on the files I changed"*.

<br>

---

## Part 2 · Day to day

### How a task works

| | Step | What happens |
| :---: | --- | --- |
| 1 | **Start** | Create the branch, then ask your agent for the task: *"add a coupon field to the cart"*. It says the size first |
| 2 | **Work** | The agent reads the notes of what it touches and keeps the notebook up to date |
| 3 | **Review** | Recommended except for small tasks: *"review my changes before I open the PR"* |
| 4 | **Close** | When it finishes, the agent suggests closing the task. Accept, or type `/reins-done` |
| 5 | **Commit and PR** | You commit; the agent never does. CI runs the same check on the PR |

#### 1 · Start: the size

| Size | When | What the agent does |
| --- | --- | --- |
| **small** | 1–3 files | Just does it |
| **medium** | One area, several files | Reads the note first |
| **large** | Several areas, a feature or a refactor | The explorer maps the code, and the agent shows a plan and **waits for your OK** |

> [!TIP]
> To force a size, start your message with `[quick]` or `[deep]`. Example: *"[quick] fix the typo in the cart header"*.

#### 3 · Review

Say *"review my changes before I open the PR"*. Example of what you get:

```text
1. src/features/cart/CouponField.jsx:42 — no error state when the coupon is
   invalid; users see nothing. Fix: show the API message under the field.
2. src/lib/money.js:18 — the return type changed, but catalog still reads a
   number. Fix: update catalog.
Passed: architecture check, imports, no secrets.
```

Then you decide: *"fix 1, 2 is intentional"*. Without sub-agents (Cursor, Copilot…) the same phrase works: the agent runs `pnpm reins review`, which gives it the diff, the checklist and the notes.

The reviewer checks the architecture, imports between areas, scope (did only what was asked), shared code with its callers updated, error and empty states, tests, notes and secrets. It's worth running when you touched shared code, several areas, or an area you don't know.

> [!IMPORTANT]
> **It doesn't replace the human PR review.** It catches the routine stuff, so the PR review can focus on product and design.

#### 5 · Commit and PR

If the change breaks the plan, the commit stops with the rule, why, and how to fix it. Paste it to your agent: *"fix this"*.

### Closing a task

**When:** the task is finished and you're happy with it, before committing or opening the PR. If the branch has several tasks, close each one.

**What happens:**

1. The agent runs the architecture check and a health check.
2. It writes what it learned into the notes: decisions with their reason, and traps.
3. It tells you what changed, what it verified and what it didn't.
4. It asks you to confirm. **Only you decide it's done.**
5. reins closes it only if every step is done and the notes are updated. If not, it says what's missing.
6. The notebook is deleted a week later. What matters is already in the notes, which are committed.

> [!NOTE]
> **If you don't close it,** it stays open on its branch. New sessions on that branch keep listing it, and its notebook is kept as long as the branch exists. What it learned only reaches the notes, and the next person, when you close it.

### Branches and tasks

**One branch per task** (per ticket), as usual. reins doesn't force it, but it works best that way:

- the task's notebook lives with its branch;
- the size check compares against where the branch started;
- the PR map shows only that change;
- old notebooks are cleaned up when the branch is gone.

Several related tasks on one branch are fine too. Each one gets its own notebook.

**Notebook.** For medium and large tasks the agent keeps one per task: goal, steps, next step. It's local (`.reins/progress/<branch>/`), not committed.

**Resuming:**

| Situation | What happens |
| --- | --- |
| **Same session**, after the conversation gets compacted or you run `/clear` | Claude Code gets its task back on its own |
| **New session** on the same branch | Nothing resumes by itself. The agent sees the open tasks on that branch; tell it which one: *"continue the coupon task"* |
| **Two sessions in parallel** on one branch | Give each its part (*"you do the CSS, the other session is on the JS"*). Each keeps its own notebook; a session never takes over another's task unless you ask |

### Backlog and audits

While working, the agent often spots things worth improving that **aren't part of the current task**: duplicated code, a slow query, a component that should be split. Instead of fixing them on the spot (and turning a small task into a big one), it **writes them down in the backlog** and tells you:

> *"While adding the coupon field I noticed price formatting is duplicated in 3 files in cart. It's not part of this task, so I saved it to the backlog."*

Each item keeps the file and a suggested fix, so whoever picks it up later doesn't have to rediscover it. To work on one, ask for it as its own task, on its own branch: *"do backlog item 3"*.

The backlog is a local list in `.reins/backlog/`, not committed, and the same on every branch. **Each person has their own**; turn what matters to the team into a ticket.

| You want | Use | What it does |
| --- | --- | --- |
| See what's pending | `/reins-backlog` (or *"what's pending?"*) | Lists your backlog and helps you pick the next item. Doesn't read code: fast |
| Find improvements | `/reins-audit cart` | Reads the code and adds findings to your backlog. **Never changes code** |

**Using `/reins-audit`:**

1. **Always pass one area or folder:** `/reins-audit cart`, `/reins-audit src/components`.
2. **Read the result:** each new finding comes with its file, the problem, a suggested fix and the areas it affects. It also lists the old items it re-checked (closes what was fixed, drops what no longer applies) and what it didn't look at.
3. **Act on a finding** as a normal task, on its own branch: *"do backlog item 3"*.
4. **Discard** with a reason: *"drop item 5, the two forms will diverge"*. Reasons worth keeping go into the area's note, so nobody proposes it again.
5. **Repeat now and then:** before a cleanup sprint, when you inherit an area, or after a big feature.

> [!WARNING]
> Without an area or folder, `/reins-audit` audits the whole repo, which is slow and expensive.

<br>

---

## Part 3 · On each pull request

### The architecture map on each PR

CI posts **one comment** per PR, updated on every push:

- new dependencies between areas;
- new areas;
- folders no rule covers;
- who imports the changed code.

A new cross-area import stands out instead of hiding in the diff. If nothing structural changed, it's one line. To skip it on a PR, add the label `reins:no-map`.

### AI review of each PR (optional)

An AI reviewer that knows the repo's notes and plan. It is off until someone turns it on, and it works with the provider the team already pays for (Anthropic, OpenRouter (one key, many models), OpenAI, Google, Groq, DeepSeek, Qwen or any other opencode supports).

#### Turning it on (once, one person)

Step by step, with what to do when it fails: [Getting started, part 2](getting-started.md#part-2--turn-on-the-ai-review). In short:

1. Ask your agent: *"turn on the reins AI review with OpenAI"* (or Anthropic, Google, Groq, DeepSeek…). It runs `reins install --review`, which writes `.reins/review/config.yml` and adds one step to `.github/workflows/reins.yml` without touching the rest. If the workflow is missing permissions or the full git history, the agent adds them.
2. In GitHub: **Settings → Secrets and variables → Actions → New repository secret**, with the name the agent gives you (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`…) and the provider's API key.
3. Commit and open a PR. That PR gets the first review.

> [!CAUTION]
> Saving the secret is the one thing an agent can't do. **The key never goes in the repo.**

#### Who can reach the provider's key

The review runs in the same job as `reins check`, which installs the packages of the pull request and runs its code. So the key can be read by:

| Who | Can they? |
| --- | --- |
| A stranger, with a pull request from a fork | **No.** GitHub gives no secrets to forks, and the review is skipped |
| Someone who can push branches to your repo, or who stole their account | **Yes** |
| A malicious npm package that a pull request adds | **Yes**, when the pull request comes from a branch of your repo |

Any CI that runs a pull request's code next to a secret has this risk. reins can't close it by itself, because whoever can push a branch can also edit the workflow in it. What helps, the most useful first:

1. **A key only for the review, with a spending limit.** If it leaks, you lose what you allowed and nothing else stops working. Works in every repo.
2. **Few people with write access**, and a look at new packages in a pull request.
3. **If you think it leaked:** delete the key in the provider's console, create another one and save it in the same GitHub secret.
4. **A person's approval before GitHub gives the key.** Only in public repos, or private ones with GitHub Enterprise ([GitHub's conditions](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)):
   - In **Settings → Environments**, create `reins-review`, turn on **Required reviewers**, and add the key there as an environment secret with the same name.
   - Delete the repository secret. If it stays, a branch can still read it.
   - In `.github/workflows/reins.yml`, add `environment: reins-review` under `reins:`, next to `runs-on`.

   It has a cost: the whole job waits for the approval on every push, `reins check` included. We have not tried this setup ourselves.

#### On every PR

Drafts are skipped. One comment, edited on every push:

- a few lines on what the PR changes;
- then what it found: **bugs, security and performance first**, then maintainability, each with why and how to fix;
- the most serious ones also get a comment on their line, often with a fix you can apply in one click;
- each one has a collapsed prompt you can paste into any coding agent; minor findings are listed collapsed at the end;
- a problem that was already there, in code your PR moved or rewrote, is listed apart under **"Already there"**: it does not block, but it is cheap to fix while you are in that code.

Each push reviews only what changed since the last one, and a finding you fix gets its thread resolved on the next push. A review costs cents; a push with nothing new costs nothing.

#### Acting on it

Tell your agent *"let's fix the PR comments"*. It lists what is pending, from the reviewer and from teammates, and fixes it. When a finding is wrong or can wait, say so (*"that one is a false positive"*, *"leave it for DEV-1234"*): the agent replies on the thread with your reason and resolves it.

| You want | Do this |
| --- | --- |
| No review on one PR (a rename, a dependency bump) | The label `reins:skip-review`: open the PR as a draft, add it, then mark it ready |
| The whole PR reviewed again, not only the last push | The label `reins:full-review`, then push |
| No review on one push | `[skip ci]` in the commit message (skips the whole workflow, `reins check` too; the next push reviews those changes) |

How and when labels take effect: [getting started, part 4](getting-started.md#on-one-pull-request-or-one-push).

To pause the review on every PR for a while (the budget ran out), set the repository variable `REINS_REVIEW` to `off` on GitHub; delete it to resume. No commit needed (it needs the workflow of reins 0.24 or later): [getting started, pause or turn off the review](getting-started.md#pause-or-turn-off-the-review).

#### Configuring the review

You configure two things, always by asking your agent: it edits the file, and the change goes in a PR like any other, so the team sees it and it applies to everyone.

**Its rules: what it checks.** Out of the box the review checks general things (bugs, security, tests, imports, unusual values). To make it check your team's rules too, say *"add to our review checklist: user-facing text goes through t(), never a hard-coded string"*. The agent writes `.reins/review/checklist.md`, one `- [ ]` line per rule, and from the next push a change that breaks one comes back as a finding. Format, examples and how to write a good rule: [the review checklist](#the-review-checklist).

**Files it skips.** Generated code, translations or fixtures aren't worth a review: say *"make the review skip src/generated"*, and the agent adds the pattern to `ignore` in `.reins/review/config.yml`. Lockfiles, minified files, `dist/`, `build/` and snapshots are already skipped. Only the AI review skips them: `reins check` still checks every file. More: [getting started, files it skips](getting-started.md#files-it-skips).

**Its settings: cost, model, language, what it shows.** They live in `.reins/review/config.yml`, every option there and commented. What to say for each:

| You say | The agent changes | What happens |
| --- | --- | --- |
| *"add to our review checklist: API calls go through src/api, never fetch directly"* | `.reins/review/checklist.md` | The review also checks that, on every PR. Format and examples: [the review checklist](#the-review-checklist) |
| *"the review should check accessibility: buttons with a label, images with alt"* | `.reins/review/checklist.md` | Same: one more item for the team |
| *"use a stronger model to find problems"* | `models.find` in `.reins/review/config.yml` | Finds more, costs more (see below) |
| *"switch the review to Google"* | The models and the key in the workflow step | The agent tells you which secret to create in GitHub |
| *"comment minor findings on their line too"* · *"only critical ones on the line"* | `inline` (default `[critical, major]`) | Which findings also get a comment on their line; the rest stay in the summary |
| *"show minor findings in full"* · *"review in Spanish"* · *"ignore src/generated"* | `severities` · `language` · `ignore` | Next push |
| *"don't let a review cost more than 50 cents"* | `max-cost-per-run` | The second pass is skipped once the first one spent that (a model with no price in opencode's catalog, such as a local one, cannot be capped; the summary says so) |

<details>
<summary><b>What goes where: line comments or the summary</b></summary>

<br>

On the code's lines, only what matters: critical and major findings, once each, resolved by themselves when fixed. Everything else is in the one summary comment: minor findings in a collapsed list at the end, so the PR does not fill up with comments.

Under each finding a small grey line says how likely the review thinks it is and what it needs (`Rare · needs a key mapped by hand`): a rare one is still real, but you can weigh it against your team's setup instead of fixing everything on the list.

Two settings decide it, both in `.reins/review/config.yml`:

```yaml
severities: [critical, major]   # shown in full in the summary; other severities are listed collapsed
inline: [critical, major]       # also get a comment on their line; [] for none
```

</details>

<details>
<summary><b>What a review costs</b></summary>

<br>

Measured on a 37-file PR of this repo (each push reviews only what changed):

| Model that finds | Model that verifies | One push of 10–12 files |
| --- | --- | --- |
| `anthropic/claude-haiku-5-5` (default) | `anthropic/claude-haiku-5-5` | $0.01–0.03 |
| `anthropic/claude-sonnet-5-5` | `anthropic/claude-haiku-5-5` | $0.24 |

</details>

The base checklist and the questions the review asks (logic, contracts, outside input and permissions, unusual values, failure halfway, concurrency and order, state between runs, and docs or instructions that only work in the usual setup) are general and come with reins; updating reins improves them for every repo. What only applies to your repo goes in your checklist or in the module notes, which the review reads too.

<br>

---

## Part 4 · Reference

### Customizing for the team

Teaching reins your team's rules takes a sentence to your agent each time. Step by step, with what you should see: [getting started, part 5](getting-started.md#part-5--make-it-yours).

#### Where a rule goes

The higher in the table, the less it depends on the agent remembering:

| Your rule | Example | Where it goes | What happens |
| --- | --- | --- | --- |
| Who may import whom | *"other areas only use cart through its `index.ts`"* | `.reins/architecture.yml`: `public_api` of the area ([the plan](#the-plan-how-the-app-is-organized)) | **Blocked:** the commit and the PR fail |
| Code format and patterns | *"no default exports"* | ESLint, Prettier | **Blocked** by the linter |
| A convention for the whole repo | *"every component lives in its own folder with an `index.ts`"* | `AGENTS.md`, outside the `reins:rules` block | The agent reads it in every session |
| A decision or trap of one area | *"in cart, prices are integer cents"* | The area's note ([Notes](#notes)) | The agent reads it when it works there |
| Something to check on every PR | *"user-facing text goes through `t()`"* | The [review checklist](#the-review-checklist) | The AI review flags it |
| How to create something | *"a component is a folder, `index.ts`, the component and a test"* | A skill ([creating one](#creating-one)) | The agent follows the recipe |
| A job to hand over | *"write the missing tests for what I changed"* | An agent ([creating one](#creating-one)) | Your agent launches it and gets back the result |

An important rule often lives in two places: a skill so it comes out right, and the checklist so the review catches it when someone skipped the skill.

#### The review checklist

The list the AI review, the `reviewer` agent and `reins review` check every change against; an item a change breaks comes back as a finding.

- **reins brings a base one**, `.reins/core/review/checklist.md` (tests, imports, security, unusual values, failures halfway…). Updates improve it.
- **The team's items** go in `.reins/review/checklist.md`. **The file doesn't exist until you add the first item**: ask *"add to our review checklist: …"*, or create it.
- **One item per line, starting with `- [ ] `.** Nobody ticks the boxes: the review reads each line as a question.
- **Added to the base, never instead of it:** write only your own items.

```markdown
- [ ] New component folders have an `index.ts` that re-exports the component.
- [ ] User-facing text goes through `t()`, never a hard-coded string (a button label, an error message).
- [ ] Prices are integer cents, never floats (`1999`, not `19.99`).
```

A good item can be checked by looking at the diff: *"prices are integer cents"* can, *"the code is clean"* can't. An example in parentheses tells the review what to look for.

#### Changing what reins brings

To change one of reins' skills or agents, copy its file from `.reins/core/` into the matching team folder (`.reins/skills/`, `.reins/agents/`) with the same name, edit it and run `pnpm reins sync`: **the team's copy wins**. The checklist is the exception above: never copy the base one.

### Cheat sheet

| You want to | Ask your agent |
| --- | --- |
| **Tasks** | |
| Start a task | New branch, then *"add a coupon field to the cart"* |
| Resume a task in a new session | *"continue the coupon task"* |
| See what a shared file affects | *"what uses `src/lib/money.js`?"* |
| Review your changes | *"review my changes before I open the PR"* |
| Close the task | `/reins-done` |
| **Pull requests** | |
| Work through the PR's comments | *"let's fix the PR comments"* · *"that one is a false positive"* |
| Turn on the AI review of PRs | *"turn on the reins AI review with Google"* |
| **Plan and notes** | |
| Fill in or refresh notes | `/reins-notes cart` · `/reins-notes review` |
| Add a domain | *"add a domain `auth` with src/pages/signIn and src/pages/resetPassword"*, or `/reins-arch` |
| Change what a domain covers | *"move src/components/checkout into the domain `cart`"* |
| Remove a domain | *"remove the domain `x` and its note"* |
| Add a note without a domain | *"create a note for the login flow, covering src/pages/signIn and src/api/auth.js"* |
| Remove a note | *"delete the note `x`"* |
| Change the plan | `/reins-arch` + what you want |
| **Improvements** | |
| See what's pending | `/reins-backlog` |
| Find improvements | `/reins-audit cart` |
| Create an agent | `/reins-agent` + what it should do |
| **Team rules** | |
| Add a convention for the whole repo | *"add to our part of AGENTS.md: hooks live in `use*.ts` files"* |
| Add a decision of one area | *"add to the cart note: prices are integer cents"* |
| Make the review check something | *"add to our review checklist: user-facing text goes through `t()`"* |
| Create a skill | `/reins-skill` + what it should do |

### Updating reins

When a new version comes out, one person runs this and opens a PR:

```bash
pnpm reins update
```

Everyone else gets it with the next install.

### Without an agent

```bash
pnpm reins check   # checks the whole repo
```

### Good to know

- **Please don't skip the commit hook.** `git commit --no-verify` skips it, but the same check runs on the PR, so the problem only shows up later.
- **What to commit:** everything under `.reins/` except what's git-ignored (`progress/`, `backlog/`, `init-report.md`).
- **Edited a note, skill or agent by hand?** `pnpm reins sync` puts it in `AGENTS.md` and `.claude/`.

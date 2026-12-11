<div align="center">

<img src="assets/reins-mascot.svg" alt="reins: a rider holding the reins of a galloping horse" width="120" height="90">

# Getting started

**From zero to a repo where reins checks every commit<br>and an AI reviews every pull request.**

[Before you start](#before-you-start) · [Part 1 · Install](#part-1--install-reins) · [Part 2 · AI review](#part-2--turn-on-the-ai-review) · [Part 3 · Other providers](#part-3--another-ai-provider-deepseek-qwen-kimi) · [Part 4 · Settings](#part-4--change-the-review-settings-by-hand)

</div>

<br>

| | Part | What you get | Time |
| :---: | --- | --- | :---: |
| 🔒 | **[Install reins](#part-1--install-reins)** | Every commit and pull request is checked against your architecture; your agent gets notes about your code | ~30 min |
| 🤖 | **[Turn on the AI review](#part-2--turn-on-the-ai-review)** *(optional)* | An AI comments on every pull request: bugs, security, performance | ~10 min |
| 🌏 | **[Another AI provider](#part-3--another-ai-provider-deepseek-qwen-kimi)** *(optional)* | The AI review with DeepSeek, Qwen, Kimi, GLM or any other | ~5 min |
| ⚙️ | **[Review settings](#part-4--change-the-review-settings-by-hand)** | Cost limit, language, which findings show, your own checklist | When you need it |

Every step has the same shape: **what to run**, ✅ **what you should see**, and, folded below it, **what to do if you don't see it**.

> [!TIP]
> Only the person who sets reins up needs this guide. The rest of the team talks to their agent, and the agent runs reins: what changes for them is in the [team guide](team-guide.md).

<br>

## Before you start

| | Check | Run | You should see |
| :---: | --- | --- | --- |
| 1 | **Node 22 or newer** | `node -v` | `v22` or higher |
| 2 | **pnpm** | `pnpm -v` | Any version number |
| 3 | **Your project is on GitHub** | `git remote -v` | A line with `github.com` |
| 4 | **A coding agent** | | Claude Code, Codex, Cursor or any other |

<details>
<summary><b>Something is missing?</b></summary>

<br>

- **Node is older than 22, or `command not found`:** install the LTS version from [nodejs.org](https://nodejs.org) and open a new terminal.
- **No pnpm:** run `npm install -g pnpm` (or `corepack enable pnpm`).
- **No `github.com` line:** your project is not on GitHub yet. Create a repo there and push it first.

</details>

**reins understands these projects:**

- **Vite + React**, or **Next** (JavaScript or TypeScript)
- **Ruby on Rails** (with or without Inertia)
- **Rust** (a Cargo project, or the Rust part of a Tauri app)

> [!NOTE]
> This guide uses **pnpm**, the package manager we recommend. Does your project already use npm or yarn (a `package-lock.json` or `yarn.lock` in its folder)? Keep it, and translate the commands:
>
> | This guide says | With npm | With yarn |
> | --- | --- | --- |
> | `pnpm add -D …` | `npm install -D …` | `yarn add -D …` |
> | `pnpm reins …` | `npx reins …` | `yarn reins …` |
> | `pnpm exec husky init` | `npx husky init` | `yarn husky init` |
>
> reins' own messages write `npx reins …`; in a pnpm project, `pnpm reins …` runs the same thing.

<br>

---

## Part 1 · Install reins

### Step 1 · Make a new branch

Everything here goes in one pull request. In your project's folder:

```bash
git checkout -b add-reins
```

✅ **You should see:** `Switched to a new branch 'add-reins'`

### Step 2 · Install the packages

Run the line for your project:

| Your project | Command |
| --- | --- |
| Vite + React, or Next | `pnpm add -D @agentreins/cli @agentreins/adapter-js` |
| Ruby on Rails | `pnpm add -D @agentreins/cli @agentreins/adapter-rails` |
| Rails with Inertia + React | `pnpm add -D @agentreins/cli @agentreins/adapter-rails @agentreins/adapter-js` |
| Rust | `pnpm add -D @agentreins/cli @agentreins/adapter-rust` |
| Tauri (React + Rust) | `pnpm add -D @agentreins/cli @agentreins/adapter-js @agentreins/adapter-rust` |

> [!NOTE]
> A Rails or Rust project with no `package.json`: run `pnpm init` first.

Then check that reins answers:

```bash
pnpm reins --help
```

✅ **You should see:** a list of reins commands.

<details>
<summary><b>It says <code>Command "reins" not found</code></b></summary>

<br>

The install did not work. Run the `pnpm add` line again and read the error it prints.

</details>

### Step 3 · Make sure there is a git hook tool

reins checks each commit before it happens, through a *pre-commit hook*. For that it needs **Husky** or **lefthook**. Check if your project has one:

```bash
ls -a | grep -E "^\.husky$|^lefthook.yml$"
```

| You see | Do this |
| --- | --- |
| `.husky` or `lefthook.yml` | Nothing: go to step 4 |
| Nothing | Install Husky: `pnpm exec husky init` |

✅ **You should see,** after installing Husky: a new `.husky` folder.

> [!WARNING]
> Husky writes one line in `.husky/pre-commit`: `pnpm test`, which runs your tests before each commit. **If your project has no tests**, delete that line, or every commit will fail with `Missing script: test`.

### Step 4 · Connect reins to the repo

```bash
pnpm reins install
```

This only **adds** files; it never changes or deletes yours:

| It adds | What it is for |
| --- | --- |
| `.reins/` | reins' folder: the plan, the notes, its settings |
| `.husky/pre-commit` (or a line in `lefthook.yml`) | Checks each commit |
| `.github/workflows/reins.yml` | Checks each pull request on GitHub |
| A section in `AGENTS.md` | Tells your agent how to work with reins |
| `.claude/` | Commands for Claude Code. Not using it? Run `pnpm reins install --skip-claude` instead |

✅ **You should see:** a list of what it added, then a **Next:** list. Each line there is something still missing.

<details>
<summary><b>What to do with each Next line</b></summary>

<br>

| The Next line says | Do this |
| --- | --- |
| `No Husky or lefthook found` | Go back to step 3, then run `pnpm reins install` again |
| `@agentreins/cli is not in package.json` | Go back to step 2 |
| `In GitHub, protect the main branch` | That's step 9: leave it for now |

</details>

### Step 5 · Let reins draft the plan

```bash
pnpm reins init
```

reins reads your code and writes three things:

| File | What it is |
| --- | --- |
| `.reins/architecture.yml` | **The plan.** The layers of your app (which code may use which) and its areas (cart, checkout, auth…) |
| `.reins/notes/*.md` | **One note per area:** what it does, how it works, its traps. They start mostly empty |
| `.reins/init-report.md` | What reins found, and what it is not sure about |

✅ **You should see** something like:

```text
Wrote .reins/architecture.yml (draft), .reins/baseline.json (3 existing violations frozen) and .reins/init-report.md.
Layers: app > features > components > lib · Domains: cart, checkout, auth
Module notes drafted from the code: .reins/notes/cart.md, …
```

<details>
<summary><b>It says something else</b></summary>

<br>

| It says | Do this |
| --- | --- |
| `Adapter "js" is not installed` | Go back to step 2 |
| `No domains found` | Nothing: your agent adds them in the next step |

</details>

### Step 6 · Review the draft with your agent

reins drafted the plan from the code **as it is today**; you decide what it should be. Open your agent in the project and run these two commands, **one after the other**:

**6a · Review the plan**

```text
/reins-arch
```

The agent reads `.reins/init-report.md` and proposes changes to `.reins/architecture.yml`.

> [!NOTE]
> Your agent has no `/` commands (Codex, Cursor…)? Ask: *"Review .reins/init-report.md and propose changes to .reins/architecture.yml"*

**6b · Fill in the notes**

```text
/reins-notes
```

The agent replaces the `TODO` lines of the notes in `.reins/notes/` with what it learns from the code.

> [!NOTE]
> Your agent has no `/` commands? Ask: *"Fill in the TODO lines of the notes in .reins/notes/"*

The agent proposes each change and **applies nothing until you say yes**. Not sure a change is right? Ask a teammate who knows that code: the plan becomes a rule for the whole team.

✅ **You should see:** `.reins/architecture.yml` with the changes you approved, and notes with real text instead of `TODO`.

### Step 7 · Freeze the problems that already exist

Your code surely breaks the plan in a few places already. You don't have to fix them today: reins writes them down, and only **new** ones stop a commit.

```bash
pnpm reins check --update-baseline
pnpm reins check
```

✅ **You should see,** at the end of the second command: `Result: pass`

<details>
<summary><b>It says <code>Result: fail</code></b></summary>

<br>

Copy the whole message to your agent and ask: *"why does reins check fail?"*. Each error says the rule, the reason and the fix.

</details>

### Step 8 · Save and send it

```bash
git add -A
git commit -m "Add reins"
git push -u origin add-reins
```

✅ **You should see:** the commit go through. That means the hook ran reins and found nothing new.

Now open a pull request on GitHub (it shows a **Compare & pull request** button after the push). After a minute or two:

- ✅ a check called **reins** turns green;
- ✅ a comment shows a map of the change's architecture.

<details>
<summary><b>The commit is blocked</b></summary>

<br>

| The message says | Do this |
| --- | --- |
| A reins rule, why and how to fix it | Show it to your agent: *"fix this reins error"* |
| `Missing script: test` | It's Husky's `pnpm test` line, not reins: delete it from `.husky/pre-commit` (step 3) and commit again |

</details>

### Step 9 · Protect the main branch

The hook on your computer can be skipped (`git commit --no-verify`). This step makes the check impossible to skip.

1. On GitHub, open your repo and click **Settings**.
2. In the left menu, click **Branches**.
3. Click **Add branch protection rule** (or **Add classic branch protection rule**).
4. In **Branch name pattern**, write `main` (or the name of your main branch).
5. Tick **Require a pull request before merging**, and below it **Require approvals**.
6. Tick **Require status checks to pass before merging**. In the search box below it, type `reins` and pick it. *(It only shows up after it ran once, in step 8.)*
7. Click **Create** at the bottom.

Merge your pull request.

> [!IMPORTANT]
> 🎉 **reins is installed.** Every commit and every pull request is now checked against your plan.
>
> **Learn how it works day to day** (how a task goes, notes, skills and agents) in the [team guide](team-guide.md), and share it with your team.

<br>

---

## Part 2 · Turn on the AI review

An AI reads every pull request, along with your plan and your notes, and leaves one comment: what the change does, then the problems it found, most serious first, each with how to fix it. **It never changes your code.**

```mermaid
flowchart LR
    s1["1 · Provider"] --> s2["2 · Turn it on"] --> s3["3 · API key"] --> s4["4 · GitHub secret"] --> s5["5 · Pull request"]
```

### Step 1 · Choose a provider

The AI runs on your own account with an AI provider. You pay them directly, usually a few cents per push.

| Provider | Model it uses | Command for step 2 | Secret name for step 4 |
| --- | --- | --- | --- |
| **Anthropic** ⭐ | Claude Haiku | `pnpm reins install --review` | `ANTHROPIC_API_KEY` |
| OpenAI | GPT-6 Luna | `pnpm reins install --review --provider openai` | `OPENAI_API_KEY` |
| Google | Gemini Flash | `pnpm reins install --review --provider google` | `GOOGLE_GENERATIVE_AI_API_KEY` |
| Groq | GPT-OSS 120B | `pnpm reins install --review --provider groq` | `GROQ_API_KEY` |
| DeepSeek, Qwen, Kimi, GLM, OpenRouter… | The one you choose | See [part 3](#part-3--another-ai-provider-deepseek-qwen-kimi) | |

> [!TIP]
> Not sure? Pick **Anthropic** ⭐: it is the one reins was measured with.

### Step 2 · Turn it on in the repo

Start a new branch and run the command from the table:

```bash
git checkout main && git pull
git checkout -b ai-review
pnpm reins install --review          # or: --provider openai / google / groq
```

✅ **You should see:**

```text
reins install:
  - AI review config: wrote .reins/review/config.yml (find: …, verify: …)
  - CI workflow: …
```

Two files changed:

| File | What it is |
| --- | --- |
| `.reins/review/config.yml` | The review's settings ([part 4](#part-4--change-the-review-settings-by-hand) explains them) |
| `.github/workflows/reins.yml` | The step that runs the review on GitHub |

<details>
<summary><b>It says <code>No .github/workflows/reins.yml: run reins install first</code></b></summary>

<br>

Part 1 is not merged into this branch. Do part 1 first.

</details>

### Step 3 · Get an API key from the provider

An API key is a long password that lets the review use your provider account.

1. Sign in to your provider's console:

   | Provider | Where to create the key |
   | --- | --- |
   | Anthropic | [console.anthropic.com](https://console.anthropic.com) → **API Keys** |
   | OpenAI | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) |
   | Google | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
   | Groq | [console.groq.com/keys](https://console.groq.com/keys) |

2. Create a new key. Name it something like `reins-review`, so you know what it's for.
3. Copy it.
4. Make sure the account has credit (a payment method or prepaid balance). Without credit the review can't run.

> [!CAUTION]
> **Don't paste the key in any file, chat or commit.** It goes only in GitHub, in the next step.

### Step 4 · Save the key in GitHub

1. On GitHub, open your repo and click **Settings**.
2. In the left menu, click **Secrets and variables**, then **Actions**.
3. Click **New repository secret**.
4. In **Name**, write the secret name from the table in step 1, **exactly** as it is. For Anthropic: `ANTHROPIC_API_KEY`.
5. In **Secret**, paste the key.
6. Click **Add secret**.

✅ **You should see:** the secret in the list, with its value hidden. GitHub never shows it again, and it never goes into your code.

### Step 5 · Save and send it

```bash
git add .reins/review .github/workflows/reins.yml
git commit -m "Turn on the AI review"
git push -u origin ai-review
```

Open a pull request, **not a draft**: drafts are skipped.

✅ **You should see,** a few minutes later: a comment from **github-actions** with the reins logo and the status (`all clear`, `nothing blocking`, or `N to fix`). Serious problems also get a comment on their line.

<details>
<summary><b>No comment after 10 minutes?</b></summary>

<br>

Open the pull request's **Checks** tab, click the **reins** job, then the **AI review** step, and read its last lines:

| It says | Do this |
| --- | --- |
| `No provider key … AI review skipped` | The secret is missing or its name is different: go back to step 4 and check the name letter by letter |
| The review comment says `not completed` | The comment says why. Usually the account has no credit, or the key is wrong |
| The step didn't run at all | The pull request is a draft, or it has the `reins:skip-review` label |

</details>

> [!IMPORTANT]
> 🎉 **The AI review is on.** Every pull request gets it from now on, and each new push reviews only what changed.
>
> How to act on its comments, and what to ask your agent to change: [AI review in the team guide](team-guide.md#ai-review-of-each-pr-optional).

<br>

---

## Part 3 · Another AI provider (DeepSeek, Qwen, Kimi…)

The review works with any provider that [opencode](https://opencode.ai) supports: more than 70, the Chinese ones included. You only pick the model; reins finds the name of its key.

> [!NOTE]
> We test the review with Anthropic. Other providers should work the same way, but we have not measured how well they find problems.

### Step 1 · Pick the model

| Provider | Model name to use |
| --- | --- |
| DeepSeek | `deepseek/deepseek-v4-flash` |
| Qwen (Alibaba) | `alibaba/qwen4-max` |
| Kimi (Moonshot) | `moonshotai/kimi-k3.1-pro` |
| GLM (Z.ai) | `zai/glm-5.3` |
| OpenRouter (hundreds of models, one key) | `openrouter/<model>`, e.g. `openrouter/qwen/qwen4-max` |

Another provider, or a newer model? Search for it on [models.dev](https://models.dev): the name is `<provider id>/<model id>`.

### Step 2 · Turn the review on with that model

Instead of [part 2, step 2](#step-2--turn-it-on-in-the-repo), run (or ask your agent to *"set up the AI review with DeepSeek"*):

```bash
pnpm reins install --review --model deepseek/deepseek-v4-flash
```

reins checks the model in models.dev's catalog (it needs internet), writes it in `.reins/review/config.yml` and puts the provider's key in the workflow.

✅ **You should see:** the line `New repository secret named DEEPSEEK_API_KEY`. That is the name your secret needs.

<details>
<summary><b>It says something else</b></summary>

<br>

| It says | Do this |
| --- | --- |
| `Closest: deepseek/deepseek-v4-flash, …` | The model name is written wrong: run it again with one of the names it lists |

The review was already on with another provider? Run the same command: reins switches the model and the key name, and keeps your other settings.

</details>

### Step 3 · Finish like in part 2

Do [part 2](#part-2--turn-on-the-ai-review) from step 3: get the key from your provider, save it in GitHub **with the name reins printed**, then commit and open a pull request.

<details>
<summary><b>By hand, without the command</b> (a machine without internet, or to see exactly what changes)</summary>

<br>

> [!WARNING]
> The review needs a provider that signs in with an API key (a variable whose name ends in `_API_KEY`). Providers that sign in with cloud credentials (Amazon Bedrock, Google Vertex) or a token (Hugging Face) do not work yet, by hand or with the command: the step skips without that key.

1. **Turn the review on** with the plain command, which writes the config and the workflow step for Anthropic:

   ```bash
   pnpm reins install --review
   ```

2. **Find the key's name.** models.dev's table does not show it; its catalog does, in the provider's `env` field. Open [models.dev/api.json](https://models.dev/api.json) in the browser and search for `"env"` under your provider, or in a terminal:

   ```bash
   curl -s https://models.dev/api.json | jq '.deepseek.env'   # ["DEEPSEEK_API_KEY"]
   ```

   When it lists several names ending in `_API_KEY` (Google lists three), any one works. When it lists other names too (Azure's `AZURE_RESOURCE_NAME`), the provider may need them as well.

3. **Change the model.** Open `.reins/review/config.yml`. Near the top you will see:

   ```yaml
   models:
     find: anthropic/claude-haiku-5-5
     verify: anthropic/claude-haiku-5-5
   ```

   Change both lines to your model name, and keep the two spaces at the start of each line. For DeepSeek:

   ```yaml
   models:
     find: deepseek/deepseek-v4-flash
     verify: deepseek/deepseek-v4-flash
   ```

4. **Change the key's name.** Open `.github/workflows/reins.yml` and look for this line (search for `ANTHROPIC_API_KEY`):

   ```yaml
             ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
   ```

   Change **both** names to your provider's key name, and leave the spaces at the start as they are. For DeepSeek:

   ```yaml
             DEEPSEEK_API_KEY: ${{ secrets.DEEPSEEK_API_KEY }}
   ```

   A provider that also needs another variable (Azure's `AZURE_RESOURCE_NAME`): add one more line like it, with its own secret.

5. **Finish like in part 2**, from step 3, with the secret named as in step 2 here.

</details>

<br>

---

## Part 4 · Change the review settings by hand

All the settings are in `.reins/review/config.yml`. Ask your agent to change them (*"don't let a review cost more than 50 cents"*), or edit the file yourself: a line that starts with `#` is off; remove the `#` to turn it on.

| Setting | What it does | Example |
| --- | --- | --- |
| `models.find` | The model that looks for problems | `anthropic/claude-sonnet-5-5` finds more, and costs about 8 times more |
| `models.verify` | The model that double-checks each problem in the code | Usually the same as `find` |
| `max-cost-per-run` | A limit in US dollars per push | `max-cost-per-run: 0.50` |
| `language` | The language of the review | `language: es` for Spanish |
| `severities` | Which problems are shown in full; the rest are listed folded | `severities: [critical, major]` |
| `inline` | Which problems also get a comment on their line | `inline: [critical]`, or `inline: []` for none |
| `max-findings` | How many problems are shown in full | `max-findings: 6` |
| `ignore` | Files the review skips | `- "src/generated/**"` |

### Your own checklist

To make the review always check something of your team (*"API calls go through src/api"*), write it in `.reins/review/checklist.md`, one line each, starting with `- [ ] `:

```markdown
- [ ] API calls go through src/api, never fetch() directly
- [ ] Every button has a label
```

These lines are added to reins' own checklist; they don't replace it.

### On one pull request only

Add a label to the pull request on GitHub:

| Label | What it does |
| --- | --- |
| `reins:skip-review` | No review for this pull request |
| `reins:full-review` | Review the whole pull request again, not only the last push |

### Pause or turn off the review

| You want | Do this |
| --- | --- |
| **Pause it** for a few days (the budget ran out, a busy week) | On GitHub: **Settings → Secrets and variables → Actions → Variables → New repository variable**, name `REINS_REVIEW`, value `off`. No commit and no PR: every pull request, open ones included, skips the review from its next push, and the check says *"reins AI review paused"* (`false`, `no` or `disabled` work too) |
| **Resume it** | Delete the variable, or set it to `on`. The next push is reviewed again |
| **Turn it off for good** | Delete `.reins/review/config.yml` and merge that. The step stays in the workflow and does nothing |

`reins check` and the architecture map keep running while the review is paused or off: they cost nothing.

> [!NOTE]
> The pause needs the workflow of reins 0.24 or later. A repo that turned the review on with an older version: delete the AI review steps from `.github/workflows/reins.yml` (from their `# AI review (optional)` comment to the end of the `AI review` step, keeping any step after it) and run `pnpm reins install --review` again; it adds them back with the pause, and says so when they are missing it.

> [!NOTE]
> Every settings change goes in a pull request like any other code, so the team sees it.

<br>

---

## Where to go next

| | |
| --- | --- |
| 👥 **Your team's day to day** | The [team guide](team-guide.md). Share it with everyone |
| ⬆️ **A new version is out** | `pnpm reins update`, then commit what changed ([updating](updating.md)) |
| 📚 **Every other guide** | The [documentation map](README.md) |

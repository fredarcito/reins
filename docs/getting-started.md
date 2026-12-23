<div align="center">

<img src="assets/reins-mascot.svg" alt="reins: a rider holding the reins of a galloping horse" width="120" height="90">

# Getting started

**From zero to a repo where reins checks every commit<br>and an AI reviews every pull request.**

[Before you start](#before-you-start) · [Part 1 · Install](#part-1--install-reins) · [Part 2 · AI review](#part-2--turn-on-the-ai-review) · [Part 3 · Other providers](#part-3--another-ai-provider-deepseek-qwen-kimi) · [Part 4 · Configure the review](#part-4--configure-the-review) · [Part 5 · Your rules](#part-5--make-it-yours)

</div>

<br>

> [!TIP]
> **Don't want to run the steps yourself?** Open your coding agent in the project and paste: *"Install reins in this project. Follow https://raw.githubusercontent.com/fredarcito/reins/main/docs/install-with-an-agent.md"*. It runs every command and stops four times for your OK: what to install, the architecture plan, the notes and the commit, and the GitHub settings. This guide is the same path, run by you.

| | Part | What you get | Time |
| :---: | --- | --- | :---: |
| 🔒 | **[Install reins](#part-1--install-reins)** | Every commit and pull request is checked against your architecture; your agent gets notes about your code | ~15 min |
| 🤖 | **[Turn on the AI review](#part-2--turn-on-the-ai-review)** *(optional)* | An AI comments on every pull request: bugs, security, performance | ~10 min |
| 🌏 | **[Another AI provider](#part-3--another-ai-provider-deepseek-qwen-kimi)** *(optional)* | The AI review with DeepSeek, Qwen, Kimi, GLM or any other | ~5 min |
| ⚙️ | **[Configure the review](#part-4--configure-the-review)** | Your own review rules, cost limit, language, which findings show | When you need it |
| 🧩 | **[Make it yours](#part-5--make-it-yours)** | Your team's rules: conventions, area decisions, the review checklist, your own skills and agents | ~15 min, then whenever a rule is missing |

Every step has the same shape: **what to run**, ✅ **what you should see**, and, folded below it, **what to do if you don't see it**.

> [!TIP]
> Only the person who sets reins up needs this guide. The rest of the team talks to their agent, and the agent runs reins: what changes for them is in the [team guide](team-guide.md).

<br>

## Before you start

| | Check | Run | You should see |
| :---: | --- | --- | --- |
| 1 | **Node 22 or newer** | `node -v` | `v22` or higher |
| 2 | **A package manager** | `pnpm -v`, `npm -v` or `yarn -v` | Any version number. The installer uses the one your project already has |
| 3 | **Your project is on GitHub** | `git remote -v` | A line with `github.com` |
| 4 | **A coding agent** | | Claude Code, Codex, Cursor or any other |

<details>
<summary><b>Something is missing?</b></summary>

<br>

- **Node is older than 22, or `command not found`:** install the LTS version from [nodejs.org](https://nodejs.org) and open a new terminal.
- **No `github.com` line:** your project is not on GitHub yet. Create a repo there and push it first.

</details>

**reins understands these projects:**

- **JavaScript or TypeScript:** Vite + React, Next, React Native and Expo, Node servers and Nest
- **Ruby on Rails** (with or without Inertia)
- **Rust** (a Cargo project), and **Tauri** (React + Rust)

<br>

---

## Part 1 · Install reins

```mermaid
flowchart LR
    s1["1 · Branch"] --> s2["2 · Installer or agent"] --> s3["3 · Plan"] --> s4["4 · Notes"] --> s5["5 · Commit"] --> s6["6 · Protect main"]
```

### Step 1 · Make a new branch

Everything here goes in one pull request. In your project's folder:

```bash
git checkout -b add-reins
```

✅ **You should see:** `Switched to a new branch 'add-reins'`

### Step 2 · Run the installer, or ask your agent to

Two ways; pick one.

**Ask your agent.** Open Claude Code, Codex, Cursor or any coding agent in the project and paste:

```text
Install reins in this project. Follow https://raw.githubusercontent.com/fredarcito/reins/main/docs/install-with-an-agent.md
```

It runs every command, including steps 3 to 5 below, and stops four times for your OK: what to install, the architecture plan, the notes and the commit, and the GitHub settings. Nothing is committed until you say so. Then go to [step 6](#step-6--protect-the-main-branch).

**Or run the installer yourself:**

```bash
npx @agentreins/cli setup
```

It shows what it found in your project, then asks a few questions with its guess already selected, like `create-next-app`. **Enter** accepts; the arrow keys change it (**Space** ticks or unticks a language).

- **Languages:** JS/TS, Rails or Rust. Tick the ones your project uses.
- **Package manager:** pnpm, npm, yarn or bun.
- **Git hook tool,** only if your project has none. It runs the check before each commit.
- **AI review of pull requests.** Leave **Not now**: you can turn it on in [part 2](#part-2--turn-on-the-ai-review).
- **Go ahead?** It lists what it will do. Nothing changes until you say yes.

Then it installs the packages and adds reins' files; it never deletes yours.

✅ **You should see:** `✔ reins is set up. Nothing is committed yet.`, and the next steps, which are the ones below.

<details>
<summary><b>What it adds</b></summary>

<br>

- `.reins/architecture.yml`, **the plan:** your app's layers (which code may use which) and its areas (cart, checkout, auth…). A draft, from your code as it is today.
- `.reins/notes/`, **one note per area,** with `TODO` lines to fill in.
- `.reins/baseline.json`, the problems your code already has. Only **new** ones stop a commit.
- A pre-commit hook and `.github/workflows/reins.yml`, which check each commit and each pull request.
- A section in `AGENTS.md`, and `.claude/`, so your agent knows how to work with reins.

</details>

<details>
<summary><b>It stopped with an error</b></summary>

<br>

The message says which step failed and why. Fix that and run `npx @agentreins/cli setup` again: what is already done is kept. Still stuck? Copy the whole message to your agent and ask: *"why did reins setup fail?"*

</details>

<details>
<summary><b>I'd rather not use the installer</b></summary>

<br>

The installer runs these steps. To run them yourself (with npm: `npm install -D` and `npx @agentreins/cli`; with yarn: `yarn add -D` and `yarn reins`):

1. **Install the packages** for your project:

   - Vite + React, Next, React Native, Expo, Node servers or Nest:
     `pnpm add -D @agentreins/cli @agentreins/core @agentreins/adapter-js`
   - Ruby on Rails:
     `pnpm add -D @agentreins/cli @agentreins/core @agentreins/adapter-rails`
   - Rails with Inertia + React:
     `pnpm add -D @agentreins/cli @agentreins/core @agentreins/adapter-rails @agentreins/adapter-js`
   - Rust:
     `pnpm add -D @agentreins/cli @agentreins/core @agentreins/adapter-rust`
   - Tauri (React + Rust):
     `pnpm add -D @agentreins/cli @agentreins/core @agentreins/adapter-js @agentreins/adapter-rust`

   A Rails or Rust project with no `package.json`: run `pnpm init` first. A TypeScript project without `typescript` in its `package.json`: add it too.

   ✅ `pnpm reins --help` prints the list of reins commands.

2. **Add a git hook tool,** only if the project has none (no `.husky/`, `lefthook.yml` or `.overcommit.yml`):

   - Has JavaScript:
     `pnpm add -D husky && pnpm exec husky init`
   - Rails or Rust alone:
     `pnpm add -D lefthook && pnpm pkg set scripts.prepare="lefthook install" && pnpm exec lefthook install`

   The `prepare` script turns the hook on for every teammate when they install the dependencies (`husky init` adds it for you). Husky also writes `pnpm test` in `.husky/pre-commit`: delete that line if your project has no tests.

3. **Connect reins to the repo:** `pnpm reins install`. It adds the pre-commit hook, the CI workflow and the agent files. Its **Next:** list says what is still missing.

4. **Draft the plan:** `pnpm reins init`. It writes the plan, the notes and the baseline.

   ✅ `Wrote .reins/architecture.yml (draft), .reins/baseline.json (…) and .reins/init-report.md.`

Then go on with step 3.

</details>

### Step 3 · Review the plan with your agent

reins drafted the plan from your code **as it is today**; you decide what it should be. Open your agent in the project and run:

```text
/reins-arch
```

Your agent has no `/` commands (Codex, Cursor…)? Ask: *"Review .reins/init-report.md and propose changes to .reins/architecture.yml"*

The agent proposes each change with its evidence and **applies nothing until you say yes**. Not sure a change is right? Ask a teammate who knows that code: the plan becomes a rule for the whole team.

✅ **You should see:** `.reins/architecture.yml` with the changes you approved, and `npx @agentreins/cli check` ending in `Result: pass`.

<details>
<summary><b>It says <code>Result: fail</code></b></summary>

<br>

A change to the plan can reveal problems the code already had. To accept them as existing debt, ask your agent to freeze them (`npx @agentreins/cli check --update-baseline`). Otherwise copy the message to your agent and ask: *"why does reins check fail?"*. Each error says the rule, the reason and the fix.

</details>

### Step 4 · Fill in the notes with your agent

```text
/reins-notes
```

Your agent has no `/` commands? Ask: *"Fill in the TODO lines of the notes in .reins/notes/"*

The agent replaces the `TODO` lines with what it learns from the code. It never invents a decision: what the code can't tell, such as why something is the way it is, it asks you. Answer, or skip it for later.

✅ **You should see:** notes with real text instead of `TODO`. No notes at all? Your plan has no areas yet, and there is nothing to fill in.

### Step 5 · Save and send it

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

- **A reins rule:** show the message to your agent and ask *"fix this reins error"*.
- **`Missing script: test`:** that's Husky, not reins. Delete the `pnpm test` line from `.husky/pre-commit` and commit again.

</details>

### Step 6 · Protect the main branch

The hook on your computer can be skipped (`git commit --no-verify`). This step makes the check impossible to skip.

1. On GitHub, open your repo and click **Settings**.
2. In the left menu, click **Branches**.
3. Click **Add branch protection rule** (or **Add classic branch protection rule**).
4. In **Branch name pattern**, write `main` (or the name of your main branch).
5. Tick **Require a pull request before merging**, and below it **Require approvals**.
6. Tick **Require status checks to pass before merging**. In the search box below it, type `reins` and pick it. *(It only shows up after it ran once, in step 5.)*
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

> [!TIP]
> **Picked a provider in the installer?** Steps 1 and 2 are done: go to [step 3](#step-3--get-an-api-key-from-the-provider). If the GitHub CLI was logged in, the installer also offered to save the key (step 4).

### Step 1 · Choose a provider

The AI runs on your own account with an AI provider. You pay them directly, usually a few cents per push.

| Provider | Model it uses | Command for step 2 | Secret name for step 4 |
| --- | --- | --- | --- |
| **Anthropic** ⭐ | Claude Haiku | `npx @agentreins/cli install --review` | `ANTHROPIC_API_KEY` |
| OpenAI | GPT-6 Luna | `npx @agentreins/cli install --review --provider openai` | `OPENAI_API_KEY` |
| Google | Gemini Flash | `npx @agentreins/cli install --review --provider google` | `GOOGLE_GENERATIVE_AI_API_KEY` |
| Groq | GPT-OSS 120B | `npx @agentreins/cli install --review --provider groq` | `GROQ_API_KEY` |
| OpenRouter | Claude Haiku, through one key for many models | `npx @agentreins/cli install --review --provider openrouter` | `OPENROUTER_API_KEY` |
| DeepSeek, Qwen, Kimi, GLM… | The one you choose | See [part 3](#part-3--another-ai-provider-deepseek-qwen-kimi) | |

> [!TIP]
> Not sure? Pick **Anthropic** ⭐: it is the one reins was measured with.

### Step 2 · Turn it on in the repo

Start a new branch and run the command from the table:

```bash
git checkout main && git pull
git checkout -b ai-review
npx @agentreins/cli install --review          # or: --provider openai / google / groq / openrouter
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
| `.reins/review/config.yml` | The review's settings ([part 4](#part-4--configure-the-review) explains them) |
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
5. Set a monthly spending limit on it, if your provider lets you. Use this key only for the review: then the worst that can happen to it has a price you chose ([who can reach the key](team-guide.md#who-can-reach-the-providers-key)).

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
> **Next:** tell it what your team cares about, so it checks your rules too ([part 4](#part-4--configure-the-review)). How to act on its comments: [AI review in the team guide](team-guide.md#ai-review-of-each-pr-optional).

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
npx @agentreins/cli install --review --model deepseek/deepseek-v4-flash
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
   npx @agentreins/cli install --review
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

## Part 4 · Configure the review

You configure two things: **its rules** (what it checks on every pull request) and **its settings** (cost, language, what it shows). Either way, ask your agent: it edits the file, and the change goes in a pull request so the team sees it.

### Its rules: what the review checks

Out of the box the review checks general things: bugs, security, tests, imports, unusual values, failures halfway ([reins' base checklist](../templates/.reins/core/review/checklist.md)). To make it also check **your team's rules**, tell your agent:

> *"Add to our review checklist: user-facing text goes through t(), never a hard-coded string; prices are integer cents, never floats."*

✅ **You should see:** a new file, `.reins/review/checklist.md`, one rule per line:

```markdown
- [ ] User-facing text goes through `t()`, never a hard-coded string (a button label, an error message).
- [ ] Prices are integer cents, never floats (`1999`, not `19.99`).
```

From the next push, a change that breaks one comes back as a finding. Your rules are added to reins' checklist, never instead of it. How to write a good rule, and where other kinds of rules go: [part 5, step 3](#step-3--add-your-review-checklist).

### Files it skips

Some files aren't worth an AI's time: generated code, translations, fixtures, vendored libraries. Tell your agent:

> *"Make the review skip src/generated and the translation files."*

✅ **You should see:** in `.reins/review/config.yml`, the `ignore` list with one pattern per line:

```yaml
ignore:
  - "src/generated/**"
  - "public/locales/**/*.json"
```

- **It already skips** lockfiles, minified files (`*.min.*`), `dist/`, `build/` and snapshots (`*.snap`): add only what is yours.
- **Only the AI review skips them.** `reins check` still checks every file, on every commit.
- **From the next push** the review leaves them out.

### Its settings

They are in `.reins/review/config.yml`. Ask your agent (*"don't let a review cost more than 50 cents"*, *"review in Spanish"*), or edit the file yourself: a line that starts with `#` is off; remove the `#` to turn it on.

| Setting | What it does | Example |
| --- | --- | --- |
| `models.find` | The model that looks for problems | `anthropic/claude-sonnet-5-5` finds more, and costs about 8 times more |
| `models.verify` | The model that double-checks each problem in the code | Usually the same as `find` |
| `max-cost-per-run` | A limit in US dollars per push | `max-cost-per-run: 0.50` |
| `language` | The language of the review | `language: es` for Spanish |
| `severities` | Which problems are shown in full; the rest are listed folded | `severities: [critical, major]` |
| `inline` | Which problems also get a comment on their line | `inline: [critical]`, or `inline: []` for none |
| `max-findings` | How many problems are shown in full | `max-findings: 6` |
| `ignore` | Files the review skips ([see above](#files-it-skips)) | `- "src/generated/**"` |

### On one pull request or one push

| You want | Do this |
| --- | --- |
| No review on this pull request (a rename, a dependency bump) | The label `reins:skip-review` |
| The whole pull request reviewed again, not only the last push | The label `reins:full-review`, then push |
| No review on one push | `[skip ci]` in the commit message |

**Labels.** In the pull request on GitHub, sidebar → **Labels**, or `gh pr edit --add-label reins:skip-review`. The workflow creates both labels the first time it runs. A label is read when the review runs, on the next push, not when you add it:

- **A pull request that never gets a review:** open it as a draft (drafts are not reviewed), add `reins:skip-review`, then mark it ready.

  ```bash
  gh pr create --draft --title "Rename X to Y" --body "Only a rename"
  gh pr edit --add-label reins:skip-review
  gh pr ready
  ```

- **`reins:full-review`** reviews the whole pull request on every push while it is on: remove it when you are done. *Re-run jobs* in GitHub's Actions tab does not pick it up (it repeats the original event); push instead, even an empty commit: `git commit --allow-empty -m "full review"`.

**`[skip ci]`** is GitHub's, not reins': a commit whose message contains it skips the **whole** workflow on that push, `reins check` included, so a branch rule that requires the check waits for the next push. The review covers what changed since the last review, so the skipped changes are reviewed on the next push anyway. To keep some files out of every review, use `ignore` in the settings above.

### Pause or turn off the review

| You want | Do this |
| --- | --- |
| **Pause it** for a few days (the budget ran out, a busy week) | On GitHub: **Settings → Secrets and variables → Actions → Variables → New repository variable**, name `REINS_REVIEW`, value `off`. No commit and no PR: every pull request, open ones included, skips the review from its next push, and the check says *"reins AI review paused"* (`false`, `no` or `disabled` work too) |
| **Resume it** | Delete the variable, or set it to `on`. The next push is reviewed again |
| **Turn it off for good** | Delete `.reins/review/config.yml` and merge that. The step stays in the workflow and does nothing |

`reins check` and the architecture map keep running while the review is paused or off: they cost nothing.

> [!NOTE]
> The pause needs the workflow of reins 0.24 or later. A repo that turned the review on with an older version: delete the AI review steps from `.github/workflows/reins.yml` (from their `# AI review (optional)` comment to the end of the `AI review` step, keeping any step after it) and run `npx @agentreins/cli install --review` again; it adds them back with the pause, and says so when they are missing it.

> [!NOTE]
> Every settings change goes in a pull request like any other code, so the team sees it.

<br>

---

## Part 5 · Make it yours

reins works as installed. This part teaches it **your team's rules**, so your agent follows them while it writes code and the review checks them on every pull request. Every step is optional: do the ones you need, in any order. You ask your agent; it writes the files.

First, where each kind of rule goes. The higher in the table, the less it depends on the agent remembering:

| Your rule | Example | Where it goes | What happens |
| --- | --- | --- | --- |
| Who may import whom | *"other areas only use cart through its `index.ts`"* | `.reins/architecture.yml` (step 6 of part 1) | **Blocked:** the commit and the PR fail |
| Code format and patterns | *"no default exports"* | ESLint, Prettier | **Blocked** by the linter |
| A convention for the whole repo | *"every component lives in its own folder with an `index.ts`"* | `AGENTS.md` ([step 1](#step-1--write-your-teams-conventions)) | The agent reads it in every session |
| A decision or trap of one area | *"in cart, prices are integer cents"* | The area's note ([step 2](#step-2--teach-an-area-its-decisions)) | The agent reads it when it works there |
| Something to check on every PR | *"user-facing text goes through `t()`"* | The review checklist ([step 3](#step-3--add-your-review-checklist)) | The AI review flags it |
| How to create something | *"a component is a folder, `index.ts`, the component and a test"* | A skill ([step 4](#step-4--write-a-recipe-skill)) | The agent follows the recipe |
| A job to hand over | *"write the missing tests for what I changed"* | An agent ([step 5](#step-5--create-a-helper-agent)) | Your agent launches it and gets back the result |

<br>

### Step 1 · Write your team's conventions

Short rules that apply to the whole repo go in `AGENTS.md`, which every agent reads when a session starts. Tell your agent:

> *"Add to our part of AGENTS.md: every component lives in its own folder with an `index.ts` that re-exports it; hooks live in `use*.ts` files; never use `any`."*

✅ **You should see:** those lines in `AGENTS.md`, **outside** the block between `<!-- reins:rules:start -->` and `<!-- reins:rules:end -->` (reins rewrites that block on every sync).

> [!TIP]
> Keep it short: `reins doctor` warns past 45 lines (`agents_md.max_lines` in `.reins/doctor.yml`). Anything that only applies to one area goes in its note (step 2), not here.

### Step 2 · Teach an area its decisions

Each area has a note in `.reins/notes/` with its decisions and traps. The agent reads it before it touches that area. Tell your agent:

> *"Add to the cart note: prices are integer cents, never floats; the cart total is computed on the server, never in the browser."*

✅ **You should see:** the lines in `.reins/notes/cart.md`, under **Decisions** or **Traps**.

### Step 3 · Add your review checklist

The AI review checks every pull request against a checklist. reins brings a general one ([`.reins/core/review/checklist.md`](../templates/.reins/core/review/checklist.md): tests, imports, security, unusual values, failures halfway…). Your team adds its own items in `.reins/review/checklist.md`. **That file doesn't exist until you add the first item.** Tell your agent:

> *"Add to our review checklist: new component folders have an index.ts; user-facing text goes through t(), never a hard-coded string."*

✅ **You should see:** `.reins/review/checklist.md`, one item per line, each starting with `- [ ] `:

```markdown
- [ ] New component folders have an `index.ts` that re-exports the component.
- [ ] User-facing text goes through `t()`, never a hard-coded string (a button label, an error message).
- [ ] Prices are integer cents, never floats (`1999`, not `19.99`).
```

- **Nobody ticks the boxes:** the review reads each line as a question, and an item a change breaks comes back as a finding.
- **Your items are added to reins' checklist**, never instead of it: write only your own.
- **A good item can be checked by looking at the diff.** *"Prices are integer cents"* can; *"the code is clean"* can't. An example in parentheses tells the review what to look for.

The `reviewer` agent and `reins review` use the same checklist, so it works without the AI review too.

### Step 4 · Write a recipe (skill)

A skill is a recipe your agent follows step by step, with your conversation and your OK along the way. Tell your agent (`/reins-skill` in Claude Code):

> *"/reins-skill new-component: ask for the name and the area, create its folder with index.ts, the component with typed props and a test, export it from the area's index.ts if other areas use it."*

It asks what it can't guess, writes the recipe and runs `reins sync`.

✅ **You should see:** `.reins/skills/new-component/SKILL.md` and, for Claude Code, `.claude/skills/reins-new-component/SKILL.md` (a generated copy: edit the first one). From now on, *"create a PriceTag component for the cart"* or `/reins-new-component PriceTag in cart` follows the recipe.

<details>
<summary><b>There is no <code>/reins-new-component</code> in Claude Code</b></summary>

<br>

| Cause | Do this |
| --- | --- |
| `.claude/` is in `.gitignore` | Each person runs `npx @agentreins/cli sync --local` once (installing dependencies usually does it; `reins check` says when it is missing) |
| reins was installed with `--skip-claude` | `npx @agentreins/cli sync --claude` turns the Claude Code copies back on |
| The skill was skipped with a warning | Its `description` broke the YAML: keep it in double quotes. Ask your agent to fix it and sync again |

</details>

### Step 5 · Create a helper (agent)

An agent is a separate helper with one job: your agent hands it the work and gets back only the result. Tell your agent (`/reins-agent` in Claude Code):

> *"/reins-agent create a tester that writes the missing tests for the files I changed, and never touches anything else."*

✅ **You should see:** `.reins/agents/tester.md` and, for Claude Code, `.claude/agents/reins-tester.md`.

You never run it yourself. It runs in one of three ways:

1. **You ask:** *"use the tester on the files I changed"*.
2. **Claude Code picks it** when a task matches its `description`.
3. **Always at a fixed moment:** `/reins-agent` proposes a line for `AGENTS.md` (*"Before committing → launch the tester agent on the changed files"*) and adds it once you say yes.

> [!NOTE]
> **Skill or agent?** If the work needs what you already talked about, or your OK in the middle, it is a skill. If you can hand it over in one sentence and wait for the result, it is an agent. More examples: [team guide](team-guide.md#your-own-a-skill-or-an-agent).

### Step 6 · Save and send it

```bash
git checkout -b team-rules
git add -A
git commit -m "Teach reins our team's rules"
git push -u origin team-rules
```

Open a pull request: the team sees the rules before they apply, and after the merge everyone's agent follows them.

> [!IMPORTANT]
> 🎉 **reins knows your team's rules.** Add more whenever a review comment repeats itself or the agent gets the same thing wrong twice: that is the sign a rule is missing.

<br>

---

## Where to go next

| | |
| --- | --- |
| 👥 **Your team's day to day** | The [team guide](team-guide.md). Share it with everyone |
| ❓ **Quick answers** | [reins in 10 questions](faq.md): task sizes, whose files, where a rule goes, skills and agents |
| ⬆️ **A new version is out** | `npx @agentreins/cli update`, then commit what changed ([updating](updating.md)) |
| 📚 **Every other guide** | The [documentation map](README.md) |

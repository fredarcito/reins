# Getting started: install reins and the AI review

This guide takes you from zero to a repo where reins checks every commit and an AI reviews every pull request. Do the steps in order. Each step says **what to do**, **what you should see**, and **what to do if you don't see it**.

| Part | What you get | Time |
| --- | --- | --- |
| [Part 1 · Install reins](#part-1--install-reins) | Every commit and pull request is checked against your architecture; your agent gets notes about your code | About 30 minutes |
| [Part 2 · Turn on the AI review](#part-2--turn-on-the-ai-review) | An AI comments on every pull request: bugs, security, performance | About 10 minutes |
| [Part 3 · Another AI provider](#part-3--another-ai-provider-deepseek-qwen-kimi) | The AI review with DeepSeek, Qwen, Kimi, GLM or any other | About 5 minutes |
| [Part 4 · Change the review settings by hand](#part-4--change-the-review-settings-by-hand) | Cost limit, language, which findings show, your own checklist | When you need it |

Part 2 is optional. Part 3 only if you want a provider that is not in part 2.

Once it is set up, the rest of the team doesn't need this guide: they talk to their agent, and the agent runs reins. What changes for them is in the [team guide](team-guide.md).

```mermaid
flowchart LR
    install["Part 1<br/>Install reins"] --> pr["Open a<br/>pull request"]
    pr -. optional .-> ai["Part 2<br/>AI review"]
    ai -. other provider .-> other["Part 3"]
```

## Before you start

Check these four things. Each one has a command to check it.

**1. Node 22 or newer.** Open a terminal and run:

```bash
node -v
```

You should see `v22` or a higher number (`v24.1.0`, say). If you see a lower number or `command not found`, install Node from [nodejs.org](https://nodejs.org) (the LTS version) and open a new terminal.

**2. Your project is a git repo on GitHub.** In your project's folder, run:

```bash
git remote -v
```

You should see a line with `github.com`. If you see nothing, your project is not on GitHub yet: create a repo on GitHub and push it first.

**3. reins understands your project.** It works with:

- Vite + React, or Next (JavaScript or TypeScript)
- Ruby on Rails (with or without Inertia)
- Rust (a Cargo project, or the Rust part of a Tauri app)

**4. You have a coding agent.** Claude Code, Codex, Cursor or any other. You will ask it to review what reins drafts.

## Part 1 · Install reins

### Step 1 · Make a new branch

Everything you do here goes in one pull request, so start a branch. In your project's folder:

```bash
git checkout -b add-reins
```

**You should see:** `Switched to a new branch 'add-reins'`.

### Step 2 · Install the packages

Pick the line for your project and run it:

| Your project | Command |
| --- | --- |
| Vite + React, or Next | `npm install -D @agentreins/cli @agentreins/adapter-js` |
| Ruby on Rails | `npm install -D @agentreins/cli @agentreins/adapter-rails` |
| Rails with Inertia + React | `npm install -D @agentreins/cli @agentreins/adapter-rails @agentreins/adapter-js` |
| Rust | `npm install -D @agentreins/cli @agentreins/adapter-rust` |
| Tauri (React + Rust) | `npm install -D @agentreins/cli @agentreins/adapter-js @agentreins/adapter-rust` |

Your project uses pnpm or yarn? Change `npm install -D` to `pnpm add -D` or `yarn add -D`. (You can tell by the lock file in the project's folder: `pnpm-lock.yaml` means pnpm, `yarn.lock` means yarn.)

A Rails or Rust project with no `package.json`: run `npm init -y` first.

**You should see:** the packages being added, and no `ERR!` lines. Then check:

```bash
npx reins --help
```

It prints a list of reins commands. If it says `could not determine executable to run`, the install in this step did not work: run it again and read the error.

### Step 3 · Make sure there is a git hook tool

reins checks each commit before it happens, through a "pre-commit hook". It needs Husky or lefthook for that. Check if your project has one:

```bash
ls -a | grep -E "^\.husky$|^lefthook.yml$"
```

- **You see `.husky` or `lefthook.yml`:** good, go to step 4.
- **You see nothing:** install Husky:

  ```bash
  npx husky init
  ```

  **You should see** a new `.husky` folder. Husky puts one line in `.husky/pre-commit`: `npm test`, which runs your tests before each commit. If your project has no tests (`npm test` says `Missing script: "test"`), open `.husky/pre-commit` and delete that line, or every commit will fail.

### Step 4 · Connect reins to the repo

```bash
npx reins install
```

This only **adds** files; it never changes or deletes yours:

| It adds | What it is for |
| --- | --- |
| `.reins/` | reins' folder: the plan, the notes, its settings |
| `.husky/pre-commit` (or a line in `lefthook.yml`) | Checks each commit |
| `.github/workflows/reins.yml` | Checks each pull request on GitHub |
| A section in `AGENTS.md` | Tells your agent how to work with reins |
| `.claude/` | Commands for Claude Code. Not using Claude Code? Run `npx reins install --skip-claude` instead |

**You should see:** a list of what it added, and at the end a **Next:** list. Read it: each line is something still missing. The usual ones and what to do:

| The Next line says | Do this |
| --- | --- |
| `No Husky or lefthook found` | Go back to step 3, then run `npx reins install` again |
| `@agentreins/cli is not in package.json` | Go back to step 2 |
| `In GitHub, protect the main branch` | That's step 9; leave it for now |

### Step 5 · Let reins draft the plan

```bash
npx reins init
```

reins reads your code and writes three things:

| File | What it is |
| --- | --- |
| `.reins/architecture.yml` | **The plan.** The layers of your app (which code may use which) and its areas (cart, checkout, auth…) |
| `.reins/notes/*.md` | **One note per area**: what it does, how it works, its traps. They start mostly empty |
| `.reins/init-report.md` | What reins found, and what it is not sure about |

**You should see** something like:

```text
Wrote .reins/architecture.yml (draft), .reins/baseline.json (3 existing violations frozen) and .reins/init-report.md.
Layers: app > features > components > lib · Domains: cart, checkout, auth
Module notes drafted from the code: .reins/notes/cart.md, …
```

If it says `Adapter "js" is not installed`, go back to step 2. If it says `No domains found`, that's fine: your agent will add them in the next step.

### Step 6 · Review the draft with your agent

reins drafted the plan from the code **as it is today**. Now your agent checks it and fills in the notes. Open your agent in the project and ask these two things, one after the other:

| Ask this | In Claude Code you can type instead |
| --- | --- |
| *"Review .reins/init-report.md and propose changes to .reins/architecture.yml"* | `/reins-arch` |
| *"Fill in the TODO lines of the notes in .reins/notes/"* | `/reins-notes` |

The agent proposes each change and **applies nothing until you say yes**. If you don't know whether a change is right, ask a teammate who knows that code: the plan becomes a rule for the whole team.

**You should see:** `.reins/architecture.yml` with the changes you approved, and notes with real text instead of `TODO`.

### Step 7 · Freeze the problems that already exist

Your code surely has some imports that break the plan already. You don't have to fix them today: reins writes them down and only complains about **new** ones.

```bash
npx reins check --update-baseline
npx reins check
```

**You should see**, at the end of the second command: `Result: pass`.

If it says `Result: fail`, copy the whole message to your agent and ask: *"why does reins check fail?"*. Each error says the rule, the reason and the fix.

### Step 8 · Save and send it

```bash
git add -A
git commit -m "Add reins"
git push -u origin add-reins
```

**You should see:** the commit go through. That means the hook ran reins and found nothing new.

If the commit is blocked, the message says which rule broke, why, and how to fix it. Show it to your agent: *"fix this reins error"*. If instead it says `Missing script: "test"`, it is Husky's `npm test` line, not reins: delete it from `.husky/pre-commit` (step 3) and commit again.

Now open a pull request on GitHub (GitHub shows a **Compare & pull request** button after the push). After a minute or two you should see:

- a check called **reins** that turns green;
- a comment with a map of the change's architecture.

### Step 9 · Protect the main branch

The hook on your computer can be skipped (`git commit --no-verify`). This step makes the check impossible to skip.

1. On GitHub, open your repo and click **Settings**.
2. In the left menu, click **Branches**.
3. Click **Add branch protection rule** (or **Add classic branch protection rule**).
4. In **Branch name pattern**, write `main` (or the name of your main branch).
5. Tick **Require a pull request before merging**, and below it **Require approvals**.
6. Tick **Require status checks to pass before merging**. In the search box below it, type `reins` and pick it. (It only shows up after it ran once, in step 8.)
7. Click **Create** at the bottom.

Merge your pull request. **reins is installed.** 🎉

## Part 2 · Turn on the AI review

An AI that reads every pull request, along with your plan and your notes, and leaves one comment: what the change does, then the problems it found, most serious first, each with how to fix it. It never changes your code.

### Step 1 · Choose a provider

The AI runs on your own account with an AI provider. You pay them directly, usually a few cents per push.

| Provider | Model it uses | Command for step 2 | Name of the secret in step 4 |
| --- | --- | --- | --- |
| **Anthropic** (the one we test with) | Claude Haiku | `npx reins install --review` | `ANTHROPIC_API_KEY` |
| OpenAI | GPT-6 Luna | `npx reins install --review --provider openai` | `OPENAI_API_KEY` |
| Google | Gemini Flash | `npx reins install --review --provider google` | `GOOGLE_GENERATIVE_AI_API_KEY` |
| Groq | GPT-OSS 120B | `npx reins install --review --provider groq` | `GROQ_API_KEY` |
| Another one (DeepSeek, Qwen, Kimi, GLM, OpenRouter…) | The one you choose | Follow [part 3](#part-3--another-ai-provider-deepseek-qwen-kimi) | |

Not sure? Pick Anthropic: it is the one reins was measured with.

### Step 2 · Turn it on in the repo

Start a new branch, and run the command from the table:

```bash
git checkout main && git pull
git checkout -b ai-review
npx reins install --review          # or: --provider openai / google / groq
```

**You should see:**

```text
reins install:
  - AI review config: wrote .reins/review/config.yml (find: …, verify: …)
  - CI workflow: …
```

Two files changed:

- `.reins/review/config.yml`: the review's settings (part 4 explains them).
- `.github/workflows/reins.yml`: the step that runs the review on GitHub.

If it says `No .github/workflows/reins.yml: run reins install first`, part 1 is not merged into this branch: do part 1 first.

### Step 3 · Get an API key from the provider

An API key is a long password that lets the review use your provider account.

1. Sign in to your provider's console:
   - Anthropic: [console.anthropic.com](https://console.anthropic.com) → **API Keys**
   - OpenAI: [platform.openai.com/api-keys](https://platform.openai.com/api-keys)
   - Google: [aistudio.google.com/apikey](https://aistudio.google.com/apikey)
   - Groq: [console.groq.com/keys](https://console.groq.com/keys)
2. Create a new key. Name it something like `reins-review` so you know what it's for.
3. Copy it. **Don't paste it in any file, chat or commit**: it goes only in GitHub, in the next step.
4. Make sure the account has credit (a payment method or prepaid balance). Without credit the review can't run.

### Step 4 · Save the key in GitHub

1. On GitHub, open your repo and click **Settings**.
2. In the left menu, click **Secrets and variables**, then **Actions**.
3. Click **New repository secret**.
4. In **Name**, write the secret name from the table in step 1, exactly as it is. For Anthropic: `ANTHROPIC_API_KEY`.
5. In **Secret**, paste the key.
6. Click **Add secret**.

**You should see** the secret in the list, with its value hidden. GitHub never shows it again, and it never goes into your code.

### Step 5 · Save and send it

```bash
git add .reins/review .github/workflows/reins.yml
git commit -m "Turn on the AI review"
git push -u origin ai-review
```

Open a pull request. Not a draft: drafts are skipped.

**You should see**, a few minutes later, a comment from **github-actions** titled with the reins logo and the status (`all clear`, `nothing blocking`, or `N to fix`). Serious problems also get a comment on their line.

**No comment after 10 minutes?**

1. Open the pull request's **Checks** tab, click the **reins** job, then the **AI review** step.
2. Read its last lines:

| It says | What to do |
| --- | --- |
| `No provider key … AI review skipped` | The secret is missing or its name is different: go back to step 4 and check the name letter by letter |
| The review comment says `not completed` | The comment says why. Usually the account has no credit, or the key is wrong |
| The step didn't run at all | The pull request is a draft, or it has the `reins:skip-review` label |

**The AI review is on.** From now on every pull request gets it, and each new push reviews only what changed.

## Part 3 · Another AI provider (DeepSeek, Qwen, Kimi…)

The review works with any provider that [opencode](https://opencode.ai) supports (more than 70, the Chinese ones included). You only pick the model: reins finds the name of its key.

> We test the review with Anthropic. Other providers should work the same way, but we have not measured how well they find problems.

### Step 1 · Pick the model

| Provider | Model name to use |
| --- | --- |
| DeepSeek | `deepseek/deepseek-v4-flash` |
| Qwen (Alibaba) | `alibaba/qwen4-max` |
| Kimi (Moonshot) | `moonshotai/kimi-k3.1-pro` |
| GLM (Z.ai) | `zai/glm-5.3` |
| OpenRouter (hundreds of models with one key) | `openrouter/<model>`, e.g. `openrouter/qwen/qwen4-max` |

Another provider, or a newer model? Search for it on [models.dev](https://models.dev): the name is `<provider id>/<model id>`.

### Step 2 · Turn the review on with that model

Instead of [part 2, step 2](#step-2--turn-it-on-in-the-repo), run (or ask your agent to *"set up the AI review with DeepSeek"*):

```bash
npx reins install --review --model deepseek/deepseek-v4-flash
```

reins checks the model in models.dev's catalog (it needs internet), writes it in `.reins/review/config.yml` and puts the provider's key in the workflow.

**You should see** the line `New repository secret named DEEPSEEK_API_KEY`: that is the name your secret needs. A name written wrong stops with the closest ones (`Closest: deepseek/deepseek-v4-flash, …`): run it again with the right one.

The review was already on with another provider? Run the same command: reins switches the model and the key name, and keeps your other settings.

### Step 3 · Finish like in part 2

Do [part 2](#part-2--turn-on-the-ai-review) from step 3: get the key from your provider, save it in GitHub **with the name reins printed**, then commit and open a pull request.

### By hand, without the command

The same thing, done yourself: for a machine without internet, or to see exactly what changes.

> The review needs a provider that signs in with an API key (a variable whose name ends in `_API_KEY`). Providers that sign in with cloud credentials (Amazon Bedrock, Google Vertex) or a token (Hugging Face) do not work yet, by hand or with the command: the step skips without that key.

1. **Turn the review on** with the plain command, which writes the config and the workflow step for Anthropic:

   ```bash
   npx reins install --review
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

## Part 4 · Change the review settings by hand

All the settings are in `.reins/review/config.yml`. You can ask your agent to change them (*"don't let a review cost more than 50 cents"*), or edit the file yourself. A line that starts with `#` is off; remove the `#` to turn it on.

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

**Your own checklist.** To make the review always check something of your team (*"API calls go through src/api"*), write it in `.reins/review/checklist.md`, one line each, starting with `- [ ] `:

```markdown
- [ ] API calls go through src/api, never fetch() directly
- [ ] Every button has a label
```

These lines are added to reins' own checklist; they don't replace it.

**On one pull request only**, add a label to it on GitHub:

- `reins:skip-review`: no review for this pull request.
- `reins:full-review`: review the whole pull request again, not only the last push.

**Turn the review off:** delete `.reins/review/config.yml` and merge that. The step stays in the workflow and does nothing.

Every change goes in a pull request like any other code, so the team sees it.

## Where to go next

- **Your team's day to day**: [team guide](team-guide.md). Share it with everyone.
- **Update reins** when a new version comes out: `npx reins update`, then commit what changed ([updating](updating.md)).
- **Every other guide**: the [documentation map](README.md).

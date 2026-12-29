# Changelog

## 0.33.0 · 2026-12-29

`check` works again when its output goes to a pipe in a repo installed with pnpm, as in CI or in a git app. Also: commits from a git worktree, quiet hooks where reins is not installed, and one person's Codex folder no longer changes the repo for everyone.

```bash
npx @agentreins/cli update
```

Then commit what it changed, with the new file `.reins/hooks/run.sh`. Two things it leaves to you:

- If you use the AI review, run `npx @agentreins/cli install --review` once: it brings its steps in `.github/workflows/reins.yml` up to date.
- If you use Codex, open `/hooks` in it once: the text of its hooks changed.

### Check and commits

- **`check` and `check --staged` no longer stop with `Cannot find package '@agentreins/core'` when their output goes to a pipe.** It happened since 0.31.0 in repos installed with pnpm: a CI job failed with nothing wrong in the code. The cause was how reins asked where its output goes, which changed how Node finds packages.
- **You can commit from any git worktree without installing its dependencies.** The pre-commit hook and the hooks of Claude Code now use the reins of the main checkout, wherever the worktree is.
- **Commits and hooks work with Yarn Plug'n'Play,** which has no `node_modules`: the pre-commit hook stopped every commit, and no note reached the agent.
- When git can't list what is staged, the pre-commit hook says so and stops, instead of passing.

### Agents

- **Where reins is not installed, the notes hook no longer fails on every call.** The agent gets one message when the session starts, in Claude Code and in Codex.
- **A `.codex/` folder that is only on your machine no longer turns Codex on for the team.** Only one that git has does, or `npx @agentreins/cli sync --codex`. A repo where an older reins saved Codex as off stays off, and `sync` says how to turn it on.
- The skills that create an agent, review the plan and review the notes named a wrong folder, key and number.
- `sync --skip-codex` takes reins' hooks out of `.codex/hooks.json` and says what it changed.

### AI review

- **A finding the review checked and could not confirm is no longer major.** It is listed as minor, with what to check.
- **`install --review` updates the steps that an older reins wrote,** with your key. Steps your team edited are kept, and it says so.
- A review that runs out of time also leaves its "review failed" note, and a second summary comment is removed.
- The workflow uses the versions of GitHub's actions that run on Node 24. In a workflow you already have, `install` and `install --review` name the ones to change. Runners of your own need version 2.327.1 or later.

## 0.32.1 · 2026-12-23

Making a frozen import cycle smaller no longer stops your commit.

```bash
npx @agentreins/cli update
```

- **Taking a file out of a frozen import cycle no longer fails `check`.** What was left of the cycle counted as a new violation, so an improvement stopped the commit. Now it stays frozen, also when the cycle splits in two, and the pull request map doesn't show it as new. A cycle that gets another file is still new. `npx @agentreins/cli check --update-baseline` freezes only what is left.
- The team guide says who can reach the AI review's provider key, and how to limit the damage: a key only for the review, with a spending limit.

## 0.32.0 · 2026-12-23

In a monorepo, `check` now sees the imports between packages whose `package.json` leads to their build. Until now it passed without looking at them.

```bash
npx @agentreins/cli update
```

Then run `npx @agentreins/cli check`: it may find violations that were already there.

- **`check` follows the imports between the packages of a monorepo when their `package.json` leads to the build** (`"main": "dist/index.js"`), and a package's own `#` names (`"#src/*": "./build/*"`). They were left out and nothing said so. Now they lead to the source, built or not, in the pre-commit hook and in the pull request map too. **New violations can appear in a repo that passes today:** they were there, unseen. Fix them, or freeze them with `npx @agentreins/cli check --update-baseline`.
- When nothing tells which source a build comes from, `check` says so, with what to write in `package.json`.

## 0.31.0 · 2026-12-23

Your agent gets every module note whole, in Claude Code and now in Codex too. Until now Claude Code cut a long note to its first 2,000 characters, and reins counted it as received. Also: the pre-commit hook checks what you commit and not what is on your disk, and `check` says what it could not look at instead of passing in silence.

```bash
npx @agentreins/cli update
```

Then commit what it changed. Three things it leaves to you:

- If it warns that `.husky/pre-commit` ends before reins' line, run `npx @agentreins/cli install` once.
- If you use Codex, open `/hooks` in it once to trust them.
- In `AGENTS.md`, change `npx reins` to `npx @agentreins/cli` in the `Commands:` line, which is yours. `.github/workflows/reins.yml` can wait: it runs after the install step.

### Notes

- **Notes reach the agent whole, whatever their size.** Claude Code cuts a hook's text over 10,000 characters to its first 2,000 and says nothing, and reins wrote the note down as received: an agent could work on a module without its traps, sure of having read them. In this repo it happened with 98 of 145 files. Now no answer passes 9,000 bytes. A note that does not fit comes in pieces with the next calls, traps first, and counts as received only when all of it arrived. Tried with real Claude Code sessions: the same 41 checks all pass, and 0.30.0 fails 22.
- **Codex gets your notes.** Its hooks were built from its docs and never tried. Run with the real Codex, nothing reached the agent, and nothing said so: when the ChatGPT app imports a project it copies Claude Code's hooks, which could not work in Codex; `sync` had saved "no Codex" by itself in repos whose `.codex/` folder came later; and in a git worktree the hook found no reins. Now the notes, the edit reminder, the impact warning and the task notebook arrive, also after a compaction and for each subagent: 29 checks with real Codex sessions all pass. If your repo has a `.codex/` folder, commit `.codex/hooks.json` after updating and **open `/hooks` in Codex once to trust them**: until then Codex skips them without a word.
- **A subagent has its own record.** When a subagent opened a module first, the main agent never got that note. Now each one gets it.
- **Agents in a git worktree get their notes.** An agent that Claude Code isolates in `.claude/worktrees/` got none, because its files looked like another project's; and with `claude --worktree` the hook failed at every call, because nothing is installed there. Both work now, with the notes of the worktree's branch. For this `sync` changes the two reins hook commands in `.claude/settings.json`: commit that file.
- **Shell commands bring all their notes:** those of every file they name (it stopped at 8), of a pattern (`src/cart/*.js`) and of a path in a variable that the command sets.
- **A new file in a new folder** gets its module's note too when the project is opened through a symbolic link.
- **A session starts with what fits.** It used to send up to six whole notes, which Claude Code cut along with the task notebook's next step. Now it brings the notebook (its finished items out first when it is long), the changed files, and the purpose and traps of the modules with most changes. Each whole note comes with the first file the agent opens there, also after a compaction.
- **A note printed by a command** (`triage`, `resume`, `notes`) counts as received only when nothing could shorten it. Behind `| head`, in the background, or with a tool that condenses outputs, the hook gives it again.
- **You find out when reins can't run.** A hook that fails says nothing, so without `node_modules` an agent worked without notes and nobody knew. Now its session starts with one line that says so, and it tells you. And in a branch without reins the hooks do nothing: when git ignores `.claude/` they stay on disk after a change of branch, and in one repo they had failed 1,060 times without a word.
- **One copy of each hook on every machine.** Where git ignores `.claude/`, somebody else's update left your old reins hooks next to the new ones, and both ran at each call. Now `sync`, which your install script runs, takes the old ones out. Your own hooks stay.
- **`doctor` measures notes in bytes too:** `note-size` warns over 60 lines or 6,000 bytes (`notes.max_bytes` in `.reins/doctor.yml`) and names the largest section. A long note still arrives, in pieces; giving each part of a big module its own note is better: `npx @agentreins/cli notes new <folder>`.

### The pre-commit hook

- **The pre-commit hook checks what you are about to commit, not your working folder.** It read the files on disk, by their names joined with commas. So a violation got in when its file had an accent or a comma in the name, or when its fix was only on disk, and unfinished work on disk blocked a clean commit. Now it runs the new `reins check --staged`, which answers for the staged content: the plan, the baseline and the files reins generates included. Your files and git's index are never touched. It adds 0.3 to 0.6 s when some file is different on disk, and less than 0.1 s otherwise.
- **A Husky hook that ends with `exit` or `exec` runs reins.** reins' line was written below it and never ran. `install` puts it above, in a way that hides neither its result nor the one of your own commands, and moves the one an older reins left; `sync` says when that is needed.
- **Commits from a git app:** when its PATH has no Node, the hook looks where Volta, mise, asdf, fnm, nvm and Homebrew put it. If there is none, it says what to do.
- **The pre-commit hook runs the installed copy** (`node_modules/.bin/reins`), never npx. When the dependencies are not installed it says so, instead of showing npm's 404.

### `check`

- **`check` warns when a layer or a domain has no files.** After renaming `src` to `app`, no path of the plan matched anything and `check` passed without having compared a single file. When the whole plan is empty, the result says so: `Result: pass, but nothing was compared with the plan`.
- **An alias that reins doesn't know no longer hides imports.** `@ui/Button`, `$lib/db` or `components/Button` looked like packages, and a violation through them passed in silence. It happens when `tsconfig.json` extends a file that is not there (Nuxt, SvelteKit and WXT generate theirs), or when the alias is only in webpack's config or in a shared config package. Now `check` counts the imports of your own code it could not follow, and names the missing file. If you see the warning in CI, generate that file before `check` runs.
- **`check` no longer reads your agents' worktrees.** Claude Code makes a git worktree in `.claude/worktrees/` for each agent that works apart, and `check` took it for more code of the repo: an agent's unfinished work failed your check, each copy of a frozen cycle counted as new, `--update-baseline` froze them, `impact` counted importers twice, and three worktrees doubled the time. Now every command answers as if they were not there, whatever their folder is. A path in another worktree is refused, with the folder to run the command from.
- **Nuxt, SvelteKit and WXT:** `check` no longer reads the code they generate (`.nuxt`, `.svelte-kit`, `.wxt`, `.output`), as it already did with `.next`. The architecture map of a pull request no longer shows as new the imports with an alias that were there before: git ignores the file with the aliases, so the base branch didn't have them.
- **reins keeps count of what it catches.** A violation fixed before the commit leaves no trace in git, so nobody could tell whether `check` was worth having. Now it writes each new error down, once per branch, in `.reins/progress/caught.log` (on your machine, never in CI), and `doctor` says how many there are and how many were in a commit it stopped.
- **A package linked with `npm link` no longer breaks `check`** in JavaScript repos ("returned an invalid graph"), nor a folder linked from outside the repo: its files keep the link's name.
- When package.json already lists the adapter but it is not installed, `check` says to install the dependencies (`pnpm install`) instead of adding the adapter again, which changed package.json.

### Also

- **Agents run reins as `npx @agentreins/cli`, not `npx reins`.** `reins` is the name of the command, not of the package. In a fresh clone or a new worktree without its dependencies, `npx reins` looked on npm for a package called `reins`, which is not ours and which anyone could register: npx would have downloaded and run it, without asking when an agent or CI starts it. The rules, skills, messages, docs and CI workflow now name the package: with the dependencies installed it runs the repo's copy, as before; without them, it runs reins. `reins update` brings the new texts. Claude Code will ask for permission again, because the command changed (a saved `Bash(npx reins *)` no longer matches).
- **What "stable" means, and what is stable.** [`docs/STATUS.md`](docs/STATUS.md) has a rule with evidence behind it: a piece works with the real tool, holds in a team's daily use, and helps when that is its promise. With it `sync`, `impact`, the comparison base, the drafted notes and the architecture map of a pull request are stable; the pre-commit hook goes back to experimental until its new version has two weeks of use; and each experimental piece says what it is missing.
- **The impact warning comes once per level, not once per file.** In a real session it came 18 times, to two subagents that were only reading. Now it comes once when the agent opens a shared file that needs a higher level, and once more when it changes one.

## 0.30.0 · 2026-12-20

`reins impact` can now answer "who uses this export?", not only "who imports this file?": `--export <name>` keeps the importers that use that export, follows the change one more hop, and lists files that may load the target through a path built at run time. In a JavaScript/TypeScript repo, a dynamic import with a computed path now gets a warning instead of a silent gap in the graph.

```bash
npx reins update
```

- `reins impact <file> --export <name>` (experimental): only the importers that use that export of the file, from the names in their import clauses, through barrels, renamed re-exports and namespace members (`ui.Card`) too. Importers it can't read by name stay, marked `unknown`. Then one more hop: who uses an export of those importers that depends on the changed one (`toCents` changes, `formatPrice` uses it, the pricing page uses `formatPrice`). Without `--export` the importers listed don't change. Adapters may return the new optional `names` and implement the optional `exportsCarrying` (contract 1 unchanged); `adapter-js` does both, parsing only the files asked about.
- `reins impact` lists files that build an import path at run time under the target as "Maybe loaded by" (new optional `dynamicLoads` in the graph; adapter-js fills it), so a locale or plugin file no longer looks unused.
- adapter-js warns when a dynamic import builds a local path at run time (`` import(`../locales/${locale}`) ``, `require('./plugins/' + name)`): the import graph can't follow it, so the files it loads looked unimported in `check` and `impact` without any sign. Calls whose path doesn't start like a local import (`import(url)`) stay quiet.
- `pnpm bench:impact` (this repo only): a benchmark of `reins impact` on ten small Next.js/TypeScript cases with known answers (`packages/cli/test/fixtures/impact-bench/`). On it, `--export` finds 12 of 12 affected files with no false positives (before: 10 of 12 and 5). Results and the comparison with SpannerCG: `docs/proposals/2026-12-20-symbol-level-impact.md`.

## 0.29.0 · 2026-12-18

Installing reins is now one command: `npx @agentreins/cli setup` finds your stack and package manager, asks a few questions with its guess already selected, and leaves the repo ready for your agent to review the plan and fill in the notes. Or paste one line into your agent and it does the whole setup, asking for your OK at each decision. Also: Node servers and NestJS, OpenRouter for the AI review, and overcommit for Rails.

```bash
npx reins update
```

- **`npx @agentreins/cli setup`: install reins with one command.** It finds your stack (JavaScript/TypeScript, Rails, Rust, Tauri) and your package manager, asks like `create-next-app`, with what it found already selected (Enter accepts, the arrow keys change it): which languages, which package manager, which git hook tool, and whether to review every pull request with AI (`Not now` selected; pick Anthropic, OpenRouter, OpenAI, Google or Groq to turn it on, and setup offers `gh secret set` for the key, which gh asks for hidden). Then it installs the CLI and the adapters and the hook tool you chose (Husky recommended when the repo has JavaScript code, Tauri included; lefthook for Rails or Rust alone; either goes in the `prepare` script, so every clone gets the hooks), then runs `reins install` and `reins init`, and ends with what to ask your agent next, step by step: the Claude Code command and the sentence for any other agent. A Rails or Rust repo without a `package.json` gets one. `--dry-run` shows the plan; `--yes` accepts it, which is what the install-with-an-agent guide now runs after the person's OK, so the agent no longer picks the adapters itself. It says which file showed each language and the package manager, warns when the repo has lockfiles of two package managers (package.json's `packageManager` field wins), and `--adapters` / `--package-manager` name them without asking.
- **OpenRouter as a review provider:** `npx reins install --review --provider openrouter` reviews with Claude Haiku through OpenRouter: one `OPENROUTER_API_KEY` for many providers' models (handy as a team's shared key), at the same price as at Anthropic.
- **`reins install` wires overcommit,** the most used git hook tool in Rails: it adds a `Reins` PreCommit hook to `.overcommit.yml`, keeping your hooks and comments, and says to sign it (`overcommit --sign && overcommit --sign pre-commit`), because overcommit blocks commits after a change to its file until it is signed. `setup` signs it for you when overcommit is installed in that clone.
- **A Yarn 1 repo stays on Yarn 1.** When the machine's `yarn` is Yarn 2 or later, `setup` and `update` install with `npx yarn@1` in a repo whose `yarn.lock` is Yarn 1's, instead of letting the newer Yarn rewrite the lockfile and switch the repo to Plug'n'Play.
- **`update` upgrades `@agentreins/core` too** when the repo declares it (`setup` does: Yarn Plug'n'Play needs the adapters' peer dependency declared).
- **Your agent can install reins for you.** Paste one line into Claude Code, Codex, Cursor or any agent (`Install reins in this project. Follow https://raw.githubusercontent.com/fredarcito/reins/main/docs/install-with-an-agent.md`) and it runs every command of the setup: it runs `reins setup` with your OK, drafts the plan, fills in the notes and prepares a pull request on a `reins-setup` branch. The decisions stay with you: it stops four times, with its recommendation, before installing, on the architecture plan and the baseline, before committing and opening the pull request, and before any GitHub setting. The prompt is in the README, on every package's npm page and on the site, and the site has an `llms.txt` that points agents to the guide.
- **Node servers and NestJS.** `adapter-js` now recognizes a Node server from its `package.json` and suggests one of two new presets. `node-api` (Express, Fastify, Koa, Hono, hapi, Restify) drafts routes > controllers > services > data > shared from the usual folders, and treats `index`/`server`/`main`, scripts and migrations as entry points. `nest` (`@nestjs/core`) takes the layers from Nest's file names (`*.module.ts` > `*.controller.ts` and guards > `*.service.ts` > entities, DTOs and interfaces) and makes each module folder a domain. Before, a server got the `vite-react` preset and most of its code was left outside the layers.
- **The React Native docs reach npm.** The `adapter-js` page on npm now lists the `react-native` and `expo-router` presets: 0.28.0 shipped before its README was updated.

## 0.28.0 · 2026-12-17

reins now works on React Native and Expo apps: it recognizes them from `package.json`, drafts their plan with one of two new presets (`react-native` or `expo-router`), and follows platform files the way Metro does, so every variant of a component (`.ios`, `.android`, `.native`, `.web`) is checked.

```bash
npx reins update
```

- **React Native and Expo apps.** `adapter-js` now recognizes a React Native or Expo app from its `package.json` and suggests one of two new presets: `react-native` (React Native CLI, or Expo with React Navigation) or `expo-router` (every file under `app/` is a route). Platform files resolve the way Metro resolves them: `import Button from './Button'` reaches `Button.ios.tsx`, `Button.android.tsx` and any other variant, so no platform's file looks like an orphan and the imports of each one are checked. The native projects in `ios/` and `android/` are left out of the graph. Aliases declared only in `babel-plugin-module-resolver` are not read yet: declare them in `tsconfig.json`/`jsconfig.json` `paths`.

## 0.27.2 · 2026-12-17

A finding a person closed in the AI review stays closed when the review words it differently, reopening its thread brings it back, and the summary says who closed it and why. The `pr-feedback` skill checks GitHub CLI first, reads what teammates wrote in the conversation and in their reviews, and trusts only the workflow's own comments.

```bash
npx reins update
# with the AI review on: delete the AI review steps of .github/workflows/reins.yml (from "# AI review (optional)"
# to the end of the "AI review" step), then
npx reins install --review --model <your config's models.find>
```

- **`pr-feedback` checks GitHub CLI first.** Before reading the pull request, the skill checks that `gh` is installed and logged in. When it is not, the agent asks the person to install it or to run `gh auth login` once in a terminal, instead of showing the error of the first command that fails. `npx reins update` brings it.
- **`pr-feedback` reads what teammates wrote outside the lines, and trusts only the workflow.** Comments in the pull request's conversation and the text of a review ("Request changes" with a message) are listed as "general"; before, only line threads were read, so "fix what Ana asked" found nothing. The reins summary and reins threads are recognized by the workflow's exact login: a login that only started with `github-actions` could pass a made-up summary whose fixes the agent would apply. Threads are read past the first 100. The skill also says what to do with a teammate's thread (reply, never resolve it) and with a reins finding that has no thread (it cannot be closed; it does not block).
- **A finding a person closed stays closed when the AI review words it differently.** A closed finding was recognized only by its id (file and title), so the same problem under a new title on the next push came back. The verify pass (or the single pass) now sees the closed findings (file, kind, title, what goes wrong; never the person's reason) and names one it finds again by its id. reins keeps that id only with the same file and kind, and never for a security finding, which shows again when reworded. A closed finding found again is listed under "after checking" (`the same problem as one @dev closed`), so a different problem the model matched by mistake is visible instead of dropped in silence.
- **Reopening a thread reopens its finding.** A dismissal used to last for the rest of the pull request. Each one now keeps its finding (without the inline suggestion, to keep the summary comment small), the workflow sends every thread a person resolved, and a finding whose thread was reopened goes back to the open findings. Dismissals saved before this version have no finding to restore: they come back when a review finds them again.
- **The cost of the pull request shows when a push has nothing new to review.** After a single review, a push with nothing new to review showed no cost at all: the total was shown only from the second review on. It now reads `$0.03 for this pull request over 1 review`.
- **The summary says who closed a finding, and the reason is theirs.** "Closed by a person" shows the login of whoever resolved the thread, and the reason is their latest reply in it; another person's question in the thread is no longer taken as the reason. To get it: delete the AI review steps of `.github/workflows/reins.yml` and run `npx reins install --review --model <your config's models.find>`.

## 0.27.1 · 2026-12-16

The AI review step handles more of the ways GitHub's API can fail: it never posts a second summary, a review that stops early marks the last one as out of date, and inline comments are not posted twice. A draft marked ready for review now gets its review without waiting for a push; `install --review` adds that trigger to an installed workflow.

```bash
npx reins update
# with the AI review on: delete the AI review steps of .github/workflows/reins.yml (from "# AI review (optional)"
# to the end of the "AI review" step), then
npx reins install --review --model <your config's models.find>
```

- **A draft marked ready for review gets its AI review.** The workflow ran only on `opened`, `synchronize` and `reopened`, and the review skips drafts, so a PR opened as a draft waited for its next push. The template now also runs on `ready_for_review`, and `npx reins install --review` adds that type to an installed workflow's `pull_request` trigger (as text: the rest of the file stays; a trigger written as `on: pull_request` or a list gets a note instead).
- **The AI review step: three more failure paths.** A failed listing of the PR's comments read as "no previous summary", so the run posted a second summary and brought back dismissed findings; now the step stops with an error. A failure before the review itself (the checkout, the opencode install, say a pinned version npm cannot find) left the last push's summary looking current; now any failure before the new summary is saved puts the "review failed" note on it. When the one-review post of the inline comments failed after GitHub had created it (a timeout), the one-by-one fallback posted them all again; now it skips the findings the workflow already commented on that commit, and posts none when it cannot list them (they are in the summary). To get it: delete the AI review steps of `.github/workflows/reins.yml` and run `npx reins install --review --model <your config's models.find>`. If the step mapped its key from a secret with another name (`OPENAI_API_KEY: ${{ secrets.MY_KEY }}`), put that line back after the install: the new step maps the secret of the same name.

## 0.27.0 · 2026-12-16

The AI review works through OpenRouter: it installs opencode 1.19.6 instead of 1.1.31, which failed every review through OpenRouter with an Anthropic model, and a failed review now says why, with the provider's own message. `reins doctor` warns when a repo's opencode pin falls behind, and the workflow's review step gets five fixes found by the review itself on repvue-employer.

```bash
npx reins update
# with the AI review on: set `opencode: 1.19.6` in .reins/review/config.yml, delete the AI review steps of
# .github/workflows/reins.yml (from "# AI review (optional)" to the end of the "AI review" step), then
npx reins install --review --model <your config's models.find>
```

- **The AI review installs opencode 1.19.6, not 1.1.31.** The config template pinned a version from months ago, so every repo that turned the review on started with it. The new version was checked with a full review and a permissions probe (read-only, `bash` only for `reins impact`, the repo's own opencode config and skills ignored, no hidden title calls). A repo that already has the review keeps its pinned version: change the `opencode:` line of `.reins/review/config.yml` to `1.19.6`; the CI step installs it on the next run. With 1.1.31, a review through OpenRouter with an Anthropic model always failed with "Provider returned error" (its bundled OpenRouter provider rebuilt the model's signed thinking blocks after a tool call); 1.19.6 completes it (found by repvue-employer).
- **`reins doctor` warns when the review's opencode pin is older than the one reins was checked with.** After `npx reins update`, the doctor compares `.reins/review/config.yml` with reins' config template and names the version to set. No network: it never recommends a version reins has not checked.
- **A failed review says why.** The comment and the job log now carry the provider's HTTP status and its message; behind OpenRouter, also the upstream provider's own message, which OpenRouter keeps out of its "Provider returned error" (in repvue-employer the cause was only in opencode's local log). When the fallback model takes over, the job log keeps the first model's error.
- **Five fixes to the workflow's AI review step**, all found by reins' own review on repvue-employer:
  - every review thread is read, not only the first 100, so a dismissal or a fixed finding past 100 threads is no longer missed;
  - a dismissal's reason is the thread's latest reply, not the 50th comment;
  - the inline comments are posted before the summary is saved, because the summary records them as posted: a run cancelled in between used to lose them for good; a finding that already has an open thread is not posted again, while one fixed and then back gets a new thread (each time it comes back), so a regression is never silent;
  - when reins stops before writing a summary (a config error, a crash) or the review threads cannot be read, the previous summary gets a "review failed, see the job log" note on top instead of looking current; a failed threads read used to drop every dismissal without a word;
  - only threads the workflow opened count as findings: a person's thread that quotes a finding tag is never resolved by the bot;
  - when the tools step checks another secret than the one the review step maps, the job log says so (opencode was installed without the cache on every run, silently).

  A repo that already has the review keeps its old step: `install --review` never rewrites a step that is there. To get the fixes, delete the AI review steps of `.github/workflows/reins.yml` (from the `# AI review (optional)` comment to the end of the "AI review" step, keeping any step after it) and run `npx reins install --review --model <your config's models.find>` (for example `--model openrouter/anthropic/claude-haiku-5.5`): with a model reins has no shortcut for, plain `install --review` stops, because it would not know which key to map. `--model` sets both `find` and `verify` to that model: if your `verify` used another one, set its line again afterwards (same provider, or the step maps only the first one's key).

## 0.26.0 · 2026-12-14

Finished tasks close by themselves: once a branch is merged, merge commit or squash, the next `reins resume` closes its task and says so, so new sessions stop seeing tasks nobody closed. `install --review` no longer writes a workflow GitHub cannot read.

```bash
npx reins update
```

- **`install --review` no longer writes a workflow GitHub cannot read.** A job whose `outputs` were written on one line (`outputs: {}`) got the review's output line added below it, which is invalid YAML. An empty `outputs: {}` or `outputs: ~` now becomes a list with that line, keeping a comment or an anchor next to it (a bare `outputs:` with a comment works as before); one line with keys (`outputs: { a: b }`) stops the command with what to change, and nothing is written. Before writing, reins also reads the workflow back and refuses to write one that does not parse. Found by reins' own review on pull request 8.
- **Finished tasks no longer stay open forever.** A task closed only when the person said it was done at the right moment, and an open task of a live branch was never cleaned up: reins' own `main` had 11 finished tasks still open, shown to every new session. Now `reins resume` closes the open task of a feature branch once it was merged, recorded as closed like `progress close`, and says so once. Merged means: all the task's commits are in the base branch (a merge commit); or, for a squash merge, which leaves no commit of the branch in the base, the branch's whole change is one commit of the base made after the branch started (`git patch-id`; the task needs commits of its own), or its remote branch is gone after `git fetch --prune` (GitHub deletes it on merge with "Automatically delete head branches" on) and every item of the task is done: a branch deleted without a merge reads the same, so that sign alone never closes a task with items left. It never closes a task of the base branch itself, where every commit is in the base as soon as it is made. `progress new` now gives the task its own start line in triage.log (the session's last measurement on the branch, again with the task's name): triage runs before the task is named, so without it resume found no start and never closed a medium task. A task resume cannot close (its notebook cannot be written) is reported as a warning and closed on the next run. A squash that changed the content while merging is not seen, and with several tasks open on one branch a merge closes all of them: git cannot tell which task made which commit, so keep one open task per branch. For those, resume lists an open task whose items are all done or dropped and that has not changed for 7 days under "Tasks that look finished", and the agent asks the person before closing it.

## 0.25.0 · 2026-12-13

The AI review's cost is now what the provider bills: opencode's hidden title calls, about half of the real cost on reins' own pull requests, are gone. The comment says what each push and the whole pull request cost, the money first. Module notes stop piling up contradictions: a changed decision is written over its old line.

```bash
npx reins update
```

- **AI review: no more calls left out of its cost.** opencode asked its small model (Claude Haiku 4.5 with Anthropic) for a session title and a message summary on every pass, sending the whole review instructions both times; those calls were billed but never counted in the summary's `$`. On reins' own pull requests, an estimate from the token counts puts them at about half of the cost (not checked against the provider's bill). The review now turns opencode's title agent off (nothing reads those titles), and a local review through a logging proxy matched reins' token count exactly. The `$` is still opencode's list price from models.dev, not the provider's bill.
- **AI review: what the whole pull request cost, said plainly.** The summary comment is rewritten on every push, so only the last push's cost was shown. Its hidden marker now keeps a running total. The cost line puts the money first and the model once: `$0.02 this push · $0.09 for this pull request over 4 reviews · claude-haiku-5-5`; the passes, steps and tokens are folded under **Cost details**. A push with nothing new to review adds nothing; a failed run adds what it spent; a run cancelled by a newer push is not counted. A pass that reports no cost (a free model, or one with no price in models.dev) is said as such, never shown as `$0.00`, and its reviews are counted apart. Pull requests opened before this version count from their next push.
- **A changed decision replaces its line in the module note.** Notes only grew: when a decision changed, agents added the new one next to the old, and the note said both. reins' own `cli` note kept "`progress show` claims the task" for a month after it stopped doing so. The `done`, `notes` and `pr-feedback` skills now say to write over the earlier line, dated with both (`2026-11-08, changed 2026-11-10: …`) and saying what it was and why it changed, instead of adding one. Run `npx reins update` to get them.

## 0.24.0 · 2026-12-11

Teams shape reins in their own words: `/reins-skill` writes a team skill on request, like `/reins-agent` does for agents, and the AI review can be paused for a few days with one repository variable instead of a commit. The review also checks that instructions a change writes (docs, skills, prompts) hold in every setup the notes describe.

```bash
npx reins update
# only in repos that already have the AI review, to get the pause: delete its steps (from the
# "# AI review (optional)" comment to the end of the "AI review" step, keeping any step after it), then:
npx reins install --review
```

- **AI review: pause it without a commit.** Set the repository variable `REINS_REVIEW` to `off` on GitHub and every pull request, open ones included, skips the review from its next push, with a notice on the check; delete it or set it to `on` to resume. Turning it off for good still means deleting `.reins/review/config.yml`. A repo that turned the review on before this version: `npx reins install --review` says its steps predate the pause; delete them (from their `# AI review (optional)` comment to the end of the `AI review` step, keeping any step after it) and run it again: it adds them back, without writing the job's output line or the resolve job twice.

- **`/reins-skill`: create a team skill by asking.** The sister of `/reins-agent`: it asks what the skill does and when it is used, writes `.reins/skills/<name>/SKILL.md` with a `description` that names the requests that should load it, and runs `reins sync`. When the job is better as an agent (self-contained work that returns a result), it says so. The team guide now explains when to create a skill or an agent, with examples.
- **AI review: instructions are checked against every setup.** A ninth question asks whether each step a change writes for people or agents (docs, skills, prompts, messages) still holds in every setup the code and the module notes describe: a feature turned off, a folder git ignores. On reins' own pull request the review had the note that says some repos ignore `.claude/`, and still missed a step that told everyone to commit it.
- **`/reins-agent` proposes its fixed-moment line for `AGENTS.md`.** It pointed to `.reins/core/policies/`, which every sync rewrites.
- **The triage policy drops the `/quick` and `/plan` aliases.** Only `[quick]` and `[deep]` set the level: no skill answers to `/quick`, and in Claude Code a message that starts with `/` is read as a command.
- **`.reins/review/README.md` says the team's checklist adds to reins' base one.** It still said to copy the base checklist there.

## 0.23.0 · 2026-12-09

The AI review gets faster and quieter: opencode comes from the Actions cache instead of being installed on every push, each finding says how likely it is, and the summary reads more clearly. The 0.22.0 CLI never reached npm (only `@agentreins/core` and the adapters did): this version includes everything in 0.22.0 (see below).

```bash
npx reins update
npx reins install --review   # only in repos that already have the AI review: adds the cache steps to the workflow
```

- **AI review: opencode from the Actions cache.** The workflow no longer installs opencode on every push: it keeps it in the GitHub Actions cache, keyed by the version pinned in `.reins/review/config.yml`, and pushes to the main branch fill that cache, so a new pull request finds it too. If the cache fails, the review installs opencode itself, as before. A repo that already has the AI review gets the cache with `npx reins install --review`: it adds the "AI review tools" steps before the "AI review" step and changes its install line, nothing else (a step edited by hand is left as it is, with a note on what to copy).
- **AI review: how likely each finding is.** Under each finding's title, a small grey line with a signal meter, the review's estimate (likely, uncommon, rare, very rare) and what it needs to happen ("Rare · needs a key mapped by hand and the config deleted"), so a real but improbable case can be weighed at a glance. Inside each severity the most likely come first; when nothing blocks and every open finding is rare, the title says `N to consider, all rare`. In a collapsed list of one severity, each line no longer repeats the pill its title shows. Model text that names an HTML tag (`the <sub> line`) shows as text instead of changing how the comment looks.
- **AI review: one more rare-case question.** The edge pass now also asks about valid input written another way (quotes, spaces, a trailing comment) when the change parses by hand what another part reads with a real parser, and about a line found by a pattern that can match elsewhere. Both kinds of bug slipped past the review on reins' own pull request.
- **AI review: maintainability findings of a collapsed severity get their own list.** A minor maintainability finding was listed under "minor findings" while the counts row called it maintainability; the summary line now says "2 minor · 1 maintainability" too. The opencode install step stops after 5 minutes, so a stalled npm no longer holds the job for hours.
- **AI review: a pull request that pins another opencode version installs it outside the cache**, so the cache keeps only the version of its key; a version folder left without opencode in it is replaced instead of getting the new install nested inside.
- **AI review: the opencode version is read quoted or not.** `opencode: '1.1.31'` (single quotes, valid YAML) was read as no version by the workflow; a file saved with Windows line endings or a tab before a comment left that character in the version, and a key written twice gave two versions (now the first one; reins reports the duplicate as a config error); `install --review` also fixes that line in a step written by an older reins, and only switches the install line inside the review step itself (both found by CodeRabbit on reins' own pull request).
- **AI review: maintainability is purple.** Its pill and its alert were green, like "fixed"; security, which was purple, is now pink.
- **`reins install --review --model <provider>/<model>`: any model, without looking up its key.** reins checks the model in models.dev's catalog, suggests the closest names on a typo, writes it in the config and maps the provider's key variable in the workflow (`--model deepseek/deepseek-v4-flash` → `DEEPSEEK_API_KEY`). In a repo that already has the review it switches the model and the key line, and keeps every other setting. Part 3 of the getting-started guide is now three steps, with no file to edit. It needs internet; the guide also shows how to do it by hand. Providers that sign in with something other than an API key (Bedrock, Vertex, a token) are not supported yet.
- **AI review: safer setup (found by reins' review of its own pull request).** The workflow uses the opencode version only when it looks like a version, since it goes into a folder path and npm. `install --review` writes nothing until the workflow edit worked, keeps Windows line endings in the workflow, switches a `verify` model from another provider too, refuses names like `constructor` as a provider, and says when the review step reads the version with a line reins did not write.
- **AI review: the cache steps skip without a provider key** (they only see whether the review's secret is set, true or false, never the key), and their step id is `reins-opencode`, so it does not clash with a step of yours named `opencode` (both found by CodeRabbit).
- **AI review: a key you mapped by hand stays.** `install --review` with no `--provider` or `--model` only switches the template's Anthropic key line; any other key is kept, with a note, and the cache steps check that same key. The version is also read after a tab or with the key in quotes (found by reins' own review).

## 0.22.0 · 2026-12-08

An AI review of every pull request that knows your plan and your notes, and one guide to set everything up.

```bash
npx reins update
```

`reins update` does not turn the AI review on by itself. To use it in a repo: `npx reins install --review`, then add your provider's API key as a GitHub secret ([getting started, part 2](docs/getting-started.md#part-2--turn-on-the-ai-review)).

- **AI review of pull requests (experimental).** One comment per pull request, edited on every push: what the change does, then the bugs, security and performance problems it found, most serious first, each with why, the fix and a prompt to paste into your coding agent. Critical and major ones also get a comment on their line, often with a one-click fix; minor ones are listed folded. It reads the change with your plan, your module notes and your checklist (`.reins/review/checklist.md`, added to reins' base one).
  - **Two passes:** one finds candidates, the other checks each one in the code, so fewer false alarms reach you. A third pass looks at rare cases only where the change parses text by hand or keeps state between runs.
  - **Only what changed:** each push reviews the files that changed since the last review; a push with nothing new calls no model. A fixed finding gets its thread resolved; one a person closes with a reason stays closed.
  - **Severity by effect, in normal use.** A problem the pull request did not create, in code it moves or rewrites, is listed apart as "already there" and does not block.
  - **Any provider** through [opencode](https://opencode.ai): `--provider anthropic` (the default, Claude Haiku), `openai`, `google` or `groq`; any other (DeepSeek, Qwen, Kimi…) by setting its model in `.reins/review/config.yml`. Measured with Anthropic only: a few cents per push. Other providers are not yet measured.
  - **Settings** in `.reins/review/config.yml`: models, a cost cap per run, language, which severities show in full or get a line comment, ignored files. Labels `reins:skip-review` and `reins:full-review` per pull request.
  - **Working through the comments:** ask your agent *"let's fix the PR comments"* (the `pr-feedback` skill): it lists what is pending, from the review and from teammates, fixes it, or closes a thread with your reason.
- **Commit and push ask the person instead of being denied.** In Claude Code, `sync` now writes `permissions.ask` for `git commit` and `git push`, so the agent can commit once you approve each one. The `deny` entries reins wrote before are replaced; a `deny` your team wrote itself is kept ([decision](docs/decisions/2026-12-07-commit-asks-permission.md)).
- **One guide to install reins and the AI review:** [docs/getting-started.md](docs/getting-started.md), step by step, with what you should see after each step and what to do when something fails. The README now starts with the install, and [docs/README.md](docs/README.md) groups every guide by what you want to do.

## 0.21.0 · 2026-12-02

Less noise from reins' measures, after a real task where a one-domain change came out large and triage pasted notes from unrelated modules.

```bash
npx reins update
```

- **Editing a page's entry file no longer makes the task large.** A public API file that only its own domain and the one file that mounts it (a router, a page) import now counts as medium. Imported by another domain, or by several files outside its domain, it is still large. reins reads who imports it from the impact map it builds at the start of each session; without one, every public API stays large as before.
- **`reins triage "<reason>"` gives one note in full.** The best match comes complete; the runner-up only as its purpose and traps, under "It could also be". If the task turns out to live there, its full note still arrives when its files are opened.
- **Changing only `base:` in `architecture.yml` is no longer an integrity warning.** It names the branch to compare with, not the architecture. Any other change to the file is still reported.

## 0.20.0 · 2026-11-17

The agent sees the task's state in the output of the commands it already runs, instead of having to remember the rules (feedback from a real session that joined a task half-way).

```bash
npx reins update
```

- **`reins resume` measures before it speaks.** On a branch with changes and no measured task, it prints the level the changes look like (files, domains) and the command to run, and for a medium or large task, to keep a notebook. Before, it said "fine for a small task" without measuring anything. It also says when an open medium or large task has no notebook, and when the last task was closed.
- **"Ready to close" at the right moment.** When `reins check` passes and `reins doctor` has nothing to flag on an open medium or large task, both end with one line: once the person confirms it works, propose closing. The done skill also recognises "it works", "listo", "lo probé" or "thanks" as that moment.
- **`reins progress close` works without a notebook,** also on a branch where other sessions have notebooks open, and every close is recorded in `triage.log`, so reins knows whether a task is open or closed. Old `triage.log` lines written before a task that already landed are now cleaned up too, so they no longer read as an open task.
- **The PR map's arrows follow the change.** An arrow now goes from what changed to the code that uses it (`shared → talentData`), so the picture reads without the legend. Before, arrows followed the imports and the affected ones read backwards. Who imports whom is still written out in the list and in Details.
- **A new feature folder left out of every domain is named.** When a task adds code to a folder no domain covers, while the folders next to it are each a domain, `reins scope` and `reins doctor` (`domain-uncovered`) say so, name the notes that already describe it, and point to adding it to a domain.

## 0.19.0 · 2026-11-17

Module notes stay true: edits made from the shell no longer skip them, and closing a task asks to review the note, not just add to it.

```bash
npx reins update
```

- **Edits from the shell get the notes too.** The notes hook now finds the files a shell edit names inside inline code (`python3 -c "open('src/x.js','w')…"`, `node -e`), behind a glued redirection (`>src/x.js`), and files about to be created (`cat > src/new.js`, `tee`, `touch`). Before, an agent that edited with a Python one-liner never got the module's notes.
- **`reins doctor` warns when a task changed a module whose note the session never received** (`note-unseen`). It catches what no hook can see, such as `python3 fix.py` editing files inside the script. `reins progress close` refuses until the note is read (`npx reins notes <file>`), or `--notes-ok "<why>"` says why not. Reading a note file directly, or printing it with `reins notes`, counts as received. Only in agent sessions: CI and a person's terminal skip it.
- **A new rule in `AGENTS.md`:** edit files with the edit tool; when editing from the shell, name the files in the command, never only inside a script. `reins update` rewrites it for you.
- **Closing a task reviews the notes.** The done skill now asks to reread the whole note and fix or remove what the change contradicts. Adding lines next to an outdated one used to count as updating it.
- **Notes get an optional "Legacy" section** for code still in the repo but no longer in use (a route that redirects, an export nobody imports), with since when and the pending decision. `reins notes new` drafts it, and the notes skill now checks that the pages a note describes are actually mounted, not only that their files exist.

## 0.18.0 · 2026-11-16

Rust support, and reins is harder to skip: notes reach agents that read code from the shell, and an untriaged edit gets a reminder.

```bash
npx reins update
```

For a Rust or Tauri repo, add the adapter: `npm install -D @agentreins/adapter-rust`.

- **Codex gets reins' hooks (experimental, not yet tried with Codex).** In a repo with a `.codex/` folder, `reins sync` writes `.codex/hooks.json`: module notes when Codex reads code through the shell or edits with `apply_patch`, the reminder to triage before the first edit, and the task notebook at session start. Open `/hooks` in Codex once to trust them. `reins sync --codex` turns them on without the folder, `--skip-codex` off.
- **The notes hook also reads shell commands.** Agents often read code with `cat`, `grep` or `sed` instead of the Read tool, and the notes never arrived. Now the hook runs on `Bash` (Claude Code) and `Shell` (Cursor) too and delivers the notes of the paths a command names. git commands that only stage, commit or switch (`git add`, `git commit`, `git checkout`…) bring none. `reins update` changes the hook in `.claude/settings.json`.
- **A reminder before the first edit of an untriaged task.** If the session has not measured its task's level (`reins triage --files`), its first edit gets one reminder to do it, whatever the file, new files included. A level another session recorded on the same branch no longer counts for this one: `reins triage` now writes the session on its line. `reins progress new` warns the same way, and `reins triage` without files ends with the next step.
- **Rust adapter: `@agentreins/adapter-rust`.** `reins check`, `init` and `impact` now work on Rust: a crate, a Cargo workspace, or the Rust half of a Tauri app. Rust imports modules, so the adapter builds each crate's module tree from `mod` declarations and follows every `use` and path (`crate::`, `super::`, a module a `use` brought in, another crate of the repo by its name) to the file of the module it names. Rust does not need to be installed. In a Tauri app, install it next to `adapter-js` and `reins init` drafts `adapters: [js, rust]`, one plan for the frontend and the crate. The drafted rules ignore `mod` declarations (`ignore_kinds: [mod]`): they only build the module tree. Experimental: [what it reads and what it can't see](packages/adapters/rust/README.md).

## 0.17.0 · 2026-11-12

Module notes reach the agent before it explores the code, not just before it edits.

```bash
npx reins update
```

- **`reins triage "<reason>"` hands over the notes first.** Without files it measures and records nothing: it matches the words of the task against the module notes (their names, paths, the folders they cover and their text) and prints the likely areas with their notes. The agent starts exploring from there, then runs triage again with `--files` to measure the level as before. Until now triage needed the files, so the agent explored to find them and got the notes at the end, when they could no longer save anything. Plain word matching, no model: a folder name counts even when the note never mentions it (`JobMatches/` for "job matches"). With `--files`, triage also prints the notes of those files.
- **The rule in `AGENTS.md` changes to match:** run triage before reading or searching the code, not just before changing it. `reins update` rewrites it for you.
- **The notes index in `AGENTS.md` says what each module does.** Each line ends with the first sentence of the note's Purpose, so a task reaches its module by meaning and not only by folder names.
- **Notes guide, the code decides.** Notes used to arrive with "follow them"; now with "start from them; the code wins if they disagree, and say so". A stale note obeyed is worse than no note, and the disagreement is how it gets fixed.
- **`reins doctor` warns when a note does not cover a folder the task changed** (`note-uncovered`): a subfolder with 10 or more files that the note never names. The next agent would get the note and still explore that folder from scratch. Tune it with `notes.uncovered_min_files` in `.reins/doctor.yml` (0 turns it off).
- **The notes hook also fires on `Grep` and `Glob`** in Claude Code: searching a folder brings its notes. `reins update` changes the hook in place in `.claude/settings.json`.
- **Changed:** `reins triage <words>` without files and without a level used to fail; now it suggests notes (only `small`/`medium` without files still fail, with the fix).

## 0.16.0 · 2026-11-11

reins compares a branch with where it started, so tasks cut from `staging` or from a feature branch show only their own files.

```bash
npx reins update
```

- **Compared with where the branch started, with nothing to configure.** Locally, `check`, `review`, the pull request map, `doctor` and `resume` used to compare with `origin/HEAD` (usually `main`). On a branch cut from `staging`, everything `staging` had ahead of `main` counted as the task's: `resume` brought notes of modules the task never touched, `doctor` judged the level and the notes against them, and the integrity rule flagged, on every commit, an `architecture.yml` change already approved on `staging`. Now reins uses the commit the branch was created from, which git records when you run `git checkout -b` or `git switch -c`, and after merging newer `staging` into the task it leaves `staging`'s work out too. In CI nothing changes: the pull request's target decides. The output says what it compared with.
- **`base:` in `architecture.yml`.** For branches without that record (fetched from a teammate, rebased, older than 90 days), a team can write `base: origin/staging` once, for everyone. It is used as written: `staging` is each person's local copy, `origin/staging` GitHub's. `reins init` and `reins update` suggest it when `origin/staging` or `origin/develop` exists; the agent asks you first, since in some teams `staging` is only a deploy branch.
- **No more `REINS_BASE` in every shell.** If you set `REINS_BASE` to work around this, you can remove it: where the branch started now comes first, so a fixed `REINS_BASE` no longer spoils a task cut from somewhere else. It still works as a personal default, and `--base` still forces a branch for one command (`reins resume` accepts it too now).
- **A mistyped base is no longer skipped silently.** A `REINS_BASE` or `base:` that names a branch that does not exist gives a warning in every command, instead of quietly comparing with `main`.

## 0.15.0 · 2026-11-10

The pull request map tells back end from front end, and a fix for the task level.

```bash
npx reins update
```

- **The pull request map shows each language in its own frame.** In a plan with several adapters (`adapters: [rails, js]`), the map draws one frame per language, and an arrow from one frame to the other is a dependency that crosses languages: a Rails controller that renders a React page. A domain with code on both sides is one box in each frame, and the text names the side: `accounts (rails) now uses billing (js)`. Repos with one adapter get the same map as before.
- **Fix: `reins triage` measured only the first file when the files were separated by spaces.** With `reins triage "<reason>" --files a b c`, only `a` was measured and `b c` ended up in the reason, so the level came out too low (0.14.0). Now every file after a quoted reason is measured; commas already worked.

## 0.14.0 · 2026-11-10

Ruby on Rails, and a task level that reins measures instead of the agent guessing it.

```bash
npx reins update
```

`update` also runs `sync`, which brings the new triage instruction: commit what it changed (`.reins/core/`, `AGENTS.md`). Nothing else to do in a JavaScript or TypeScript repo. For a Rails app, install `@agentreins/adapter-rails` and run `npx reins init`.

- **reins measures the task level; the agent no longer guesses it.** The agent runs `reins triage "<reason>" --files <paths it expects to touch>` and reins states the level from those files (domains, public APIs, `architecture.yml`, number of code files). The agent gives a level only to raise it, and reins keeps the higher of the two; when the level is large, it tells the agent to present the plan and wait. Below large, `--files` is required: `reins triage small "…"` alone is now refused with the fix (`npx reins update` brings the new instructions). `--override` records the level the person chose with `[quick]` or `[deep]`. Docs and tests no longer count toward the level (`triage.not_counted` in `.reins/doctor.yml`): a one-line fix with its test and its changelog entry is small again. And `reins triage` and every `reins progress` edit now say, while the work is in progress, that the task outgrew its level; before, only `reins doctor` did, at the end.
- **Looking at a task no longer takes it.** `reins progress show --task <name>` only reads; a session becomes the task's owner with its first edit (`done`, `add`, `next`…). Before, an agent that checked what another session had done silently took its task.
- **Ruby on Rails adapter: `@agentreins/adapter-rails`.** `reins check`, `init` and `impact` now work on a Rails app. Ruby has no imports, so the adapter reads which constants each file names (parsed with Prism; Ruby does not need to be installed), plus `require_relative` and associations. With Inertia, a controller is linked to the React, Vue or Svelte page it renders: use `adapters: [js, rails]` to cover both halves with one plan. `reins init` in a Rails app drafts `adapters: [rails]` with the new `rails` preset. Experimental: [what it reads and what it can't see](packages/adapters/rails/README.md).
- **`init` drafts one plan for several languages.** In a Rails app with a Vite frontend (Inertia) and both adapters installed, `reins init` writes `adapters: [rails, js]`, with the Ruby layers above the pages they render. The JS adapter has a new preset for that frontend, `inertia-react` (code in `app/frontend` or `app/javascript`), picked automatically.
- **`init` no longer knows any language.** What counts as source, as a test or as a folder's index file, how route folders are named (`(group)`, `[param]`) and where the code lives (`src/`) now come from each adapter's preset, so a new language needs no change in the CLI. Nothing changes for JavaScript and TypeScript repos: the draft is identical. Update the CLI and the adapters together (`npx reins update` does).
- **Team guide** ([docs/team-guide.md](docs/team-guide.md)). For everyone working in a repo that uses reins: the plan, notes, a task from start to PR, the reviewer, closing a task, the backlog and what to ask your agent. Paste it as the description of your adoption PR. The README points to it, and its common changes moved there.
- **A setup table you can read at a glance** in the README and on npm, plus the common changes on npm.

## 0.13.0 · 2026-11-09

`init` finds the modules of repos whose routes are thin, and new domains get their notes.

```bash
npx reins update
```

Already ran `init` on a repo with thin routes (`routes/x/index.jsx` and the code in `components/pages/x`)? Ask your agent to run `/reins-arch`: it proposes the missing domains and drafts their notes. `reins doctor` lists the domains still without a note.

- **`init` finds the modules of repos with thin routes.** A route folder with a single file (`routes/dashboard/index.jsx`) is now a domain when its code lives elsewhere, such as `components/pages/dashboard/`. Before, those routes were left out and their modules got no domain and no note. Several one-file routes built on one feature folder only they use (`notifications` and `notificationsPreferences` over `components/pages/notifications/`) become one domain. Re-run `reins init` in a copy, or ask `/reins-arch` to add the missing domains.
- **Setup names the agent steps.** The README, the `init` output, the report and the `install` hint now list reviewing the plan (`/reins-arch`) and filling in the notes (`/reins-notes`) as numbered steps between `init` and the first commit, and say to commit only once `reins check` passes.
- **New domains get their notes.** `reins doctor` now warns about every domain without a note when `architecture.yml` changed, not only when its code changed. `/reins-arch` drafts the notes of the domains it adds, and proposes grouping the one-file routes `init` left out when they are one flow (sign in, reset password… → `auth`).

## 0.12.0 · 2026-11-09

One plan can now cover a repo with several languages.

```bash
npx reins update
```

`update` also runs `sync`, which changes one line of your `.reins/architecture.yml`: commit it with the rest.

- **One plan for a repo with several languages.** `architecture.yml` now lists its adapters: `adapters: [js]`, and `adapters: [js, rust]` for a repo with JavaScript and Rust. Every adapter builds its part of the graph, and `check`, `impact`, `scope`, notes and the PR map see them together, with one baseline. `reins update` rewrites `adapter: js` as `adapters: [js]` for you: commit that one-line change with the rest. If you upgrade another way (Dependabot, `npm update`), `reins check` stops with the same fix. Only the JavaScript adapter exists today; this is what makes room for the next ones.

## 0.11.0 · 2026-11-09

Closing a task now makes sure what the agent learned is kept.

```bash
npx reins update
```

`update` also runs `sync`, which brings the new `done` skill and progress policy: commit what it changed (`.reins/core/`, `.claude/`).

- **Closing a task can't skip the wrap-up anymore.** When you say a task is done, the agent closes it with `reins progress close`, and reins now refuses until the notebook has nothing pending (each item done, or dropped with a reason) and the notes of the modules the task touched are updated. Before, an agent could close straight away and what it learned was lost when the notebook was cleaned up a week later. If a note really needs nothing (a version bump, say), the agent says why with `--notes-ok "<why>"`, and the reason stays in the notebook.

## 0.10.0 · 2026-11-09

Every pull request gets a map of how it changes your architecture.

```bash
npx reins update
```

- **Architecture map on pull requests** (experimental). On every PR, the reins job posts one comment and edits it on each push: which domains the PR touches, new and removed dependencies between them, dependencies that break a rule, two domains that now use each other, and folders that `architecture.yml` doesn't cover. It reads as a short list ("billing now uses notifications") with a map under it, so a reviewer sees the shape of the change before opening a file. A PR that changes no structure gets one line. Nothing to learn: it shows up by itself.
- **Turning it on in a repo you already have:** `update` never rewrites your workflow, so ask your agent to add the "Architecture map comment" step from the reins workflow template to `.github/workflows/reins.yml` (the README shows it). New installs get it already.
- **Turning it off:** add the label `reins:no-map` to one PR, or delete the step to turn it off for the repo.
- You can see the same comment locally: ask your agent for the architecture map of the branch (`npx reins review --map`).
- `install` adds `.reins/tmp/` to `.gitignore` (the map builds the base version of the code there and removes it when done).

## 0.9.0 · 2026-11-08

Several tasks and sessions on one branch, each task checked against its own changes, and reins in Cursor.

```bash
npx reins update
```

Then commit what it changed (`AGENTS.md`, `.reins/core/`, `.claude/`, and the new `.cursor/hooks.json`).

- **Cursor works with reins' hooks.** Cursor runs the hooks `reins sync` writes for Claude Code, so module notes, the task notebook and the impact warning reach Cursor's agent too, and `reins progress` recognizes the Cursor session. `sync` also writes a small `.cursor/hooks.json` (commit it): without it Cursor never runs the session start hook.
- **Agents no longer skip `reins impact` silently** (Claude Code). When the agent opens a file other code imports and the change would need a higher task level than the one it declared, reins tells it right then to stop, tell you and re-plan. The map behind it is built in the background when the session starts, so nothing gets slower.
- **Several tasks on one branch.** Each task now has its own notebook, `.reins/progress/<branch>/<task>/notebook.md`, so you can run tasks one after another on `main`, or open several sessions on the same feature ("you do the CSS, you the JS"). A new session no longer receives the previous task's notebook as if it were its own: it sees one line per open task and continues one, or starts its own. Notebooks clean themselves up: a closed task goes a week after closing, and an open one only when its branch is gone. Your current `<branch>.md` notebook keeps working until you close it.
- Agents record the task level with `npx reins triage <level> "<reason>"`, which also notes the commit the task starts from. `reins doctor` then checks **this task's** changes against its level, so on `main` or a long-lived branch an old `large` line no longer hides a bigger task, and an old line no longer makes new work look declared. `reins resume` lists the task's files and removes, by itself, the log lines of deleted branches and of tasks already merged. Old lines without a commit keep working as before.
- `reins update` says which version it installed (`0.8.0 -> 0.8.1`), or that it is still on the same one and why: pnpm 11 waits a day before installing new releases (`minimumReleaseAge`) and reports nothing.
- When `sync` overwrites a file you edited by hand, it tells you where your change belongs (for example `copy it to .reins/skills/audit/SKILL.md`) instead of pointing to a template inside the reins package.
- Module notes are no longer delivered twice when the agent reads several files at once, and the record of which notes each session received no longer gets corrupted (which made every session receive its notes again).

## 0.8.1 · 2026-11-07

Your own skills, agents and policies have a visible home again.

```bash
npx reins update
```

- `sync` writes a short `README.md` into `.reins/skills/`, `.reins/agents/`, `.reins/policies/` and `.reins/review/`: what goes in each folder and which reins defaults you can override (skills, agents, the review checklist; not reins' policies or notebook templates, which `doctor` and `reins progress` rely on). In 0.8.0 the migration removed the old copies and left no trace of where your own files go.
- The rules block in `AGENTS.md` now points agents to the team's skills and agents in `.reins/skills/` and `.reins/agents/`, not only to the ones in `.reins/core/`.

## 0.8.0 · 2026-11-07

reins works the same with any coding agent, and updates itself.

**Coming from 0.7 or earlier** (`reins update` does not exist yet in your version):

```bash
npm i -D @agentreins/cli@latest @agentreins/adapter-js@latest   # or pnpm add -D / yarn add -D
npx reins sync
```

`sync` migrates the repo: it creates `.reins/core/`, removes the copies an older `install` put in `.reins/` that nobody edited, and moves the rules an older reins wrote in `AGENTS.md` into the managed rules block. Then check three things by hand:

- `.reins/doctor.yml` says `agents_md: { max_lines: 30 }`: change it to `45`, or delete the line to use the new default.
- Your `AGENTS.md` was your own and never had the reins rules: run `npx reins install` once to append the rules block (everything else is kept).
- You edited the reins rules in `AGENTS.md`: `sync` warns and leaves them. Put `<!-- reins:rules:start -->` and `<!-- reins:rules:end -->` where they go, move your own lines outside, and run `npx reins sync`.

From now on, `npx reins update` does it all: it updates the CLI and installed adapters with your package manager, then runs the new `reins sync`.

- **Provider-neutral core.** Policies, skills, agents, notebook templates and the review checklist now ship in `.reins/core/`, refreshed by every `sync`. Your own versions in `.reins/skills/`, `.reins/agents/`, `.reins/templates/` and `.reins/review/checklist.md` still win.
- **Rules block in `AGENTS.md`.** The reins rules live between `reins:rules` markers and are updated by `sync`, so new rules reach every repo. They now also point any agent to the skills and agents in `.reins/core/`.
- **Claude Code is optional.** `install`, `sync` and `update` accept `--skip-claude` (and `--claude` to turn it back on); the choice is saved so CI checks the same thing. Claude Code stays on by default.
- **`reins update`** (new, experimental). Uses pnpm, yarn, bun or npm, whichever the repo uses; adds `-w` at a pnpm workspace root.
- **`AGENTS.md` limit is 45 lines** (was 30), so the rules block fits next to your own rules and the notes index.
- `install` no longer copies policies, skills and agents into `.reins/`; it adds the rules block to an existing `AGENTS.md` above its notes, and never twice.

## 0.7.4 · 2026-11-07

Make architecture impact guidance easier for agents to find and follow.

After updating, compare the installed `.reins` templates and merge the changes you want. `install` does not overwrite existing files:

```bash
diff -ru node_modules/@agentreins/cli/templates/.reins .reins
diff -u node_modules/@agentreins/cli/templates/AGENTS.md AGENTS.md
```

- Generated `AGENTS.md` now explains when to run `reins impact`, how to use `scope` and `review`, and where to find command help.
- Triage policy clarifies that `scope` and `impact` are allowed for small tasks, and requires impact analysis before domain-level work or changes to shared files.
- Explorer and audit guidance now uses impact results to identify affected domains and make findings more actionable.

## 0.7.2 · 2026-11-06

Impact questions answered before the refactor, not after.

After updating the packages, the triage policy has a new paragraph (before changing a file other domains may import, run `reins impact`). `install` copies policies only when they are missing, so yours stays as it is: `diff -u .reins/policies/triage.md node_modules/@agentreins/cli/templates/.reins/policies/triage.md` and add it by hand (or copy the file if you never edited it). Commit `.reins/policies/triage.md`.

- `reins impact <file-or-folder>`: the reverse of `scope`. From the real import graph joined with your plan: the domains that consume a file, the imports that bypass a domain's public API, the violations that already involve it, the notes to read, and the minimum task level if the change breaks its importers (same thresholds as `scope`). Importers behind a re-export barrel count as consumers of the real file. Every import kind counts, including type-only. `--json`.
- Triage policy: the mid-task escalation "a second domain appeared while editing" gets resolved at announcement time; the policy says when to run `impact`.
- The npm READMEs of the three packages are rewritten and up to date (`impact`, the complete command list, the contract with `presets`/`uses`, adapter barrels and monorepo support).

## 0.7.1 · 2026-11-06

Fewer false triage warnings, and no triage for plain questions.

After updating the packages, bring the triage policy up to date. `install` copies policies only when they are missing, so yours stays as it is: `diff -u .reins/policies/triage.md node_modules/@agentreins/cli/templates/.reins/policies/triage.md` and add the new paragraph by hand (or copy the file if you never edited it). Commit `.reins/policies/triage.md`.

- `reins doctor` (`triage-mismatch`): the branch diff is compared with the highest level declared on the branch, not with its latest `triage.log` line. A small or read-only task after a large one no longer makes the large diff look undeclared. The warning cites the line that set that level; on ties, the most recent one.
- Triage policy: information-only messages (a question answered from the conversation, a confirmation of the workflow) are not tasks: no level, no announcement, no `triage.log` line. A question that needs repository work, such as a review or an investigation, is still triaged even if no file changes.

## 0.7.0 · 2026-11-05

Catching module notes that no longer match the code.

After updating the packages:

1. The `notes` and `done` skills changed. If you never edited them: `rm -rf .reins/skills/notes .reins/skills/done` and `npx reins install` (it copies only what is missing). If you did, merge by hand: `diff -ru node_modules/@agentreins/cli/templates/.reins/skills .reins/skills`.
2. `npx reins sync`, then `npx reins doctor` and `npx reins notes stale`.
3. If doctor reports `note-dead-paths`/`note-dead-refs`, or `stale` lists notes far behind: in Claude Code, `/reins-notes review` (it costs tokens; ask for a few notes at a time if there are many).
4. Commit `.reins/skills/`, `.claude/`, `.reins/.generated.json` and any note that changed.

From a version before 0.6.2, also delete the `- Before touching these paths, read their note:` line above the notes block in `AGENTS.md`.

- `reins doctor`, for every note (not only the ones the branch touched), warn only:
  - `note-dead-paths`: a glob in a note's `paths` matches no file. A module that was moved or renamed leaves its note reaching nobody, silently.
  - `note-dead-refs`: a note names, in backticks, a repo file or folder that no longer exists. Only paths whose first folder exists at the repo root are checked.
  - Several notes with the same problem make one warning.
- `reins notes stale`: notes ranked by commits to their paths since the note last changed, from git history. A signal, not proof. `--limit <n>`, `--json`.
- `/reins-notes review`: the agent checks the notes named, or the top of `reins notes stale`, against the code and fixes what is no longer true. It costs tokens, so it only runs when asked.

## 0.6.2 · 2026-11-05

Run `reins sync` after updating.

- `AGENTS.md` notes block: its first line now says to run `npx reins notes <path…>` before changing a file. The notes hook only fires on Read/Edit/Write, so an agent reading code through the shell (`cat`, `grep`, `sed`) or another tool (a code-graph MCP server) never got the notes. When the path → note index does not fit in the `AGENTS.md` limit, the block keeps that line and the number of notes, instead of the module names of 0.6.1, which did not match paths to notes nor list the parts of a module.
- New installs: the `- Before touching these paths, read their note:` line above the block is gone, since the block now says it. In an existing `AGENTS.md` that line belongs to you: you can delete it.

## 0.6.1 · 2026-11-05

Fixes found running 0.6.0 on a real Next.js app. Run `reins sync` after updating.

- Fix: `reins sync` no longer writes an `AGENTS.md` that `reins doctor` rejects. The notes index fits in doctor's `agents_md.max_lines` (30 by default, set in `.reins/doctor.yml`) minus the hand-written lines; when one line per note does not fit, the index becomes a single line naming the modules. The notes hook still delivers every note when its paths are touched. If the hand-written part alone is over the limit, `sync` says so.
- `reins doctor`: draft notes make one `note-draft` warning for all of them (count and the first names), instead of one per note. Drafts are templates waiting to be filled in, not problems in the code.

## 0.6.0 · 2026-11-05

From running 0.5.1 on a real Next.js app (1204 files). Re-run `reins init --dry-run` after updating.

- `reins init`: a feature folder (`components/pages/companies/`) joins its route domain whole, instead of a list of its subfolders and 100+ single files. Inside a folder organized by feature, a subfolder goes to the domain with at least 2/3 of the imports into it; the other imports are frozen in the baseline and counted in the report.
- `reins init`: shared code is no longer assigned to one domain. A folder that is not organized by feature (`components/shared/`) and the lowest layer (`utils/`, `constants/`…) stay out of every domain and every note.
- `AGENTS.md` notes index: at most two paths per note, then `(+N more)`; the note keeps them all.
- Presets: the shared layer includes `constants`, `store`, `api`, `context` (and `src/config`).
- Init report: how many source files are outside every layer, and for each such folder who imports it, what it imports and the lowest layer it fits without violations. Route folders left out (lone pages, `sitemap.xml`) are explained: the layer rules still check them.

## 0.5.1 · 2026-11-05

Fixes found running 0.5.0 on a real Next.js app. Re-run `reins init --dry-run` after updating.

- Fix, `reins init` on a repo organized by routes: folders with the same route path in different groups (`(companies)/companies` and `(main)/companies`, both `/companies`) are one domain with several folders, and their parts are merged the same way, instead of `companies`, `companies-2`, `companies-3`.
- Fix: `reins init` drafts the note of a domain even when a broader note covers it (e.g. `emptyLayout.md` for a whole route group, left by an older init); before, such a domain got its parts' notes (`rating/…`) but no `rating.md`. A note under another name counts as the domain's note only if all its paths lie inside the domain, and then the parts go in that note's folder.
- Fix, parts of a route domain: a parameter folder that is a page itself (`rating/[slug]/page.js` + `index.js`, the page at `/rating/acme`) gets its own note (`rating/slug.md`) covering only its files (`[slug]/*`); before, its files only had the domain's note.

## 0.5.0 · 2026-11-05

- `reins init` on a repo organized by routes: Next route groups `(main)` are looked through like `[param]` folders (they share a layout, they are not features), so `(main)/jobs` becomes the domain `jobs`. A route folder with a single source file (a lone page) is no longer a domain; the report lists it.
- `reins init` on a repo organized by routes: a folder outside every domain that only one route domain imports (e.g. `components/pages/companies/`, `components/JobBoard/`) joins that domain, decided by the import graph, not by names. Shared folders stay out; folders mostly used by one domain are listed in the report. Notes of those domains include the folders.
- `reins init` sees through re-export files: with `import { JobBoard } from '@/components'` and a `components/index.js` barrel, the import counts for `components/JobBoard/`, not for every component. The JS adapter returns two new optional fields, `barrels` and `uses` (adapter contract still version 1); rules keep checking the real imports.
- `reins init`: a loose file only one route uses (`components/paginaContacto.js`) is added to that route's note, never to its rules; the report lists it.
- The init report says, for each domain, how many imports reach it from outside, and marks domains whose public API is only route files (`page.js`) as closed.
- Fix: the `next-server-client` rule no longer counts `import 'server-only'` or `import('next/headers')` written inside a comment, which reported client components as reaching server-only code when they didn't. The import graph was not affected (it never read comments).
- Repos that already ran `reins init`: nothing changes until you run it again. Re-running it proposes different route domains than 0.4.0 (no `(group)` domains, no one-file routes, extra folders per domain); compare with `reins init --dry-run` first.

## 0.4.0 · 2026-11-05

- Notes for the parts of a module. `reins init` drafts, for each route domain, one note per part with its own logic (e.g. `(companies)/companies/[slug]/salaries`): it looks through `(group)` and `[param]` folders and single-folder chains, needs 2+ source files, at most 12 per domain (the rest are listed). Parts are notes, not domains: no new rules.
- Layout: `.reins/notes/<module>.md` (shared context, lists its parts) plus `.reins/notes/<module>/<part>.md` (only what is specific), one level deep. Notes are read from those folders; existing flat notes keep working.
- An agent working in a part gets the module's note first, then the part's (`notesFor` orders from general to specific). The `AGENTS.md` index puts the parts on their module's line.
- `reins notes new <folder>` on a folder inside a domain drafts a part (`.reins/notes/<domain>/<part>.md`); `--name` accepts `<module>/<part>`.
- New doctor rule `note-layout` (warn): a note more than one folder deep, a part without its module note, or a part whose paths are outside its module.
- npm pages: the CLI has its own README (install, quick start, commands, skills) instead of a copy of the repository's, which npm showed empty and whose diagrams and relative links did not work there. The core and adapter READMEs gained install steps and what each package does.
- Skills `reins-notes` and `reins-done` know about parts. `reins install` never overwrites, so repos installed with 0.3.0 get the new text by deleting `.reins/skills/notes/` and `.reins/skills/done/`, then running `reins install` and `reins sync`.

## 0.3.0 · 2026-11-04

- `reins init` on a repo organized by routes (no `features/` or `modules/`): each route folder becomes a domain and gets a module note. Presets gained `route_domains_from`: `src/routes/*`, `src/pages/*`, `src/views/*`, `src/screens/*` (Vite), `app/*` (Next app) and `pages/*` (Next pages), with or without `src/`. Next `[param]` folders are looked through (`app/[lang]/flights` → `flights`), catch-alls and `_private` folders are skipped, `(group)` folders are named without parentheses. A route's public API is its `index.*`, or else what the router imports plus its entry files (`page.tsx`).
- `reins init` says when it found no domains, and how to draft notes anyway (`reins notes new <folder>`).

## 0.2.1 · 2026-11-04

- Each package has a README on npm (the CLI carries the full README of the repository) and keywords; links point to `github.com/fredarcito/reins`.

## 0.2.0 · 2026-11-04

- New skill `/reins-backlog`: what is pending in the backlog, what to do next (checked against the code), add, close or drop items. `AGENTS.md` (template) says where pending work lives.
- Skills have short names: `/reins-arch`, `/reins-notes`, `/reins-agent`, `/reins-done` (was `reins-close-task`), `/reins-audit`. Repos installed with 0.1.0: delete `.reins/skills/close-task/`, then run `reins install` (adds the new skills) and `reins sync` (removes the old generated one).
- New skill `reins-arch` (`/reins-arch`): the agent checks the plan against the code and proposes changes with evidence; it applies nothing until the person approves, never invents an exception's reason, never bends the plan to make the check pass.
- New skill `reins-agent` (`/reins-agent`): creates a subagent in `.reins/agents/` (read-only by default, fewest tools) and generates it for Claude Code.
- `reins check --coverage` (and `--json`): files per layer and domain, folders outside every layer, imports between layers, exceptions and the baseline.
- New skill `reins-notes` (`/reins-notes` in Claude Code): the agent fills in the `TODO` lines of the module notes from the code, never invents a decision, and leaves `- ? question` lines for what only the team knows. `init`, `notes new` and `doctor` point to it.
- `reins progress new` uses the repo's notebook templates in `.reins/templates/` first (so a team can adapt them), falling back to the packaged ones, and refuses a template that doesn't produce a valid notebook.

## 0.1.0 · 2026-11-04

First version, on npm: `npm install -D @agentreins/cli @agentreins/adapter-js`. Without a registry: [`docs/team-install.md`](docs/team-install.md).

- **Name: reins** (called harness during development). Packages `@agentreins/cli` (command `reins`: `npx reins check`, no `--no-install` needed), `@agentreins/core`, `@agentreins/adapter-js`, folder `.reins/`, markers `reins:notes`, generated skills and agents `reins-*`, workflow `reins.yml`.

### Context between sessions (experimental)

- Context between sessions: module notes with a fixed shape (Purpose, Map, How it works, Decisions, Traps); `reins notes new <domain|folder>` drafts one from the import graph; `reins resume` prints the branch notebook, the changed files and their notes.
- Claude Code: `reins sync` adds a `SessionStart` hook (`startup`, `compact`, `clear`) running `reins resume --hook`, so the notebook and the module notes come back after a compaction.
- Fixed: after a compaction the notes hook stayed silent, because the session id doesn't change.
- `reins doctor`: `note-missing`, `note-outdated` (medium and large diffs), `note-draft`, `note-size` (`notes.max_lines` in `doctor.yml`, default 60).
- `close-task` updates the module notes as part of closing.
- `reins init` drafts a module note per domain that has none; `reins install` appends the notes index block to an existing `AGENTS.md`; `reins notes new --name`.


### Stable (enforced by tools)

- `reins check`: `layer-direction`, `domain-boundary`, `no-cycles`, baseline (only new violations fail), `integrity` (changes to `architecture.yml`, a growing baseline, generated files out of sync), `--files` for the pre-commit hook, `--json` for agents, `--update-baseline`.
- `reins init`: drafts `architecture.yml` (layers ordered by import direction, one domain per `features/*` folder), `baseline.json` and a review report (cycles, doubtful dependencies, orphans, warnings). Never overwrites without confirmation.
- `architecture.yml` validation with every problem reported at once; `ignore:` globs; `allow:` exceptions with a reason.
- `@agentreins/adapter-js`: Vite + React and Next (app and pages router), plain JS/JSX or TypeScript; `@/` aliases from `jsconfig`/`tsconfig` (with `extends` and `references`) and `vite.config`; monorepo workspaces; presets `vite-react`, `next-app`, `next-pages`; optional `next-server-client` rule.
- Pre-commit hook (Husky or lefthook) and a CI workflow running `reins check`.

### Experimental (guidance for agents)

- `reins install`, `sync` (+ `--check`), `notes` (+ `--hook` for Claude Code), `scope`, `doctor`, `audit`, `progress`, `review`.
- Templates: `AGENTS.md`, `CLAUDE.md`, triage/progress/multi-agent policies, notebook templates, review checklist, skills `reins-audit` and `reins-close-task`, read-only agents `reins-reviewer` and `reins-explorer`.

### Known limits

See [`docs/VERIFIED.md`](docs/VERIFIED.md#still-unverified): not yet run on GitHub Actions or a real team repo; yarn and bun untested; Claude Code permissions can be bypassed (branch protection is the real guarantee).

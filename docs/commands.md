# Commands

> Part of the [README](../README.md): it has the short version, this page the detail.

Run any command as `npx @agentreins/cli <command>`: in a repo with its dependencies installed, npx uses the repo's own copy, like `pnpm reins <command>` and `yarn reins <command>`. Never `npx reins`: `reins` is the name of the command, not of the package, so without an install npx would look on npm for a package that is not ours ([decision](decisions/2026-12-22-npx-names-the-package.md)).

## `reins setup`

The installer, for a repo without reins: `npx @agentreins/cli setup`. Besides `update`, the only command that installs packages.

| Step | What it does |
| --- | --- |
| 1 · Find the stack | Adapters from marker files: `package.json` → `js`; `Gemfile` + `config/application.rb` → `rails` (plus `js` only with a `vite.config.*`); `Cargo.toml` → `rust`; `src-tauri/Cargo.toml` → `js` + `rust`. The package manager from package.json's `packageManager` field, else the lockfile (npm when there is none; with lockfiles of two package managers the plan warns). With `--dry-run` or `--yes`, the plan shows which file each comes from |
| 2 · Ask, like `create-next-app` | In a terminal, each question comes with what it found already selected: Enter accepts, the arrow keys change it (space selects in a list). Which languages (all three listed, the ones found selected, with the file that showed them); which package manager (the one found selected; another whose lockfile is in the repo says so); when the repo has no Husky, lefthook or overcommit, which hook tool (Husky recommended when the repo has JavaScript code, Tauri and Rails with Vite included; lefthook for Rails or Rust alone; or none); whether to review every pull request with AI (`Not now` selected: it costs per push and needs a provider key; Anthropic, OpenRouter, OpenAI, Google or Groq); then the steps and `Go ahead?`. Esc or Ctrl+C changes nothing |
| 3 · Install | `@agentreins/cli`, `@agentreins/core` (the adapters' peer dependency; Yarn PnP needs it declared) and the adapters, all `^` this CLI's version; `typescript` when there is a `tsconfig.json` without it. A Rails or Rust repo without a `package.json` gets one first |
| 4 · Wire and draft | The hook tool goes in package.json's `prepare` script (`husky` or `lefthook install`), so every clone turns the hooks on when it installs the packages: the repo's own script runs even where pnpm 10 blocks the dependencies' install scripts. Then `husky`; `reins install`; `reins install --review --provider <name>` when a provider was chosen; `lefthook install`; `reins init`. With a review provider, in a terminal it then offers `gh secret set <KEY>`: gh asks for the key, hidden, so it never passes through reins; declined or failed, the last next step says how to add it |

| Option | What it does |
| --- | --- |
| `--yes` | Accept what it found without asking. Without a terminal (an agent, a script) setup refuses unless it gets `--yes`, so the agent shows the plan to the person first |
| `--dry-run` | Show the plan, change nothing |
| `--review <provider>` | Turn on the AI review with `anthropic`, `openrouter` (one key, many models), `openai`, `google` or `groq`; skips that question. Without it, `--yes` leaves the review off. With `--yes` setup never runs `gh secret set`: the person adds the key |
| `--skip-hook-tool` | Don't install Husky or lefthook: only CI runs the check |
| `--adapters js,rust` | The languages to set up (`js`, `rails`, `rust`); skips that question. With `--yes`, corrects what it found |
| `--package-manager <name>` | `npm`, `pnpm`, `yarn` or `bun`; skips that question. With `--yes`, corrects what it found |

It refuses outside a git repo, when `.reins/architecture.yml` already exists (use `reins update`), and when it finds no supported language. A repo using overcommit gets a `Reins` PreCommit hook in `.overcommit.yml` (from `reins install`); overcommit blocks commits after a change to its file until it is signed, so when overcommit is installed in that clone setup runs `overcommit --sign` and `overcommit --sign pre-commit` (through `bundle exec` when the Gemfile has it), and each teammate runs both once after pulling. A step that fails stops setup with what it was doing; what is done is kept, and running it again goes on. Nothing is committed.

## `reins init`

Drafts the plan from the code. The code says what exists, not what should exist, so the result is a draft for a person to review.

```mermaid
flowchart LR
    scan["Scan the repo<br/>(adapter graph)"] --> layers["Layers: preset folders<br/>that exist, ordered by<br/>dominant import direction"]
    scan --> domains["Domains: one per<br/>features/* folder,<br/>public API = its index"]
    domains -. "no features/" .-> routes["Domains: one per<br/>route folder<br/>(app/*, src/routes/*…)"]
    routes --> owned["+ folders only that<br/>route imports<br/>(components/…)"]
    owned --> draft
    routes --> notes["Module notes<br/>(one draft per domain,<br/>plus one per part<br/>of a route domain)"]
    domains --> notes
    layers --> draft["architecture.yml<br/>(draft)"]
    domains --> draft
    draft --> run["Run check on the draft"]
    run --> baseline["baseline.json<br/>(today's violations)"]
    run --> report["init-report.md<br/>cycles · doubtful deps<br/>orphans · warnings"]
```

**Repos organized by routes.** With no `features/*` or `modules/*` folder, each route folder becomes a domain:

- Next route groups `(main)` and parameters `[slug]` are looked through: they share a layout or a URL segment, they are not features. `(companies)/companies/[slug]` gives a domain `companies`, and a route split across groups (`(companies)/companies` and `(main)/companies`, both `/companies`) is one domain with several folders.
- A route folder with a single source file (a lone `page.js`: about, terms…) is left out and listed in the report, unless the graph gives it a folder elsewhere: a thin `routes/dashboard/index.jsx` whose code lives in `components/pages/dashboard/` is a domain. One-file routes that share a feature folder only they use (`routes/notifications/` and `routes/notificationsPreferences/` over `components/pages/notifications/`) become one domain named after that folder.
- A route's logic often lives outside its folder (`components/pages/companies/`, `components/JobBoard/`…). The import graph decides where it belongs, never folder names. Inside a folder organized by feature (`components/pages/`), each subfolder joins, whole, the domain that makes most of its imports; the few imports from elsewhere are frozen in the baseline and counted in the report. A folder that is not organized by feature (`components/shared/`) is shared code, and so is the lowest layer (`utils/`, `constants/`): nothing there is assigned.
- Imports through a re-export file (`import { JobBoard } from '@/components'` with `components/index.js` re-exporting everything) count as imports of the file behind it, so a barrel doesn't make every page look like it uses every component.
- A loose file only one route uses (`components/paginaContacto.js` next to shared ones) goes in that route's note, so the agent gets the context when it opens the file; it never goes into the rules.
- The report says, for each domain, how many imports reach it from outside. A domain whose public API is only route files (`page.js`, `layout.js`) is closed: nothing outside may import its files.

| Option | Effect |
| --- | --- |
| `--preset <name>` | `vite-react`, `next-app`, `next-pages`, `inertia-react`, `react-native`, `expo-router`, `node-api` or `nest` (default: detected) |
| `--dry-run` | Print the draft and the report, write nothing |
| `--force` | Overwrite existing files without asking (otherwise it asks, or refuses when there is no terminal) |

If the adapter is missing, it prints the install command for your package manager. It never installs anything.

## `reins check`

| Option | Effect |
| --- | --- |
| `--staged` | Check what `git commit` is about to record, and only report violations involving staged files. [What the pre-commit hook runs](#what-the-pre-commit-hook-checks) |
| `--files <a,b>` | Only report violations involving these files, as they are on disk |
| `--json` | Machine-readable output for agents |
| `--base <ref>` | Compare `integrity` with this branch instead of [the usual base](#which-base-reins-compares-with) |
| `--update-baseline` | Freeze the current violations into `baseline.json` |
| `--verbose` | Also list violations already in the baseline |
| `--coverage` | Instead of checking, show what the plan covers: files per layer and domain, folders outside every layer (not checked), imports between layers, exceptions and the baseline. With `--json` for agents |

Exit codes: **0** no new errors · **1** new errors · **2** could not run (config, adapter, options).

**A plan that no longer fits the folders.** Rename `src` to `app` and the paths in `architecture.yml` match nothing: no rule can fail. `check` warns when a layer or a domain has no files, and names it. When none of them has any, the last line says it too: `Result: pass, but nothing was compared with the plan`. It is a warning, not an error, because the plan may be ahead of the code.

**Aliases it can't follow.** When the alias of an import leads nowhere, `check` can't compare that import with the plan: it counts them and names the first ones. The alias may be only in webpack's config, or in a `tsconfig.json` that a tool generates and is not there yet (`nuxt prepare`, `svelte-kit sync`, `wxt prepare`): run it before `check`, in CI too.

**Worktrees inside the repo.** Claude Code makes one in `.claude/worktrees/` for each agent that works apart. No command reads them from outside: run reins in the worktree to check its code. A path of another worktree is refused, with the folder to run the command from.

**What it has caught.** A violation that is fixed before the commit leaves no trace in git. So `check` writes each new error down, the first time it finds it on a branch, in `.reins/progress/caught.log` of your machine: the date, whether it was in a commit it stopped, the branch, the rule and the import. Not in CI, where the pull request shows it, and not when a new rule finds it in code you didn't change. `reins doctor` says how many there are. It is how a team finds out [whether reins pays off](team-adoption.md).

### What the pre-commit hook checks

`.reins/hooks/pre-commit.sh` runs `reins check --staged`, which answers for the commit and not for your working folder:

- A fix you didn't stage doesn't count, and unfinished work you didn't stage doesn't block. This includes the plan and the baseline: the staged ones are used.
- `git commit -a`, `git commit <path>`, amending, worktrees and any file name work.
- Files you told git not to look at (`assume-unchanged`, `skip-worktree`) are judged by what is staged too.
- When every tracked file is on disk as it is staged, it reads the disk. Otherwise it writes a temporary copy of what is staged (0.3 to 0.6 s more in repos of 300 to 3,000 files) and removes it at the end. Your files and git's index are never changed; the only file it writes is `caught.log`.
- What git doesn't have (generated code it ignores, files nobody staged, submodules) is read from disk: a staged file that imports it is checked.
- The files reins generates (the notes index in `AGENTS.md`, `.claude/`…) are judged as the commit will have them: one you left out counts as missing or out of date, as it will in CI.

The hook runs the reins installed in the repo. It stops the commit, and says why, when the dependencies are not installed, when that reins is older than the hook, or when a git app gives it a PATH without Node and there is none in the usual places.

## Which base reins compares with

`check` (integrity), `review`, the PR map, `doctor` and `resume` compare the branch with a starting point. reins takes the first one it finds, so nobody has to configure it:

| # | Where it comes from | Used for |
| --- | --- | --- |
| 1 | `--base <ref>` on the command | Everything. The way out when the rest is wrong |
| 2 | The task's `triage.log` line | `doctor` and `resume` only: they look at the task |
| 3 | Where the branch started: git writes it when the branch is created (`git checkout -b`, `git switch -c`). If the branch it came from still exists, the merge base with it, so merging newer staging into the task does not count staging's work | Everything, locally. Not in CI, and not for a branch fetched from someone else, rebased away from its start, or older than the reflog (90 days) |
| 4 | `REINS_BASE` | A person's own default |
| 5 | `GITHUB_BASE_REF` | CI: the pull request's target |
| 6 | `base:` in `architecture.yml` | The team's default, committed. `init` and `update` suggest it when `origin/staging` or `origin/develop` exists |
| 7 | `origin/HEAD`, `origin/main`, `origin/master`, `main`, `master` | Everything else |

Changing only `base:` is configuration, not architecture: `integrity` does not report it.

Names are used as written: `staging` is your local branch, `origin/staging` GitHub's. A `REINS_BASE` or `base:` that does not exist is skipped with a warning, never silently; a `--base` that does not exist is an error. The output says what it compared with ("Compared with the branch start (from staging)").

## `reins doctor`

Local, informational checks of **how the work is going**, not of the code. It reads files the agent writes, so it only sees what the agent wrote.

|  | `reins check` | `reins doctor` |
| --- | --- | --- |
| Guarantees | What enters git follows the rules | How the local workflow is going |
| Looks at | The code (import graph) | `triage.log`, the progress notebook, `AGENTS.md`, the local diff |
| Result | Blocks on new errors | Warnings only; exit 0 unless `--strict` |
| Runs in | Git hook and CI | Your machine, when the agent closes a task. **Never in CI** (skipped when `CI` is set) |
| Baseline / adapter | Yes / yes | No / no |

```mermaid
flowchart LR
    log["triage.log<br/>2026-11-04 · feat/x · small · fix button · commit:3f9c…"] --> cmp{"level of the current task<br/>vs. its diff"}
    diff["git diff since the task's commit<br/>files · domains · public API"] --> cmp
    cmp -- "diff needs more" --> mismatch["triage-mismatch"]
    cmp -- "no line for the branch" --> missing["triage-missing"]
    nb["progress/BRANCH/TASK/notebook.md"] --> fmt["progress-format<br/>progress-hot-size<br/>progress-closed"]
    agents["AGENTS.md"] --> size["agents-size"]
```

| Rule | Warns when |
| --- | --- |
| `triage-missing` | The branch has changes but no line in `triage.log` (or a line can't be read) |
| `triage-mismatch` | The current task's diff exceeds its declared level: `small` = ≤ 3 files in 1 domain; `medium` = 1 domain, or a public API only its domain and the one file that mounts it import; more domains, a public API imported outside its domain or `architecture.yml` = `large` |

Before reading or searching code, the agent runs `npx @agentreins/cli triage "<reason>"` with no files: reins measures and records nothing, it matches the words of the reason against the module notes (file names, paths, the folders they cover, their text) and prints the likely areas with their notes, so the agent starts from them instead of exploring to find out which files to pass. Plain word matching, no model: the reason should use the names the code uses. A folder name counts even when the note never mentions it (`JobMatches/` for "job matches").

The agent does not guess the level: once it knows the files, it runs `npx @agentreins/cli triage "<reason>" --files <paths it expects to touch>` and reins measures it from those files (domains, public APIs, `architecture.yml`, number of code files; docs and tests are not counted). The agent gives a level only to raise it, when the task is bigger than its files show (`reins triage large "<reason>"` for a new feature or a migration), and reins keeps the higher of the two; `--override` records the level the person chose with `[quick]` or `[deep]`. It also notes the commit the task starts from, and prints the notes of those files the session has not received yet. While the task is in progress, `reins triage` and every `reins progress` edit say when the changes already look bigger than the level. So the doctor looks at **this task's** changes (since that commit, plus uncommitted ones), even on `main` or a long-lived branch where older tasks piled up. `reins resume` tidies the log by itself: lines of deleted branches and of tasks already merged go away. It closes the notebooks of merged tasks too, so a task nobody closed by hand does not stay open forever. A task of a feature branch is merged when all its commits are in the base branch (a merge commit), or, for a squash merge, which leaves no commit of the branch in the base: when the branch's whole change is one commit of the base made after the branch started (`git patch-id`, the base's last 200 commits; the task needs commits of its own, so a new task on a branch squashed before is not closed), or when its remote branch is gone after `git fetch --prune` and every item of the task is done (GitHub deletes it on merge with "Automatically delete head branches" on; a branch deleted without a merge reads the same, hence the finished items). It never closes a task of the base branch itself, where every commit is in the base the moment it is made. There, and after a squash that changed the content while merging, a task whose items are all done and that has not changed for 7 days is listed as "looks finished", and the agent asks the person before closing it.
| `agents-size` | `AGENTS.md` is longer than 45 lines (`sync` keeps its notes index inside this limit) |
| `progress-hot-size` | The hot notebook is longer than 40 lines |
| `progress-format` | Missing header, invalid marker, more than one `[~]`, or a `[-]` without a reason |
| `progress-closed` | `status: closed` with done criteria not checked |
| `note-missing` | A medium or large diff touched a domain that has no module note, or `architecture.yml` changed and a domain has no note |
| `note-outdated` | A medium or large diff changed a module's files but not its note |
| `note-draft` | A note of a touched module still has `TODO` lines from its draft; many drafts make a single warning |
| `note-size` | A note of a touched module is longer than 60 lines or 6,000 bytes: an agent gets a longer one in pieces, over several calls. Names its largest section, to move what concerns one part of the module to a part note |
| `note-layout` | A note of a touched module is more than one folder deep, or is a part whose module note is missing or whose paths are outside that module |
| `note-dead-paths` | Any note: a glob in its `paths` matches no file, so the note may reach nobody (several notes: one warning) |
| `note-dead-refs` | Any note: it names, in backticks, a repo file or folder that no longer exists (several notes: one warning) |
| `note-uncovered` | A medium or large diff changed files in a direct subfolder of a note's `<dir>/**` with at least `notes.uncovered_min_files` files (default 10; 0 turns it off), and the note never names that folder nor does a part note cover it: the next agent would get the note and still explore that folder from scratch |
| `domain-uncovered` | The task put code in a folder no domain covers, while most folders next to it (at least 2, and 3 of 4) are each a domain: a new feature folder left out of `architecture.yml` (`src/pages/gtm/` next to `src/pages/jobs/`, `src/pages/talent/`). Names the notes that already describe it. `reins scope` says the same for the paths it gets |
| `note-unseen` | The task changed files of a module whose note this agent session never received, or received only in part (from the hook, `triage`, `resume`, `reins notes` or reading the note file). Any level; skipped without a session id (CI, a person's terminal). Catches edits the hooks can't see, such as a script that edits files (`python3 fix.py`). `progress close` refuses on it |

**The task's state is in the output, not in a rule to remember.** An agent follows what the command it just ran prints far more reliably than a rule in `AGENTS.md`, so:

- `reins resume` measures a branch that has changes and no triage line (files, domains, level) and says what to run, instead of assuming a small task. It also says when the task is medium or large and has no notebook, and when the last task was closed (a new request is a new task).
- `reins check` (when it passes, outside CI) and `reins doctor` end with **Ready to close** for an open medium or large task with nothing left to flag. The done skill takes it from there: once the person confirms it works, it proposes closing.
- With the AI review on, `reins doctor` also warns when `.reins/review/config.yml` pins an opencode older than the one in `.reins/core/review/config.example.yml`, the version this reins was checked with (`reins update` refreshes that file, never the repo's own pin). It compares the two files, with no network: a newer pin, or a version reins has not checked, is not flagged.
- `reins progress close` records every close in `triage.log` (`| status:closed`), with or without a notebook, so open and closed are states reins can read.

Thresholds are starting values in `.reins/doctor.yml`; tune them to your team:

```yaml
triage:
  small:  { max_files: 3, max_domains: 1 }
  medium: { max_domains: 1 }
agents_md: { max_lines: 45 }
progress:  { hot_max_lines: 40 }
notes:     { max_lines: 60, max_bytes: 6000 }
```

Notebook format (`.reins/progress/<branch>/<task>/notebook.md`, local, outside git; reins writes `task:` and `session:`):

```markdown
# feat/discounts · task: discounts · session: 3f9c… · status: open · updated: 2026-11-04
**Goal:** apply discounts in the cart.
**Done criteria:**
- [ ] discount applied to the total
- [ ] `reins check` without new violations
**Subtasks:**
- [x] model            (written, not tested)
- [~] UI               (in progress: only one)
- [-] coupons — out of scope, ticket 42
**Next step:** wire the UI.
```

## `reins sync`, `reins notes`, `reins scope`, `reins impact`, `reins resume`

`sync` refreshes the provider-neutral core sources and managed `AGENTS.md` blocks. By default it also generates the optional Claude Code adapter; `--skip-claude` updates only the shared files and leaves existing Claude files untouched. It also writes Codex's hooks (`.codex/hooks.json`) when git has a `.codex/` folder (one that is only on your machine doesn't count); `--codex` / `--skip-codex` choose, and the choice is saved. It only touches generated files recorded in `.reins/.generated.json`. `--local` writes only the generated files the repo gitignores ([below](#gitignored-generated-files)).

```mermaid
flowchart LR
    subgraph src[".reins/ (sources, in git)"]
        core["core/skills · core/agents<br/>core/policies · core/templates"]
        skills["skills/ (user overrides)"]
        agents["agents/ (user overrides)"]
        notes["notes/*.md<br/>(paths in frontmatter)"]
    end
    subgraph gen["generated (in git, never edit)"]
        index["AGENTS.md<br/>shared rules + notes blocks"]
        claude["optional Claude Code adapter<br/>.claude/ skills, agents, hooks"]
    end
    core -. optional adapter .-> claude
    skills -. optional adapter .-> claude
    agents -. optional adapter .-> claude
    notes --> index
    sync(["reins sync"]) --> index
    sync -. unless --skip-claude .-> claude
    manifest[".reins/.generated.json<br/>what reins owns"] -.-> sync
```

| Situation | What `sync` does |
| --- | --- |
| Third-party skill, agent or setting (e.g. another tool's hook) | Never touched |
| A file at a generated path that reins didn't create | Not touched; warning |
| A generated file edited by hand | Overwritten, with a message (edit the source instead); `--check` fails |
| A source deleted | Its generated files are removed (kept if edited by hand) |
| `AGENTS.md` / `CLAUDE.md` missing | Created from the templates; afterwards they belong to the repo (only marked reins blocks are managed) |
| Notes index | Its first line asks the agent to run `npx @agentreins/cli notes <path…>` before changing a file, then one line per note; hooks are an optional client-specific fast path |
| More notes than fit in `AGENTS.md` | Only that first line and the number of notes, so `AGENTS.md` stays within doctor's `agents_md.max_lines` |
| The repo gitignores generated files (say `.claude/`) | Generates them as usual, and adds `(reins sync --local \|\| exit 0)` to package.json's `prepare` (`postinstall` with yarn), so every install makes them on each machine |

`sync --check` writes nothing and fails if anything differs. Once `.generated.json` exists, `reins check` reports the same differences under `integrity`.

<a id="gitignored-generated-files"></a>**Gitignored generated files.** Committing `.claude/` is the simplest setup, but a repo may gitignore it. Those files can't be in a PR, so `sync --check` and `check` never report them; each machine makes its own:

- `reins sync --local` writes only the generated files git ignores, never a committed file or the manifest. It is silent when nothing changes and always exits 0, because the install script runs it. Before the repo adopted `sync` (no manifest) it does nothing.
- npm, pnpm and bun run the repo's `prepare` on install; yarn 4 only `postinstall`. pnpm runs it on the first install and whenever dependencies change, such as a `reins update`. `|| exit 0` keeps an install without dev dependencies (a Docker image) working.
- If they are still missing or stale, `check` prints one plain warning (not a finding, and none in CI) saying to run `npx @agentreins/cli sync --local`.

**How a module note reaches the agent:**

```mermaid
sequenceDiagram
    participant A as Agent (Claude Code)
    participant H as PreToolUse hook
    participant N as reins notes --hook
    A->>H: Read src/features/cart/cartStore.js
    H->>N: { session_id, tool_input.file_path }
    N->>N: notes whose paths match,<br/>not yet received by this agent
    N-->>A: additionalContext: "money is integer cents…"
    A->>A: Edit, already following the note
```

**A note arrives whole, whatever its size.** Clients cut a hook's text when it is too long (Claude Code over 10,000 characters: the agent sees the first 2,000 and nothing says so), so a reins answer never passes 9,000 bytes:

- a note that fits goes as it is written; a longer one goes in pieces, with this call and the next ones on its files, traps first and the Map last. What is still to come is named;
- it counts as received only when all of it arrived. A note printed by a command whose output another program shortened (`| head`) does not count, and the hook gives it again;
- each agent has its own record: a note a subagent received still reaches the main agent, and the other way round;
- an agent that works in a git worktree (Claude Code makes them in `.claude/worktrees/`) gets the notes of its own branch, with nothing to install there;
- when a session starts, after `/clear` and after a compaction, the agent gets the task notebook, the files it changed, and the purpose and traps of their modules (the ones with most changes first, the others by name). Each whole note comes with the first file it opens there.

When reins is not installed (a fresh clone before `npm install`), the session starts with one line that says so, and the agent tells you: a hook that fails says nothing by itself. In a branch without reins the hooks do nothing.

Checked with real Claude Code sessions ([details](VERIFIED.md#p15-how-much-of-a-hooks-text-reaches-the-agent--cut-over-10000-characters)).

**The same hook guards shared files.** At session start reins builds an impact map in the background (who imports each file, and the minimum task level if a change breaks them). When the agent opens a shared file that needs a higher level than the one it declared, it gets told to stop, tell you, and re-plan before editing. It says it once per level when the agent opens such a file, and once more when it changes one. It stays quiet when the level already fits.

**Shell commands too, and edits before triage.** Agents often read code with `cat`, `grep` or `sed` instead of the Read tool. The hook also runs on `Bash`: it takes the paths the command names that exist in the repo (after a `cd`, without quotes, flags or `:line`; `src/cart/*.js` counts as its folder) and delivers their notes, with the same record as Read. And the first edit of a session that has not measured its task's level (no `reins triage --files` line with this session, or with the task it claimed) gets one reminder to triage first, new files included. A level another session declared on the same branch does not count. `reins progress new` warns the same way, and `reins triage` without files ends with the next step in capitals.

**Cursor too.** Cursor runs the same hooks from `.claude/settings.json`, so notes, the task notebook and the impact warning reach Cursor's agent as well. `reins sync` adds a one-line `.cursor/hooks.json` that makes Cursor fire its session start; commit it with the rest.

**Codex too.** Codex reads hooks in the same format from its own file. When git has a `.codex/` folder (or with `reins sync --codex`), `sync` writes `.codex/hooks.json`: notes on shell commands and on `apply_patch` edits, the edit reminder and the impact warning, and the task notebook at session start and after a compaction. Commit that file. **Trust the hooks once:** open `/hooks` in Codex; until then it skips them without a word, and it asks again when reins changes them. If the ChatGPT app imported your project, that file has a copy of Claude Code's hooks, which bring nothing with an edit: `sync` replaces reins' ones and leaves yours. `--skip-codex` turns it off and takes reins' hooks out of the file; the choice is saved. A repo where an older reins saved Codex as off stays off, and `sync` says how to change it. Tried with real Codex sessions ([details](VERIFIED.md#p16-codex-hooks--pass)).

The `AGENTS.md` index line works with any agent; the hook is the fast path (Claude Code, Cursor, Codex). Tested with Claude Code: the note arrives when the file is read, so the very first edit already follows it ([details](VERIFIED.md#phase-6-findings)).

`scope` goes **path → domain**: the files a task will touch. `impact` goes the other way, **file → consuming domains**, and answers the question an agent has before touching a shared file: *who else imports this?*

```mermaid
flowchart LR
    ann["announce the level<br/>(triage policy)"] --> imp["reins impact the file"]
    imp --> plan["plan with the real<br/>blast radius"]
    plan --> edit["edit"]
    edit --> chk["reins check confirms<br/>instead of surprising"]
```

```console
$ npx @agentreins/cli impact src/lib/date.ts
File: src/lib/date.ts (no domain)
Imported by: 2 files — billing (1), no domain (1)
Public API: no
Boundary crossings: none
Existing violations: 1 (no-cycles new; run `reins check --files src/lib/date.ts` to see them)
Notes to read: .reins/notes/lib.md
Minimum level (if the change breaks importers): small (3 file(s) in 1 domain)
```

Boundary crossings are imports that reach a domain's internals instead of its public API — the same leak `domain-boundary` reports, counted with every import kind (a type-only import also breaks when the type changes). Importers that go through a barrel (`import { x } from '@/lib'`) count as consumers of the file behind it, not just of the barrel. Symbol-level questions stay with grep, inside the domains listed. The generated `AGENTS.md` tells agents when to run it (restructuring a domain or folder, or editing a file other code may import), at every task level.

| Command | What it does |
| --- | --- |
| `reins notes <path…>` | Prints the notes that apply to each path |
| `reins notes --hook` | The same, as the Claude Code hook (JSON in/out, once per note and agent, at most 9,000 bytes an answer) |
| `reins notes stale` | Notes ranked by commits to their paths since the note last changed (git history). `--limit <n>` (default 10, 0 for all), `--json` |
| `reins notes new <domain\|folder>` | Drafts `.reins/notes/<name>.md` from the import graph: public API, most imported files, who uses the module, what it depends on. The rest are `TODO` lines to fill in. `--paths` sets the globs, `--force` overwrites |
| `reins resume` | This session's task notebook, one line per other open task on the branch, the files the task changed and their notes: what an agent needs to pick a task up. Without a notebook, the task's state: the measured level and the command to run when nothing was triaged, or that the last task was closed. Also closes the open tasks of other branches once merged (their commits in the base; after a squash merge, their change found in the base, or their remote branch deleted with every item done), names this branch's open tasks that look finished (every item done, unchanged for 7 days) so the agent asks the person, and tidies old notebooks and triage lines. `--json` for agents, `--base <ref>` to compare with another branch |
| `reins resume --hook` | The same, as the Claude Code `SessionStart` hook (startup, `/clear`, compaction), in at most 9,000 bytes: of the notes, only the purpose and traps of the modules with most changes. After a compaction each whole note is delivered again when the agent opens its module |
| `reins scope <path…>` | Domains, public APIs, notes to read and the minimum task level (`small` / `medium` / `large`); warns about a folder in no domain whose sibling folders are domains |
| `reins impact <file-or-folder>` | The reverse of `scope`: the domains that consume a file, imports that bypass a public API, violations that already involve it, and the minimum level if the change breaks its importers. `--json`. Files that build an import path at run time under the target are listed as "maybe loaded by". Experimental: `--export <name>` (a file only) keeps the importers that use that export (`default` for the default export), through barrels and namespace members (`ui.Card`) too; importers it can't read by name stay, marked unknown. Then one more hop: who uses an export of those importers that depends on the changed one |

## `reins audit`, `reins progress`, `reins review`

Small commands so the agent edits local state **one line at a time** instead of rewriting files (cheaper, and the format can't break).

**`reins audit`**: the audit backlog, so "review the whole project" doesn't start from zero every few weeks.

```mermaid
flowchart LR
    list["audit list"] --> recheck["re-verify open items<br/>against the code"]
    recheck -- "fixed" --> done["audit set A3 done + how"]
    recheck -- "no longer applies" --> wont["audit set A4 wontfix + why<br/>(durable reason: module note)"]
    recheck --> add["audit add path finding<br/>(duplicates refused,<br/>wontfix ones included)"]
```

```markdown
- [open] A1 · 2026-11-04 · `src/lib/format.js` · Cache Intl.NumberFormat per locale.
- [open] [recheck] A2 · 2026-11-04 · `src/features/cart/` · Memoize the totals.
- [wontfix] A3 · 2026-11-04 · `src/api/` · Batch requests. — wontfix 2026-11-06: the API has no batch endpoint
```

| Command | Effect |
| --- | --- |
| `audit list [--status open\|done\|wontfix\|all] [--recheck]` | Show findings (default: open) |
| `audit add <path> <finding>` | New open finding |
| `audit set <id> <status> <reason>` | `done`/`wontfix` need a reason; clears `recheck` |
| `audit recheck <id…> \| open` | Flag findings to verify again |

**`reins progress`**: edits the branch notebook (`.reins/progress/<branch>.md`) and refuses anything that would break its format.

| Command | Effect |
| --- | --- |
| `progress new [--hot]` | Notebook from `.reins/templates/` (mini; `--hot` adds the cold folder). Adapt those templates to your team; a missing one falls back to the packaged default. Also writes the task's start in triage.log with its name (the session's last measurement on the branch), so `resume` can close it once merged |
| `progress show` | Numbered items |
| `progress add <text> [--criteria]` | `- [ ]` in Subtasks (or Done criteria) |
| `progress start <n>` | `[~]`; any other `[~]` goes back to `[ ]` |
| `progress done <n>` | `[x]` |
| `progress drop <n> <reason>` | `[-] … — reason` (kept, so it isn't proposed again) |
| `progress next <text>` | The "Next step" line |
| `progress close [--notes-ok <why>]` | Closes the task once the person confirms it: refuses while an item is open or the doctor flags a module note. Appends a `status:closed` line to `triage.log`; a task without a notebook (only its triage line) closes the same way |

**`reins review`**: prints a review prompt (instructions, changed files, checklist, notes of the touched paths, diff including uncommitted and untracked files) for any agent. It calls no API.

**`reins review --executor opencode`** (experimental, 2026-12-07): the AI review of a pull request, off until `.reins/review/config.yml` exists. `reins install --review [--provider anthropic|openrouter|openai|google|groq | --model <provider>/<model>]` writes it and adds the workflow step to an existing `reins.yml` (only that step, as text; when the step is already there with the template's Anthropic key line, only that line is switched to the provider's key; steps that an older reins wrote and nobody edited are replaced with the current ones, and edited ones are kept, with a note that says so; it names the actions that still run on Node 20; it says what the workflow lacks: permissions, `fetch-depth: 0`) and names the repo secret to add. How a team turns it on: [team guide](team-guide.md#ai-review-of-each-pr-optional). reins builds the instructions and runs [opencode](https://opencode.ai) headless, so any provider opencode supports works; reins never calls a provider itself. Another provider (DeepSeek, Qwen…): `--model <provider>/<model>` looks the model up in models.dev's catalog (`https://models.dev/api.json`, the one opencode reads), names the closest ones when it is not there, and maps the key variable the catalog lists for the provider (its first `*_API_KEY`; a provider reins knows keeps its usual one; other variables it lists, like a resource name, are named, not mapped). In a repo that already has the review it switches the config's two model lines and the key line reins wrote, and keeps the rest. A provider without an `*_API_KEY` (cloud credentials, a token) is refused: the step's skip check needs one, so it is not supported yet; the step runs when any `*_API_KEY` variable is set ([getting started, part 3](getting-started.md#part-3--another-ai-provider-deepseek-qwen-kimi)).

| Flag | What it does |
| --- | --- |
| `--base <ref>` | Branch to compare with (the PR's base in CI) |
| `--previous <file>` | Body of the last summary comment: only files whose PR diff changed since then are reviewed, and the findings still open are re-checked. A base-branch merge or a rebase reviews nothing and calls no model |
| `--full` | Review the whole PR again |
| `--json` | Findings, usage, marker, the summary and the inline comments (plus the ids of threads to resolve) as JSON instead of Markdown |
| `--dismissed <file>` | JSON list of `{"id", "reason", "by"}`: findings a person closed (their thread resolved), with who closed it. It is the whole current list: they leave the open list while they are in it, shown collapsed with who and the reason, and one missing from it (its thread reopened) goes back to the open findings. The verify or single pass sees them (never the reason) and gives a reworded one its id; reins keeps that id only with the same file and kind, never for a security finding. A closed finding found again is listed under "after checking" as the same problem a person closed, never dropped in silence. The workflow builds it from the threads a person resolved, the reason being the resolver's latest reply (threads it resolved itself after a fix do not count, so a regression shows again). Without `--dismissed` the previous summary's list is kept |
| `--findings <file>` | Lists the open findings of a saved summary comment for the coding agent (`--json` too); needs no config |

- **Two passes:** `models.find` lists every candidate (no certainty filter), `models.verify` checks each one in the code and marks it confirmed, plausible or rejected. A plausible one depends on something the review could not see: it is at most minor, and the comment says what to check. Without `models.verify`, one pass. `models.fallback` re-runs a pass when the provider fails.
- **What it looks for:** the pass that finds goes through nine general questions one at a time (logic, contracts, security, unusual values, failure halfway, concurrency and order, cost as data grows, state kept between runs, and instructions for people or agents that only work in the usual setup), then the checklist and the notes of the changed paths. The notes count as the setups a module supports: a doc or skill step that fails in one of them (a feature turned off, a folder git ignores) is a finding. Anything specific to a repo goes in its own `.reins/review/checklist.md` (only its own items, added after the base checklist; lines copied from the base are not listed twice) or in its notes, never in reins.
- **Read-only:** opencode gets an isolated config (no global config, no MCP servers, the repo's own `opencode.json` ignored); it can read, search and list files and run only `npx @agentreins/cli impact` (the notes of the changed paths are already in its instructions; `reins notes` is not allowed because `notes new --force` writes). A PR that only deletes files is reviewed too: the model searches for what still uses them. Only the summary comment `github-actions[bot]` wrote counts as the previous review: anyone who can comment could post a marker. File names with non-ASCII characters are read as they are (`core.quotepath=off`).
- **Output:** the summary comment (the reins rider next to the title, which carries the state: `N to fix` for bugs, security and performance findings shown, `nothing blocking · N to consider`, `all clear` or `not completed`, plus `· N already there` when problems that predate the PR were found; one GitHub alert per finding: red critical, orange major, blue minor, purple maintainability, with its severity, and `security` or `performance` when it is one, as colored pills (light and dark versions, from `docs/assets/review/`, generated by `docs/assets/review-badges.mjs` and served from the main branch like the rider; their alt text is the word); under the status line, one pill per severity with its count; the file linked to its line in CI), starting with the marker `<!-- reins:review {…} -->` (reviewed SHA, a hash per file of its PR diff, open findings). Under the status line, **What this pull request changes** (or **this push**, on an incremental review): two to four sentences on what the change does by behavior, written by the model (`overview` in `--json`). `@` mentions are neutralized. Severities not in `severities` (minor by default) are listed collapsed; above `max-findings` the rest are listed collapsed too. A severity is judged by its effect (a bug a user can see is at least major; a security hole someone can use is critical; something that gets slow as data grows is major). Normal use includes a request that fails or times out; a problem that only happens when an API answers in another shape than it does today is minor, unless the code or a note shows the value can be missing. A performance finding stands only when it says where the data comes from and why it can be large or frequent. A problem that was already there before the PR, in lines the PR moves or rewrites, is shown in its own section, **Already there, in code this change touched**, right after the PR's own problems: the title names it (`· N already there`) but does not count it as a bug to fix; it gets no inline comment and does not block, and `max-findings` covers it after the PR's own findings (the rest listed collapsed). A finding first seen as the PR's own stays so on later pushes. Candidates the verify pass never checked (the cost cap, a failed pass) are listed as plausible, never block and get no inline comment; an open finding the find pass names again is listed once, and one a person closed stays closed. **Edge pass:** when the find pass says the change parses text by hand or keeps state for a later run (a cache, storage, a stored marker, a retry, a poll, a timer), a third pass on those files only asks about rare cases (input cut, nested, empty or saved by an older version; the same input written another valid way, or a pattern that also matches elsewhere; a dependency that throws; the next run or a retry; things that keep running); its candidates go through the verify pass with the rest, and when it fails the review goes on without it. Fetching and showing API data does not start it; it costs about $0.015 and a minute more where it runs; code the PR did not touch is never reviewed. **Likelihood:** the verify pass (or the single pass) also rates how often each finding happens, judged from what must be true for it: `likely` (normal use), `uncommon` (a valid but less usual setup), `rare` (only after a hand edit or in a state the tools never write) or `very rare` (two separate failures at once), and what it `needs`, in a few words. It is shown under the finding's title, small, with a signal meter (`docs/assets/review/likelihood-*.svg`): `Rare · needs a key mapped by hand and the config deleted`. It is the model's estimate, not a measurement. Inside each severity the most likely come first; when nothing blocks and every open finding is rare or very rare, the title reads `N to consider, all rare`. A collapsed list of one severity shows its pill once, in its title. Each finding shown in full, and each inline comment, ends with a collapsed **Prompt for your coding agent**: where, why, the fix, and to check it against the current code before changing anything.
- **Exit code:** 0 when the review ran (with or without findings), 2 when it is not configured, opencode is missing, or the review did not complete (the comment says why; never "no findings").
- **A failed pass says why:** the comment and the job log (stderr) carry the HTTP status, the provider's message and, behind a router like OpenRouter, the upstream provider's own message (`error.metadata.raw` of the response body, whose top-level message is only "Provider returned error"), cut to 400 characters. When the fallback model takes over, the job log keeps the first model's error.
- **Inline comments:** findings whose severity is in `inline` (default critical and major) and whose `anchor` falls on a line of the PR diff get a comment on that line, once, with a one-click `suggestion` block when the fix is local and at most 10 lines. Each carries `<!-- reins:finding <id> -->`. When a later push fixes a finding, the verify pass rejects it, or it drops to a severity not in `inline`, its id is listed to resolve (the finding stays in the summary). Without an anchor (small models often leave it out) its `line` is used when it falls in the diff, without a suggestion. A finding with neither in the diff stays in the summary only.
- **CI:** the workflow template's "AI review" step runs it on non-draft PRs (also when a draft is marked ready for review) when the config exists and a provider key is set. It checks out the PR head (inline lines are the head's), installs the pinned opencode version, passes the previous comment and the review threads (every page; per thread its opening comment and its latest reply, the reason of a dismissal; only threads the workflow opened count), posts the inline comments of findings that have no thread yet as one review (`COMMENT`, never approve), then edits the summary in place (after the inline post, since its marker records them as posted; when the step fails or runs out of time before the new summary is saved, the next step, "AI review failure note", puts a "review failed" note on top of the previous one, which keeps its marker (not when it failed before finding that comment, or when it can't be read); it reads the comment first, and leaves it alone when it already holds the new summary; a second summary comment is removed; when the PR's comments cannot be listed the step stops, instead of posting a second summary; when the one-review post fails, the inline comments go one by one, skipping findings the workflow already commented on that commit) and hands the threads of fixed findings to the `reins-resolve` job, which resolves them. Resolving a conversation needs `contents: write`; that job gets it and runs no PR code (no checkout, only API calls), while the job that runs the PR's code keeps read-only contents. `install --review` adds the step, the job's `outputs` and that job, and `ready_for_review` to the `pull_request` trigger when it is missing (a `pull_request:` map; a trigger written as `on: pull_request`, a list or a flow map gets a note to add it by hand). Labels: `reins:skip-review`, `reins:full-review`.
- **Back to the coding agent:** the `pr-feedback` skill lists the PR's unresolved threads (reins and teammates) with `gh`, fixes them, or replies with the person's reason and resolves the thread. People say it in plain words; they learn no command.

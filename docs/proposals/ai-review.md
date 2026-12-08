# Proposal: AI review executor for `reins review`

- **Date:** 2026-12-06 (rewritten the same day after review: read-only tools, a phase 0 experiment, fixes)
- **Status:** Phase 0 done (2026-12-07, results in 3.5): it passed, and it changed the design to two passes (find, then verify). Phases 1a and 1b implemented 2026-12-07 (not yet run with a real provider through the CLI, nor in CI).
- **Scope:** `@agentreins/cli` (`reins review --executor opencode`, review config, the opencode runner, the comment marker, comment rendering), the CI workflow template, docs. `@agentreins/core` and the adapters do not change.
- **Origin:** the team proposal "reins review" (an AI reviewer that knows our architecture). This plan keeps its idea and drops what real use has not asked for yet.

## 1. Problem

PRs are merged without review: two people per repo, one big feature a week, frontend PRs of ~100 files. Agents write code that works but ignores a module's decisions. Reins already fights that on the writing side (notes, triage, check); nothing checks it on the review side.

Commercial reviewers read the diff, explore the repo and, at most, `CLAUDE.md` / `AGENTS.md`. None of them knows the module notes or the architecture graph as data. `reins review` already builds a prompt with the diff, the checklist and the notes of the touched paths, and prints it. It never calls a model.

Goal: a reviewer that is as good as a commercial one on ordinary bugs and better on the things only reins knows (module decisions, traps, allowed dependencies), locally or as a PR comment in CI.

Non-goals (phase 1): approving, blocking or merging PRs; inline comments; editing code; running code or tests; a model-based triage stage; parallel "lenses"; presets; chat on the PR.

## 2. Principles

1. **Measure before building.** Phase 0 tests the idea with existing tools on real PRs. Phase 1 is built only if phase 0 says it is worth it.
2. **Optional.** Nothing changes for a repo that does not configure it: `print` stays the default executor, no dependency is installed, the CI step does nothing without a config file and a credential.
3. **Models are configuration, and any provider works.** Provider and model live in `.reins/review/config.yml`, in opencode's `<provider>/<model>` form. No model id is hard-coded except as an example in the template.
4. **No new dependency of reins.** The model loop is opencode, an external tool the CI step installs at a pinned version only when the review is configured. reins launches it; it is not in reins' `package.json`.
5. **Same data.** `print` and `opencode` start from the same collected data (files, diffs, checklist, notes). The `opencode` executor has its own instructions (two passes, JSON findings).
6. **Read-only, never writes.** Through opencode's permissions the model can read and search the repo and ask reins about the architecture (`reins impact`; the notes come in the instructions). It cannot write, run other commands or reach the network. Our code writes the comments.
7. **Costs are visible and capped.** Every review prints its token usage and cost; hard limits on turns, tool calls and money stop it before overspending.
8. **Never fail the job because of the review.** `reins check` stays the gate; the review step is `continue-on-error`.
9. **Few findings, good ones.** Critical and major are the product. Minor findings are off by default: one noisy comment and the team stops reading. The filter is a second pass that checks each finding against the code, not rules that tell the first pass what not to report (3.5: rules tuned to cut noise also cut what the model finds).
10. **Core stays clean.** Everything lives in `packages/cli`. The core knows no model, provider or HTTP.

## 3. Phase 0: the experiment (no product code)

Question: does a model with the module notes and read-only tools find real problems, with low enough noise, and do the notes make a difference?

### 3.1 The PRs

- 10–15 merged PRs of the pilot repo where a later fix (hotfix, follow-up PR) repaired a bug the PR introduced. The fix is the ground truth.
- 3–5 PRs with no known bug, to measure noise.
- Mix sizes: a few small, a few of the ~100-file frontend kind.

### 3.2 The arms

Each PR is reviewed in a git worktree at its head commit, compared with its base commit:

| Arm | Context | Tools | What it tells |
| --- | --- | --- | --- |
| A | diff + checklist | read-only (read, search) | the baseline: a generic reviewer |
| B | diff + checklist + notes | read-only + `npx reins impact` / `notes` | the product idea |
| C | diff + checklist + notes | none | the original plan (one call); optional, cheap |
| D | an existing reviewer (Claude Code review, CodeRabbit…) with the notes pointed to | its own | whether building is needed at all; only if the team has access |

How to run A–C without writing the executor: `npx reins review --base <base sha>` prints the prompt (arm A removes the notes section), and Claude Code runs it headless in the worktree with only read tools allowed (`claude -p --allowedTools "Read,Grep,Glob" --model <model> --output-format json`, plus `Bash(npx reins impact:*)` and `Bash(npx reins notes:*)` for arm B). A small local script, kept outside every repo (never committed), loops over the PRs and saves each review and its token usage. The flags and the usage fields are unverified (see `docs/VERIFIED.md`).

Cost: the runs use the person's Claude subscription (no `ANTHROPIC_API_KEY` set, so `claude -p` bills the plan, not the API): no extra spend, only plan usage. The token counts are still recorded, to price each review as the product would pay it. Arm B also runs on Haiku 5.5 (about 20x cheaper than Sonnet 5.5): if it finds the same, the product costs about a cent per review. Start with one PR to check the setup before the rest.

### 3.3 Traps

- **Old PRs predate the notes.** Copy today's `.reins/` into each worktree. Before running, search the notes for the known bug: a note written after the hotfix may describe it ("trap: invoices ignore credit notes"); that PR is then excluded or the line removed for the run, or the result is meaningless.
- **Same model in every arm**, so the arms differ only in context and tools.
- **Everything stays local.** The script, the reviews and the grades live in a local folder outside every repo and are never committed.

### 3.4 What is measured

Per PR and arm: known bug found (yes / partial / no), other true findings, false positives, findings that only an architecture note could explain, cost, time. Graded by the person (the model does not grade itself).

**Gate:** arm B finds a meaningful share of the known bugs, its noise is low enough that the team would read it, and it beats arm A on architecture findings. If arm D with notes is as good, reins does not build an executor: it makes the notes easy for existing reviewers to read instead. If B is not better than A, stop.

### 3.5 Results (2026-12-06 and 2026-12-07)

Run as planned, locally, on the subscription; the eval script, reviews and grades are outside every repo. Pilot: repvue-employer.

**Seeded bugs** (6 bugs planted in real PRs, 2 clean PRs): arm B (Sonnet 5.5) caught 6/6 with no noise on the clean PRs, $0.55 for the 8 reviews. On the same 8 cases, CodeRabbit CLI caught 2 (3 with the notes as instructions) and GGA flagged 1 (3 with the notes). Haiku 5.5 and Opus 5.5 also caught 6/6. Each change of the instructions (v1 to v5) was tuned on these same 8 cases, so they only show that the setup works; they do not separate the designs.

**Real bugs, graded blind.** 12 merged PRs whose bug a later PR fixed (found by blaming the lines each fix changed; answer key written before the runs). Three designs, 3 runs each, 108 reviews graded by agents that did not know which design wrote each review. No module notes existed at these heads, so this measures the instructions and the tools, not the notes.

| Design | Known bug caught (of 36) | PRs caught at least once (of 12) | Findings judged real or plausible | List price per PR | Time per PR |
| --- | --- | --- | --- | --- | --- |
| Sonnet 5.5, one pass (strict rules) | 10 | 4 | 46 of 47 | $0.065 | 16 s |
| Haiku 5.5, one pass (strict rules + maintainability) | 10 | 4 | 78 of 81 | $0.026 | 60 s |
| Haiku 5.5 finds, Haiku 5.5 verifies | 18 | 8 | 184 of 192 | $0.056 | 150 s |

- Two passes caught four bugs no one-pass review caught, among them the error-as-data `catch` that a hotfix later traced to ~100 Bugsnag errors an hour.
- Four bugs were caught by no design: an old library API (visible only by comparing with the repo's other tables), a data-shape mismatch with a table library, and two that depend on product rules.
- Some catches are luck: two of the four bugs only two passes found were caught in 1 of 3 runs.
- The find pass is about 60% of the two-pass cost and the verify pass about 40%. The most expensive review (a 99-file PR) cost $0.41.

Prior art checked (docs only, 2026-12-07): PR-Agent (open source, many providers) sends the packed diff with its enclosing functions and `AGENTS.md`, without exploring the repo, and removed its self-scoring second call in 0.51. Phase 1 takes from it the one-click suggestions, skipping what did not change (merges of the base included), the fallback model and the cap on findings; phase 2 takes the idea of answering in the thread, without its slash commands.

Not yet measured: a provider other than Anthropic (the Gemini and Groq credentials at hand had no credit or too low a rate limit), and the notes on real bugs (needs PRs newer than the notes).

### 3.6 Bench of the product (2026-12-08)

The product itself (`reins review --executor opencode`, Haiku 5.5 in both passes, no module notes), not the phase 0 script: the same real-bug PRs (11; R44 dropped, its bug came from a later PR, #43), 3 runs each, graded blind by agents that saw the reviews of the three versions mixed. Local runs went through a stand-in for `opencode` that answers with `claude -p` on the subscription, so this measures the instructions, the two passes and the summary, not opencode's loop. Plus seeded cases: phase 0's six bugs and two clean PRs, and five new ones (three security, two performance), 3 runs each.

| Version | Known bug where a person sees it (of 33) | Only as a collapsed minor | PRs caught at least once (of 11) | Findings judged false | Price per PR | Time per PR |
| --- | --- | --- | --- | --- | --- | --- |
| 1: as merged on 2026-12-07 | 11 | 7 | 6 | 3 of 256 | $0.021 | 99 s |
| 2: severity defined by effect, "already there" findings | 20 (5 already there) | 2 | 8 | 2 of 309 | $0.025 | 118 s |
| 3: + security and performance kinds and questions | **23** (6 already there) | 1 | 8 | **1 of 298** | $0.028 | 120 s |

- Severity was the main leak: version 1 found 18 known bugs but rated 7 minor, collapsed where nobody reads. Without a definition the model rated a hidden banner or a menu item never active as minor.
- The `catch` that returned the error as data (#747, #714, ~100 Bugsnag errors an hour) predated both PRs, which only moved it; the verify pass rejected it as out of scope. Version 2 lists it apart as "already there" (all 6 reviews of those two PRs in version 3), never blocking.
- Seeded, version 3: security 9 of 9 (critical · security), performance 6 of 6 (major · performance, none speculative), phase 0's bugs 14 of 15; no false finding on the clean PRs. Phase 0's note trap (S6) 0 of 3: these runs had no notes.
- Still missed by every version: an old library API (needs comparing with the rest of the repo), an error state not reset on close, and a product rule (a fixed 1–5 axis).

### 3.7 Recent PRs, a feature PR and another reviewer (2026-12-08)

Version 3, Haiku 5.5 in both passes, same stand-in for `opencode`, graded blind.

- **Recent PRs with current notes.** Five bugs seeded in four PRs merged between 2026-11-30 and 2026-12-03, when the module notes already described the code; 2 runs each. Without notes 8 of 10, with notes 10 of 10: the one that only a note explains (a URL missing from the plan gate's allow list) was caught only with notes. False findings: 1 of 73 without notes, 0 of 70 with them. The earlier mixed result with notes (3.6) came from notes newer than the old PRs.
- **Noise.** Two of every three visible findings were true but of little value, most of them crashes that need an API to answer in another shape than it does today. The instructions now call that minor and say that a failed request is normal use: on the same PRs the visible major findings dropped from 4–5 to 1–2 per review, with the seeded bug still caught.
- **A feature PR** (+630 lines, 18 files, no seeded bug), judged by a reviewer who wrote their own list first: no false findings; one run found the most visible failure (a failed request shown as an empty catalogue), the other did not. Both missed silent download errors, the missing loading state and the missing tests. The summary listed defects but did not say what the PR does: every pass now returns an `overview`, shown under the status line.
- **Another reviewer on reins' own PR #3.** CodeRabbit found five real bugs where reins said all clear: a cut answer with a nested `findings` key read as a clean review, an origin that a later push could turn into "already there", unverified candidates blocking, "already there" outside `max-findings`, and a collapsed minor one without its label. All five fixed. On the same range, with a question on state kept between runs added, reins found 0–1 of the five with Haiku and 0–2 with Sonnet 5.5 in both passes (2 runs each), all rated minor; neither found the parser case. The gap is not only the model: bugs in state kept across runs and in parser edge cases are a weak spot of these instructions.
- **Edge pass.** Seeded rare cases in product code (a reload loop when storage throws, searches saved by an older version read wrong, a poll never stopped) were already caught by the two passes, 6 of 6. The gap is in subtler code like PR #3's, so a third pass asks four questions on rare cases, only on the files the find pass names as parsing text or keeping state for a later run. On PR #3 (Haiku, 5 runs): 2.2 of CodeRabbit's 5 bugs per review on average, against 0.5 without it (Haiku) and 1 (Sonnet); the parser case in 5 of 5 runs, against 0 of 4. It also found two more real bugs (a finding listed twice on the unverified paths, a closed one back after a failed verify), fixed. On product PRs it still starts in 3 of 4 runs: about $0.015 and a minute more, the same major findings, a few more minor ones (collapsed).
- **Against plain Haiku.** The same 11 real-bug PRs, Haiku 5.5 asked only "review this pull request, list the bugs" with the diff pasted and the same read-only access, 3 runs each, graded blind mixed with version 3's reviews (the format gives the source away, so only partly blind). Both caught the known bug in 24 of 33 reviews and missed the same three PRs; version 3 put 7 of its 24 under "Already there". False findings: 18 of 281 for plain Haiku, 5 of 297 for reins. Plain Haiku costs $0.009 and 38 s a review, reins $0.028 and about 2 minutes. So on bugs visible in the code, reins does not find more than the model alone: phase 0's "10 to 18 of 36" compared two passes with a one-pass prompt whose strict rules cut findings, not with a bare model. What reins adds is precision (a third of the false findings), the notes, the edge pass and the workflow (incremental reviews, threads, inline suggestions, severity order). Since then a problem already there is named in the title (`· N already there`) and listed right after the PR's own: plain Haiku reported the `catch` of #747 and #714 as a bug, reins under a lower section. On the five seeded recent PRs (2 runs each) plain Haiku caught 8 of 10, missing both runs of the bug only a note explains, with 2 false findings of 68; reins caught 8 of 10 without notes (1 false of 73) and 10 of 10 with them (0 false of 70). The notes are where reins finds more than the model.

## 4. Phase 1: the product (only if phase 0 passes)

reins does not run its own model loop. It builds the instructions, launches **opencode** headless with read-only permissions, reads what it returns and renders the comment. That is the setup phase 0 measured (an agent run headless, not a custom engine), and opencode talks to most providers (Anthropic, Google, OpenAI, Groq, Bedrock, open models), so the review is not tied to one vendor. Decided 2026-12-07.

### 4.1 Config: `.reins/review/config.yml`

The folder already exists (it holds the optional `checklist.md`). The file is written by hand from a template (`.reins/core/review/config.example.yml`, copied by `sync`).

```yaml
models:                       # opencode model ids: <provider>/<model>
  find: google/gemini-3.8-flash   # required: the first pass, which lists every candidate
  verify: google/gemini-3.8-flash # optional: the second pass, which checks each candidate; without it, one pass
  fallback: groq/openai/gpt-oss-120b # optional: used for a pass when the main model fails (no credit, rate limit, 5xx)
opencode: 1.1.31              # required: the opencode version the CI step installs (pinned)
max-cost-per-run: 1.00        # optional, USD, both passes together
timeout-minutes: 8            # optional, per pass
severities: [critical, major] # optional, default; add minor to see them
inline: [critical, major]     # optional, default: which findings also get a comment on their line
max-findings: 6               # optional, default 6: findings shown in full; the rest are counted and listed collapsed
ignore:                       # optional globs on top of the defaults (lockfiles, *.min.*, dist/, build/, *.snap)
  - "src/generated/**"
language: en                  # optional, language of the review text
```

- Validation collects every problem with its field path, like `architecture.yml`. Unknown keys are errors.
- Credentials never go in the file. opencode reads the provider's usual variable (`ANTHROPIC_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`…); the CI step maps the repo secret to it.
- The template sets both passes, because two passes caught almost twice the known bugs in phase 0 (3.5). One pass is for repos that want the review faster.
- A push after the first review is reviewed incrementally (4.3), so each fix commit costs cents, not the whole PR again.

### 4.2 Command

```
reins review --executor opencode [--base <ref>] [--previous <file>] [--full] [--json]
```

- No config file: exits 2 with "AI review is not configured: copy .reins/core/review/config.example.yml to .reins/review/config.yml" and does nothing else.
- `opencode` not on the PATH: exits 2 with the install line for the pinned version.
- Prints the review as Markdown (the summary comment body, starting with the marker `<!-- reins:review … -->`). `--json` prints the findings (with their inline anchors) and the usage instead; the workflow posts from it.
- `--previous <file>`: the body of the last summary comment. Its marker gives the reviewed head SHA and the open findings, and turns on the incremental review (4.3). The CLI knows nothing of GitHub: the workflow fetches the comment and passes the file. `--full` ignores it.
- Local use: run it in the branch before opening the PR, with your own key. Nothing is posted; posting is the workflow's job.
- `--executor print` (default) is unchanged.

### 4.3 How it works

1. **Collect** (refactor of today's `review`): files, the diff split per file (renames kept), checklist, notes of the touched paths. Shared by `print` and `opencode`.
   **Range.** The marker of the last review stores, per file, a hash of that file's PR diff (`merge-base(base, head)..head`). The next run compares: files whose PR diff did not change are skipped, files that are new or changed are reviewed. This holds through rebases, force-pushes and merges of the base branch: merging `main` into the branch changes no file's PR diff, so it reviews nothing. For a changed file the model gets the change since the last review (`<reviewed>..<head>` for that file, when the reviewed SHA is still an ancestor) and can read the rest; otherwise its whole PR diff. First review, `--full`, or no usable marker: every file. PRs grow by one fix commit per review comment (often 10 or more on a large PR), so re-reviewing the whole diff on every push would pay for the PR again each time and repeat the same findings.
2. **Prefilter:** drop default and configured `ignore` globs and whitespace-only diffs; deleted files become one list (names only); hunks that only delete lines are dropped from the inline diff (the model can still read them). No model.
   **Nothing to review, no model call:** when the prefilter leaves no file (only lockfiles, generated files, docs under `ignore`) or the range left none (a base merge, an empty push), the run ends with one line in the summary ("nothing new to review since <sha>") and costs nothing.
3. **opencode setup:** a config written by reins in a temporary folder and passed through `XDG_CONFIG_HOME`, so the person's global opencode config and its MCP servers are never loaded, and Claude Code files are off (`OPENCODE_DISABLE_CLAUDE_CODE=1`). Tools: read, grep, glob, list. Denied: edit, write, patch, webfetch, task, any directory outside the repo. Bash: deny all except `npx reins impact *` (`npx reins notes *` was dropped on 2026-12-07: `notes new --force` writes, and the notes are already in the instructions).
4. **Find pass:** `opencode run -m <models.find> --format json <instructions>`. The instructions carry the checklist, the rules of `architecture.yml` in short, the notes of the touched paths, the file list with its domains and the diff (up to a budget, default 40 KB: added lines first, files in the repo's main languages first; the rest are listed, to be read from the repo). The stable part (checklist, rules, notes) goes first, so a provider that caches prefixes can reuse it across both passes. They ask for every candidate, bugs and maintainability apart, each with the situation that triggers it and the evidence, and say a second pass will check each one: no certainty filter. The answer ends with a fenced JSON block: `{ findings: [{ file, line, kind, title, trigger, evidence }] }`.
5. **Verify pass (only with `models.verify`):** a second `opencode run` with the same instructions, the candidate list (in an incremental review, also the findings still open from the marker, to be re-checked: fixed, still open, or moved) and the bar for a finding: a situation that can happen with the code as it is, in lines the diff adds, moves or rewrites, or broken by it; what each severity means (by effect: a bug a user can see is at least major); `origin`: `change`, or `touched` when the problem predates the PR in lines it moves or rewrites (listed apart, never blocking, never rejected for predating the PR); for maintainability, the constant, hook or component it points to must exist. It checks each candidate in the code and marks it confirmed, plausible (depends on something it cannot see, such as the API) or rejected, with a one-line reason. It adds nothing of its own unless checking a candidate shows a real bug next to it. JSON: `{ findings: [{ …, status, severity, why, fix, reason, anchor, suggestion? }] }`, where `anchor` is the diff line that triggers the problem (for an omission in a file outside the diff, the new line that needs it) and `suggestion` is the exact replacement for the anchor lines, only when the fix is local and at most 10 lines.
6. **Usage and limits:** opencode's JSON events give tokens and cost per step; reins adds them up. Each pass has a timeout (`timeout-minutes`). The verify pass is skipped, and the comment says so, when the find pass already spent `max-cost-per-run`. A cap inside a pass depends on what opencode offers (unverified); the timeout is the hard stop.
7. **Errors:** a provider failure (an `error` event: out of credit, rate limit, 5xx) re-runs that pass once with `models.fallback` when set, and the cost line names the model used. Any other failure (exit code, request too large, no final JSON): the review is reported as not completed with that message, never as "no findings". A JSON block that does not parse gets one retry of the pass.
8. **Validate:** findings go through a schema (unknown fields dropped, `file` must be a reviewed file, `severity` one of three). An `anchor` outside every hunk falls back to the summary comment only. Duplicates (same file, close lines, same title) are merged. Severities not in `severities` are counted, not shown. Above `max-findings`, the most severe are shown in full and the rest listed collapsed, so a large PR never gets fifteen comments.
9. **Render:** Markdown (4.4) or JSON.

The model sees what opencode shows it: tool results are untrusted text like the diff.

### 4.4 What is posted

**A summary comment**, edited in place on every push:

```
<!-- reins:review {"sha":"…","open":[…]} -->
### reins review · this push: 2 fixed, 1 still open, 1 new

**critical** `src/billing/invoice.ts:42`. Invoice total ignores credit notes.
Why: … Fix: …

**major** `src/checkout/cart.ts:88`. Imports billing internals; the billing note says checkout only uses `billing/api`.
Why: … Fix: …

Maintainability (does not block): …
<details><summary>Fixed by this push (2)</summary> … </details>
<details><summary>Checked and rejected (4)</summary> … </details>

Reviewed 9 of 14 files (5 skipped: lockfile, generated) · notes: billing, checkout · 3 minor not shown
google/gemini-3.8-flash find 14 steps + verify 8 steps · 412k in (351k cached) / 30k out · $0.05
```

- Plausible findings say what to check ("plausible: confirm the API returns ids as numbers").
- Each finding links to the commit it was found in, so a reader can see which push introduced it.
- The marker carries the reviewed head SHA and the open findings as JSON, so the next run knows where to start.
- No findings: one line saying so, with the files and cost line. Not completed or stopped by a limit: what was found so far and why it stopped.
- `@` mentions in model text are neutralized (`@​`) so a review never pings anyone.

**Inline comments** for the findings whose severity is in `inline`, on their `anchor` line, posted as one GitHub review (`event: COMMENT`, never approve or request changes). A finding with a `suggestion` carries it as a GitHub ```` ```suggestion ```` block, so the author applies the fix with one click (and the next push's verify pass sees it fixed). Each carries a hidden id (`<!-- reins:finding <id> -->`). On the next push, a finding the verify pass marks fixed gets its thread resolved (GraphQL `resolveReviewThread`); one still open keeps its thread and is not posted again; a moved one is posted on its new line and the old thread resolved. A finding with no anchor in the diff stays in the summary only.

### 4.5 From the PR back to the coding agent

The person says it in plain words ("let's fix the PR comments", "fix the one in permissions.js", "that one is a false positive", "leave it for DEV-1234"); the agent does the rest. People never learn a command for this.

- **One list of what is pending in the PR:** every unresolved review thread, from reins and from teammates alike. reins findings come structured (file, line, why, fix, suggestion, status, from the marker); teammates' threads come as their text with file and line.
- **How the agent gets it:** a reins skill (`.reins/core/skills/pr-feedback/SKILL.md`) tells it to find the PR of the current branch and read its unresolved threads with `gh` (GraphQL `reviewThreads`), and to turn the reins summary comment into the list with `reins review --findings <file>`. The CLI still knows nothing of GitHub: `gh` is the agent's tool, and the person's own login.
- **"This comment" when there are several:** the agent shows the short list and asks which one; the person can also name the file, the severity or paste the link.
- **Closing a thread without fixing it:** the agent replies in the thread with the person's reason, in plain words, and resolves it. That is the same path a person takes on GitHub (phase 2 reads the reason: intended goes to the note, later goes to the backlog with the ticket, false positive is counted as noise), so there is one mechanism, not two.
- **Fixed threads close themselves:** the agent fixes and pushes; the next review's verify pass marks reins findings fixed and resolves their threads. Teammates' threads stay for their author to resolve, with the agent's reply saying what changed.
- **Optional, at session start:** when `gh` is logged in, `reins resume` adds one line ("the PR of this branch has 3 unresolved threads: 1 critical from reins, 2 from teammates"). Unverified: how long the `gh` call takes at session start.
- **Before the PR:** the agent can run the review locally before pushing and fix there, so what CI finds later is little.

### 4.6 CI

A new step in the workflow template, after the map step, with the same pattern:

- Runs only on `pull_request` (`opened`, `synchronize`, `reopened`, `ready_for_review`), when `.reins/review/config.yml` exists (`hashFiles`), the PR is not a draft and has no `reins:skip-review` label (created by the step like `reins:no-map`).
- `concurrency: reins-review-<PR number>` with `cancel-in-progress: true`: three pushes in a row pay for one review, of the last one, and the per-file hashes make it cover all three.
- reins is already installed by the workflow (the repo's dependencies, used by `reins check` and the map step). The step installs only opencode, at the version pinned in the config (`npm i -g opencode-ai@<version>`): repos without the config install nothing new, and reins does not depend on opencode.
- The credential check goes through `env`: the secret is mapped to the provider's variable and the step's `if:` tests it (`secrets` cannot be read in a step's `if:`).
- Before running, the step reads the existing summary comment (`gh api`) into a file and passes it with `--previous`. A `reins:full-review` label forces the whole diff. After running, it edits the summary comment and posts the inline review from `--json`.
- `continue-on-error: true` and `timeout-minutes: 20`. Forks get no secrets, so the step skips.
- Repos with an existing workflow keep theirs (`install` never overwrites it): the docs show the step to paste.
- Cost of the runner itself: about 2–3 minutes of Actions time per review; a push with nothing new to review ends in seconds.

## 5. Security

- Job permissions stay `contents: read`, `pull-requests: write` (enough for the summary comment, the inline review and resolving its threads; `id-token: write` only for Bedrock through OIDC).
- No `pull_request_target`. No credential in the config file.
- Prompt injection: the diff and every tool result are untrusted. The worst a malicious diff can do is make the model read other tracked files of the same repo and quote them in a comment that only people with access to the repo see. opencode's permissions deny writes, other commands, web access and directories outside the repo. Unlike a git-only tool, its read and grep tools can open untracked files in the checkout; in CI the checkout has no `.env` or other secrets, and locally the person runs it on their own machine. Whether opencode's read tool honors `.gitignore` is unverified. Findings are schema-checked and the comment is built by our code with mentions neutralized.
- A PR from the same repo can change the reins version or the review config that runs with the secret. Its author already has write access, so this is accepted; forks get no secrets.
- opencode is pinned; a new version is tested on phase 0's PRs before the template moves to it.
- The review sends the diff, notes and files the model reads to the provider. The docs say so; repos that cannot send code out do not configure it.

## 6. Phases

### Phase 0: the experiment (section 3)

- A local eval script, outside every repo and never committed: worktree per PR, prompt per arm, headless run, saved review and cost.
- The person picks the PRs and grades the results. The script, the reviews and the grades stay local; nothing of the experiment is committed.

**Gate:** section 3.4.

### Phase 1: the executor (section 4)

Split 2026-12-07, when the person chose to build before the validations below (they run in parallel when there is credit):

- **1a (implemented 2026-12-07):** config, the opencode runner, two passes, the incremental range, `models.fallback`, `max-findings`, one summary comment, the workflow step (concurrency is the workflow's per-PR group). Files: `packages/cli/src/review/{config,opencode,marker,passes,render,run}.js`; tests in `packages/cli/test/review-ai.test.js`.
- **1b (implemented 2026-12-07):** inline comments on the anchor line with `suggestion` blocks (`packages/cli/src/review/inline.js`), thread resolution in the workflow, `--findings` and the `pr-feedback` skill. Changed from 4.4: a finding still open keeps its first thread even when its line moves (GitHub moves it or marks it outdated); reposting on every line shift would be noise. The CI step checks out the PR head, because checkout makes a merge commit whose line numbers are not the PR's. Not built: the `resume` line (a `gh` call at every session start, its time unmeasured).

- Refactor `review.js`: `collectReview(ctx)` shared by both executors; executors receive the collected data, not the prompt string (`print` keeps its exact output; snapshot test).
- `packages/cli/src/review/config.js`: parse and validate `config.yml`.
- `packages/cli/src/review/opencode.js`: write opencode's config, run the passes, parse the JSON events (final text, tokens, cost, errors). Tests replay recorded event streams; no test runs opencode or calls a model.
- `packages/cli/src/review/passes.js`: the instructions of both passes, the finding schema, validation.
- `packages/cli/src/review/marker.js`: read and write the comment marker (reviewed SHA, open findings); the range choice of 4.3, step 1.
- `packages/cli/src/review/render.js`: summary Markdown and JSON (with inline anchors and finding ids).
- `reins review --findings <file>`: the marker of a summary comment as a list for the agent; skill `templates/.reins/core/skills/pr-feedback/SKILL.md` (unresolved threads of reins and teammates through `gh`, reply and resolve with the person's reason); the optional `resume` line.
- `templates/.reins/core/review/config.example.yml`; workflow template step (opencode install, previous comment, summary, inline review, resolved threads).
- Docs: `docs/commands.md`, README (short section), `docs/STATUS.md` (experimental), decision file + row in `docs/DECISIONS.md` (opencode as the runner), `docs/VERIFIED.md` (opencode flags and events, its read tool and `.gitignore`, a cost cap inside a pass, the CI step, thread resolution: unverified until run), the cli module note.
- Re-run phase 0's real-bug PRs with the executor: it must do at least as well as the two-pass run in 3.5, on Claude and on one other provider.

**Gate:** the team reads the comments and acts on some of them during two weeks of real PRs.

### Phase 2: only if phase 1 is used and asks for it

- **Replies in plain words, no commands:** people never learn reins commands. A person answers an inline comment as they would answer a colleague ("why?", "this is intended: the API always sends numbers", "false positive", "leaving this for DEV-1234"); a short run answers questions in the thread and reads the intent of the rest: intended (proposes the note decision), later (moves it to `.reins/backlog/` with the ticket), false positive (counted as noise). Resolving a thread without fixing the code means "not in this PR" and the finding is not reported again. Triggered by comment events, only for repo members, with its own cost cap.
- **Learn from what the team rejects, through the notes:** when a finding is rejected as intended, the bot proposes the decision or trap for the module note (a suggestion in the thread, never a commit). The note then teaches the reviewer, the coding agent and the next person alike; this is where reins differs from reviewers that keep their learnings to themselves.
- A cheap triage stage. (`reins install --review`, planned here, was built 2026-12-07 with phase 1b: setup without it meant pasting the step by hand.)

### Not planned

Approving, blocking or merging PRs, presets, parallel lenses, custom lenses in Markdown, running tests or code, `/reins deep`, our own model loop and providers (opencode covers them). They come back only with a concrete need from real use.

## 7. Open questions for the person

1. Provider and model for the pilot (any opencode supports). Before phase 1, repeat phase 0's real-bug PRs with a non-Anthropic model (Gemini, or an open model on Groq) to check that the two-pass design does not depend on Claude; the credentials at hand had no credit (Gemini) or too low a rate limit (Groq free tier).
2. The PRs with known bugs and a budget for phase 0. Pilot repo: repvue-employer (decided 2026-12-06: it already has reins and module notes; repvue-next has no reins, so arms B and C would have nothing to add).
3. Does the team have access to an existing reviewer for arm D?
4. Should the CI step go into the template for every new install (guarded, does nothing without config), or only be documented? This plan puts it in the template.

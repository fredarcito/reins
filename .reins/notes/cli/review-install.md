---
paths: ["packages/cli/src/install-review.js", "packages/cli/test/review-workflow.test.js"]
---
# cli: `install --review` and the review's workflow

## Purpose
Turns the AI review on in a repo: writes the config for a provider and adds the template's step to the person's workflow, as text after the last step of the job that runs `reins check`, so the workflow keeps its formatting.

## Map
- `PROVIDERS` holds the shortcuts (anthropic, openai, google, groq). Functions take a setup (`setupOf`: name, find, verify, key, also) instead of a provider name.
- Any other model: `--model <provider>/<model>` (2026-12-09, because finding a key's name meant reading models.dev's api.json by hand): `fetchModelsCatalog` reads https://models.dev/api.json through `ctx.fetch` (tests pass a stub through `io.fetch`, never the network), `setupFromCatalog` checks the model, suggests `closestNames` on a typo, and takes the provider's first `*_API_KEY` from `env` (a known provider keeps its `PROVIDERS` key; Google lists three alternatives); other listed variables (Azure's resource name) are named in a note, never mapped; a provider with no `*_API_KEY` (Bedrock, Vertex, a token) is refused, because the workflow's skip check needs one.
- The workflow's skip check takes any `*_API_KEY` variable, so a provider without a shortcut runs without editing that line.

## Decisions
### Which key is written
Rule: reins never writes a key the config does not use.
- An explicit `--model` switches an existing config's `find`/`verify` lines and the step's single `<KEY>: ${{ secrets.<KEY> }}` line, whatever provider wrote it; everything else is kept.
- 2026-12-08: `reins install` already writes the step with the template's `ANTHROPIC_API_KEY` line, so `--review --provider X` switches that one line when it is untouched (the only `*_API_KEY` in the step's env); a step a person changed is only reported, never rewritten.
- A key line other than the template's Anthropic one is switched only with an explicit `--provider`/`--model` (`addReviewStep(..., { explicit })`): plain `install --review` once replaced a key mapped by hand (found by reins on PR #4). With no config and no provider named, a hand-mapped key of another provider stops the command (CliError naming `--model`): the default Anthropic config would never work with it.
- A kept config whose model has no shortcut plus `--provider` stops, and so does one with no review step (a new step would map the default key; `stepAdded`) (CliError: `--model <its model>` or set the models): three partial answers in a row (switch the hand key, the template line, a new step) each left config and key apart.
- The first tools step gets `REINS_HAS_KEY: ${{ secrets.<KEY> != '' }}` (a boolean, never the secret) and exits without a version when it is not true; `withKeyCheck` keeps that `<KEY>` equal to the review step's whenever reins writes or switches the key: it matches that exact line and is re-pointed at the key the review step maps on every run (`checkSynced`).

### How the workflow is edited and runs
- Writes are queued and flushed at the end, so a workflow error never leaves the config changed alone; 2026-12-14 (A16): the added step is re-parsed before writing (CliError when it is not valid YAML or lacks `outputs.resolve`), an empty one-line `outputs` (`{}`, `~`) loses its value to become the block, one with keys stops with a CliError; a CRLF workflow is edited as LF and written back as CRLF (the line regexes need LF).
- 2026-12-09: opencode comes from the Actions cache (`~/.cache/reins-opencode/<version>`, keyed by the pinned version; npm installs into a temporary folder renamed into place only when it finished, so a failed install is never cached); three "AI review tools" steps before the review step, all `continue-on-error`, run on pushes to the main branch too so a new PR finds the cache, since a PR can only read its base branch's caches.
- The review step installs the PR head's version when it is not there; a version other than the cached one (`REINS_OPENCODE_CACHED`, set by the first tools step through `GITHUB_ENV`) goes to `$RUNNER_TEMP`, so the cache saved after the job holds only its key's version. Both installs `rm -rf` the version folder before the `mv`: a folder left without opencode would otherwise get the new install nested inside it.
- `upgradeToolsSteps` upgrades a step written before that: it needs the exact old line `npm i -g "opencode-ai@$version"` inside the review step itself (the step ends at the next line indented no deeper than its `-`; a later step with the same line is never touched), otherwise it only notes what to copy; it also swaps the old version line (`LEGACY_VERSION_LINE`, which read single-quoted versions as none) for the template's.
- 2026-12-29: `refreshReviewSteps` replaces the steps a release wrote (`FORMER_STEPS`, sha256 with the template's key) and keeps edited ones. The failure note is a step of its own: a `trap` does not run when the time limit kills the step.
- Step id `reins-opencode` (not `opencode`, which a person's job may already use).
- Most of the details above (the version folder, the cached install, the old lines, the key check) were found by reins' own review and by CodeRabbit on PR #4.

## Traps
- Changing the template's AI review steps after a release: put the old hash in `FORMER_STEPS` (a test asks for it).
- The PR head writes the config, and its version reaches `rm -rf` and npm: in the workflow, a `case` line empties any version with characters other than `0-9A-Za-z.+-`.
- Provider and model names are checked with `Object.hasOwn` (`constructor` passed `PROVIDERS[...]`).
- Open in the backlog: checking the restored opencode before running it (CodeRabbit).

---
paths: ["packages/cli/src/review/{run,passes,marker}.js", "packages/cli/src/commands/review.js", "packages/cli/test/review-ai.test.js"]
---
# cli: the AI review, its passes

## Purpose
The AI review behind `review --executor opencode` (2026-12-07): what is reviewed, the passes, and what is remembered between pushes. Spec: `docs/proposals/ai-review.md`; decision: `docs/decisions/2026-12-07-ai-review-through-opencode.md`. Its comment is in `review-comment.md`, opencode in `review-opencode.md`, the install and the workflow in `review-install.md`.

## Map
- `run.js`: `reviewWithOpencode`: ignore globs, range, 40 KB diff budget, fallback model, one retry without JSON, cost cap before verify.
- `passes.js`: find / verify / single instructions, `extractJson`, `validateFindings`.
- `marker.js`: diff split per file, hash of added/removed lines only, the comment marker, `planRange`.
- Executors receive the collected change (`base`, `label`, `files`, `diff`, `checklist`, `notes` with `applies`), not a prompt.

## How it works
- Edge pass (`edgeInstructions`, `edgeFilesOf`, stage `edges`, find model): only on the `edge_files` the find pass names, under the cost cap; its candidates are deduped by id before verify; its failure is a warning, never an incomplete review.
- Unverified candidates skip open and dismissed ids (`unchecked` in run.js).
- Every pass returns an `overview` (`overviewOf`), shown under the status line, the verify pass's words first.
- The PR's total lives in the marker's `spent` (`cost`, `reviews`, `unpriced`, added in `finish()`); an unpriced model is never $0; a run cancelled by a newer push is lost (accepted: only the workflow writes to GitHub).
- A failed review keeps the previous marker and is never shown as "no findings".

## Decisions
- 2026-12-17: findings a person closed (`--dismissed`, from resolved threads) stay in the marker's `dismissed` and are dropped even when found again. Each dismissal keeps the finding (`closedFields`: `keep` without `suggestion` and anchors, so the marker in the summary stays under GitHub's 65,536 characters) plus `reason` and `by` (a GitHub login, checked by pattern); `--dismissed` is the full current list, so a past dismissal missing from it (thread reopened) goes back to `previous.open` (one saved before, without `kind`/`status`, is only dropped).
- 2026-12-17: `dismissedSection` (passes.js) gives the verify and single passes `{id, file, kind, title, why}`, never the reason: a person's text in the prompt could only stretch a dismissal to another problem (decided with the person). `validateFindings` keeps a dismissed id the model gives only with the same file and kind and never for `security` (`matchable`), one finding per dismissal; the run then lists it as rejected (`closedAgain`: "the same problem as one @x closed"), so a wrong match is visible, never dropped in silence (found by reins on PR #16). The workflow reads each thread's last 5 comments and takes the resolver's latest as the reason, so a question from someone else is not it.
- 2026-12-08 (bench, proposal 3.6): severity is defined by effect in the instructions (without it a small model rated visible bugs minor). A problem that needs an API to answer in another shape than today is minor (a failed request is normal use).
- 2026-12-29: a plausible finding is at most minor (`severityOf`; `asKnown` for saved ones), so major means confirmed. Unverified ones keep theirs: they never block.
- Likelihood (0.23.0): verify and single passes return `likelihood` (`LIKELIHOOD_ORDER`: likely, uncommon, rare, very rare, tied to what must be true, not a percentage) and `needs`; the parser falls back to the last push's, the marker keeps both. Why: PR #4's late pushes were mostly real but improbable cases.

## Traps
- An origin first saved as change never turns touched; `extractJson`'s fallback takes only top-level `{"findings"` objects and returns null when the last one is cut (fixes from CodeRabbit's review of PR #3).
- Tests put a fake `opencode` on the PATH (never the real one, never a provider).
- Rewording an item of the base review checklist (`templates/.reins/core/review/checklist.md`) after a release: add the old line to `FORMER_BASE_ITEMS` in `commands/review.js`, or team copies made from that release list it twice.

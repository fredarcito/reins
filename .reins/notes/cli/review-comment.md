---
paths: ["packages/cli/src/review/{render,inline}.js"]
---
# cli: the AI review, its comment on the PR

## Purpose
What a person sees on the PR: the summary comment and the inline comments.

## Map
- `render.js`: summary Markdown and JSON, `--findings` list. The summary uses GitHub alerts and the rider image (`MASCOT_URL`, from `docs/assets/reins-mascot.py`).
- `inline.js`: hunks of the new version, anchors, suggestions of at most 10 lines, comments posted once, ids to resolve.

## Decisions
- 2026-12-08 (bench, proposal 3.6): `kind` bug, security and performance block (`blocks()` in render.js), maintainability never. `origin: touched` (a problem that predates the PR in lines it moves or rewrites) is listed apart as "Already there", never inline, never counted as a bug to fix in the title (only in its "to consider"). `blocks()` is false for touched and `unverified` findings (`isProblem()` keeps their alert color).
- 2026-12-09: maintainability is purple (pill and IMPORTANT alert) because green read as fixed; security moved to pink to stay apart.
- Every list groups by `pillOf` (severity, or maintainability), the same split as the counts row, so a collapsed minor maintainability finding has its own list.
- Likelihood (0.23.0): `likelihoodLine` shows it in `<sub>` with a `likelihood-<step>.svg` meter; findings sort by severity then likelihood (missing = likely); the title says `all rare` when every open finding is rare; one-severity lists omit the per-line pill. Design agreed on a mockup: no new collapsibles, the line quieter than the title.

## Traps
- Severity and kind show as themed pills (`themedImage`, `ASSETS_URL`, images from `docs/assets/review-badges.mjs`, served from main: a color change shows only after the merge); tests read the comment through `asText`.
- Model text in the comment goes through `prose` (`<` escaped outside code spans; a title naming `<sub>` once shrank the rest), the agent prompt (a code fence) through `flat`.

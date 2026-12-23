---
paths: ["packages/cli/src/review/{opencode,config}.js"]
---
# cli: the AI review, opencode and its config

## Purpose
How the review runs opencode without the person's own config, reads its events and its cost, and reads the repo's review config.

## Map
- `opencode.js`: isolated config, instructions on stdin, `parseEvents`, `describeError`.
- `config.js`: the consumer's review config, every problem with its field path; `opencodeBehind`.

## Decisions
- 2026-12-16 (repvue-employer, PR #861): the pin is opencode 1.19.6; 1.1.31's bundled OpenRouter provider broke every review through OpenRouter with an Anthropic model (rebuilt signed thinking blocks after a tool call).
- 2026-12-16: a failed pass's reason is `describeError` (opencode.js): HTTP status, opencode's message and, behind a router, the upstream message in the response body's `error.metadata.raw` (OpenRouter's own message is only "Provider returned error"; the cause was nowhere but opencode's local log), cut to 400 characters; `fail()` in run.js also writes it to stderr (the job log), and a fallback retry logs the first model's error.
- 2026-12-16: `opencodeBehind` (config.js) gives `doctor` a note when the repo's pin is older than the template copy in `.reins/core/review/` (refreshed by `update`; the repo's own pin never is): it compares those two files, no network, so it never recommends a version reins has not checked.

## Traps
- Cost (2026-12-13): opencode's `title` agent is off (`OPENCODE_CONFIG`, pinned by a test): it resent the whole instructions twice per pass to the small model with no `step_finish`, billed but never in the `$` (VERIFIED); check any opencode feature for calls outside `step_finish`.
- When bumping the pin: re-check stdin, the JSON events, the title agent off and the permissions on the new version (VERIFIED), and watch for new tools (1.19 added `skill`).
- The review's instructions and opencode's permission must name the same reins command (`npx @agentreins/cli impact …`).

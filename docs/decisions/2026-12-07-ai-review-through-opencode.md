# AI review through opencode, in two passes, incremental (2026-12-07)

Plan and measurements: [`proposals/ai-review.md`](../proposals/ai-review.md) (phase 0 results in 3.5).

| Decision | Why |
| --- | --- |
| reins runs **opencode** headless for the AI review; it builds the instructions, reads the JSON events and renders the comment | Phase 0 measured agents run headless, not a custom engine. opencode talks to most providers, so the review is not tied to one vendor (the person asked for "any provider"). A tool loop, providers and retries of our own would be a second product |
| opencode is **not a dependency** of reins; the CI step installs the version pinned in `config.yml` | Repos without the AI review install nothing new; the pinned version keeps the event format stable |
| **Two passes**: find (no certainty filter), then verify (confirmed / plausible / rejected) | On 12 real-bug PRs graded blind, two passes caught 18 of 36 known bugs against 10 for one pass, at about twice the cost of one pass (~$0.06 per PR on Haiku 5.5). Filtering in the first pass lost real bugs |
| **Incremental** by a hash per file of its PR diff, kept in the comment marker | PRs grow by one fix commit per review comment; reviewing the whole PR on every push pays for it again and repeats findings. Hashing only added/removed lines makes base merges and rebases review nothing |
| Read-only: isolated config home, `OPENCODE_DISABLE_PROJECT_CONFIG`, bash only `reins impact`/`notes` | A pull request could add an `opencode.json` that widens the permissions; the person's global MCP servers must not run in a review |
| Instructions through stdin, a short message on the command line | Linux limits one argument to 128 KB; opencode 1.1.31 appends piped stdin to the message |

| Inline comments posted once per finding; threads resolved when the finding is fixed or rejected; the CLI returns comments and ids, the workflow talks to GitHub | The CLI knows nothing of GitHub, as with the map. Reposting a finding whenever its line moves would repeat it on every push |
| The way back to the coding agent is a skill (`pr-feedback`) over `gh`, plus `reins review --findings` | People talk to their agent; one list for reins and teammates' threads, one way to close a thread (reply with the reason and resolve), the same a person uses on GitHub |

Not done: our own provider clients; Claude Code as the runner (one vendor); slash commands for people (they talk to their agent).

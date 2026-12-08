# Commit and push ask the person instead of being denied (2026-12-07)

Since phase 6, `sync` wrote `permissions.deny` for `Bash(git commit:*)` and `Bash(git push:*)` in `.claude/settings.json`, and the rules said "never commit, push or open a PR". In real use the person often wants the agent to commit and push once they have reviewed the change, and had to copy a command into the prompt instead. The deny could not be lifted per repo either: `sync` put it back.

- **`sync` writes `permissions.ask` for those two commands, not `deny`.** Claude Code stops and asks the person before each commit or push; approved, it runs; refused, it doesn't. The person still decides every one, which is what the name stands for (the agent pulls, you steer).
- **The rule reads "commit, push or open a PR only when the person asks for it or approves it".** Agents without the permission (Codex, Cursor) follow the same instruction.
- **Repos synced before** lose the `deny` entries reins owned (listed in `.reins/.generated.json`) and get the `ask` ones; a `deny` the team wrote itself is never touched.

Unchanged: subagents never commit, `--no-verify` stays forbidden, and the guarantee is still the pre-commit hook plus CI and branch protection. The rule was always bypassable (VERIFIED P2), so `ask` loses no real protection.

Rejected: a config option to choose `deny` or `ask` (no team asked for it; a team that wants `deny` can add its own entry, which `sync` keeps).

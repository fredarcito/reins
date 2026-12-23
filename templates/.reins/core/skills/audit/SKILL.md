---
name: audit
description: Audit the project, or one domain, for optimizations and keep the findings in the local backlog. Use it when asked to "review the whole project", find improvements, or re-check a previous audit.
---
# Audit

The backlog is `.reins/backlog/optimizations.md` (local, outside git). Never start from zero.

1. `npx @agentreins/cli audit list` to see what is already recorded.
2. **Re-verify every `open` item against the current code.** If it was fixed, `npx @agentreins/cli audit set <id> done "<how>"`. If it no longer applies, `npx @agentreins/cli audit set <id> wontfix "<reason>"`.
3. Audit the scope you were given. Prefer one domain at a time (`npx @agentreins/cli scope <folder>` shows domains and notes); it costs fewer tokens.
4. Add only **new** findings: `npx @agentreins/cli audit add "<path>" "<finding and suggested fix>"`. Don't repeat recorded ones, including `wontfix`.
   A finding that changes a file other code imports: run `npx @agentreins/cli impact <file>` first and put the consuming domains in the finding ("affects billing, orders"); it sets the real cost. Don't run it on every file; boundary leaks across the repo come from `npx @agentreins/cli check`.
5. Don't fix anything during the audit unless asked.
6. A `wontfix` with a durable reason belongs in the module note (`.reins/notes/`), so nobody proposes it again.
7. Reply with: new findings, re-verified items and their new status, and what you did not audit.

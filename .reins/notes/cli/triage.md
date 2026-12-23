---
paths: ["packages/cli/src/triage-log.js", "packages/cli/src/commands/{triage,scope,doctor}.js", "packages/cli/test/{triage,task-state}.test.js"]
---
# cli: the task's level and state

## Purpose
Measures a task (`triage`, `scope`), keeps its state in `triage.log`, and says what is missing to close it (`doctor`).

## Map
- `commands/triage.js` (2026-11-10) takes `--files` and measures the level (`scopeSignals` + `suggestLevel`, like `scope`; `expand` is shared from `scope.js`), recording the higher of declared and measured. The level is optional: the agent names files, reins states the level; below `large` the files are required; `--override` = the person's `[quick]`/`[deep]`, not measured.
- Without files and without a level (2026-11-12) it only suggests (`suggest`: core's `suggestNotes` over the notes and the repo folders, test/fixture folders left out; prints the best note in full and the runner-up as Purpose + Traps (`noteDigest`), the runner-up not recorded as received (2026-12-02), records nothing). With files it prints their notes. Both go through `printedNotes` (`delivery.md`).
- `src/triage-log.js`: `readTriage` (triage.log without stale lines), `appendTriageLine` (under the lock), `cleanTriageLog` (run by `resume`), `taskFiles` (the current task's diff since the commit on its latest line, or the branch diff). Used by `doctor`, `resume` and `triage`.
- `commands/doctor.js`: `doctorResult` returns `state` (null when the task's diff has no counted file). `levelDrift` (never throws) gives `triage` and every `progress` edit the `triage-mismatch` warning mid-task. `scope` warns `domain-uncovered`.

## Decisions
- 2026-11-08: each task is anchored to its start commit (`reins triage` writes `commit:<HEAD>`); doctor and resume use the task's diff. A line is stale when its branch is gone or its task has landed (commits since its commit, all already in the base): not "its commit is in the base", which is true for every task started on main or right after branching. `staleLines` also drops commit-less lines before a landed one. See `docs/decisions/2026-11-08-tasks-anchored-to-their-start-commit.md`.
- 2026-11-14: `declaredLevel(root, session)` counts only lines with that `session:` (written by `triage`) or the task the session claimed, once any line on the branch carries `session:`; `progress new` warns with it; 2026-11-15: with a claimed task only its lines count, else the session's latest line when it names no task.
- 2026-11-17: doctor passes `seenBy(root, sessionId(env))` from `.notes-seen.json` for `note-unseen` (see `docs/decisions/2026-11-17-shell-edits-and-module-notes.md`).
- 2026-11-17 (DEV-8914 feedback): the task's state goes in the output of commands the agent already runs, not in rules. `resume` without a notebook prints `taskLine`: untriaged branch → measured level + the triage command (never "fine for a small task"); open medium/large → create a notebook; closed → a new request needs triage. `doctor.js` `readyToClose(state, violations, env)`: doctor (clean) and `check` (passing, no `--files`, not CI) end with "Ready to close" for an open medium/large task. See `docs/decisions/2026-11-17-the-tasks-state-in-the-commands-output.md`.

## Traps
- Loose words after a quoted reason are more files, because `--files a b c` gives `b c` as positionals and measuring only `a` under-reports.
- Notes go before the `Recorded in …` line, which stays last.

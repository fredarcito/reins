---
paths: ["packages/cli/src/notebooks.js", "packages/cli/src/commands/progress.js", "packages/cli/test/{notebooks,audit-progress-review}.test.js"]
---
# cli: task notebooks

## Purpose
One notebook per task (`<branch>/<task>/notebook.md`): which one belongs to this session, and when one is closed, named to the person or deleted.

## Map
- `resolveTask` (shared by `progress`, `resume`, `triage`): explicit `--task`/`REINS_TASK` → the open task whose `session:` is this session → no session id and one open → the older `<branch>.md` while open → none.
- `sessionId`: hook payload, `CLAUDE_CODE_SESSION_ID`, `REINS_SESSION`, `CURSOR_CONVERSATION_ID`, `CODEX_THREAD_ID`.
- `closeLandedTasks`, then `cleanNotebooks` (both run by `resume`), `finishedTasks`. `project.js` `listNotebooks` finds the files. `triageState`/`recordClose` live in `triage-log.js` (`why:` for a close the person did not make).

## How it works
`closeLandedTasks` (2026-12-14) runs before `cleanNotebooks` and `cleanTriageLog`, which drops the lines it reads. It closes an open task of a branch other than the base once merged:
1. its first triage line's commit has commits after it, all in the base (`hasLanded`, shared with `staleLines`);
2. else its upstream is `[gone]` (`upstreamGone`: GitHub deletes the head branch on merge, squash included; the person's repos squash, 2026-12-14) and every item is done (an abandoned branch reads the same);
3. else the branch's diff from the fork point has the same `git patch-id --stable` as one of the base's last 200 commits (`squashMerged`; `basePatchIds` once per run, not per task, keeps each id's commits: a match from before the fork, a change made, reverted and made again, does not count; the task needs commits since its start, or a new task on a branch squashed before would close: both found by CodeRabbit on PR 11).

The triage line goes first, then the notebook is read again and written right away (recordClose may wait for the triage lock). One notebook that throws stays open, resume warns with the error and `cleanTriageLog` keeps that task's lines (`keep`), so the next run still has the evidence; the others are still closed and reported. A task the person closed while `recordClose` waited keeps their Next step.

`finishedTasks`: open tasks of the current branch with every item `[x]`/`[-]` and unchanged for 7 days, named by resume so the agent asks the person (never closed by reins).

## Decisions
- 2026-11-08, changed 2026-11-10: notebooks are per task, see `docs/decisions/2026-11-08-one-notebook-per-task.md`. Commands that edit a task claim it (`session:`), so a compaction finds it again; `show` only reads (it used to claim too, and looking at another session's task took it). A new session never gets a task silently; the exceptions (no session id with one open task, the older `<branch>.md`) are flagged `guessed` and resume says so.
- 2026-11-09: `progress close` refuses until the done steps are met: every item done or dropped, and no module note of the task flagged by the doctor (`doctorResult` in `commands/doctor.js`, shared). `--notes-ok "<why>"` overrides only the notes and records the reason as the Next step. An agent had closed a task without updating notes. See `docs/decisions/2026-11-09-progress-close-enforces-the-done-steps.md`. 2026-11-17: `note-unseen` blocks too. It appends `status:closed` to triage.log (`recordClose`, level/commit/task copied) and works without a notebook (`closeWithoutNotebook`, same note blockers).
- It finds a task's start only by name: `progress new` appends the session's last unnamed measurement on the branch again with `task:` (`nameTaskStart` in progress.js), since triage runs before the task is named. It copies only the session's latest line on the branch, and only when that line is open, unnamed and has a commit (a closed small task's start is never copied), and it writes before the notebook, so a failed write leaves no notebook and `progress new` can run again. Guessing the owner of unnamed lines from the session was tried on PR 12 and dropped: two tasks of one session, handoffs and other tasks' closes each broke it.

## Traps
- `cleanNotebooks` deletes files: it only runs inside `resume`, after `liveBranches`; an open task of a live branch is never removed.
- Never close on the base branch, named by `baseBranchName` from `git rev-parse --symbolic-full-name` (`liveBranches` maps `main` to the local ref, so `origin/main` was never matched: found by reins on PR 11).
- After a rebase the task's start commit is off the branch: the squash sign then counts the commits since the fork. The task's start is the first line after the close that precedes its latest open line, so a name reused on a branch does not take the earlier task's start (CodeRabbit, PR 11).
- Known limits: a squash edited while merging is not seen. Several open tasks on one branch all close on its merge, even one with no commits or items left: git cannot tell which task made which commit (CodeRabbit on PR 12; documented as a limit, not fixed).

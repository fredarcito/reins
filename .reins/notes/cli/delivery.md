---
paths: ["packages/cli/src/{notes-delivery,notes-seen,impact-map,local-state}.js", "packages/cli/src/commands/{notes,resume}.js", "packages/cli/test/{notes-delivery,notes-promise,notes-scope,local-state,resume,impact-map}.test.js"]
---
# cli: how notes reach the agent

## Purpose
The promise of reins: every note of the files an agent touches reaches it whole, once, whatever its size. The hooks (`notes --hook`, `resume --hook`), the commands that print notes, and the record of who received what.

## Map
- `notes-delivery.js`: what fits in one answer: `packNotes` (each note whole, or its next pieces), `hookAnswer`, `printedNotes` (commands), and the limits.
- `notes-seen.js`: the record (`.notes-seen.json`, with the notebooks), one entry per agent; its keys are explained at the top. `deliver` (read, decide, write under one lock), `forget`, `announceCommand`/`agentRunning`, `seenBy` (doctor's `note-unseen`).
- `commands/notes.js` `hookResponse`: the tool call's files → their notes, and one hint. On `Bash` (2026-11-14, backlog A6) `shellPaths` takes every path a command names: after `cd`; quotes, flags, `:line` stripped; variables it sets written out; a pattern (`src/*.js`) as its folder; also inline code, redirections and files about to be created (`docs/decisions/2026-11-17-shell-edits-and-module-notes.md`). Skipped: git commands in `GIT_BOOKKEEPING` (`add`/`commit`/`checkout`, 2026-11-16) and reins' own that print notes. No impact or triage words there. Cursor's shell is `Shell` (cwd "" = root); Codex's `apply_patch` → `patchPaths`.
- `commands/resume.js`: `gather` (all it knows), `render` (the text, within a byte limit).
- `impact-map.js`: `impactMap` (importers count, importer files + level per imported file, one pass), `importersOf`, `readImporters` (2026-12-02: for `scopeSignals` in `triage`/`scope`/`resume`/`doctor`; null without a map or with one lacking `importers`), `buildImpactMapInBackground` (resume --hook), `impactHint` (only when the declared level is below impact's minimum, or nothing is measured; once per level when the agent opens a shared file, once more when it changes one), `untriagedHint` (once, on an edit in a session with no measured level; any file, not `.reins/`). One per call, `impactHint` first: it names the file and the level.
- `local-state.js`: `writeFileAtomic` and `withFileLock` for local files several processes write.

## How it works
A hook answer takes at most 9,000 bytes. A note that fits goes whole; one over 7,000 goes in pieces, one or more per call, traps first and the Map last, and counts as received with its last piece. What did not fit is named and comes with the next call on those files. At session start only Purpose and Traps go, for the modules with most changed files first; nothing is recorded, so each whole note still arrives with the first file of its module.

A command prints up to 25,000 bytes. Its notes count as received only if the hook saw one agent run it, alone, in the foreground and with no pipe (Codex always has one); else as `printed:`. Reading a note's file counts with `Read` without a range and under `READ_LIMIT`, never with `cat`.

## Decisions
- 2026-12-22: no answer may be cut, and in doubt a note is given again: see `docs/decisions/2026-12-22-notes-arrive-whole.md`. Before, `cli.md` (37,000 bytes) reached the agent as its first 2,000 characters and was recorded as received.
- 2026-11-12: notes come before exploring: `triage "<reason>"` suggests them, the hook also matches `Grep|Glob` (a folder → its notes; the repo root → none) and says "start from them; the code wins if they disagree, and say so". No hook on Bash (cost on every command; reversed 2026-11-14). See `docs/decisions/2026-11-12-notes-before-exploring.md`.
- 2026-11-08: hook responses use Claude's event names (`hookEventName`; Cursor sends `preToolUse`/`sessionStart`). Cursor sends no `source` on session start, so it never resets the record.
- 2026-11-08: the hook carries the impact warning, from a map built detached at session start (a graph per edit is too slow), for every agent since 2026-12-23. Its `impact:` keys are in the record, so a compaction resets it too. 2026-12-23: once per level, not per file: in one session it came 18 times, to two subagents that were only reading (VERIFIED P18).
- 2026-11-08: the record is updated under `withFileLock` and replaced with `writeFileAtomic`: parallel calls run their hooks at once, and a plain read-modify-write gave a note twice and left invalid JSON. The lock gives up after 200 ms and runs anyway (hooks never block); one older than 5 s is stale.
- 2026-11-04: on `compact`/`clear`, `resume --hook` forgets the session's record, and its subagents', before anything that can fail.

## Traps
- Claude Code hooks must never fail: any error means no output and exit 0.
- Claude Code replaces a hook text over 10,000 characters with a path and its first 2,000, and tells the agent nothing (VERIFIED P15). Every hook text goes through `hookAnswer` or `render` with its limit.
- Hook and commands cut a note with the same `PIECE_SIZE`: with two sizes, "piece 2" was another text and a half-received note was taken as complete.
- A subagent has its main agent's session id and a context of its own: only the hook's `agent_id` tells them apart. A command cannot see it, so the hook announces it (`running:`). Never drop an announcement when the next command comes, turn it into `mixed:`: dropping it hid that two agents ran the same one.
- An agent may work in a git worktree while `CLAUDE_PROJECT_DIR` is the main checkout. `checkoutOf` finds the file's checkout, and its notes are the ones to give; the record is one, in the main checkout.
- After touching any of this run `notes-promise.test.js` longer: `REINS_PROMISE_SEEDS=1,2,3 REINS_PROMISE_STEPS=400`. `scripts/verify/cc-notes.mjs` and `codex-notes.mjs` check it with the real Claude Code and Codex.

# Impact through the notes hook (2026-11-08)

Agents still skipped `reins impact`, this repo's own agent included (2026-11-08: core's public API changed under a declared `medium`; doctor caught it only at the end). The rule is read at session start but applies right before an edit, where nothing recalls it — the same failure notes had before their hook.

| Topic | Decision | Why |
| --- | --- | --- |
| Where | The existing `PreToolUse` notes hook (Read, Edit, Write) adds the impact warning | The agent reads before editing, so it arrives in time (P1). No new hook to install |
| When it speaks | Only when the file has importers **and** the declared level of the current task (same window as doctor) is lower than impact's minimum, or no level is declared. Once per minimum level when the agent opens such a file, and once more when it changes one | An actionable "stop and re-triage" at the right moment, not one more line per file read. Changed on 2026-12-23: it was once per file, and in one real session it came 18 times, to two subagents that were only reading (`docs/VERIFIED.md`, P18) |
| Cost | `reins impact --map` (importers count and level of every imported file, one pass over the graph, same `scopeSignals`/`suggestLevel` as `impact`) runs detached from the `SessionStart` hook into `.reins/progress/.impact-map.json`; the notes hook only reads it. ~0.7 s on this repo, off the critical path | Building the graph per edit costs seconds on large repos. Not on compaction. For every agent with reins' hooks since 2026-12-23: before, only when `CLAUDE_PROJECT_DIR` was set, and Codex does not set it |
| Staleness | The map is from session start; imports added during the session are not in it | Shared files rarely change shape mid-session; the next session rebuilds it |
| Not built | Denying the first edit of a shared file | Intrusive and untested (P1 only verified delivering context); only if warnings turn out not to be enough |
| Other agents | Cursor and Codex have the same hook. For the rest, unchanged: the `AGENTS.md` rule and doctor's `triage-mismatch` afterwards | No provider-neutral way to intercept an edit |

# Notes arrive whole (2026-12-22)

reins promises that an agent gets a module's note before it changes the module. It was not true for long notes. Claude Code replaces a hook text over 10,000 characters with a file path and its first 2,000, and tells the agent nothing; reins wrote the note down as received all the same. In this repo the note of `packages/cli` took 37,000 bytes: 98 of the 145 code files with a note got it cut, and every session that touched `cli` worked without its traps. The session start had it worse: it sent up to six whole notes (68,000 characters one day), 2,000 arrived, and the six were marked as received, so opening the module brought nothing either.

The rule now: **no answer is ever longer than what the client lets through, and a note counts as received only when all of it surely reached that agent. In doubt, it is given again.** A repeated note costs a few tokens; a note wrongly taken as received is never read.

| Topic | Decision | Why |
| --- | --- | --- |
| Size of a hook answer | At most 9,000 bytes | Claude Code cuts at 10,000 characters, Codex at about 10,000 bytes; bytes are never fewer than characters |
| A note that fits | Whole, as written; several notes of one file arrive together while they fit, the others with the next call, and they are named | What was already right for short notes does not change |
| A note over 7,000 bytes | In pieces, with this call and the next ones on its files: Purpose, Traps, How it works, Decisions (newest first), the rest, and the Map last | What the code does not tell goes first; an agent can rebuild a Map from the code, never a trap. Nothing is left out |
| When it counts as received | With its last piece. The pieces are recorded with the version of the note, so one edited half way starts again | A half-read note is not a read note; `note-unseen` sees the same record |
| Who received it | One record per agent: a subagent (`agent_id` in the hook's payload) has its own | A subagent has the session of its main agent and another context: the note it got used to leave the main agent without it |
| Session start | The notebook (finished items out first when it is long), the changed files, then the Purpose and Traps of the modules with most changed files, while they fit; the others by name. Nothing is recorded | After a compaction an agent may edit without reading, so the traps must be there; the whole note still arrives with the first file of its module |
| Notes a command prints (`notes`, `triage`, `resume`) | At most 25,000 bytes for an agent. They count as received only when the hook saw one agent run the command, alone in its line, in the foreground and with its output not piped; else the hook gives them again | `\| head`, or a wrapper that shortens outputs, cuts them without a trace, and what runs in the background may never be read. Claude Code cuts a command at 30,000 characters. A command can't tell who runs it, so when two agents may be running the same one it counts for neither |
| Reading the note's own file | Counts when the agent writes it, or reads it with `Read`, without a range, and it is under 60,000 bytes, 2,000 lines and 2,000 characters a line. Never with `cat` | Those are the limits of `Read`, older versions included. What a shell prints may be cut by whatever runs around it |
| Which paths of a shell command | All of them. A pattern (`src/shop/*.js`) is its folder, a variable set in the command is written out, lines continued with `\` are joined | It took the first 8, so a ninth module came without its note |
| Git worktrees | The notes are those of the checkout the file is in. The record is one for all the checkouts of the repo, in the main one, and the hook finds the installed reins there | An agent isolated in `.claude/worktrees/<name>` got no note at all, because its files were "outside the repo"; and `claude --worktree` starts where nothing is installed, so the hook failed at every call |
| A record that can't be read | Reads as empty: the notes are given again | In doubt, again |
| Size of a note | `note-size` also counts bytes: 6,000 by default (`notes.max_bytes`), and names the largest section | A note of 59 lines took 37,000 bytes. With 6,000, a module's note and one of its parts usually fit in one answer |

This repo's own notes were split by area with nothing left out (`.reins/notes/cli/`, `core/`, `adapter-js/`): every code file now gets all its notes with one call (135 files) or two (15), 5,800 bytes on average instead of 22,500.

How it is held: `notes-delivery.test.js` for each rule, `notes-promise.test.js` for all of them at once (random agents, sessions, worktrees, compactions, edits and commands; it checks that whatever is recorded as received did arrive), and [`scripts/verify/cc-notes.mjs`](../../scripts/verify/cc-notes.mjs) with real Claude Code sessions, where 0.30.0 fails 18 of its 34 checks (VERIFIED P15).

Accepted:

- A note that changes after an agent got it whole is not given again in that session: it is nearly always that agent's own edit.
- `/rewind` takes a delivered note out of the context and Claude Code runs no hook for it, so the record keeps it. `npx @agentreins/cli resume` or `/clear` bring the notes back.
- A tool of an MCP server that returns code (a code graph) runs no notes hook, and neither does a file attached with `@` in the prompt: the note arrives with the first call on a file of that module.
- After a compaction in a worktree the session start describes the project's checkout, where the notebook is. The notes come with the files, as always.
- A worktree outside `.claude/worktrees` needs its dependencies installed, as any other checkout: the hook runs the reins that is there.
- Who lowers the client's limit for a command's output below 25,000 characters gets the notes a command prints cut, and reins can't know.

Rejected:

- **One hook per piece of a note, all in the same call**: gets around the limit, but puts 37,000 bytes in every session that touches the module.
- **Only a path to the note and "read it"**: Claude Code already does that with a cut text, and agents don't open it.
- **`.claude/rules` with paths**: only for Claude Code, and a file changed with `sed -i` does not load them.
- **No notes at session start**: the first idea. It left an agent that edits right after a compaction without the traps.

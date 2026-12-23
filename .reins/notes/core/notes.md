---
paths: ["packages/core/src/notes/**"]
---
# core: module notes

## Purpose
Parses, drafts, ranks and cuts the module notes (`.reins/notes/`). No fs or git: the CLI reads the files and the history.

## Map
- `index.js`: `notesFor` returns the most general note first (shortest matching glob), so a module's note comes before its parts'. Parts live in `.reins/notes/<module>/<part>.md` (`parentNoteFile`, `pathsInside`); doctor's `note-layout` checks that layout. `notePurpose`.
- `pieces.js` (2026-12-22): a note cut to travel in a hook answer. `notePieces(body, maxBytes)` loses nothing: by section (Purpose, Traps, How it works, Decisions newest first, others, Map, Legacy), then by list item, and only a too long item by line, sentence or space. `noteDigest`: Purpose and Traps. `textSize`, `clipText`: UTF-8 bytes, which are never fewer than the characters Claude Code counts.
- `suggest.js` (2026-11-12): `suggestNotes(reason, notes, folders)` (plain word matching for `triage` without files: names/paths and covered folder names 3 points, body 1, +1 for a word repeated 5+ times; drops notes under a third of the best), `words`.
- `stale.js`: `rankStaleNotes` (commits to a note's paths since the note last changed, from history the CLI reads).
- `draft.js`: the draft of a note from the graph.

## Traps
- The order of `notePieces` depends only on the note's text: the CLI numbers the pieces and asks for "piece 3 of this version" in a later call.
- A heading may be named like an object's own key (`## constructor`): look sections up in a `Map`.

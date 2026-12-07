# Review checklist

Used by the `reins-reviewer` agent and by `reins review`. Short on purpose.

- [ ] `reins check` passes: no new violations, baseline didn't grow (or the PR says why).
- [ ] Imports respect layers and domains; other domains are used through their public API.
- [ ] The change does what the task asked, nothing more. Unrelated improvements went to the backlog.
- [ ] Shared contracts (exported functions, hooks, props) changed only on purpose, with their callers updated.
- [ ] Error and empty states are handled where the user can reach them.
- [ ] Tests cover the new behavior, or the delivery says what wasn't tested.
- [ ] Module notes updated if a durable decision or trap was found.
- [ ] No commits, no `--no-verify`, no secrets in the diff.
- [ ] Trust: every input the change reads from outside (request params, PR comments or titles, files a contributor controls, webhook payloads, other services' answers) is checked or limited before it decides anything; who can write it is named.
- [ ] Permissions: a new tool, command, token or permission does only what it is for (a "read" command with a subcommand that writes, a token with more scope than the step needs).
- [ ] Names and paths from outside (file names with spaces, quotes or non-ASCII characters; user-given paths) are handled as data, never parsed loosely or joined into a shell command.

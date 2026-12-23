# What stable means (2026-12-23)

Until now a piece was stable when "a tool enforces it and it has tests" ([Build defaults](2026-11-04-build-defaults.md)). That rule failed both ways:

- **It kept out for good what depends on the agent.** Module notes could never be stable, however well they worked.
- **It let in what nobody had used.** The pre-commit hook was stable for weeks while it read the disk instead of the commit. The hook that brings the notes had tests and two checks with the real Claude Code, and still lost every long note.

Now a piece answers three questions, each with evidence that someone else can look at.

| Question | It passes when | Asked to |
| --- | --- | --- |
| **Does it work?** | It was checked with the real tool (git, GitHub, Claude Code, Codex…), and a test or a script in `scripts/verify/` repeats the check | Every piece |
| **Does it hold?** | It had two weeks or more of normal use in a repo where several people work, with at least 24 changes merged there, and no serious failure | Every piece |
| **Does it help?** | The same real tasks have fewer mistakes with it than without reins, and fewer than with the free alternative: the same notes as Claude Code's own rules per folder | What promises that the agent works better: notes, task level, notebook, skills |

| Topic | Decision | Why |
| --- | --- | --- |
| A serious failure | It says something false (it passes what breaks a rule, it counts as received a note that never arrived), or it stops someone's work | The rest is a bug to fix, not a reason to distrust the piece |
| After a rewrite or a serious failure | "Does it hold?" starts again, only for the part that changed or failed | The use of the old code says nothing about the new one |
| 24 changes | What the first team repo merges in two weeks | Two quiet weeks prove nothing |
| What runs once (`init`, `install`, `setup`, `notes new`) | It holds when what it left is in use in three repos | Nobody runs it for two weeks |
| A known gap | It is written in [`STATUS.md`](../STATUS.md), as a row of its own when it is a serious failure waiting for a fix | A stable piece must say where it doesn't look |
| A piece that doesn't pass | It stays experimental with what is missing written next to it, or it is made simpler, or it goes | The list is a plan, not a disclaimer |
| Who decides | The person who maintains reins, with the row's evidence in front | The numbers don't cover everything |

The same rule applies to what was already stable. With it, on 2026-12-23:

- **Go up:** `sync`, the comparison base, `impact`, the notes drafted from the import graph and the architecture map of a pull request. The map was in each of the 51 pull requests that a team opened since 2026-11-12.
- **Go back:** the pre-commit hook, rewritten that day, and the `next-server-client` rule, which no team has used.
- **Wait for the comparison:** everything that depends on the agent. The first task is done (`docs/VERIFIED.md`, P17), and one task proves nothing.

Rejected:

- **Tests are enough:** see above.
- **A bar that every piece passes today:** the word would stop meaning anything.
- **Stars, downloads or number of commands run:** they say that people look, not that it works.

# The pre-commit hook checks what is staged; `check` says when a part of the plan is empty (2026-12-23)

reins' promise is that a commit follows the rules. An audit found it saying OK to things it had not looked at. The hook joined the staged names with commas and checked those files **on disk**. In 43 real commits made to test it, 0.30.0 gave the wrong answer in 19. It let a violation in 13 times (a name with an accent or a comma, a fix that was only on disk, a commit from a git worktree) and stopped a clean commit 6 times (unfinished work on disk, a git app without Node in its PATH). And `check` passed after a folder in the plan was renamed, because no file matched the plan any more.

| Topic | Decision | Why |
| --- | --- | --- |
| What the hook runs | `reins check --staged`: the names come from git's index (`-z`, so git escapes nothing) and the answer is about its content | The commit records the index, not the disk. Inside a hook git names the index of that commit in `GIT_INDEX_FILE`, so `-a`, `<path>` and worktrees need nothing special |
| When every tracked file is on disk as staged | The files on disk are read | The usual case, and nothing is copied |
| When one is different, or git was told not to look at it (`assume-unchanged`, `skip-worktree`) | `git checkout-index` writes the index to a temporary folder, the adapter links the packages (`prepareCheckout`), and the CLI links what the index doesn't have: ignored code, files nobody staged, submodules | The answer has to be the same with and without the copy. Without those links, an import of generated code, or an alias from a `tsconfig` git ignores, was dropped, the second one in silence |
| A link that git keeps and leads outside the repo | In the copy it gets the real path | Its relative path led somewhere else from there, and the import was dropped |
| Files that a sparse checkout leaves out | Not seen, with or without the copy: an import of one is reported as not resolved | The whole `check` can't see them either, and writing them all could take minutes in the repos that need a sparse checkout. CI has every file |
| Imports written in files nobody staged | Left out | They are not in the commit. The warning about an import that does not resolve can still name one: the adapter writes that text, and it blocks nothing |
| The plan and the baseline | The staged ones; the ones on disk only when git doesn't have them yet | Same reason, and adopting reins still works |
| The files reins generates (what `sync` writes) | Always read from a small copy of the index with only the files `sync` uses. The ones git ignores are not mentioned | One that is right on disk and old in the commit fails in CI. The ignored ones can't be in a commit; the whole `check` still names them |
| The copy can't be written | The disk is checked, with a warning | Better than no check, and it says so |
| Logic | In the CLI. The script only finds Node and the installed reins, and explains when it can't | A fix reaches every repo with `update` |
| The script in repos that already have reins | `sync` replaces it when its text is one that reins shipped (sha256 list in `src/git-hook.js`). An edited one is kept, with a warning if it still reads the disk | Until now `update` never touched it, so this fix would have reached nobody |
| Husky | reins' line goes before a final `exit` or `exec`, with `\|\| exit $?`; `install` moves a line that an older reins wrote after one | After `exit 0` it never ran. Husky runs hooks with `sh -e`, but a repo that points `core.hooksPath` at `.husky` doesn't: there, `exit 0` would hide that the check failed |
| A hook that ends with the result of the team's own command (`exit $?`, or no Husky in package.json) | The line is `[ $? = 0 ] && sh .reins/hooks/pre-commit.sh` | reins' line must not hide that the team's tests or linter failed |
| No Node in the PATH (git apps not opened from a terminal) | The script looks where Volta, mise, asdf, fnm, nvm and Homebrew put it, 22 or later. None: the commit stops and says what to do | A commit that isn't checked has to be a decision, not an accident |
| A layer or a domain without files | A warning in `check` that names it; when the whole plan is empty, the result line says that nothing was compared | A rule without files can't fail. Not an error: the plan may be ahead of the code. Only the rules that are on count |
| A plan without layers or domains | The whole `check` says what to do; a commit only says it in the result line | It is no news in every commit |

The cost: with the copy, 0.3 s more with 300 files and 0.6 s more with 3,000 (1,200 packages, 3,000 ignored files). The small copy for the generated files takes 0.07 s in this repo (79 files), in every commit.

The JS adapter now names a file that is reached through a link leading outside the repo by the link, and treats any other file outside as a package. Before, a package linked with `npm link` made every `check` fail ("invalid graph").

Rejected:

- **Stashing what is not staged** (what lint-staged does): it writes to the person's files, and an interrupted hook leaves their work in a stash.
- **A git worktree for the copy:** it runs the repo's `post-checkout` hook, writes in `.git`, and with `GIT_INDEX_FILE` set it could write to the index of the commit.
- **Always copying:** slower, for the same answer.
- **The copy inside the repo** (`.reins/tmp`): the watchers of dev servers would see it.
- **Failing the check when a part of the plan is empty:** a plan written before the code would block every commit.
- **Asking a login shell for the PATH:** it runs the person's shell configuration on every commit.

# `check` says what it can't follow, and never reads another checkout (2026-12-23)

`check` gave its answer about the wrong code in two cases. Both came up while testing the pre-commit hook.

**Other checkouts.** Claude Code makes a git worktree in `.claude/worktrees/` for each agent that works apart, inside the repo, and the adapters read it as more code of the repo. With one agent at work, `check` failed for the agent's unfinished file, and the copy of a frozen cycle counted as new. `--update-baseline` would have frozen both. The aliases of the worktree lead to the files of the main checkout, so `impact` counted each importer twice: in an app of 2,400 files, one worktree added 3,991 imports of that kind. With three agents in this repo there were 6 false errors, and `check` took 1.06 s instead of 0.58 s.

**Imports that lead nowhere.** An alias that reins doesn't know looks like a package (`@ui/Button`, `$lib/db`, `components/Button`), and packages are not in the graph. So the import was dropped, and a violation through it passed without a word. The usual cause is a `tsconfig.json` that extends or refers to a file that is not there because a tool generates it (Nuxt, SvelteKit, WXT). The alias may also be only in webpack's config, or in a shared config package. `@/` did warn, but not why.

| Topic | Decision | Why |
| --- | --- | --- |
| Which folders are other checkouts | The ones `git worktree list` gives inside the repo, wherever they are, while they have a `.git` | Some teams keep theirs in `.worktrees/` or `worktrees/`. A fixed list of names would miss those, or leave out a folder that is code. Git also lists the ones deleted by hand, and that folder may be code of this checkout now |
| How they are left out | The CLI adds them to the `ignore` that each adapter gets | Every adapter honors it already, third-party ones too, so the contract stays the same. The plan is not changed |
| A folder left out whole (`legacy/**`) | The JS adapter doesn't open it | With three agents at work, `check` takes as long as with none. The plan's own `ignore` gets faster too |
| A path in another checkout, given to a command | The command stops and says where to run it | This graph doesn't have the file: "imported by nobody", or a pass, would be false |
| A clone inside the repo (not a worktree) | Not left out: add it to `ignore` | The repo may import its code |
| Which unresolved imports are of the repo | The ones that no `package.json` declares, from the importer's folder up (a package with `exports` can also import itself by its name), and that name the path of a file: with the alias as a folder (`@ui/Button` is `src/ui/Button.tsx`), or without it when two parts or more are left (`@app/ui/Button`) | A package that is not installed is no news. One word proves nothing: a first version took `history`, `stripe` and `@lingui/react` for files of two public projects |
| A config file that others name and is missing | The warning names it, only when some import is lost | It says what to do. When no import needs it, there is no problem |
| What a framework generates (`.nuxt`, `.svelte-kit`, `.wxt`, `.output`) | Not read, like `.next`; a config there is still read for its aliases | It is nobody's code. In a real Nuxt 4 project its declarations gave 28 false lost imports |
| A `/// <reference>` comment | Never taken for an alias | None works there |
| The copies reins makes (what is staged, the base of a pull request) | The generated config is linked into them | Git ignores it, so the map of a pull request showed every import with an alias as a new dependency |
| Warning or error | A warning, like any import that does not resolve | The file may be generated later. The warning counts what was not checked |

Measured on 33 repos, where the edges are the same as before. In 21 with their packages installed there is no new warning about the repo's code. The other 12 are public repos without their packages, the worst case for false alarms: in 9 the warning is the same, and in 3 it counts 688 imports that were lost in silence. 685 are of the repo's own code; the other 3 are `@theme-original/…` in Docusaurus' own site, which has components of the same name.

Rejected:

- **Following the import by its name** (`@ui/Button` to the only `ui/Button.tsx` there is): a guess that is wrong gives a violation that doesn't exist.
- **Running the tool that generates the config** (`nuxt prepare`): reins never runs the project's code.
- **Counting every import that no `package.json` declares:** in the same repos most of them are packages.

In new Nuxt 4, SvelteKit and WXT projects, `check` names the missing config, and once their tool generates it, it finds the violations through their aliases.

Still silent: in a monorepo, an import of a package whose `package.json` points to its build (`"main": "dist/index.js"`) is not in the graph, and nothing says so: in Excalidraw's repo, with its packages linked as an install does, none of the 920 imports of another package is followed. It works when it points to the source, or with the package in the root `tsconfig.json` `paths`. A link that leads into another worktree is followed as code of this one.

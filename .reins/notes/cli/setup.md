---
paths: ["packages/cli/src/{git-hook,prompt}.js", "packages/cli/src/commands/{setup,install,update}.js", "packages/cli/test/{setup,install,update}.test.js"]
---
# cli: `setup`, `install` and `update`

## Purpose
The only commands that install packages: `setup` (the installer, asks first) and `update`. `install` writes reins' files in a repo that already has the packages.

## Map
- Package-manager helpers live in `context.js`: `detectPackageManager` (the `packageManager` field first, then the lockfile, with the other lockfiles as conflicts), `packageManager`, `addDevCommand`, `execBinCommand`; `isYarnClassic`: a Yarn 1 repo is installed with `npx yarn@1` and its binaries run through npm, because the machine's Yarn 4 would migrate it to Plug'n'Play. Commands run through `ctx.exec` (tests inject it).
- `src/prompt.js`: `ctx.choose`, raw-mode pickers with the detection preselected, no library; tests inject scripted answers, an answer left out takes the preselected one.
- `src/commands/update.js`: upgrades the CLI and installed adapters with the project's package manager, then runs the newly installed `reins sync` executable: through the package manager, so it uses the newly installed CLI rather than the already-loaded process.
- `src/git-hook.js` (2026-12-23): the pre-commit script and the line that calls it. `FORMER_SCRIPTS`: sha256 of every script reins shipped, so `sync` replaces an unedited one; `addHookLine`/`moveHookLine` keep reins' line above a Husky hook's final `exit` or `exec`, and never hide a failure of the team's own command (without Husky there is no `sh -e`).

## Decisions
- 2026-12-18: the CLI never installs packages, except `setup` (asks first; `--yes` for agents, refuses without a TTY) and `update`. `setup` also installs `@agentreins/core` (Yarn PnP needs the peer declared) and `update` upgrades it. See `docs/decisions/2026-12-18-setup-installs-packages.md`.
- 2026-11-08: `update` reads the installed CLI version before and after the package manager and says `X -> Y` or "still X" (`versionReport`), because package managers exit 0 when they hold `@latest` back.

## Traps
- Changing `templates/.reins/hooks/pre-commit.sh` after a release: put the old text's hash in `FORMER_SCRIPTS`, or the repos that have it never get the new one (a sync test asks for it).
- pnpm 11 has `minimumReleaseAge` (a day by default): `pnpm add pkg@latest` resolves to the newest release old enough and says "Already up to date". An exact version installs and adds a `minimumReleaseAgeExclude` entry. Don't bypass it from `update`.
- `update` at a pnpm workspace root must pass `-w` to `pnpm add`, or pnpm refuses to install.

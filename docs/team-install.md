# Installing reins in the team's repos (without publishing)

The packages are on npm (`npm install -D @agentreins/cli @agentreins/adapter-js`). This page is the alternative without a registry: tarballs committed in each repo, so that **CI can install them too**. Useful offline, behind a firewall, or to try a version that is not published yet. Once the packages are installed, the rest of the setup is the same: continue with [Getting started](getting-started.md) from step 2.

```mermaid
flowchart LR
    h["reins repo<br/>pnpm pack:all"] --> t[".tarballs/<br/>reins-core · cli · adapter-js"]
    t --> v["your repo<br/>vendor/reins/*.tgz<br/>(committed)"]
    v --> i["npm/pnpm install<br/>file:vendor/reins/…"]
    i --> dev["laptops"]
    i --> ci["GitHub Actions<br/>npm ci / pnpm install"]
    t -. "later" .-> reg["internal registry<br/>(GitHub Packages, Verdaccio)"]
```

## Option A (recommended now): tarballs committed in the repo

Verified with npm and pnpm: a fresh clone in another folder installs with `npm ci` / `pnpm install --frozen-lockfile` and `reins check` runs ([`scripts/verify/vendor-test.sh`](../scripts/verify/vendor-test.sh), [`vendor-test-pnpm.sh`](../scripts/verify/vendor-test-pnpm.sh)).

> [!WARNING]
> Don't install from a path outside the repo (e.g. `~/reins/.tarballs/…`): the lockfile records that path and CI can't reach it. That's fine for [trying it](try-it.md), not for the team.

1. In reins repo: `pnpm install && pnpm pack:all`.
2. In your repo: copy the three files from `.tarballs/` to `vendor/reins/` and commit them (~70 KB in total).
3. Install them:

   **npm**
   ```bash
   npm install -D ./vendor/reins/*.tgz
   ```

   **pnpm**: add to `pnpm-workspace.yaml` (pnpm doesn't read the `pnpm` field of `package.json` anymore):
   ```yaml
   overrides:
     "@agentreins/core": "file:vendor/reins/agentreins-core-0.3.0.tgz"
   ```
   ```bash
   pnpm add -D ./vendor/reins/agentreins-cli-0.3.0.tgz ./vendor/reins/agentreins-adapter-js-0.3.0.tgz
   ```

   **yarn**: not tested.

4. `npx reins install`, then `npx reins init`. See the [README](../README.md#installation).

**Updating:** pack again, replace the files in `vendor/reins/` (the version in the file name changes with each release), run the same install command, commit. Everyone gets it on their next install.

## Option B (later): an internal registry

Unverified. Two common choices:

| Registry | Notes |
| --- | --- |
| GitHub Packages (npm) | The scope must be the GitHub organization: rename it first with `pnpm rename-scope @acme`. Each developer and CI need a token with `read:packages` in `.npmrc` |
| Verdaccio (self-hosted) | Any scope. Someone has to run and secure the server |

Then `npm publish` from each package folder (never done by an agent), and consumers install with normal version ranges.

## What each repo ends up with

| Path | In git | Who writes it |
| --- | --- | --- |
| `vendor/reins/*.tgz` | yes | you (option A) |
| `.reins/architecture.yml`, `baseline.json` | yes | `reins init`, then people |
| `.reins/policies/`, `skills/`, `agents/`, `templates/`, `review/`, `hooks/`, `doctor.yml`, `notes/` | yes | `reins install`, then people |
| `.reins/.generated.json`, `.claude/`, `AGENTS.md`, `CLAUDE.md` | yes | `reins sync` (and people for `AGENTS.md` outside the notes block) |
| `.claude/` when the repo gitignores it | no | `reins sync --local`, run by package.json's `prepare` (`postinstall` with yarn) on every install ([details](commands.md#reins-sync-reins-notes-reins-scope-reins-impact-reins-resume)) |
| `.husky/pre-commit` or `lefthook.yml` entry | yes | `reins install` |
| `.github/workflows/reins.yml` | yes | `reins install` |
| `.reins/backlog/`, `.reins/progress/`, `.reins/init-report.md` | **no** | the agent, locally |

## Branch protection (the real guarantee)

The pre-commit hook can be skipped. In GitHub → Settings → Branches (or Rulesets) for the main branch:

- Require a pull request before merging, with at least one approval.
- Require status checks to pass: select the **reins** job (it appears after its first run).
- Don't allow bypassing the rules (or limit who can).

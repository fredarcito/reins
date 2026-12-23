# `npx @agentreins/cli`, never `npx reins` (2026-12-22)

The package is `@agentreins/cli`; `reins` is only the command it installs. The rules told every agent to start each task with `npx reins triage`. npx runs the repo's command when it is there; when it is not, it looks on npm for a **package** with that name. In a fresh clone or a new worktree, before anyone installs the dependencies, that package is `reins`, which is not ours: the name was free on 2026-12-22, so anyone could register it and run code on the machine of whoever opens a repo with reins. npx only asks first in a terminal: an agent, a git hook and CI get no question.

| Topic | Decision | Why |
| --- | --- | --- |
| The command in rules, skills, messages, docs, site and the CI workflow | `npx @agentreins/cli <command>` | It is always our package. With the dependencies installed npx runs the repo's own copy, whatever version npm has. Without them, `triage` and `notes` still work (npm's latest version) and `check` stops: it needs the adapter |
| Pre-commit hook | `node_modules/.bin/reins`; without it, the hook stops and says to install the dependencies | A commit is checked with the version the repo pins, and a hook never downloads anything. The Claude Code and Codex hooks already ran this file |
| `reins check` in package.json scripts, `pnpm reins`, `yarn reins` | Unchanged | They only run what the repo has installed |
| An adapter package.json lists but is not installed | The fix is `pnpm install` (or npm, yarn, bun), not `pnpm add -D <adapter>` | In a fresh clone, the old fix made an agent change package.json and the lockfile |
| The one command the AI review's model may run | `npx @agentreins/cli impact *`, in the instructions and in opencode's permission | They must name the same command, or the model loses `impact`; a test compares them |

The cost: to find a package by its name, npx reads the whole dependency tree. Each command takes 0.1 s more than `npx reins` in this repo and 0.6 s more with 1,500 packages (npm 11.12). The hooks don't go through npx.

A repo that already has reins keeps what is its own: the hook in `.reins/hooks/`, the workflow and the `Commands:` line of `AGENTS.md`. The changelog says how to change them. The workflow is the least urgent: it runs after the install step.

Rejected:

- **`npx --no -- reins`**: never downloads, but in a fresh clone it only shows npm's 404, and the `--` is easy to forget: `npx --no reins --version` answers with npm's version, because npx takes `reins` as the value of `--no`.
- **`node_modules/.bin/reins` in the rules**: the fastest, but in a fresh clone the agent gets "no such file" where `npx @agentreins/cli triage` already answers.
- **Only registering `reins` on npm**: still worth doing, since it is what protects the repos with the old texts, but the texts should not depend on it.

#!/bin/bash
# Does an installed reins work with every package manager? For each one: a real install of the packed packages in a small
# repo whose path has a space; `check` and `check --staged` through a pipe; a commit; the agents' notes and session start
# hooks; and the same from a git worktree with no packages, where a commit that breaks a layer must be stopped.
#
# Usage: pnpm pack:all && bash scripts/verify/package-managers.sh <empty-work-dir>
# Needs the network, npm, pnpm and bun. Takes less than a minute.
work=$(cd "$1" && pwd) || exit 2
here=$(cd "$(dirname "$0")/../.." && pwd)
tarballs="$here/.tarballs"
version=$(node -p "require('$here/package.json').version")

try() {
  name=$1
  repo="$work/$name repo"
  mkdir -p "$repo/src/ui" "$repo/src/data" "$repo/.reins/notes" "$repo/.codex" "$repo/.githooks"
  cd "$repo" || return 1
  git init -q -b main; git config user.email test@example.com; git config user.name test
  core="\"@agentreins/core\": \"file:$tarballs/agentreins-core-$version.tgz\""
  case $name in yarn4*) peer=", $core" ;; *) peer="" ;; esac
  echo "{ \"name\": \"app\", \"type\": \"module\", \"private\": true, \"devDependencies\": { \"@agentreins/cli\": \"file:$tarballs/agentreins-cli-$version.tgz\", \"@agentreins/adapter-js\": \"file:$tarballs/agentreins-adapter-js-$version.tgz\"$peer }, \"overrides\": { $core }, \"resolutions\": { $core } }" > package.json
  printf 'node_modules\n.yarn\n.pnp.*\n*.log\n' > .gitignore
  echo 'export const page = 1;' > src/ui/page.js
  echo 'export const rows = 1;' > src/data/rows.js
  printf -- '---\npaths: ["src/data/**"]\n---\n# data\n\n## Purpose\nMARK-NOTE\n' > .reins/notes/data.md
  printf 'version: 1\nadapters: [js]\nlayers:\n  - { name: ui, paths: ["src/ui/**"] }\n  - { name: data, paths: ["src/data/**"] }\nrules:\n  - { id: layer-direction, severity: error }\n' > .reins/architecture.yml
  printf '#!/bin/sh\nsh .reins/hooks/pre-commit.sh\n' > .githooks/pre-commit; chmod +x .githooks/pre-commit
  echo '{}' > .codex/config.json
  reins="npx --no-install reins"
  case $name in
    npm) npm install --no-audit --no-fund ;;
    bun) bun install ;;
    bun-isolated) bun install --linker isolated ;;
    yarn1) npx -y yarn@1 install ;;
    yarn4-node-modules) echo 'nodeLinker: node-modules' > .yarnrc.yml; touch yarn.lock; npx -y @yarnpkg/cli-dist@4 install ;;
    yarn4-pnp) echo 'nodeLinker: pnp' > .yarnrc.yml; touch yarn.lock; npx -y @yarnpkg/cli-dist@4 install; reins="npx -y @yarnpkg/cli-dist@4 reins" ;;
    pnpm) printf 'overrides:\n  "@agentreins/core": "file:%s"\n' "$tarballs/agentreins-core-$version.tgz" > pnpm-workspace.yaml; pnpm install ;;
  esac > install.log 2>&1 || { echo "FAIL $name: install (see $repo/install.log)"; return 1; }
  git add -A
  $reins install > setup.log 2>&1 < /dev/null
  git add -A
  failed=""
  expect() { if [ "$2" != "$3" ]; then failed="$failed · $1: $2, not $3"; fi; }
  $reins check 2>&1 | cat > check.log; expect "check | cat" "${PIPESTATUS[0]}" 0
  $reins check --staged 2>&1 | cat > staged.log; expect "check --staged | cat" "${PIPESTATUS[0]}" 0
  git config core.hooksPath "$repo/.githooks"
  git commit -qm start > commit.log 2>&1; expect "commit" $? 0
  hooks "$repo"
  apart="$work/$name apart"
  git worktree add -q "$apart" -b apart; cd "$apart" || return 1
  hooks "$apart"
  echo 'export const more = 1;' > src/data/more.js; git add -A
  git commit -qm good > "$repo/good.log" 2>&1; expect "commit in a worktree" $? 0
  echo "import '../ui/page.js';" > src/data/bad.js; git add -A
  git commit -qm bad > "$repo/bad.log" 2>&1; expect "bad commit in a worktree" $? 1
  expect "it names the rule" "$(grep -c layer-direction "$repo/bad.log")" 1
  if [ -n "$failed" ]; then echo "FAIL $name$failed"; return 1; fi
  echo "pass $name"
}

# The commands as sync wrote them, run as each agent does.
hooks() {
  for file in .claude/settings.json .codex/hooks.json; do
    for event in PreToolUse SessionStart; do
      command=$(node -p "JSON.parse(require('fs').readFileSync('$file', 'utf8')).hooks.$event[0].hooks[0].command")
      call="{ \"session_id\": \"$file-$1\", \"hook_event_name\": \"$event\", \"source\": \"startup\", \"cwd\": \"$1\", \"tool_name\": \"Bash\", \"tool_input\": { \"command\": \"cat src/data/rows.js\" } }"
      case $file in .claude*) project=$1 ;; *) project="" ;; esac
      answer=$(echo "$call" | CLAUDE_PROJECT_DIR="$project" sh -c "$command" 2>&1); status=$?
      expect "$file $event in $1" "$status" 0
      case $event in
        PreToolUse) expect "the note, $file in $1" "$(echo "$answer" | grep -c MARK-NOTE)" 1 ;;
        *) expect "$file starts in $1" "$(echo "$answer" | grep -c 'could not start')" 0 ;;
      esac
    done
  done
}

running=()
for manager in npm pnpm bun bun-isolated yarn1 yarn4-node-modules yarn4-pnp; do try $manager & running+=($!); done
result=0
for job in "${running[@]}"; do wait "$job" || result=1; done
exit $result

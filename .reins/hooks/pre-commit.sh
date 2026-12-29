#!/bin/sh
# reins: check the architecture of what is about to be committed. Called by .husky/pre-commit, lefthook or overcommit.
# Runs the copy installed in the repo, never npx: without an install, npx would download a package and run it.
# Bypassable with --no-verify; CI is the real guarantee. `reins sync` updates this file while nobody edits it.
if ! staged=$(git diff --cached --name-only --diff-filter=d); then
  echo "git could not list the staged files, so they were not checked." >&2
  exit 1
fi
[ -z "$staged" ] && exit 0
reins=node_modules/.bin/reins
# A git worktree usually has no packages of its own: it runs the reins of the main checkout.
[ -x "$reins" ] || reins="$(cd "$(git rev-parse --git-common-dir)/.." && pwd)/node_modules/.bin/reins"
if [ ! -x "$reins" ]; then
  echo "reins is not installed here (node_modules/.bin/reins is missing), so the staged files were not checked." >&2
  echo "Fix: install the repo's dependencies, then commit again." >&2
  exit 1
fi
# A git app that was not opened from a terminal may not have Node in its PATH: look where its installers put it.
if ! command -v node >/dev/null 2>&1; then
  for folder in "$HOME/.volta/bin" "$HOME/.local/share/mise/shims" "$HOME/.asdf/shims" \
    "$HOME/.local/share/fnm/aliases/default/bin" "$HOME/Library/Application Support/fnm/aliases/default/bin" \
    "${NVM_DIR:-$HOME/.nvm}"/versions/node/*/bin /opt/homebrew/bin /usr/local/bin; do
    if "$folder/node" -e 'process.exit(parseInt(process.versions.node) < 22 ? 1 : 0)' 2>/dev/null; then
      PATH="$folder:$PATH"
      export PATH
      break
    fi
  done
fi
if ! command -v node >/dev/null 2>&1; then
  echo "This git app can't find Node 22 or later, so the staged files were not checked." >&2
  echo "Fix: commit from a terminal, or add Node's folder to the PATH your git app gives to hooks (Husky reads ~/.config/husky/init.sh)." >&2
  exit 1
fi
"$reins" check --staged && exit 0
status=$?
# 2: reins could not run. The usual reason after a pull is an install from before this file.
if [ "$status" = 2 ] && ! "$reins" check --help 2>/dev/null | grep -q -e --staged; then
  echo "The reins installed here is older than this repo's hook, so the staged files were not checked." >&2
  echo "Fix: install the repo's dependencies, then commit again." >&2
fi
exit "$status"

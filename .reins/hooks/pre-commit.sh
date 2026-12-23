#!/bin/sh
# reins: check the architecture of the staged files. Called by .husky/pre-commit, lefthook or overcommit.
# Runs the copy installed in the repo, never npx: without an install, npx would download a package and run it.
# Bypassable with --no-verify; CI is the real guarantee.
files=$(git diff --cached --name-only --diff-filter=ACMR | tr '\n' ',' | sed 's/,$//')
[ -z "$files" ] && exit 0
reins=node_modules/.bin/reins
if [ ! -x "$reins" ]; then
  echo "reins is not installed here ($reins is missing), so the staged files were not checked." >&2
  echo "Fix: install the repo's dependencies, then commit again." >&2
  exit 1
fi
exec "$reins" check --files "$files"

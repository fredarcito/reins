---
name: release
description: "Prepare a new npm release of reins: bump the five packages' version, turn the CHANGELOG's Unreleased section into the release, run the checks and the dry run, then hand the publish to the person and verify it. Use it when the person asks to release, publish, cut a version or ship to npm."
---
# Release reins

The steps and their reasons are in `docs/publishing.md`; this skill runs them in order. Never run `npm publish` or `pnpm publish` without `--dry-run` (`AGENTS.md`): the person publishes, with their 2FA code. Never use `--no-verify`.

1. Check where you start: branch `main`, clean working tree, up to date with `origin/main` (`git fetch` first), and a `## Unreleased` section in `CHANGELOG.md` with at least one item. Anything missing → say what and stop.
2. Propose the version from the current one (root `package.json`): minor when Unreleased adds something (a command, a skill, an option), patch when it only fixes. Show the Unreleased items and the number, and wait for the person's OK.
3. Write the release:
   - `"version"` in `package.json`, `packages/core`, `packages/cli`, `packages/adapters/js`, `packages/adapters/rails` and `packages/adapters/rust` (their `package.json`), all the same number;
   - in `CHANGELOG.md`, `## Unreleased` becomes `## 0.x.y · <today, YYYY-MM-DD>`, followed by a one-paragraph summary and the update block, like the previous release: `npx @agentreins/cli update`, plus any command a change asks for (`npx @agentreins/cli install --review`, say).
   Show the diff.
4. Run `pnpm install && pnpm lint && pnpm test && pnpm self-check`. A failure → show it and stop.
5. Show the commit message `release 0.x.y` and, with the person's OK, commit everything (`git commit -am`).
6. Run `pnpm -r publish --dry-run --access public` and show the five packages and their version.
7. Hand over the publish: the person runs `pnpm -r publish --access public` and types the 2FA code. It fails with 404 → give them the tarball commands from `docs/publishing.md` ("If `pnpm -r publish` fails with 404") with the real version, in order; one fails halfway → they continue from it.
8. When they say it is published, verify it: `npm view @agentreins/<package>@0.x.y version --prefer-online` for `core`, `adapter-js`, `adapter-rails`, `adapter-rust` and `cli`, and `npm view @agentreins/cli@0.x.y dependencies --prefer-online` shows the real version, not `workspace:`. One is missing → say which, give its publish command, and don't tag.
9. With the person's OK: `git tag -a v0.x.y -m "Release v0.x.y"`, then `git push --atomic origin main v0.x.y` (both or neither). Pushing the tag is what creates the GitHub release (`.github/workflows/release.yml`), in a run that starts a few seconds later: wait for it (`gh run list --workflow release.yml --limit 10 --json databaseId,headBranch`, the run whose `headBranch` is `v0.x.y`; none yet → list again a few seconds later; then `gh run watch <id> --exit-status`), then check `gh release view v0.x.y`. It fails when the CHANGELOG has no section for the version: add the section, commit and push it, then create the release by hand from it: `node scripts/release-notes.mjs 0.x.y > notes.md && gh release create v0.x.y --title V0.x.y --notes-file notes.md --verify-tag`. Never move the tag: it points at what npm has.
10. Tell the person: the version, the five packages on npm, the tag pushed, the GitHub release, and what was not verified (installing it in a fresh folder, "Check it as a user" in `docs/publishing.md`).

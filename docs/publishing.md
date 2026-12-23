# Publishing to npm

Five packages, published together with the same version:

| Package | What it is |
| --- | --- |
| `@agentreins/cli` | The CLI and the `reins` command |
| `@agentreins/core` | Rules, config, reports, adapter contract. A dependency of the CLI |
| `@agentreins/adapter-js` | JavaScript/TypeScript adapter. Peer of `@agentreins/core` |
| `@agentreins/adapter-rails` | Ruby on Rails adapter (since 0.14.0). Peer of `@agentreins/core` |
| `@agentreins/adapter-rust` | Rust adapter (since 0.18.0). Peer of `@agentreins/core` |

Users install them with:

```bash
npm install -D @agentreins/cli @agentreins/adapter-js
```

## First time

1. The npm organization **`agentreins`** exists (created 2026-11-04, free plan). To publish, your npm user must be a member with publish rights.
2. Log in on this machine: `npm login` (2FA is required to publish).

## Every release

Or ask your agent to release (`/reins-release` in Claude Code, the repo's skill in `.reins/skills/release/`): it runs these steps, stops for your OK at the version, the commit and the tag, hands you the publish with your 2FA code, and then checks the five packages on npm.

```bash
# 1. Bump "version" in the root package.json, packages/core, packages/cli and every packages/adapters/* (same number) and in CHANGELOG.md
# 2. Check everything and commit
pnpm install && pnpm lint && pnpm test && pnpm self-check
git commit -am "release 0.x.y"

# 3. Rehearse: shows what would be published, uploads nothing
pnpm -r publish --dry-run --access public

# 4. Publish (asks for the 2FA code)
pnpm -r publish --access public

# 5. Tag the release commit (annotated, like every previous release) and push it
git tag -a v0.x.y -m "Release v0.x.y"
git push --atomic origin main v0.x.y
```

Tag after publishing, not before: if the publish fails and you fix something, the tag still points at what was published.

Pushing the tag creates the GitHub release (`.github/workflows/release.yml`): titled `V0.x.y`, with `# Changelog` and the version's `## 0.x.y · <date>` section of `CHANGELOG.md` as its notes (`scripts/release-notes.mjs`). Without the tag on GitHub there is no release, so don't skip the push. `--atomic` pushes both or neither: without it GitHub can take the tag and refuse `main` (when `main` moved meanwhile), and the release would point at a commit `main` lacks. A release that already exists is left alone. A version with no CHANGELOG section fails the run and creates nothing; re-running the run or pushing the tag again won't help, so add the section, commit and push it, then create the release by hand from it: `node scripts/release-notes.mjs 0.x.y > notes.md && gh release create v0.x.y --title V0.x.y --notes-file notes.md --verify-tag`. Never move the tag: it points at what npm has.

`pnpm -r publish`:

- publishes in dependency order: `@agentreins/core`, the adapters (`adapter-js`, `adapter-rails`, `adapter-rust`), then `@agentreins/cli`;
- replaces every `workspace:^` with the real version;
- runs each package's `prepack`, which copies `LICENSE` (and, for the CLI, `templates/`) into the package;
- requires a clean working tree on `main`.

A published version can't be replaced: if something is wrong, publish a new patch version.

## If `pnpm -r publish` fails with 404

`Failed to publish package @agentreins/core@… (status 404 Not Found)` while `npm whoami` shows your user and `npm org ls agentreins` shows you as owner means the request reached npm without your token. It happened with pnpm 12.11 (run through corepack) for 0.21.0, while npm itself was logged in. Publish the packed tarballs with npm instead: `pnpm pack` already replaced every `workspace:^` with the real version.

```bash
node scripts/pack.mjs   # writes .tarballs/*.tgz from the current commit

# dependency order: core, the adapters, then the CLI (npm asks for the 2FA code, or add --otp=123456)
npm publish .tarballs/agentreins-core-0.x.y.tgz --access public
npm publish .tarballs/agentreins-adapter-js-0.x.y.tgz --access public
npm publish .tarballs/agentreins-adapter-rails-0.x.y.tgz --access public
npm publish .tarballs/agentreins-adapter-rust-0.x.y.tgz --access public
npm publish .tarballs/agentreins-cli-0.x.y.tgz --access public

# check: every package at the new version, and the CLI depending on it (not on workspace:)
npm view @agentreins/cli@0.x.y dependencies --prefer-online
```

If one fails halfway, the ones before it are already published: continue from the one that failed. Then tag as in step 5.

## Check it as a user

```bash
mkdir /tmp/reins-try && cd /tmp/reins-try && npm init -y
npm install -D @agentreins/cli @agentreins/adapter-js
npx @agentreins/cli --help
```

## Try a build before publishing

`setup` can install `pnpm pack` tarballs instead of npm's versions, so a person or an agent tries the release candidate end to end in a real repo:

```bash
mkdir -p /tmp/reins-packs
for p in packages/core packages/cli packages/adapters/js packages/adapters/rails packages/adapters/rust; do (cd $p && pnpm pack --pack-destination /tmp/reins-packs); done
cd <a repo to try it in>
REINS_PACKAGES_FROM=/tmp/reins-packs node <this repo>/packages/cli/src/bin.js setup
```

The packages go in as `file:` dependencies at this CLI's version; `git checkout package.json <lockfile>` afterwards before anything is committed.

## Later

- Publish from GitHub Actions with `--provenance`, so npm shows that each version was built from this repository.
- Once published, the tarball instructions ([`team-install.md`](team-install.md)) become the fallback for offline or internal installs.

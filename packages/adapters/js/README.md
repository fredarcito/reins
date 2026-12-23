# @agentreins/adapter-js

The JavaScript/TypeScript adapter of [**reins**](https://www.npmjs.com/package/@agentreins/cli): it reads the import graph of Vite + React, Next, React Native, Expo and Node server projects so `reins check` can enforce your architecture.

## Install

**Let your agent do it.** Paste this into your coding agent (Claude Code, Codex, Cursor or any other), from the root of your project; it runs every command and asks for your OK on each decision ([what it does](https://github.com/fredarcito/reins/blob/main/docs/install-with-an-agent.md)):

```text
Install reins in this project. Follow https://raw.githubusercontent.com/fredarcito/reins/main/docs/install-with-an-agent.md
```

**Or by hand:** install it next to the CLI, in the root of your project (Node.js 22 or newer):

```bash
npm install -D @agentreins/cli @agentreins/adapter-js
# pnpm add -D @agentreins/cli @agentreins/adapter-js
# yarn add -D @agentreins/cli @agentreins/adapter-js

npx @agentreins/cli install
npx @agentreins/cli init
```

You never import this package yourself: the `reins` command finds it from `adapters: [js]` in `.reins/architecture.yml`.

## Supported projects

| Preset | Project | Detected from |
| --- | --- | --- |
| `vite-react` | Vite + React single page app | `vite.config.*` |
| `next-app` | Next.js, app router | `next.config.*` and an `app/` folder |
| `next-pages` | Next.js, pages router | `next.config.*` and a `pages/` folder |
| `inertia-react` | Vite frontend inside a Rails app ([Inertia](https://inertia-rails.dev)), code in `app/frontend` or `app/javascript` | `vite.config.*` next to a `Gemfile` and `config/application.rb`. Use it with [`@agentreins/adapter-rails`](https://www.npmjs.com/package/@agentreins/adapter-rails) |
| `react-native` | React Native app (React Native CLI, or Expo with React Navigation) | `react-native` or `expo` in `package.json` |
| `expo-router` | Expo app with Expo Router: every file under `app/` is a route | `expo-router` in `package.json` |
| `node-api` | Node.js server: routes > controllers > services > data > shared | `express`, `fastify`, `koa`, `hono`, `@hapi/hapi` or `restify` in `package.json` |
| `nest` | NestJS server: layers from file names (`*.module.ts` > `*.controller.ts` > `*.service.ts` > `*.entity.ts`, DTOs), one domain per module folder | `@nestjs/core` in `package.json` |

Plain JS/JSX or TypeScript, with or without `src/`, single package or monorepo workspaces. `reins init` detects the preset; force one with `reins init --preset <name>`.

## What it does

- **Reads imports** with [dependency-cruiser](https://github.com/sverweij/dependency-cruiser): static, dynamic (`import()`) and type-only imports, each tagged so rules can treat them differently (`ignore_kinds` in `architecture.yml`).
- **Resolves aliases** such as `@/` from `jsconfig.json`/`tsconfig.json` (`paths`, `baseUrl`, following `extends` and `references`) and from `vite.config` `resolve.alias`. Config files are read as text, never executed.
- **Reads re-export barrels** (`components/index.js`) and reports what each importer really uses through them, so `reins init` can tell which domain owns a folder and `reins impact` can count importers behind a barrel as consumers of the real file. The import graph alone would make every importer use everything behind a barrel.
- **Warns about imports of your own code it can't resolve**, so a broken alias doesn't turn into a silently green check. It also notices an alias it doesn't know, when no `package.json` declares such a package and the path is the one of a file of the repo (`@ui/Button`). If `tsconfig.json` names a config that is not there (`.nuxt/tsconfig.json`), the warning says so: generate it first, in CI too.
- **Knows framework entry points** (Next's `page`, `layout`, `route`..., Vite's `main`, React Native's `index.js` and `App`, every Expo Router route, a server's `index`/`server`/`main`, scripts and migrations), so they are never reported as orphans.
- **React Native platform files**: `import Button from './Button'` reaches `Button.ios.tsx`, `Button.android.tsx`, `Button.native.tsx`, `Button.web.tsx` and `Button.tsx`, whichever exist, so every platform's code is checked and none looks like an orphan. The native projects in `ios/` and `android/` are skipped. Aliases declared only in `babel-plugin-module-resolver` are not read, and the warning about imports says so: declare them in `tsconfig.json`/`jsconfig.json` `paths` too.
- **Monorepos**: workspace packages resolve, including packages that only declare `exports` and symlinked workspaces. When a `package.json` points to the build (`dist/`), the import is followed to its source, built or not; when nothing tells which file that is, `check` says so: add a `"source"` condition to its `exports`.
- **Copies of the repo** (`prepareCheckout`), for the pull request map (the merge base) and the pre-commit hook (what is staged): links `node_modules` into the copy entry by entry, so workspace packages resolve to the copy's code and nothing is installed (pnpm, npm and yarn `node_modules` layouts; Yarn PnP gets a warning). A config with aliases that a tool generates and git ignores (`.nuxt/tsconfig.json`) is linked too.
- **Links that leave the repo**: a file reached through one keeps the link's name, so it belongs to its layer. A package linked with `npm link` counts as any other package.
- **Scans the whole repo** except `node_modules`, `.git`, `.reins`, what a framework generates (`.next`, `.nuxt`, `.svelte-kit`, `.wxt`), build output (`dist`, `build`, `out`, `.output`, `coverage`, `.turbo`, `.vercel`, `.cache`, `storybook-static`) and what `ignore` leaves out; layers decide what matters. A folder that is left out whole (`legacy/**`) is not even opened.
- **Presets** give `reins init` a starting plan: layers (`app` > `features` > `components` > `shared`) and domains from `features/*` or `modules/*`, or from route folders when there are none. Route groups (`(main)`) are looked through, and the import graph decides which folders join each route (`components/pages/dashboard/` joins `routes/dashboard/`). A one-file route is a domain only when it owns a folder elsewhere, and one-file routes sharing a feature folder only they use become one domain.
- **Optional rule `next-server-client`**: a `'use client'` file must not reach, directly or through its imports, a module that imports `server-only` or `next/headers`.

## TypeScript

TypeScript projects use the `typescript` package they already have; it is an optional peer dependency. If the project has `.ts`/`.tsx` files and `typescript` is missing, `reins check` stops with an error instead of skipping those files.

## Learn more

- [Project site](https://fredarcito.github.io/reins/)
- [reins documentation](https://github.com/fredarcito/reins#readme)
- [How the JS adapter reads your project](https://github.com/fredarcito/reins#how-the-js-adapter-reads-your-project)
- [Writing an adapter for another language](https://github.com/fredarcito/reins/blob/main/docs/adapter-contract.md)

## License

MIT

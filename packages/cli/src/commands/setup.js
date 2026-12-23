// reins setup: the installer. Run once with `npx @agentreins/cli setup` in a repo without reins: it finds the stack,
// shows what it will do and asks, installs the packages (and a git hook manager when the repo has none), then runs
// the repo's own `reins install` and `reins init`. Besides `update`, the only command that installs packages.
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { guessAdapterNames, candidates } from '../adapter.js';
import { ARCHITECTURE_FILE, CliError, LOCKFILES, PACKAGE_MANAGERS, addDevCommand, detectPackageManager, execBinCommand, isGitRepo } from '../context.js';
import { readText } from '../project.js';
import { setupBanner, style } from '../prompt.js';
import { PROVIDERS } from '../install-review.js';
import { pkg as cliPkg, SCOPE } from '../scope.js';
import { OVERCOMMIT_FILE, overcommitActive, overcommitInstallText, overcommitSignCommands, overcommitSignText } from './install.js';

export const options = {
  yes: { type: 'boolean', short: 'y' },
  'dry-run': { type: 'boolean' },
  'skip-hook-tool': { type: 'boolean' },
  review: { type: 'string' },
  adapters: { type: 'string' },
  'package-manager': { type: 'string' },
};

export const help = `Usage: npx @agentreins/cli setup [--yes] [--dry-run] [--skip-hook-tool] [--adapters js,rust] [--package-manager pnpm]
                                [--review anthropic|openrouter|openai|google|groq]

Sets reins up in this repo. In a terminal it asks a few questions with what it found already selected:
Enter accepts, the arrow keys change it.
  1. finds the stack (JavaScript/TypeScript, Rails, Rust, Tauri) and the package manager (package.json's
     "packageManager" field, else the lockfile); asks which languages and which package manager
  2. installs @agentreins/cli and the adapters it needs (and typescript when the repo has a tsconfig.json
     but not the package); creates a package.json first when there is none (Rails, Rust)
  3. when the repo has no git hook manager, asks for one (husky, lefthook or none; husky recommended for
     repos with JavaScript code, Tauri included; lefthook for Rails or Rust alone), so the check runs before
     each commit; both turn on for every clone through package.json's prepare script
  4. asks whether to review every pull request with AI (not now by default: it costs per push and needs a
     provider key; a provider turns it on with reins install --review and offers to add the key with
     gh secret set, which asks for it hidden)
  5. shows the steps and asks to go ahead, then runs reins install and reins init
Then your agent reviews the drafted plan with you and fills in the module notes.

--yes             accept what it found without asking (agents, scripts)
--dry-run         show the plan and change nothing
--skip-hook-tool  don't install a git hook tool (only CI runs the check)
--adapters        the languages to set up, comma-separated (js, rails, rust); skips that question
--package-manager npm, pnpm, yarn or bun; skips that question
--review          turn on the AI review with this provider; skips that question (without it, --yes leaves it off)`;

const VITE_CONFIG = /^vite\.config\.(js|mjs|cjs|ts|mts|cts)$/;
const LEFTHOOK_FILES = ['lefthook.yml', 'lefthook.yaml', '.lefthook.yml', '.lefthook.yaml'];

/** How the plan names each adapter's language. */
const LANGUAGE_LABELS = { js: 'JavaScript/TypeScript', rails: 'Ruby on Rails', rust: 'Rust' };

/** The files that show each language, as the plan names them. */
function languageSource(root, name) {
  if (name === 'rails') return 'Gemfile, config/application.rb';
  if (name === 'rust') return existsSync(path.join(root, 'Cargo.toml')) ? 'Cargo.toml' : 'src-tauri/Cargo.toml';
  return 'package.json';
}

/** Turns --adapters and --package-manager into choices, refusing names setup doesn't know. */
export function parseChoices(values) {
  const choices = {};
  if (values.adapters !== undefined) {
    const names = [...new Set(String(values.adapters).split(',').map((name) => name.trim()).filter(Boolean))];
    const unknown = names.filter((name) => !LANGUAGE_LABELS[name]);
    if (!names.length || unknown.length) throw new CliError(`--adapters takes ${Object.keys(LANGUAGE_LABELS).join(', ')}, comma-separated${unknown.length ? ` (unknown: ${unknown.join(', ')})` : ''}.`);
    choices.adapters = names;
  }
  if (values['package-manager'] !== undefined) {
    if (!PACKAGE_MANAGERS.includes(values['package-manager'])) throw new CliError(`--package-manager takes ${PACKAGE_MANAGERS.join(', ')}.`);
    choices.packageManager = values['package-manager'];
  }
  return choices;
}

/**
 * @typedef {{ name: 'husky' | 'lefthook', existing: boolean } | { name: 'overcommit', existing: true } | null} HookManager
 * @typedef {{ overcommitActive: boolean, packageManager: string, packageManagerSource: string, lockfileConflicts: string[], createPackageJson: boolean,
 *   adapters: string[], adapterSources: Record<string, string>, packages: string[], typescript: boolean,
 *   hookManager: HookManager, addHookManager: 'husky' | 'lefthook' | null }} SetupPlan
 */

/** @param {string} root */
function readPackageJson(root) {
  const text = readText(root, 'package.json');
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new CliError(`package.json is not valid JSON: ${error.message}`);
  }
}

/** The hook manager the repo already uses, or null. */
function existingHookManager(root, dependencies) {
  if (LEFTHOOK_FILES.some((file) => existsSync(path.join(root, file))) || dependencies.lefthook) return { name: 'lefthook', existing: true };
  if (existsSync(path.join(root, '.husky')) || dependencies.husky) return { name: 'husky', existing: true };
  if (existsSync(path.join(root, '.overcommit.yml'))) return { name: 'overcommit', existing: true };
  return null;
}

/**
 * What setup would do in `root`. Pure apart from reading files, so tests and --dry-run share it.
 * @param {string} root
 * @param {{ adapters?: string[], packageManager?: string, packagesFrom?: string }} [choices] the person's corrections
 *   (--adapters, --package-manager); `packagesFrom`, a folder of `pnpm pack` tarballs to install instead of npm's
 *   (REINS_PACKAGES_FROM, to try a build before it is published: docs/publishing.md)
 * @returns {SetupPlan}
 */
export function planSetup(root, choices = {}) {
  const manifest = readPackageJson(root);
  const dependencies = { ...manifest?.dependencies, ...manifest?.devDependencies };
  let adapters = choices.adapters ?? guessAdapterNames(root);
  // A Rails app's package.json often holds only tooling: its JavaScript is checked when Vite builds a frontend.
  if (!choices.adapters && adapters[0] === 'rails' && !readdirSync(root).some((file) => VITE_CONFIG.test(file))) adapters = adapters.filter((name) => name !== 'js');
  if (!adapters.length) {
    throw new CliError('No supported language found here (looked for package.json, Gemfile + config/application.rb, Cargo.toml, src-tauri/Cargo.toml). reins reads JavaScript/TypeScript, Ruby on Rails and Rust; name them with --adapters if they are somewhere else.');
  }
  const adapterSources = Object.fromEntries(adapters.map((name) => [name, choices.adapters ? 'chosen with --adapters' : languageSource(root, name)]));
  const detected = detectPackageManager(root);
  const pm = choices.packageManager ?? detected.name;
  const packageManagerSource = choices.packageManager ? 'chosen with --package-manager' : detected.source;
  const lockfileConflicts = choices.packageManager ? [] : detected.conflicts;
  const typescript = adapters.includes('js') && existsSync(path.join(root, 'tsconfig.json')) && !dependencies.typescript;
  const hookManager = existingHookManager(root, dependencies);
  // A repo with JavaScript code (Tauri, Rails with Vite too) already runs `npm install`, which runs husky's prepare
  // script; without JavaScript, lefthook is one binary its team can also get from brew, gem or cargo.
  const addHookManager = hookManager ? null : adapters.includes('js') ? 'husky' : 'lefthook';
  const version = `@^${cliPkg.version}`;
  // The adapters' peer dependency: strict package managers (Yarn PnP) don't let the CLI's own copy stand in for it
  // `pnpm pack` names a tarball after the package: @agentreins/cli 0.29.0 → agentreins-cli-0.29.0.tgz
  const spec = (name) => (choices.packagesFrom ? `file:${path.resolve(choices.packagesFrom, `${name.replace(/^@/, '').replace('/', '-')}-${cliPkg.version}.tgz`)}` : `${name}${version}`);
  const packages = [spec(cliPkg.name), spec(`${SCOPE}/core`), ...adapters.map((name) => spec(candidates(name)[0])), ...(typescript ? ['typescript'] : [])];
  return { overcommitActive: hookManager?.name === 'overcommit' && overcommitActive(root), packageManager: pm, packageManagerSource, lockfileConflicts, createPackageJson: manifest === null, adapters, adapterSources, packages, typescript, hookManager, addHookManager };
}

/** What setup found and where, for --dry-run and --yes (in a terminal the questions show it instead). */
function describeFound(plan) {
  const rows = [
    ...plan.adapters.map((name) => [LANGUAGE_LABELS[name], plan.adapterSources[name]]),
    [`package manager: ${plan.packageManager}`, plan.packageManagerSource],
  ];
  const width = Math.max(...rows.map(([label]) => label.length));
  return [
    'Found:',
    ...rows.map(([label, source]) => `  ${label.padEnd(width)}  (${source})`),
    ...(plan.lockfileConflicts.length
      ? [`  The repo also has ${plan.lockfileConflicts.join(', ')}: using ${plan.packageManager}. If the team uses another one, run setup with --package-manager <name>.`]
      : []),
  ];
}

/**
 * The steps setup will run, for the person to say yes or no.
 * @param {string} root @param {SetupPlan} plan
 * @param {{ hookTool: 'husky' | 'lefthook' | null, offered?: boolean, review?: string | null }} choices the hook tool to
 *   install (with `offered`, --dry-run: only offered, not decided yet) and the AI review's provider, if any
 */
function describeSteps(root, plan, { hookTool, offered = false, review = null }) {
  const [installCmd, installArgs] = addDevCommand(root, plan.packageManager, [...plan.packages, ...(hookTool && !offered ? [hookTool] : [])]);
  const lines = [
    'reins setup will:',
    ...(plan.createPackageJson ? ['  - create a package.json (reins is a Node tool; Ruby and Rust are not needed to run it)'] : []),
    `  - install: ${installCmd} ${installArgs.join(' ')}`,
    ...(hookTool && !offered ? [`  - turn the ${hookTool} hooks on, so the check runs before each commit`] : []),
    '  - wire it: a pre-commit hook, a GitHub workflow, AGENTS.md and a .reins/ folder (reins install; overwrites nothing)',
    ...(review ? [`  - turn on the AI review of pull requests with ${REVIEW_LABELS[review]} (reins install --review: .reins/review/config.yml and a step in the workflow)`] : []),
    '  - draft the plan: .reins/architecture.yml, the baseline and one note per area (reins init)',
  ];
  if (plan.hookManager?.name === 'overcommit') {
    lines.push('', `Git hooks: overcommit, already in the repo. reins install adds a "Reins" PreCommit hook to ${OVERCOMMIT_FILE}; overcommit runs a changed file only once it is signed, so each teammate runs \`${overcommitSignText(root)}\` once after pulling it${plan.overcommitActive ? ' (setup signs it here)' : ''}.`);
  }
  else if (plan.hookManager) lines.push('', `Git hooks: ${plan.hookManager.name}, already in the repo.`);
  else if (offered) lines.push('', `Git hooks: the repo has no hook manager. Setup can also install ${plan.addHookManager}, so the check runs before each commit; without it only CI runs it.`);
  else if (!hookTool) lines.push('', 'Git hooks: none, so only CI runs the check.');
  return lines;
}

/** The languages to pick from: all three, with the ones found selected and where they were found. */
function languageChoices(plan) {
  return Object.entries(LANGUAGE_LABELS).map(([value, label]) => ({ value, label, hint: plan.adapterSources[value] ?? '', selected: plan.adapters.includes(value) }));
}

/** The package managers to pick from, the one found selected; the others whose lockfile is in the repo say so. */
function packageManagerChoices(root, plan) {
  return PACKAGE_MANAGERS.map((value) => {
    const lockfile = LOCKFILES.find(([manager, file]) => manager === value && existsSync(path.join(root, file)))?.[1];
    const hint = value === plan.packageManager ? plan.packageManagerSource : lockfile ? `${lockfile} is here too` : '';
    return { value, label: value, hint, selected: value === plan.packageManager };
  });
}

/** The hook tools to pick from: the one that fits the stack first. */
function hookToolChoices(plan) {
  const reasons = { husky: 'the usual choice in a repo with JavaScript code', lefthook: 'one binary, for repos without JavaScript code' };
  const recommended = plan.addHookManager;
  const other = recommended === 'husky' ? 'lefthook' : 'husky';
  return [
    { value: recommended, label: recommended, hint: `recommended: ${reasons[recommended]}`, selected: true },
    { value: other, label: other, hint: reasons[other] },
    { value: 'none', label: 'none', hint: 'only CI runs the check' },
  ];
}

/** How the review question names each provider. */
const REVIEW_LABELS = { anthropic: 'Anthropic', openrouter: 'OpenRouter', openai: 'OpenAI', google: 'Google', groq: 'Groq' };

/** What each provider brings, before its key. */
const REVIEW_HINTS = { anthropic: 'Claude Haiku, about $0.03 per push · ', openrouter: 'one key, many models; Claude Haiku at the same price · ' };

/** The AI review's providers to pick from, "Not now" selected: it costs per push and needs a key, so it is opt-in. */
function reviewChoices() {
  return [
    { value: 'none', label: 'Not now', hint: 'later: npx @agentreins/cli install --review', selected: true },
    ...Object.entries(PROVIDERS).map(([value, { key }]) => ({
      value,
      label: REVIEW_LABELS[value] ?? value,
      hint: `${REVIEW_HINTS[value] ?? ''}needs ${key}`,
    })),
  ];
}

/**
 * Asks to store the review's key as a GitHub Actions secret with `gh secret set`: gh asks for the key itself, hidden,
 * so it never passes through reins. Not fatal: without gh, a login or a GitHub remote, it says how to do it by hand.
 */
async function offerReviewSecret(ctx, key) {
  const answer = ctx.choose
    ? await ctx.choose(`Add ${key} to this repo's GitHub secrets now? gh asks for it, hidden`, [
        { value: 'yes', label: 'Yes', hint: `gh secret set ${key}`, selected: true },
        { value: 'later', label: 'Later' },
      ])
    : 'later';
  if (answer === 'yes') {
    ctx.out(`\n> gh secret set ${key}`);
    try {
      ctx.exec('gh', ['secret', 'set', key], { cwd: ctx.root });
      return true;
    } catch (error) {
      ctx.out(`Could not add the secret (${error.message}).`);
    }
  }
  return false;
}

/** Who runs reins check on a commit, by the state of the pre-commit hook in this clone. */
const COMMIT_CHECKS = {
  active: () => 'The pre-commit hook runs reins check; CI runs it again on the pull request.',
  'overcommit-off': ({ install, sign }) => `CI runs reins check on the pull request. For the pre-commit hook too: ${install}, then ${sign}.`,
  none: () => 'No git hook here, so CI runs reins check on the pull request.',
};

/**
 * What to do after setup, as the person will do it: open their agent and ask, one step at a time. Each agent step
 * names the Claude Code skill and the sentence that does the same with any other agent.
 * @param {{ missingKey?: string | null, hook?: 'active' | 'overcommit-off' | 'none', overcommit?: { install: string, sign: string } }} [state]
 *   the AI review's key when it still has to be added to GitHub; whether a pre-commit hook runs the check in this clone
 *   (`overcommit-off`: wired in .overcommit.yml, but overcommit is not installed here; `overcommit` says how to turn it on)
 */
export function nextSteps({ missingKey = null, hook = 'active', overcommit = { install: '', sign: '' } } = {}) {
  const { bold, brand, cyan, dim } = style;
  const step = (number, action, ...details) => [`  ${brand(number)}  ${action}`, ...details.map((line) => `     ${line}`), ''];
  const agentStep = (number, skill, what, sentence) =>
    step(number, `${bold('Run')} ${cyan(skill)} ${bold('in Claude Code')}`, dim(what), `${dim('Other agents, ask:')} ${cyan(`"${sentence}"`)}`);
  return [
    '',
    `${style.green('✔')} ${bold('reins is set up.')} ${dim('Nothing is committed yet.')}`,
    '',
    'Next, open your coding agent in this repo and do these in order. It proposes, you decide:',
    '',
    ...agentStep('1', '/reins-arch', 'Reviews the architecture plan reins drafted: which areas the code has and which may import which.', 'Review .reins/init-report.md and propose changes to .reins/architecture.yml'),
    ...agentStep('2', '/reins-notes', 'Fills in the knowledge of each area: what it is for, its decisions and its traps.', 'Fill in the TODO lines of the notes in .reins/notes/'),
    ...step('3', bold('Commit on a branch'), dim(COMMIT_CHECKS[hook](overcommit))),
    ...(missingKey
      ? step('4', `${bold('Run')} ${cyan(`gh secret set ${missingKey}`)} ${bold('for the AI review')}`, dim('gh asks for the key, hidden. Or GitHub → Settings → Secrets and variables → Actions.'), dim('Until then the review step is skipped.'))
      : []),
    '',
  ].join('\n');
}

/** The person said no or cancelled: nothing was touched, and how to correct a wrong detection without the questions. */
function cancelled(out) {
  out('Nothing changed. To skip the questions, name the stack: --adapters js,rust (js, rails, rust), --package-manager pnpm (npm, pnpm, yarn, bun), --yes.');
  return 0;
}

/** Runs a command in the repo, failing with what it was doing. */
function runStep(ctx, [command, args], what) {
  ctx.out(`\n> ${command} ${args.join(' ')}`);
  try {
    ctx.exec(command, args, { cwd: ctx.root });
  } catch (error) {
    throw new CliError(`reins setup stopped while ${what}: ${error.message}\nFix the problem and run setup again: what is already done is kept.`);
  }
}

/** The command each hook tool's prepare script runs to turn its hooks on. */
const PREPARE_COMMANDS = { husky: 'husky', lefthook: 'lefthook install' };

/**
 * Adds the hook tool to package.json's prepare script, so installing the packages turns the hooks on for every
 * clone. The repo's own prepare script always runs, while pnpm 10 blocks the install scripts of dependencies
 * (lefthook's own postinstall among them).
 * @param {string} root @param {'husky' | 'lefthook'} tool @param {(s: string) => void} out
 */
function addPrepareScript(root, tool, out) {
  const text = readText(root, 'package.json') ?? '{}';
  const manifest = JSON.parse(text);
  const prepare = manifest.scripts?.prepare;
  if (prepare?.includes(tool)) return;
  const command = PREPARE_COMMANDS[tool];
  manifest.scripts = { ...manifest.scripts, prepare: prepare ? `${command} && ${prepare}` : command };
  const indent = /^(\s+)"/m.exec(text)?.[1] ?? '  ';
  writeFileSync(path.join(root, 'package.json'), `${JSON.stringify(manifest, null, indent)}\n`);
  out(`package.json: added "${command}" to the prepare script, so every clone gets the hooks on install`);
}

/**
 * Signs the changed .overcommit.yml in this clone, so its hooks keep running: the person approved the change when
 * they said go ahead. Not fatal: overcommit may live in the Gemfile or in a global gem.
 */
function signOvercommit(ctx) {
  for (const [command, args] of overcommitSignCommands(ctx.root)) {
    ctx.out(`\n> ${command} ${args.join(' ')}`);
    try {
      ctx.exec(command, args, { cwd: ctx.root });
    } catch (error) {
      ctx.out(`Could not sign for overcommit (${error.message}): run \`${overcommitSignText(ctx.root)}\` yourself, or overcommit blocks the next commit here.`);
      return;
    }
  }
}

/** @param {{ root: string, values: Record<string, any>, out: (s: string) => void, choose?: import('../prompt.js').Choose, exec: (cmd: string, args: string[], opts: { cwd: string }) => void }} ctx */
export async function setup(ctx) {
  const { root, values, out } = ctx;
  if (!isGitRepo(root)) throw new CliError('reins setup needs a git repository: run it at the root of your project (git init first if it is new).');
  if (existsSync(path.join(root, ARCHITECTURE_FILE))) {
    throw new CliError(`reins is already set up here (${ARCHITECTURE_FILE} exists). To update it: npx @agentreins/cli update`);
  }
  const choices = { ...parseChoices(values), ...(ctx.env?.REINS_PACKAGES_FROM ? { packagesFrom: ctx.env.REINS_PACKAGES_FROM } : {}) };
  let plan = planSetup(root, choices);
  const skipHookTool = Boolean(values['skip-hook-tool']);
  if (values.review !== undefined && !Object.hasOwn(PROVIDERS, values.review)) throw new CliError(`--review takes ${Object.keys(PROVIDERS).join(', ')}.`);
  /** @type {string | null} the AI review's provider: only when asked for, it costs per push and needs a key */
  let review = values.review ?? null;
  if (values['dry-run']) {
    out([...describeFound(plan), '', ...describeSteps(root, plan, { hookTool: skipHookTool ? null : plan.addHookManager, offered: !skipHookTool, review })].join('\n'));
    return 0;
  }

  /** @type {'husky' | 'lefthook' | null} */
  let hookTool = skipHookTool ? null : plan.addHookManager;
  if (values.yes) {
    out([...describeFound(plan), '', ...describeSteps(root, plan, { hookTool, review })].join('\n'));
  } else {
    // Without a terminal nobody can answer: an agent or a script passes --yes after showing the plan to the person.
    const choose = ctx.choose;
    if (!choose) {
      out([...describeFound(plan), '', ...describeSteps(root, plan, { hookTool, offered: !skipHookTool, review })].join('\n'));
      throw new CliError('\nNothing changed: there is no terminal to ask in. Run it again with --yes to go ahead, or --dry-run to only see the plan.');
    }
    out(setupBanner(cliPkg.version));
    // Like create-next-app: each question comes with what reins found already selected; Enter accepts it.
    if (!choices.adapters) {
      const adapters = await choose('Which languages does this repo use?', languageChoices(plan), { multiple: true });
      if (adapters === null) return cancelled(out);
      choices.adapters = /** @type {string[]} */ (adapters);
    }
    if (!choices.packageManager) {
      const manager = await choose('Which package manager?', packageManagerChoices(root, plan));
      if (manager === null) return cancelled(out);
      choices.packageManager = /** @type {string} */ (manager);
    }
    plan = planSetup(root, choices);
    hookTool = null;
    if (plan.addHookManager && !skipHookTool) {
      const tool = await choose('Install a git hook tool, so the check runs before each commit?', hookToolChoices(plan));
      if (tool === null) return cancelled(out);
      hookTool = tool === 'none' ? null : /** @type {'husky' | 'lefthook'} */ (tool);
    }
    if (values.review === undefined) {
      const provider = await choose('Review every pull request with AI?', reviewChoices());
      if (provider === null) return cancelled(out);
      review = provider === 'none' ? null : /** @type {string} */ (provider);
    }
    out(['', ...describeSteps(root, plan, { hookTool, review }), ''].join('\n'));
    const go = await choose('Go ahead?', [
      { value: 'yes', label: 'Yes', selected: true },
      { value: 'no', label: 'No' },
    ]);
    if (go !== 'yes') return cancelled(out);
  }

  const pm = plan.packageManager;
  if (plan.createPackageJson) {
    writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: path.basename(root), private: true }, null, 2)}\n`);
    out('Created package.json');
  }
  runStep(ctx, addDevCommand(root, pm, [...plan.packages, ...(hookTool ? [hookTool] : [])]), 'installing the packages');
  if (hookTool) addPrepareScript(root, hookTool, out);
  if (hookTool === 'husky') {
    runStep(ctx, execBinCommand(pm, ['husky'], root), 'turning on the husky hooks');
  }
  runStep(ctx, execBinCommand(pm, ['reins', 'install'], root), 'running reins install');
  if (review) runStep(ctx, execBinCommand(pm, ['reins', 'install', '--review', '--provider', review], root), 'turning on the AI review');
  if (hookTool === 'lefthook') runStep(ctx, execBinCommand(pm, ['lefthook', 'install'], root), 'turning on the lefthook hooks');
  if (plan.overcommitActive) signOvercommit(ctx);
  runStep(ctx, execBinCommand(pm, ['reins', 'init'], root), 'running reins init');

  const reviewKey = review ? PROVIDERS[review].key : null;
  // Asked only in a terminal: with --yes an agent runs it, and the person types the key into gh, not the agent
  const secretAdded = reviewKey && !values.yes ? await offerReviewSecret(ctx, reviewKey) : false;

  const hook = hookTool || (plan.hookManager && plan.hookManager.name !== 'overcommit') || plan.overcommitActive ? 'active' : plan.hookManager ? 'overcommit-off' : 'none';
  out(nextSteps({ missingKey: reviewKey && !secretAdded ? reviewKey : null, hook, overcommit: { install: overcommitInstallText(root), sign: overcommitSignText(root) } }));
  return 0;
}

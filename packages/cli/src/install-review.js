// `reins install --review`: turns on the AI review in a repo that already has reins: writes .reins/review/config.yml
// for a provider and adds the "AI review" step to the existing workflow, as text, so nothing else in the file changes.
// The provider key is the one thing a person does: a repo secret in GitHub.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { parseDocument } from 'yaml';
import { CliError } from './context.js';
import { readText } from './project.js';
import { readTemplate } from './templates.js';
import { CONFIG_FILE, CONFIG_TEMPLATE, loadReviewConfig } from './review/config.js';

export const WORKFLOW_FILE = '.github/workflows/reins.yml';
export const REVIEW_STEP_NAME = 'AI review';
const TEMPLATE_KEY = 'ANTHROPIC_API_KEY';
const STEP_START = '      # AI review (optional)';
const JOB_START = '  # AI review threads (optional)';
/** The step after the review one, which marks the previous summary when the review failed (0.33.0). */
export const NOTE_STEP_NAME = 'AI review failure note';
export const RESOLVE_JOB = 'reins-resolve';
const OUTPUT_LINE = 'resolve: ${{ steps.ai-review.outputs.resolve }} # review threads of fixed findings, for reins-resolve below';
// opencode from the Actions cache (2026-12-09): the steps that restore it before the review step, and the review step's
// install lines before and after. A step written by an older reins has the old line; install --review upgrades it.
const TOOLS_START = '      # opencode is kept in the Actions cache';
export const TOOLS_STEP_NAME = 'AI review tools';
const INSTALL_START = '          # the PR head may pin another version';
const INSTALL_END = 'export PATH="$tools/bin:$PATH"';
// the review step's version line before 2026-12-09: it read `opencode: '1.1.31'` (single quotes) as no version
const LEGACY_VERSION_LINE = `version=$(sed -n 's/^opencode: *"\\{0,1\\}\\([0-9][^" #]*\\).*/\\1/p' .reins/review/config.yml)`;

/**
 * Providers the review was tried with in phase 0: the model of each pass and the variable opencode reads.
 * Cheap models by default (2026-12-07: Sonnet finding cost $0.24 for one incremental push of 12 files, Haiku $0.03;
 * the config template names the stronger model as an option).
 */
export const PROVIDERS = {
  anthropic: { find: 'anthropic/claude-haiku-5-5', verify: 'anthropic/claude-haiku-5-5', key: 'ANTHROPIC_API_KEY' },
  // One key for many providers' models, Claude Haiku at the same price as at Anthropic in models.dev; in use since
  // 2026-12-15 on a team repo with a shared key (RepVue's employer portal)
  openrouter: { find: 'openrouter/anthropic/claude-haiku-5.5', verify: 'openrouter/anthropic/claude-haiku-5.5', key: 'OPENROUTER_API_KEY' },
  // OpenAI's cheapest current tier, priced like Haiku in models.dev (2026-12-08); not yet run end to end
  openai: { find: 'openai/gpt-6-luna', verify: 'openai/gpt-6-luna', key: 'OPENAI_API_KEY' },
  google: { find: 'google/gemini-3.8-flash', verify: 'google/gemini-3.8-flash', key: 'GOOGLE_GENERATIVE_AI_API_KEY' },
  groq: { find: 'groq/openai/gpt-oss-120b', verify: 'groq/openai/gpt-oss-120b', key: 'GROQ_API_KEY' },
};

/** A provider's setup: its models and the key variable opencode reads. A name from PROVIDERS, or one from models.dev. */
const setupOf = (provider) => (typeof provider === 'string' ? { name: provider, ...PROVIDERS[provider], also: [] } : provider);
/** A provider reins has a shortcut for: own keys only, so `constructor` or `toString` is never one. */
const isKnownProvider = (name) => Object.hasOwn(PROVIDERS, name);

/** models.dev's catalog: opencode reads models, prices and each provider's key variables from it. */
export const MODELS_CATALOG_URL = 'https://models.dev/api.json';
const MODEL_ID = /^[\w.-]+\/[\w.:@/-]+$/;
const ENV_NAME = /^[A-Z][A-Z0-9_]*$/;

/** Edit distance between two names (insertions, deletions, substitutions). */
function editDistance(from, to) {
  let previous = Array.from({ length: to.length + 1 }, (_, index) => index);
  for (let row = 1; row <= from.length; row++) {
    const current = [row];
    for (let column = 1; column <= to.length; column++) {
      const substitution = previous[column - 1] + (from[row - 1] === to[column - 1] ? 0 : 1);
      current.push(Math.min(previous[column] + 1, current[column - 1] + 1, substitution));
    }
    previous = current;
  }
  return previous[to.length];
}

/** The names closest to one that is not there: those that contain it first, then by edit distance. */
function closestNames(names, wanted, count = 5) {
  const query = wanted.toLowerCase();
  const score = (name) => (name.toLowerCase().includes(query) ? -1 : editDistance(name.toLowerCase(), query));
  return [...names].sort((a, b) => score(a) - score(b) || a.localeCompare(b)).slice(0, count);
}

/**
 * A model looked up in models.dev's catalog: find and verify on that model, and its provider's key variable. Names
 * the closest providers or models when it is not there, so a typo never reaches the workflow.
 * @param {Record<string, any>} catalog models.dev's api.json
 * @param {string} model `<provider>/<model>`, as models.dev and opencode name it
 */
export function setupFromCatalog(catalog, model) {
  const slash = model.indexOf('/');
  if (slash < 1 || !MODEL_ID.test(model)) throw new CliError(`--model takes <provider>/<model> as models.dev names it (for example deepseek/deepseek-v4-flash), got "${model}".`);
  const name = model.slice(0, slash);
  const modelId = model.slice(slash + 1);
  const provider = catalog && Object.hasOwn(catalog, name) ? catalog[name] : null;
  if (!provider) throw new CliError(`models.dev has no provider "${name}". Closest: ${closestNames(Object.keys(catalog ?? {}), name).join(', ')}.`);
  if (!provider.models || !Object.hasOwn(provider.models, modelId)) {
    const closest = closestNames(Object.keys(provider.models ?? {}), modelId).map((id) => `${name}/${id}`);
    throw new CliError(`models.dev has no model "${modelId}" from ${name}. Closest: ${closest.join(', ')}.`);
  }
  const listed = (Array.isArray(provider.env) ? provider.env : []).filter((variable) => ENV_NAME.test(variable));
  // the workflow step maps one secret named *_API_KEY; a provider that signs in another way (a token, cloud credentials)
  // is set up by hand. A known provider keeps its usual variable (Google lists three that all work).
  const key = (isKnownProvider(name) ? PROVIDERS[name].key : null) ?? listed.find((variable) => variable.endsWith('_API_KEY'));
  if (!key) throw new CliError(`${name} does not sign in with one API key (models.dev lists ${listed.join(', ') || 'no variable'}): the AI review step needs a variable ending in _API_KEY, so this provider is not supported yet.`);
  // the other names it lists: another name for the same key, or something it needs too (a resource name, a region).
  // A provider reins knows lists only other names for its key (Google's three).
  return { name, find: model, verify: model, key, also: isKnownProvider(name) ? [] : listed.filter((variable) => variable !== key) };
}

/** Reads models.dev's catalog; a CliError that says what to do instead when it cannot (offline, a proxy). */
export async function fetchModelsCatalog(fetchCatalog) {
  const instead = `check the connection, or use --provider ${Object.keys(PROVIDERS).join('|')}, or set the model and key by hand (docs/getting-started.md, part 2)`;
  let response;
  try {
    response = await fetchCatalog(MODELS_CATALOG_URL, { signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    throw new CliError(`Could not read ${MODELS_CATALOG_URL} (${error?.message ?? error}): ${instead}.`);
  }
  if (!response.ok) throw new CliError(`Could not read ${MODELS_CATALOG_URL} (HTTP ${response.status}): ${instead}.`);
  try {
    return await response.json();
  } catch {
    throw new CliError(`${MODELS_CATALOG_URL} did not answer with JSON: ${instead}.`);
  }
}

/** Moves every non-empty line `shift` columns (left when negative, never past its own indentation). */
const reindent = (text, shift) =>
  text
    .split('\n')
    .map((line) => (!line ? line : shift >= 0 ? ' '.repeat(shift) + line : line.slice(Math.min(-shift, line.length - line.trimStart().length))))
    .join('\n');

function templateParts() {
  const template = readTemplate(WORKFLOW_FILE);
  const step = template.indexOf(STEP_START);
  const job = template.indexOf(JOB_START);
  if (step === -1 || job === -1 || job < step) throw new Error('the workflow template has no AI review step and job');
  const tools = template.indexOf(TOOLS_START);
  const review = template.indexOf(`      - name: ${REVIEW_STEP_NAME}\n`);
  const installStart = template.indexOf(INSTALL_START);
  const installEnd = template.indexOf(INSTALL_END, installStart);
  if (tools === -1 || review < tools || installStart === -1 || installEnd === -1) throw new Error('the workflow template has no AI review tools steps');
  const versionLineStart = template.lastIndexOf('\n', installStart - 2) + 1; // the line right before the install block
  return {
    versionLine: template.slice(versionLineStart, installStart - 1).trim(),
    step: template.slice(step, job).replace(/\n+$/, ''),
    job: template.slice(job).replace(/\n+$/, ''),
    tools: template.slice(tools, review).replace(/\n+$/, ''),
    install: template.slice(installStart, installEnd + INSTALL_END.length),
  };
}

/**
 * A review step written before the cache: the tools steps go before it and its install line becomes the cached one.
 * @param {string} text the workflow
 * @returns {string | null} null when there is nothing to upgrade or the step was edited by hand (left as it is)
 */
export function upgradeToolsSteps(text, key = TEMPLATE_KEY) {
  if (new RegExp(`^\\s*- name: ${TOOLS_STEP_NAME}$`, 'm').test(text)) return null;
  const stepLine = [...text.matchAll(new RegExp(`^( *)- name: ${REVIEW_STEP_NAME}$`, 'gm'))];
  if (stepLine.length !== 1) return null;
  const stepStart = stepLine[0].index;
  const dashColumn = stepLine[0][1].length;
  // only inside the review step: it ends at the next line indented no deeper than its `-` (the next step or job)
  const after = text.slice(stepStart + stepLine[0][0].length);
  const next = after.search(new RegExp(`\\n {0,${dashColumn}}\\S`));
  const stepText = text.slice(stepStart, next === -1 ? text.length : stepStart + stepLine[0][0].length + next);
  const installLine = [...stepText.matchAll(/^( *)npm i -g "opencode-ai@\$version"$/gm)];
  if (installLine.length !== 1) return null;
  const { tools, install, versionLine } = templateParts();
  const runColumn = installLine[0][1].length;
  const upgradedStep =
    stepText.slice(0, installLine[0].index).replace(`${' '.repeat(runColumn)}${LEGACY_VERSION_LINE}\n`, `${' '.repeat(runColumn)}${versionLine}\n`) +
    reindent(install, runColumn - 10) +
    stepText.slice(installLine[0].index + installLine[0][0].length);
  return text.slice(0, stepStart) + `${reindent(withKeyCheck(tools, key), dashColumn - 6)}\n` + upgradedStep + text.slice(stepStart + stepText.length);
}

/** The tools step only asks whether the review's secret is set (`secrets.<KEY> != ''`): the same key as the review step. */
const KEY_CHECK = /^( *REINS_HAS_KEY: \$\{\{ secrets\.)[A-Z][A-Z0-9_]*( != '' \}\})/m;
const withKeyCheck = (text, key) => text.replace(KEY_CHECK, (_, before, after) => `${before}${key}${after}`);

/** The AI review step of the workflow template, with the provider's key, re-indented so its `-` sits at `dashColumn`. */
export function reviewStepText(provider, dashColumn = 6) {
  const { key } = setupOf(provider);
  const step = withKeyCheck(templateParts().step, key).replaceAll(`${TEMPLATE_KEY}: \${{ secrets.${TEMPLATE_KEY} }}`, `${key}: \${{ secrets.${key} }}`);
  return reindent(step, dashColumn - 6);
}

/**
 * The AI review steps each release wrote (from their "# AI review (optional)" comment to the last one), by sha256, with the
 * template's key and indentation. A repo that still has one never edited it, so `install --review` replaces it. When the
 * template's steps change, their old hash goes here (a test asks for it).
 */
const FORMER_STEPS = new Set([
  '07cd2e8d9b7001d4678f3695649c1795fcaa96c9f3575c15fcccd5c9ac9d3980', // 0.22.0
  '5ebfc1523c688f4b9a0952b464863a234709136ccc15ed45b8b1d89d2de10897', // 0.23.0
  'e9931952afa8ed95e7f082189668f1e1c8f1b5abbbfc76b76f69b4f2085a82b9', // 0.24.0 to 0.26.0
  '7c63b4b3b3f991bbb09567bf0fbde112025519c438880e02170e26ea88624931', // 0.27.0
  '3aae1da76519f4d8e4644da8166e4072609c11c1018829d7a34cf3797da016b1', // 0.27.1
  'fc38bcf85f6bbee4bfb206742d28fe22007c8a965e654b089d4aa708a835c145', // 0.27.2 to 0.30.0
  '7640ce6d8c1a945bf3882a4f0a8c43a09ea0a980eac822c535fcd510ae1b1b49', // 0.31.0 to 0.32.1
]);
export const stepsHash = (steps) => createHash('sha256').update(steps).digest('hex');

/** The one line that maps the provider's key in the review step, as reins writes it. */
const KEY_LINE = /^( *)([A-Z][A-Z0-9_]*_API_KEY): \$\{\{ secrets\.\2 \}\}/m;

/**
 * The AI review steps of a workflow brought to the ones of this version, with the key and the indentation they have.
 * @param {string} text the workflow, with \n line breaks
 * @returns {{ state: 'absent' | 'current' | 'updated' | 'edited', text: string }} `edited`: they are not as any release
 *   wrote them, so they are left alone
 */
export function refreshReviewSteps(text) {
  const start = new RegExp(`^( *)${STEP_START.trim().replace(/[()]/g, '\\$&')}`, 'm').exec(text);
  const review = new RegExp(`^( *)- name: ${REVIEW_STEP_NAME}$`, 'm').exec(text);
  if (!review) return { state: 'absent', text };
  if (!start || start.index > review.index || start[1] !== review[1]) return { state: 'edited', text };
  const column = start[1].length;
  /** Where the step whose name line is `match` ends: at the next line indented no deeper than its `-`. */
  const endOf = (match) => {
    const from = match.index + match[0].length;
    const next = text.slice(from).search(new RegExp(`\\n {0,${column}}\\S`));
    return next === -1 ? text.trimEnd().length : from + text.slice(from, from + next).trimEnd().length;
  };
  const note = new RegExp(`^ {${column}}- name: ${NOTE_STEP_NAME}$`, 'm').exec(text);
  const end = endOf(note && note.index > review.index ? note : review);
  const steps = text.slice(start.index, end);
  const key = KEY_LINE.exec(steps)?.[2];
  if (!key) return { state: 'edited', text };
  const asWritten = withKeyCheck(reindent(steps, 6 - column), TEMPLATE_KEY).replace(KEY_LINE, `$1${TEMPLATE_KEY}: \${{ secrets.${TEMPLATE_KEY} }}`);
  if (asWritten === templateParts().step) return { state: 'current', text };
  if (!FORMER_STEPS.has(stepsHash(asWritten))) return { state: 'edited', text };
  return { state: 'updated', text: text.slice(0, start.index) + reviewStepText({ key }, column) + text.slice(end) };
}

/** The major version of each GitHub action reins writes: the first ones that run on Node 24 (GitHub retires Node 20). */
export const ACTION_VERSIONS = { 'actions/checkout': 7, 'actions/setup-node': 7, 'actions/cache': 6, 'pnpm/action-setup': 6, 'oven-sh/setup-bun': 2 };
/** The last major version of each one that runs on Node 20. */
const LAST_ON_NODE_20 = { 'actions/checkout': 4, 'actions/setup-node': 4, 'actions/cache': 4, 'pnpm/action-setup': 4 };

/** What to say when a workflow that reins keeps uses actions on a Node that GitHub retires; null when it doesn't. */
export function oldActionsNote(text) {
  const used = [...text.matchAll(/^\s*(?:- )?uses: *["']?([\w.-]+\/[\w.-]+)@v(\d+)/gm)].filter(([, name, major]) => Object.hasOwn(LAST_ON_NODE_20, name) && Number(major) <= LAST_ON_NODE_20[name]);
  const changes = [...new Set(used.map(([, name, major]) => `${name}@v${major} → v${ACTION_VERSIONS[name]}`))];
  return changes.length ? `${WORKFLOW_FILE}: these actions run on Node 20, which GitHub is retiring; change their version: ${changes.join(', ')} (runners of your own need version 2.327.1 or later).` : null;
}

/** The job that resolves the review's threads, for a review step in job `jobKey`, its key at `keyColumn`. */
export function resolveJobText(jobKey, keyColumn = 2) {
  const job = templateParts().job.replaceAll('needs: reins', `needs: ${jobKey}`).replaceAll('needs.reins.', `needs.${jobKey}.`);
  return reindent(job, keyColumn - 2);
}

/**
 * Adds the AI review step at the end of the steps of the job that runs `reins check` (the first job otherwise).
 * @param {string} text the workflow
 * @param {string | object} provider a provider name or a setup (`setupOf`)
 * @param {{ explicit?: boolean, keyAdvice?: boolean }} [options] explicit: the person named the provider, so a key line
 *   another provider's setup wrote may be switched; keyAdvice false: the caller already said which key to map, so no note
 * @returns {{ text: string | null, notes: string[], keySwitched?: boolean, toolsAdded?: boolean, checkSynced?: boolean,
 *   mapped?: string, handKeys?: string[] | null, stepAdded?: boolean }} text null when the step is already there and needs nothing; when it is
 *   there with the template's Anthropic key line, that line is switched to the provider's. checkSynced: only the tools
 *   step's key check moved. mapped: the key that check reads. handKeys: the step's keys of another provider, kept.
 *   stepAdded: the step was not there and was written with the provider's key
 */
export function addReviewStep(text, provider, { explicit = false, keyAdvice = true } = {}) {
  const setup = setupOf(provider);
  const doc = parseDocument(text);
  if (doc.errors.length) throw new CliError(`${WORKFLOW_FILE} is not valid YAML: ${doc.errors[0].message.split('\n')[0]}`);
  const jobs = doc.get('jobs');
  if (!jobs?.items?.length) throw new CliError(`${WORKFLOW_FILE} has no jobs.`);
  const stepsOf = (job) => job.value?.get?.('steps');
  // the template's `npx @agentreins/cli check`, or the command itself in a repo's own words (`pnpm reins check`)
  const runsCheck = (job) => stepsOf(job)?.items?.some((s) => /(?:reins|@agentreins\/cli) check/.test(String(s.get?.('run') ?? '')));
  const job = jobs.items.find(runsCheck) ?? jobs.items[0];
  const steps = stepsOf(job);
  if (!steps?.items?.length) throw new CliError(`${WORKFLOW_FILE}: the job ${job.key} has no steps.`);
  const notes = [];
  const existing = steps.items.find((s) => s.get?.('name') === REVIEW_STEP_NAME);
  if (existing) {
    const { key } = setup;
    const env = existing.get('env')?.toJSON?.() ?? {};
    let updated = null;
    let handKeys = null;
    if (!(key in env)) {
      // the one key line reins writes (`<KEY>: ${{ secrets.<KEY> }}`), untouched: switch it to this provider's. Another
      // provider's line only when the person named one (--provider, --model): it may be a key they mapped by hand
      const providerKeys = Object.keys(env).filter((name) => name.endsWith('_API_KEY'));
      const switchable = providerKeys.length === 1 && (explicit || providerKeys[0] === TEMPLATE_KEY);
      const keptLine = switchable ? `${providerKeys[0]}: \${{ secrets.${providerKeys[0]} }}` : null;
      const stepText = text.slice(existing.range[0], existing.range[1]);
      if (keptLine && stepText.split(keptLine).length === 2) {
        updated = text.slice(0, existing.range[0]) + stepText.replace(keptLine, `${key}: \${{ secrets.${key} }}`) + text.slice(existing.range[1]);
      } else {
        // a key the person mapped by hand stays: point at the command that matches the config to it, not at undoing it
        const byHand = providerKeys.length > 0 && !explicit;
        if (byHand) handKeys = providerKeys;
        if (keyAdvice) notes.push(byHand
          ? `${WORKFLOW_FILE}: the "${REVIEW_STEP_NAME}" step maps ${providerKeys.join(', ')} (kept), but the config is for ${setup.name} (${key}): the review fails until they match. To review with your key's provider, run \`npx @agentreins/cli install --review --model <provider>/<model>\` (models.dev names it); for ${setup.name}, change the key line to \`${key}: \${{ secrets.${key} }}\`.`
          : `${WORKFLOW_FILE}: the "${REVIEW_STEP_NAME}" step does not map ${key}; for ${setup.name}, change its provider key line to \`${key}: \${{ secrets.${key} }}\`.`);
      }
    }
    // the review step itself must read the variable: tools steps copied by hand with it would not pause the review
    if (!('REINS_REVIEW' in env)) {
      notes.push(`${WORKFLOW_FILE}: the AI review steps predate the pause (the repository variable REINS_REVIEW); to get it, delete the AI review steps (from their "# AI review (optional)" comment to the end of the "${REVIEW_STEP_NAME}" step, keeping any step after it) and run this again.`);
    }
    if (!jobs.items.some((j) => String(j.key) === RESOLVE_JOB)) {
      notes.push(`${WORKFLOW_FILE}: the "${REVIEW_STEP_NAME}" step predates the ${RESOLVE_JOB} job that resolves the threads of fixed findings; delete the step (from its "# AI review (optional)" comment) and run this again.`);
    }
    // the tools steps check the same secret the review step maps: the provider's, or the one a person mapped by hand
    const mapped = key in env || updated !== null ? key : (Object.keys(env).find((name) => name.endsWith('_API_KEY')) ?? key);
    const upgraded = upgradeToolsSteps(updated ?? text, mapped);
    // tools steps already there check the key the review step maps, also when a person mapped it by hand
    const current = upgraded ?? updated ?? text;
    const synced = withKeyCheck(current, mapped);
    // the tools step and the review step each read the version with the template's line; a line a person changed stays
    if (upgraded !== null && upgraded.split(templateParts().versionLine).length < 3) {
      notes.push(`${WORKFLOW_FILE}: the "${REVIEW_STEP_NAME}" step reads the opencode version with a line reins did not write, so it was kept; check it reads a quoted version too, or copy the line from the "${TOOLS_STEP_NAME}" step.`);
    }
    if (upgraded === null && !new RegExp(`^\\s*- name: ${TOOLS_STEP_NAME}$`, 'm').test(updated ?? text)) {
      notes.push(`${WORKFLOW_FILE}: the "${REVIEW_STEP_NAME}" step installs opencode on every run; to keep it in the Actions cache, copy the "${TOOLS_STEP_NAME}" steps and the install lines of reins' workflow template (templates/${WORKFLOW_FILE}).`);
    }
    const changed = updated !== null || upgraded !== null || synced !== current;
    return { text: changed ? synced : null, notes, keySwitched: updated !== null, toolsAdded: upgraded !== null, checkSynced: upgraded === null && synced !== current, mapped, handKeys };
  }

  const lineStartOf = (offset) => text.lastIndexOf('\n', offset - 1) + 1;
  const lineEndAfter = (offset) => {
    const newline = text.indexOf('\n', offset - 1);
    return newline === -1 ? text.length : newline;
  };
  // the step, after the job's last step
  const first = steps.items[0];
  const dashColumn = text.slice(lineStartOf(first.range[0]), first.range[0]).indexOf('-');
  const stepAt = lineEndAfter(steps.items.at(-1).range[1]);
  const step = reviewStepText(provider, dashColumn === -1 ? 6 : dashColumn);
  // the job's `outputs`, which hand the threads to resolve to the next job: a new key before `steps`, or one more line
  const keyColumn = (pair) => text.slice(lineStartOf(pair.key.range[0]), pair.key.range[0]).length;
  const stepsPair = job.value.items.find((pair) => String(pair.key) === 'steps');
  const outputsPair = job.value.items.find((pair) => String(pair.key) === 'outputs');
  const fieldColumn = keyColumn(stepsPair);
  const outputsAt = outputsPair ? lineEndAfter(outputsPair.key.range[1]) : lineStartOf(stepsPair.key.range[0]);
  // a step deleted to be added again (an upgrade) leaves its output line and its job behind: never write them twice
  const hasOutput = outputsPair?.value?.items?.some?.((pair) => String(pair.key) === 'resolve') ?? false;
  const hasResolveJob = jobs.items.some((j) => String(j.key) === RESOLVE_JOB);
  // the shape of the job's `outputs`, decided once: the line goes under a block mapping only. `outputs: {}` or
  // `outputs: ~` lose that token, which becomes the block (an anchor or a comment around it stays); a flow mapping with
  // keys (`outputs: { a: b }`) is the person's to rewrite; a bare `outputs:` (a zero-width value) just gets the line
  const outputsValue = outputsPair?.value ?? null;
  const valueToken = outputsValue?.range ? text.slice(outputsValue.range[0], outputsValue.range[1]) : '';
  const emptyFlowOrNull = outputsValue?.flow ? !outputsValue.items?.length : outputsValue?.value === null && !outputsValue.items;
  const outputsShape = !outputsPair ? 'absent' : outputsValue?.flow && !emptyFlowOrNull ? 'one-line' : emptyFlowOrNull && valueToken ? 'empty-token' : 'block';
  if (!hasOutput && outputsShape === 'one-line') {
    throw new CliError(`${WORKFLOW_FILE}: the job ${job.key} writes its \`outputs\` on one line ({ … }); write them one per line (\`outputs:\` and each key below it) and run this again.`);
  }
  const outputs = hasOutput
    ? ''
    : outputsPair
      ? `\n${' '.repeat(fieldColumn + 2)}${OUTPUT_LINE}`
      : `${' '.repeat(fieldColumn)}outputs:\n${' '.repeat(fieldColumn + 2)}${OUTPUT_LINE}\n`;
  // the empty token only (`{}` or `~`) and one space next to it: before it at the end of the line, after it before a comment
  const removeToken = outputsShape === 'empty-token' && !hasOutput;
  const lineAfterToken = removeToken ? text.slice(outputsValue.range[1], lineEndAfter(outputsValue.range[1] + 1)) : '';
  const tokenStart = removeToken ? outputsValue.range[0] - (text[outputsValue.range[0] - 1] === ' ' && !lineAfterToken.trim() ? 1 : 0) : null;
  const tokenEnd = removeToken ? outputsValue.range[1] + (lineAfterToken.startsWith(' ') && lineAfterToken.trim() ? 1 : 0) : null;
  // the job that resolves the threads, after the last job
  const jobAt = lineEndAfter(jobs.items.at(-1).value.range[1]);
  const resolveJob = resolveJobText(String(job.key), keyColumn(job));
  // three insertions (and the empty outputs value removed), applied from the start of the file; at the same offset, in this order
  const inserts = [
    ...(removeToken ? [{ at: tokenStart, to: tokenEnd, text: '' }] : []),
    { at: outputsAt, text: outputs },
    { at: stepAt, text: `\n${step}` },
    { at: jobAt, text: hasResolveJob ? '' : `\n\n${resolveJob}` },
  ]
    .map((insert, order) => ({ ...insert, order }))
    .sort((a, b) => a.at - b.at || a.order - b.order);
  let updated = '';
  let from = 0;
  for (const insert of inserts) {
    updated += text.slice(from, insert.at) + insert.text;
    from = insert.to ?? insert.at;
  }
  updated += text.slice(from);
  if (!updated.endsWith('\n')) updated += '\n';
  // the step is written as text: never leave a workflow GitHub cannot read (a shape of the job reins did not foresee)
  const written = parseDocument(updated);
  if (written.errors.length || written.getIn(['jobs', String(job.key), 'outputs', 'resolve']) === undefined) {
    throw new CliError(`${WORKFLOW_FILE}: adding the "${REVIEW_STEP_NAME}" step to the job ${job.key} would not give valid YAML (nothing was written); add it by hand from reins' workflow template (templates/${WORKFLOW_FILE}).`);
  }

  const permissions = doc.get('permissions')?.toJSON?.() ?? doc.get('permissions');
  // without a permissions key the token gets the repo's default, read-only in many organizations
  if (typeof permissions !== 'object' || permissions === null || permissions['pull-requests'] !== 'write' || permissions.issues !== 'write') {
    notes.push(`${WORKFLOW_FILE}: the review needs \`pull-requests: write\` and \`issues: write\` under \`permissions:\` (comments and its labels); add them.`);
  }
  const checkout = steps.items.find((s) => /^actions\/checkout@/.test(String(s.get?.('uses') ?? '')));
  if (!checkout || Number(checkout.getIn?.(['with', 'fetch-depth'])) !== 0) {
    notes.push(`${WORKFLOW_FILE}: the checkout step needs \`with: { fetch-depth: 0 }\` (the review compares with the base branch).`);
  }
  return { text: updated, notes, stepAdded: true, outputAdded: !hasOutput, resolveJobAdded: !hasResolveJob };
}

export const READY_TYPES = ['opened', 'synchronize', 'reopened', 'ready_for_review'];
const READY_COMMENT = '# ready_for_review: the AI review skips drafts, so a draft marked ready is reviewed without waiting for a push';

/**
 * The workflow's `pull_request` trigger with `ready_for_review` (2026-12-16): the review skips drafts, and without that
 * type a draft marked ready waited for its next push. Edited as text, so nothing else in the file changes.
 * @param {string} text the workflow
 * @returns {{ text: string | null, note: string | null }} text: the workflow with the type added, null when it has it
 *   (or has no pull_request trigger); note: a trigger written in a shape reins does not edit
 */
export function withReadyTrigger(text) {
  const result = readyTriggerEdit(text);
  if (result.text === null) return result;
  // a shape the edit got wrong (it found a trailing comma once: reins PR #15) is never written: the note instead
  const check = parseDocument(result.text);
  const types = check.errors.length ? null : check.toJS()?.on?.pull_request?.types;
  return Array.isArray(types) && types.includes('ready_for_review') ? result : { text: null, note: manualTriggerNote() };
}

function manualTriggerNote() {
  return `${WORKFLOW_FILE}: its pull_request trigger is written in a shape reins does not edit; give it \`types: [${READY_TYPES.join(', ')}]\` so a draft marked ready for review gets its AI review.`;
}

/** withReadyTrigger's text edit, before its check. */
function readyTriggerEdit(text) {
  const doc = parseDocument(text);
  const on = doc.get('on', true);
  const manual = manualTriggerNote();
  const lineStart = (offset) => text.lastIndexOf('\n', offset - 1) + 1;
  const lineEnd = (offset) => { const end = text.indexOf('\n', offset); return end === -1 ? text.length : end; };
  const columnOf = (offset) => offset - lineStart(offset);
  const insertAfterLine = (offset, lines) => {
    const end = lineEnd(offset);
    return `${text.slice(0, end)}\n${lines.join('\n')}${text.slice(end)}`;
  };
  if (!on || typeof on !== 'object') return { text: null, note: null };
  if (!on.items || on.items.some((item) => item.key === undefined)) {
    // `on: pull_request` or `on: [pull_request, push]`: rewriting it as a map is the person's call
    const names = (on.items ?? [on]).map((item) => String(item.value ?? item));
    return { text: null, note: names.includes('pull_request') ? manual : null };
  }
  const pair = on.items.find((item) => String(item.key?.value ?? item.key) === 'pull_request');
  if (!pair) return { text: null, note: null };
  const childColumn = columnOf(pair.key.range[0]) + 2;
  const indent = ' '.repeat(childColumn);
  const value = pair.value;
  // `pull_request:` with nothing under it: GitHub's default types, without ready_for_review
  if (value === null || (value.value === null && !value.items)) {
    return { text: insertAfterLine(pair.key.range[0], [`${indent}${READY_COMMENT}`, `${indent}types: [${READY_TYPES.join(', ')}]`]), note: null };
  }
  // a flow map, or a list right under pull_request (no key on its items): not a shape reins edits
  if (!value.items || value.flow || value.items.some((item) => !item.key)) return { text: null, note: manual };
  const types = value.items.find((item) => String(item.key?.value) === 'types');
  if (!types) {
    // branches or paths filters with the default types: the types line goes first, at their indent
    const first = value.items[0].key.range[0];
    const lines = [`${READY_COMMENT}`, `types: [${READY_TYPES.join(', ')}]`].map((line) => ' '.repeat(columnOf(first)) + line);
    return { text: `${text.slice(0, lineStart(first))}${lines.join('\n')}\n${text.slice(lineStart(first))}`, note: null };
  }
  const list = types.value;
  if (!list?.items) return { text: null, note: manual };
  if (list.items.some((item) => String(item.value) === 'ready_for_review')) return { text: null, note: null };
  if (list.flow) {
    // `types: [opened, synchronize]`: the new type before the closing bracket
    const close = text.lastIndexOf(']', list.range[1]);
    // `[opened, synchronize,]`: its trailing comma is the separator already
    const separator = !list.items.length ? '' : text.slice(0, close).trimEnd().endsWith(',') ? ' ' : ', ';
    return { text: `${text.slice(0, close)}${separator}ready_for_review${text.slice(close)}`, note: null };
  }
  // a block list: one more `- ready_for_review` line after its last item, at its indent
  const last = list.items.at(-1);
  const dash = text.lastIndexOf('-', last.range[0]);
  return { text: insertAfterLine(last.range[0], [`${' '.repeat(columnOf(dash))}- ready_for_review`]), note: null };
}

/** The provider of an opencode model id (`google/gemini-…` → google), when reins knows its key. */
export const providerOfModel = (model) => Object.keys(PROVIDERS).find((name) => String(model ?? '').startsWith(`${name}/`)) ?? null;

const TEMPLATE_HEADER = /^# AI review of pull requests \(reins review --executor opencode\)\. Optional and off by default\.\n# To turn it on: copy this file to .*\n/;

/** The template's first lines tell how to turn the review on; the written config says it is on. */
export const activeConfigHeader = (text) =>
  text.replace(TEMPLATE_HEADER, '# AI review of pull requests (reins review --executor opencode): on in this repo while this file exists.\n# Change the models and options below; the provider\'s key is a repo secret, mapped in the workflow\'s "AI review" step.\n');

/** The config template with the provider's models. */
export function reviewConfigText(provider) {
  const { find, verify } = setupOf(provider);
  return activeConfigHeader(readTemplate(CONFIG_TEMPLATE))
    .replace(/^( {2}find: )\S+/m, (_, field) => field + find)
    .replace(/^( {2}verify: )\S+/m, (_, field) => field + verify);
}

/**
 * @param {string} root
 * @param {{ provider?: string, model?: { name: string, find: string, verify: string, key: string, also: string[] }, dryRun?: boolean }} opts
 *   model: a setup looked up in models.dev (setupFromCatalog), instead of a provider reins knows
 * @returns {{ actions: string[], notes: string[] }}
 */
export function installReview(root, { provider: requested, model: fromCatalog, dryRun = false } = {}) {
  if (!fromCatalog && requested && !isKnownProvider(requested)) throw new CliError(`Unknown provider "${requested}". Available: ${Object.keys(PROVIDERS).join(', ')}; any other model: --model <provider>/<model> (as models.dev names it, for example deepseek/deepseek-v4-flash).`);
  let setup = fromCatalog ?? setupOf(requested ?? 'anthropic');
  const asked = fromCatalog ? fromCatalog.find : requested; // what the person asked for, if anything
  const original = readText(root, WORKFLOW_FILE);
  if (original === null) throw new CliError(`No ${WORKFLOW_FILE}: run \`reins install\` first (its workflow already includes the AI review step).`);
  // a workflow saved with Windows line endings: edited with \n like the rest, written back with \r\n
  const crlf = original.includes('\r\n');
  const before = crlf ? original.replaceAll('\r\n', '\n') : original;
  // the steps an older reins wrote, first: what follows then only has to look at the key and the trigger
  const { state: stepsState, text: workflow } = refreshReviewSteps(before);
  const actions = [];
  const notes = [];
  // written only at the end, once the workflow edit worked: an error never leaves the config changed and the step not
  const pending = [];
  const write = (rel, content) => pending.push({ rel, content: rel === WORKFLOW_FILE && crlf ? content.replaceAll('\n', '\r\n') : content });

  const configText = readText(root, CONFIG_FILE);
  let configWins = false;
  const keptModels = configText === null ? null : loadReviewConfig(root)?.config?.models;
  const keptModel = keptModels?.find;
  const keptVerify = keptModels?.verify ?? null; // null: no verify pass, nothing to switch
  if (fromCatalog && configText !== null && (keptModel !== fromCatalog.find || (keptVerify !== null && keptVerify !== fromCatalog.verify))) {
    // a model the person named: the config's two model lines change, every other setting and comment stays
    const switched = configText.replace(/^( {2}find: *)\S+/m, (_, field) => field + fromCatalog.find).replace(/^( {2}verify: *)\S+/m, (_, field) => field + fromCatalog.verify);
    if (switched === configText) throw new CliError(`${CONFIG_FILE} has no \`  find:\` line under models: set the models there by hand.`);
    write(CONFIG_FILE, switched);
    actions.push(`AI review config: ${dryRun ? 'would switch' : 'switched'} the models in ${CONFIG_FILE} from ${keptModel ?? 'none'} to ${fromCatalog.find} (the rest kept)`);
  } else if (configText !== null) {
    actions.push(`AI review config: ${CONFIG_FILE} already exists (kept)`);
    // the kept config decides the provider: its models need that provider's key in the workflow step
    const model = keptModel;
    const kept = providerOfModel(model);
    if (kept && kept !== setup.name) {
      if (asked) notes.push(`${CONFIG_FILE} uses ${model} (${kept}), not ${asked}: the workflow step and the secret follow the config. To switch, set its models there (for example find: ${setup.find}) and run this again.`);
      setup = setupOf(kept);
    } else if (model && !kept && !fromCatalog) {
      // the config's model has no shortcut and the person named another provider: no key reins could write matches both,
      // so nothing is written (each partial answer left the config and the step's key apart: reins on PR #4, three times)
      if (asked) throw new CliError(`${CONFIG_FILE} uses ${model}, not ${asked}. To keep it, run \`reins install --review --model ${model}\` (it maps that provider's key); to use ${asked}, set the models there for it (find: ${setup.find}) and run this again. Nothing was written.`);
      configWins = true;
      notes.push(`${CONFIG_FILE} uses ${model}: run \`reins install --review --model ${model}\` to map that provider's key in the "${REVIEW_STEP_NAME}" step.`);
    }
  } else {
    write(CONFIG_FILE, reviewConfigText(setup));
    actions.push(`AI review config: ${dryRun ? 'would write' : 'wrote'} ${CONFIG_FILE} (find: ${setup.find}, verify: ${setup.verify})`);
  }

  // reins never writes a key the config does not use: with a config on a model it has no shortcut for, a new step would
  // map the default provider's key, so it stops instead (writes are queued: nothing is written; reins' review of PR #4)
  const added = addReviewStep(workflow, setup, { explicit: Boolean(asked), keyAdvice: !configWins });
  if (configWins && added.stepAdded) {
    throw new CliError(`${CONFIG_FILE} uses ${keptModel}, and ${WORKFLOW_FILE} has no "${REVIEW_STEP_NAME}" step: run \`reins install --review --model ${keptModel}\`, which adds the step with that provider's key. Nothing was written.`);
  }
  // no config and no provider named, but the step maps another provider's key by hand: the default config would not
  // work with it, so write nothing and name the command that matches the two (found by reins' review of PR 4)
  if (configText === null && !asked && added.handKeys) {
    throw new CliError(`The "${REVIEW_STEP_NAME}" step in ${WORKFLOW_FILE} maps ${added.handKeys.join(', ')}, not ${setup.key}: name its provider's model, for example \`reins install --review --model deepseek/deepseek-v4-flash\` (as models.dev names it), so the config matches that key. Nothing was written.`);
  }
  // the trigger the review needs, on the workflow as this run leaves it
  const trigger = withReadyTrigger(added.text ?? workflow);
  if (trigger.note) notes.push(trigger.note);
  const edited = trigger.text ?? added.text ?? workflow;
  if (edited !== before) write(WORKFLOW_FILE, edited);
  if (stepsState === 'updated') actions.push(`CI workflow: ${dryRun ? 'would update' : 'updated'} the AI review steps of ${WORKFLOW_FILE}, which an older reins wrote (same key, nothing else changed)`);
  if (trigger.text !== null) {
    actions.push(`CI workflow: ${dryRun ? 'would add' : 'added'} ready_for_review to the pull_request trigger of ${WORKFLOW_FILE}, so a draft marked ready gets its AI review`);
  }
  if (stepsState === 'edited' && !added.notes.length) {
    notes.push(`${WORKFLOW_FILE}: the AI review steps are not as this version writes them, and they have changes of this repo, so they were kept. To get the current ones, delete them (from their "# AI review (optional)" comment to the end of the "${REVIEW_STEP_NAME}" step, or of "${NOTE_STEP_NAME}" when it is there), run this again and put your changes back.`);
  }
  if (added.text === null) {
    if (stepsState !== 'updated') actions.push(`CI workflow: ${WORKFLOW_FILE} already has the "${REVIEW_STEP_NAME}" step (${stepsState === 'current' ? 'up to date' : 'kept'})`);
  }
  else if (added.keySwitched || added.toolsAdded || added.checkSynced) {
    if (added.keySwitched) actions.push(`CI workflow: ${dryRun ? 'would map' : 'mapped'} ${setup.key} in the "${REVIEW_STEP_NAME}" step of ${WORKFLOW_FILE}${added.toolsAdded || added.checkSynced ? '' : ' (nothing else changed)'}`);
    if (added.checkSynced) actions.push(`CI workflow: ${dryRun ? 'would point' : 'pointed'} the "${TOOLS_STEP_NAME}" key check at ${added.mapped}, the key the "${REVIEW_STEP_NAME}" step maps`);
    if (added.toolsAdded) actions.push(`CI workflow: ${dryRun ? 'would keep' : 'keeps'} opencode in the Actions cache: ${dryRun ? 'would add' : 'added'} the "${TOOLS_STEP_NAME}" steps before the "${REVIEW_STEP_NAME}" step of ${WORKFLOW_FILE}`);
  } else {
    const parts = [`the "${REVIEW_STEP_NAME}" step`, added.outputAdded && "its job's `outputs`", added.resolveJobAdded && `the ${RESOLVE_JOB} job`].filter(Boolean);
    actions.push(`CI workflow: ${dryRun ? 'would add' : 'added'} ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]} to ${WORKFLOW_FILE} (nothing else changed)`);
  }
  notes.push(...added.notes);
  const oldActions = oldActionsNote(edited);
  if (oldActions) notes.push(oldActions);
  notes.push(`In GitHub: Settings → Secrets and variables → Actions → New repository secret named ${setup.key}, with the provider's API key. Without it the step skips; the key never goes in the repo.`);
  for (const { rel, content } of dryRun ? [] : pending) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), content);
  }
  if (setup.also?.length) notes.push(`models.dev also lists ${setup.also.join(', ')} for ${setup.name}: another name for the same key, or something the provider needs too (check its docs). If it needs it, add it as a secret and map it in the "${REVIEW_STEP_NAME}" step's env, like ${setup.key}.`);
  notes.push('Commit and open a PR: the review comments on every non-draft PR from then on (label reins:skip-review to skip one).');
  return { actions, notes };
}

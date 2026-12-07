// `reins install --review`: turns on the AI review in a repo that already has reins: writes .reins/review/config.yml
// for a provider and adds the "AI review" step to the existing workflow, as text, so nothing else in the file changes.
// The provider key is the one thing a person does: a repo secret in GitHub.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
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

/**
 * Providers the review was tried with in phase 0: the model of each pass and the variable opencode reads.
 * Cheap models by default (2026-12-07: Sonnet finding cost $0.24 for one incremental push of 12 files, Haiku $0.03;
 * the config template names the stronger model as an option).
 */
export const PROVIDERS = {
  anthropic: { find: 'anthropic/claude-haiku-5-5', verify: 'anthropic/claude-haiku-5-5', key: 'ANTHROPIC_API_KEY' },
  google: { find: 'google/gemini-3.8-flash', verify: 'google/gemini-3.8-flash', key: 'GOOGLE_GENERATIVE_AI_API_KEY' },
  groq: { find: 'groq/openai/gpt-oss-120b', verify: 'groq/openai/gpt-oss-120b', key: 'GROQ_API_KEY' },
};

/** The AI review step of the workflow template, with the provider's key, re-indented so its `-` sits at `dashColumn`. */
export function reviewStepText(provider, dashColumn = 6) {
  const template = readTemplate(WORKFLOW_FILE);
  const at = template.indexOf(STEP_START);
  if (at === -1) throw new Error('the workflow template has no AI review step');
  const { key } = PROVIDERS[provider];
  const step = template.slice(at).replaceAll(`${TEMPLATE_KEY}: \${{ secrets.${TEMPLATE_KEY} }}`, `${key}: \${{ secrets.${key} }}`);
  const shift = dashColumn - 6;
  return step
    .replace(/\n+$/, '')
    .split('\n')
    .map((line) => (!line ? line : shift >= 0 ? ' '.repeat(shift) + line : line.slice(Math.min(-shift, line.length - line.trimStart().length))))
    .join('\n');
}

/**
 * Adds the AI review step at the end of the steps of the job that runs `reins check` (the first job otherwise).
 * @param {string} text the workflow
 * @returns {{ text: string | null, notes: string[] }} text null when the step is already there
 */
export function addReviewStep(text, provider) {
  const doc = parseDocument(text);
  if (doc.errors.length) throw new CliError(`${WORKFLOW_FILE} is not valid YAML: ${doc.errors[0].message.split('\n')[0]}`);
  const jobs = doc.get('jobs');
  if (!jobs?.items?.length) throw new CliError(`${WORKFLOW_FILE} has no jobs.`);
  const stepsOf = (job) => job.value?.get?.('steps');
  const runsCheck = (job) => stepsOf(job)?.items?.some((s) => /reins check/.test(String(s.get?.('run') ?? '')));
  const job = jobs.items.find(runsCheck) ?? jobs.items[0];
  const steps = stepsOf(job);
  if (!steps?.items?.length) throw new CliError(`${WORKFLOW_FILE}: the job ${job.key} has no steps.`);
  const notes = [];
  const existing = steps.items.find((s) => s.get?.('name') === REVIEW_STEP_NAME);
  if (existing) {
    const { key } = PROVIDERS[provider];
    const env = existing.get('env')?.toJSON?.() ?? {};
    if (!(key in env)) notes.push(`${WORKFLOW_FILE}: the "${REVIEW_STEP_NAME}" step does not map ${key}; for ${provider}, change its provider key line to \`${key}: \${{ secrets.${key} }}\`.`);
    return { text: null, notes };
  }

  const first = steps.items[0];
  const lineStart = text.lastIndexOf('\n', first.range[0] - 1) + 1;
  const dashColumn = text.slice(lineStart, first.range[0]).indexOf('-');
  const last = steps.items.at(-1);
  const newline = text.indexOf('\n', last.range[1] - 1);
  const insertAt = newline === -1 ? text.length : newline;
  const step = reviewStepText(provider, dashColumn === -1 ? 6 : dashColumn);
  const updated = `${text.slice(0, insertAt)}\n${step}${newline === -1 ? '\n' : ''}${text.slice(insertAt)}`;

  const permissions = doc.get('permissions')?.toJSON?.() ?? doc.get('permissions');
  // without a permissions key the token gets the repo's default, read-only in many organizations
  if (typeof permissions !== 'object' || permissions === null || permissions['pull-requests'] !== 'write' || permissions.issues !== 'write') {
    notes.push(`${WORKFLOW_FILE}: the review needs \`pull-requests: write\` and \`issues: write\` under \`permissions:\` (comments and its labels); add them.`);
  }
  const checkout = steps.items.find((s) => /^actions\/checkout@/.test(String(s.get?.('uses') ?? '')));
  if (!checkout || Number(checkout.getIn?.(['with', 'fetch-depth'])) !== 0) {
    notes.push(`${WORKFLOW_FILE}: the checkout step needs \`with: { fetch-depth: 0 }\` (the review compares with the base branch).`);
  }
  return { text: updated, notes };
}

/** The provider of an opencode model id (`google/gemini-…` → google), when reins knows its key. */
export const providerOfModel = (model) => Object.keys(PROVIDERS).find((name) => String(model ?? '').startsWith(`${name}/`)) ?? null;

const TEMPLATE_HEADER = /^# AI review of pull requests \(reins review --executor opencode\)\. Optional and off by default\.\n# To turn it on: copy this file to .*\n/;

/** The template's first lines tell how to turn the review on; the written config says it is on. */
export const activeConfigHeader = (text) =>
  text.replace(TEMPLATE_HEADER, '# AI review of pull requests (reins review --executor opencode): on in this repo while this file exists.\n# Change the models and options below; the provider\'s key is a repo secret, mapped in the workflow\'s "AI review" step.\n');

/** The config template with the provider's models. */
export function reviewConfigText(provider) {
  const { find, verify } = PROVIDERS[provider];
  return activeConfigHeader(readTemplate(CONFIG_TEMPLATE))
    .replace(/^( {2}find: )\S+/m, (_, field) => field + find)
    .replace(/^( {2}verify: )\S+/m, (_, field) => field + verify);
}

/**
 * @param {string} root
 * @param {{ provider?: string, dryRun?: boolean }} opts
 * @returns {{ actions: string[], notes: string[] }}
 */
export function installReview(root, { provider: requested, dryRun = false } = {}) {
  let provider = requested ?? 'anthropic';
  if (!PROVIDERS[provider]) throw new CliError(`Unknown provider "${provider}". Available: ${Object.keys(PROVIDERS).join(', ')} (another one: edit the models in ${CONFIG_FILE} and the key in the workflow step).`);
  const workflow = readText(root, WORKFLOW_FILE);
  if (workflow === null) throw new CliError(`No ${WORKFLOW_FILE}: run \`reins install\` first (its workflow already includes the AI review step).`);
  const actions = [];
  const notes = [];
  const write = (rel, content) => {
    if (dryRun) return;
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), content);
  };

  if (existsSync(path.join(root, CONFIG_FILE))) {
    actions.push(`AI review config: ${CONFIG_FILE} already exists (kept)`);
    // the kept config decides the provider: its models need that provider's key in the workflow step
    const model = loadReviewConfig(root)?.config?.models?.find;
    const kept = providerOfModel(model);
    if (kept && kept !== provider) {
      if (requested) notes.push(`${CONFIG_FILE} uses ${model} (${kept}), not ${requested}: the workflow step and the secret follow the config. To switch to ${requested}, set its models there (e.g. find: ${PROVIDERS[requested].find}) and run this again.`);
      provider = kept;
    } else if (model && !kept) {
      notes.push(`${CONFIG_FILE} uses ${model}: map that provider's key in the "${REVIEW_STEP_NAME}" step (it has ${PROVIDERS[provider].key}).`);
    }
  } else {
    write(CONFIG_FILE, reviewConfigText(provider));
    actions.push(`AI review config: ${dryRun ? 'would write' : 'wrote'} ${CONFIG_FILE} (find: ${PROVIDERS[provider].find}, verify: ${PROVIDERS[provider].verify})`);
  }

  const added = addReviewStep(workflow, provider);
  if (added.text === null) actions.push(`CI workflow: ${WORKFLOW_FILE} already has the "${REVIEW_STEP_NAME}" step (kept)`);
  else {
    write(WORKFLOW_FILE, added.text);
    actions.push(`CI workflow: ${dryRun ? 'would add' : 'added'} the "${REVIEW_STEP_NAME}" step to ${WORKFLOW_FILE} (nothing else changed)`);
  }
  notes.push(...added.notes);
  notes.push(`In GitHub: Settings → Secrets and variables → Actions → New repository secret named ${PROVIDERS[provider].key}, with the provider's API key. Without it the step skips; the key never goes in the repo.`);
  notes.push('Commit and open a PR: the review comments on every non-draft PR from then on (label reins:skip-review to skip one).');
  return { actions, notes };
}

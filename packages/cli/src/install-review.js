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
const JOB_START = '  # AI review threads (optional)';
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
  // OpenAI's cheapest current tier, priced like Haiku in models.dev (2026-12-08); not yet run end to end
  openai: { find: 'openai/gpt-6-luna', verify: 'openai/gpt-6-luna', key: 'OPENAI_API_KEY' },
  google: { find: 'google/gemini-3.8-flash', verify: 'google/gemini-3.8-flash', key: 'GOOGLE_GENERATIVE_AI_API_KEY' },
  groq: { find: 'groq/openai/gpt-oss-120b', verify: 'groq/openai/gpt-oss-120b', key: 'GROQ_API_KEY' },
};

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
export function upgradeToolsSteps(text) {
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
  return text.slice(0, stepStart) + `${reindent(tools, dashColumn - 6)}\n` + upgradedStep + text.slice(stepStart + stepText.length);
}

/** The AI review step of the workflow template, with the provider's key, re-indented so its `-` sits at `dashColumn`. */
export function reviewStepText(provider, dashColumn = 6) {
  const { key } = PROVIDERS[provider];
  const step = templateParts().step.replaceAll(`${TEMPLATE_KEY}: \${{ secrets.${TEMPLATE_KEY} }}`, `${key}: \${{ secrets.${key} }}`);
  return reindent(step, dashColumn - 6);
}

/** The job that resolves the review's threads, for a review step in job `jobKey`, its key at `keyColumn`. */
export function resolveJobText(jobKey, keyColumn = 2) {
  const job = templateParts().job.replaceAll('needs: reins', `needs: ${jobKey}`).replaceAll('needs.reins.', `needs.${jobKey}.`);
  return reindent(job, keyColumn - 2);
}

/**
 * Adds the AI review step at the end of the steps of the job that runs `reins check` (the first job otherwise).
 * @param {string} text the workflow
 * @returns {{ text: string | null, notes: string[], keySwitched?: boolean, toolsAdded?: boolean }} text null when the step is already there
 *   and needs nothing; when it is there with the template's Anthropic key line, that line is switched to the provider's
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
    let updated = null;
    if (!(key in env)) {
      // the template's own key line, untouched (`reins install` writes the step with it): switch it to the provider's
      const templateLine = `${TEMPLATE_KEY}: \${{ secrets.${TEMPLATE_KEY} }}`;
      const providerKeys = Object.keys(env).filter((name) => name.endsWith('_API_KEY'));
      const stepText = text.slice(existing.range[0], existing.range[1]);
      if (providerKeys.length === 1 && providerKeys[0] === TEMPLATE_KEY && stepText.split(templateLine).length === 2) {
        updated = text.slice(0, existing.range[0]) + stepText.replace(templateLine, `${key}: \${{ secrets.${key} }}`) + text.slice(existing.range[1]);
      } else {
        notes.push(`${WORKFLOW_FILE}: the "${REVIEW_STEP_NAME}" step does not map ${key}; for ${provider}, change its provider key line to \`${key}: \${{ secrets.${key} }}\`.`);
      }
    }
    if (!jobs.items.some((j) => String(j.key) === RESOLVE_JOB)) {
      notes.push(`${WORKFLOW_FILE}: the "${REVIEW_STEP_NAME}" step predates the ${RESOLVE_JOB} job that resolves the threads of fixed findings; delete the step (from its "# AI review (optional)" comment) and run this again.`);
    }
    const upgraded = upgradeToolsSteps(updated ?? text);
    if (upgraded === null && !new RegExp(`^\\s*- name: ${TOOLS_STEP_NAME}$`, 'm').test(updated ?? text)) {
      notes.push(`${WORKFLOW_FILE}: the "${REVIEW_STEP_NAME}" step installs opencode on every run; to keep it in the Actions cache, copy the "${TOOLS_STEP_NAME}" steps and the install lines of reins' workflow template (templates/${WORKFLOW_FILE}).`);
    }
    return { text: upgraded ?? updated, notes, keySwitched: updated !== null, toolsAdded: upgraded !== null };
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
  const outputs = outputsPair
    ? `\n${' '.repeat(fieldColumn + 2)}${OUTPUT_LINE}`
    : `${' '.repeat(fieldColumn)}outputs:\n${' '.repeat(fieldColumn + 2)}${OUTPUT_LINE}\n`;
  // the job that resolves the threads, after the last job
  const jobAt = lineEndAfter(jobs.items.at(-1).value.range[1]);
  const resolveJob = resolveJobText(String(job.key), keyColumn(job));
  // three insertions, applied from the start of the file; at the same offset, in this order
  const inserts = [
    { at: outputsAt, text: outputs },
    { at: stepAt, text: `\n${step}` },
    { at: jobAt, text: `\n\n${resolveJob}` },
  ]
    .map((insert, order) => ({ ...insert, order }))
    .sort((a, b) => a.at - b.at || a.order - b.order);
  let updated = '';
  let from = 0;
  for (const insert of inserts) {
    updated += text.slice(from, insert.at) + insert.text;
    from = insert.at;
  }
  updated += text.slice(from);
  if (!updated.endsWith('\n')) updated += '\n';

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
  if (!PROVIDERS[provider]) throw new CliError(`Unknown provider "${provider}". Available: ${Object.keys(PROVIDERS).join(', ')} (another one, such as DeepSeek or Qwen: run this without --provider, then set its models in ${CONFIG_FILE} and its key in the workflow step; see docs/getting-started.md).`);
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
  else if (added.keySwitched || added.toolsAdded) {
    write(WORKFLOW_FILE, added.text);
    if (added.keySwitched) actions.push(`CI workflow: ${dryRun ? 'would map' : 'mapped'} ${PROVIDERS[provider].key} in the "${REVIEW_STEP_NAME}" step of ${WORKFLOW_FILE}${added.toolsAdded ? '' : ' (nothing else changed)'}`);
    if (added.toolsAdded) actions.push(`CI workflow: ${dryRun ? 'would keep' : 'keeps'} opencode in the Actions cache: ${dryRun ? 'would add' : 'added'} the "${TOOLS_STEP_NAME}" steps before the "${REVIEW_STEP_NAME}" step of ${WORKFLOW_FILE}`);
  } else {
    write(WORKFLOW_FILE, added.text);
    actions.push(`CI workflow: ${dryRun ? 'would add' : 'added'} the "${REVIEW_STEP_NAME}" step, its job's \`outputs\` and the ${RESOLVE_JOB} job to ${WORKFLOW_FILE} (nothing else changed)`);
  }
  notes.push(...added.notes);
  notes.push(`In GitHub: Settings → Secrets and variables → Actions → New repository secret named ${PROVIDERS[provider].key}, with the provider's API key. Without it the step skips; the key never goes in the repo.`);
  notes.push('Commit and open a PR: the review comments on every non-draft PR from then on (label reins:skip-review to skip one).');
  return { actions, notes };
}

// .reins/review/config.yml: turns on the AI review (`reins review --executor opencode`). Optional: without it nothing changes.
import { parse } from 'yaml';
import { readText } from '../project.js';

export const CONFIG_FILE = '.reins/review/config.yml';
export const CONFIG_TEMPLATE = '.reins/core/review/config.example.yml';
export const SEVERITY_ORDER = ['critical', 'major', 'minor'];
/** How likely a finding is to happen, most likely first: the model's estimate, shown under each finding. */
export const LIKELIHOOD_ORDER = ['likely', 'uncommon', 'rare', 'very rare'];

const MODEL_RE = /^[\w.-]+\/\S+$/; // opencode ids: <provider>/<model>, the model part may hold more slashes
const VERSION_RE = /^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/;

/**
 * @typedef {{ models: { find: string, verify: string | null, fallback: string | null }, opencode: string,
 *   maxCostPerRun: number | null, timeoutMinutes: number, severities: string[], inline: string[], maxFindings: number, ignore: string[], language: string }} ReviewConfig
 */

/**
 * Parses and validates the config text. Every problem is collected with its field path.
 * @param {string} text
 * @returns {{ config: ReviewConfig | null, errors: string[] }}
 */
export function parseReviewConfig(text) {
  let raw;
  try {
    raw = parse(text);
  } catch (error) {
    return { config: null, errors: [`not valid YAML: ${error.message.split('\n')[0]}`] };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { config: null, errors: ['the file must be a YAML mapping'] };
  const errors = [];
  const known = ['models', 'opencode', 'max-cost-per-run', 'timeout-minutes', 'severities', 'inline', 'max-findings', 'ignore', 'language'];
  for (const key of Object.keys(raw)) if (!known.includes(key)) errors.push(`${key}: unknown key (known: ${known.join(', ')})`);

  const models = raw.models;
  const modelOf = (field, required) => {
    const value = models?.[field];
    if (value === undefined || value === null) {
      if (required) errors.push(`models.${field}: required (an opencode model id, <provider>/<model>)`);
      return null;
    }
    if (typeof value !== 'string' || !MODEL_RE.test(value)) {
      errors.push(`models.${field}: must be an opencode model id, <provider>/<model> (got ${JSON.stringify(value)})`);
      return null;
    }
    return value;
  };
  if (!models || typeof models !== 'object' || Array.isArray(models)) errors.push('models: required, with at least models.find');
  else for (const key of Object.keys(models)) if (!['find', 'verify', 'fallback'].includes(key)) errors.push(`models.${key}: unknown key (known: find, verify, fallback)`);
  const find = modelOf('find', true);
  const verify = modelOf('verify', false);
  const fallback = modelOf('fallback', false);

  const opencode = raw.opencode === undefined ? null : String(raw.opencode);
  if (opencode === null) errors.push('opencode: required, the opencode version the CI step installs (for example 1.19.6)');
  else if (!VERSION_RE.test(opencode)) errors.push(`opencode: must be an exact version like 1.19.6 (got ${JSON.stringify(raw.opencode)})`);

  const positiveNumber = (key, fallbackValue, { integer = false } = {}) => {
    const value = raw[key];
    if (value === undefined || value === null) return fallbackValue;
    if (typeof value !== 'number' || !(value > 0) || (integer && !Number.isInteger(value))) {
      errors.push(`${key}: must be a ${integer ? 'whole number' : 'number'} above 0 (got ${JSON.stringify(value)})`);
      return fallbackValue;
    }
    return value;
  };
  const maxCostPerRun = positiveNumber('max-cost-per-run', null);
  const timeoutMinutes = positiveNumber('timeout-minutes', 8);
  const maxFindings = positiveNumber('max-findings', 6, { integer: true });

  let severities = ['critical', 'major'];
  if (raw.severities !== undefined) {
    if (!Array.isArray(raw.severities) || !raw.severities.length) errors.push(`severities: must be a non-empty list of ${SEVERITY_ORDER.join(', ')}`);
    else {
      const bad = raw.severities.filter((s) => !SEVERITY_ORDER.includes(s));
      if (bad.length) errors.push(`severities: unknown ${bad.map((s) => JSON.stringify(s)).join(', ')} (known: ${SEVERITY_ORDER.join(', ')})`);
      else severities = SEVERITY_ORDER.filter((s) => raw.severities.includes(s));
    }
  }

  let inline = ['critical', 'major'];
  if (raw.inline !== undefined) {
    if (!Array.isArray(raw.inline)) errors.push(`inline: must be a list of ${SEVERITY_ORDER.join(', ')} (an empty list: no inline comments)`);
    else {
      const bad = raw.inline.filter((s) => !SEVERITY_ORDER.includes(s));
      if (bad.length) errors.push(`inline: unknown ${bad.map((s) => JSON.stringify(s)).join(', ')} (known: ${SEVERITY_ORDER.join(', ')})`);
      else inline = SEVERITY_ORDER.filter((s) => raw.inline.includes(s));
    }
  }

  let ignore = [];
  if (raw.ignore !== undefined) {
    if (!Array.isArray(raw.ignore) || raw.ignore.some((g) => typeof g !== 'string' || !g)) errors.push('ignore: must be a list of globs');
    else ignore = raw.ignore;
  }

  let language = 'en';
  if (raw.language !== undefined) {
    if (typeof raw.language !== 'string' || !raw.language.trim()) errors.push('language: must be a language name or code, like en or es');
    else language = raw.language.trim();
  }

  if (errors.length) return { config: null, errors };
  return { config: { models: { find, verify, fallback }, opencode, maxCostPerRun, timeoutMinutes, severities, inline, maxFindings, ignore, language }, errors };
}

/**
 * @param {string} root
 * @returns {{ config: ReviewConfig | null, errors: string[] } | null} null when the file does not exist
 */
export function loadReviewConfig(root) {
  const text = readText(root, CONFIG_FILE);
  return text === null || text === undefined ? null : parseReviewConfig(text);
}

/** Errors of a path that exists but cannot be read as a file. */
const UNREADABLE = new Set(['EISDIR', 'EACCES', 'EPERM', 'ENOTDIR', 'ENOENT']);

/** Compares two exact versions by their numbers (a pre-release suffix is ignored): negative when `left` is older. */
export function compareVersions(left, right) {
  const numbers = (version) => version.split(/[-+]/)[0].split('.').map(Number);
  const [a, b] = [numbers(left), numbers(right)];
  for (let index = 0; index < 3; index++) if (a[index] !== b[index]) return a[index] - b[index];
  return 0;
}

/**
 * The repo's opencode pin when it is older than the one reins was checked with: the pin of the config template in
 * .reins/core/ (refreshed by `reins update`). A repo keeps its own pin, so an old one stays after every update.
 * @param {string} root
 * @returns {{ pinned: string, verified: string } | null} null when the review is off, its config is invalid, or the pin is current
 */
export function opencodeBehind(root) {
  let pinned;
  let template;
  try {
    pinned = loadReviewConfig(root)?.config?.opencode;
    template = readText(root, CONFIG_TEMPLATE);
  } catch (error) {
    // doctor is informational: an unreadable file (a folder, no permission) is not its finding; anything else is a bug
    if (UNREADABLE.has(error?.code)) return null;
    throw error;
  }
  if (!pinned || typeof template !== 'string') return null;
  const verified = parseReviewConfig(template).config?.opencode;
  if (!verified || compareVersions(pinned, verified) >= 0) return null;
  return { pinned, verified };
}

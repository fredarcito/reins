// Runs one review pass through opencode headless (`opencode run --format json`) and reads its JSON events.
// reins never talks to a provider: opencode does, with the person's or CI's credentials.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * Read-only: the model reads and searches the repo; bash only for `reins impact`, which writes nothing. Not `reins notes`:
 * its `new --force` subcommand overwrites a note, and the notes of the reviewed files are already in the instructions.
 * The `title` agent is off: opencode otherwise sends the whole instructions twice per pass to its small model (a session
 * title and a message summary nobody reads), and those calls emit no `step_finish`, so their cost never reached the summary.
 * The `skill` tool (opencode 1.19) is off: it loads skills from the machine's ~/.agents/skills, outside the review's control.
 */
export const OPENCODE_CONFIG = {
  $schema: 'https://opencode.ai/config.json',
  autoupdate: false,
  share: 'disabled',
  mcp: {},
  agent: { title: { disable: true } },
  tools: { write: false, edit: false, patch: false, webfetch: false, todowrite: false, todoread: false, task: false, skill: false },
  permission: {
    edit: 'deny',
    webfetch: 'deny',
    skill: 'deny',
    external_directory: 'deny',
    bash: { '*': 'deny', 'npx @agentreins/cli impact *': 'allow' },
  },
};

/** The short message on the command line; the instructions go through stdin (opencode appends piped stdin to it). */
export const RUN_MESSAGE = 'Follow the review instructions below.';

/**
 * Environment for opencode: an isolated config home (no global config, no MCP servers), the repo's own
 * opencode.json and .opencode/ ignored (a pull request must not widen the permissions), no Claude Code files,
 * no GitHub tokens (the workflow posts; the model only reads).
 * @param {NodeJS.ProcessEnv} env
 * @param {string} configHome
 */
export function opencodeEnv(env, configHome) {
  const { GH_TOKEN, GITHUB_TOKEN, ACTIONS_RUNTIME_TOKEN, ACTIONS_ID_TOKEN_REQUEST_TOKEN, ...rest } = env; // the model never needs GitHub
  return {
    ...rest,
    XDG_CONFIG_HOME: configHome,
    OPENCODE_CONFIG_CONTENT: JSON.stringify(OPENCODE_CONFIG),
    OPENCODE_DISABLE_PROJECT_CONFIG: '1',
    OPENCODE_DISABLE_CLAUDE_CODE: '1',
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    OPENCODE_DISABLE_SHARE: '1',
  };
}

/**
 * @typedef {{ input: number, output: number, reasoning: number, cacheRead: number, cacheWrite: number }} Tokens
 * @typedef {{ text: string, tokens: Tokens, cost: number, steps: number, error: string | null }} PassEvents
 */

/** The longest provider error kept for the summary and the job log: enough for the cause, never a whole response. */
const PROVIDER_ERROR_MAX = 400;

/** A JSON text as an object, or null when it is not one. */
function parseJsonObject(text) {
  if (typeof text !== 'string') return text && typeof text === 'object' ? text : null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * The upstream provider's own message, which a router like OpenRouter keeps in `error.metadata.raw` of its response
 * body while its top-level message only says "Provider returned error". Null when the body carries none.
 * @param {unknown} responseBody
 */
function upstreamMessage(responseBody) {
  const metadata = parseJsonObject(responseBody)?.error?.metadata;
  if (!metadata || metadata.raw == null) return null;
  const raw = parseJsonObject(metadata.raw);
  const found = raw ? (raw.error?.message ?? raw.message ?? raw) : metadata.raw;
  const message = typeof found === 'string' ? found : JSON.stringify(found); // an object message is shown, not `[object Object]`
  return metadata.provider_name ? `${metadata.provider_name}: ${message}` : message;
}

/**
 * One line that says why a pass failed: the HTTP status, opencode's message and, when a router wrapped it, the
 * upstream provider's message. Cut to PROVIDER_ERROR_MAX characters.
 * @param {any} error the `error` of an opencode error event
 */
export function describeError(error) {
  const data = error?.data ?? {};
  // an empty message still names a failure: runPass tells a failed run by a non-empty error
  const message = String(data.message || error?.message || error?.name || 'unknown error');
  const upstream = upstreamMessage(data.responseBody);
  const status = Number.isInteger(data.statusCode) ? `HTTP ${data.statusCode}: ` : '';
  const line = `${status}${message}${upstream && !message.includes(upstream) ? ` (${upstream})` : ''}`.replace(/\s+/g, ' ').trim();
  const characters = Array.from(line); // by code point: a cut never splits an emoji into a lone surrogate
  return characters.length > PROVIDER_ERROR_MAX ? `${characters.slice(0, PROVIDER_ERROR_MAX - 1).join('')}…` : line;
}

/**
 * Reads opencode's JSON event stream (one JSON object per line). The answer is the text after the last tool call.
 * @param {string} stdout
 * @returns {PassEvents}
 */
export function parseEvents(stdout) {
  const tokens = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 };
  let texts = [];
  let cost = 0;
  let steps = 0;
  let error = null;
  for (const line of stdout.split('\n')) {
    if (!line.trim().startsWith('{')) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const part = event.part ?? {};
    if (event.type === 'tool_use') texts = [];
    else if (event.type === 'text' && typeof part.text === 'string') texts.push(part.text);
    else if (event.type === 'step_start') steps++;
    else if (event.type === 'step_finish') {
      const used = part.tokens ?? {};
      tokens.input += Number(used.input) || 0;
      tokens.output += Number(used.output) || 0;
      tokens.reasoning += Number(used.reasoning) || 0;
      tokens.cacheRead += Number(used.cache?.read) || 0;
      tokens.cacheWrite += Number(used.cache?.write) || 0;
      cost += Number(part.cost) || 0;
    } else if (event.type === 'error') {
      error = describeError(event.error);
    }
  }
  return { text: texts.join('\n').trim(), tokens, cost, steps, error };
}

/**
 * @typedef {PassEvents & { model: string, ok: boolean, providerError: boolean, missing: boolean }} PassRun
 */

/**
 * Runs `opencode run` once. Never throws for a failed run: `ok` is false and `error` says why.
 * `providerError` marks failures a fallback model may fix (an error event: credit, rate limit, 5xx).
 * @param {{ root: string, model: string, instructions: string, timeoutMinutes: number, env: NodeJS.ProcessEnv }} options
 * @returns {PassRun}
 */
export function runPass({ root, model, instructions, timeoutMinutes, env }) {
  const configHome = mkdtempSync(path.join(tmpdir(), 'reins-opencode-'));
  try {
    mkdirSync(path.join(configHome, 'opencode'), { recursive: true });
    writeFileSync(path.join(configHome, 'opencode', 'opencode.json'), JSON.stringify(OPENCODE_CONFIG, null, 2));
    const result = spawnSync('opencode', ['run', '-m', model, '--format', 'json', RUN_MESSAGE], {
      cwd: root,
      input: instructions,
      env: opencodeEnv(env, configHome),
      encoding: 'utf8',
      timeout: Math.round(timeoutMinutes * 60_000),
      maxBuffer: 256 * 1024 * 1024,
    });
    const events = parseEvents(result.stdout ?? '');
    const base = { ...events, model, providerError: false, missing: false };
    if (result.error?.code === 'ENOENT') return { ...base, ok: false, missing: true, error: 'opencode is not installed (not found on the PATH)' };
    if (result.error?.code === 'ETIMEDOUT' || result.signal === 'SIGTERM') return { ...base, ok: false, error: `stopped after the ${timeoutMinutes}-minute timeout` };
    if (result.error) return { ...base, ok: false, error: result.error.message };
    if (events.error) return { ...base, ok: false, providerError: true };
    if (result.status !== 0) {
      const detail = (result.stderr ?? '').trim().split('\n').filter(Boolean).slice(-1)[0];
      return { ...base, ok: false, error: `opencode exited with code ${result.status}${detail ? `: ${detail}` : ''}` };
    }
    if (!events.text) return { ...base, ok: false, error: 'opencode returned no answer' };
    return { ...base, ok: true };
  } finally {
    rmSync(configHome, { recursive: true, force: true });
  }
}

/** @returns {boolean} whether `opencode` runs on this PATH */
export function opencodeInstalled(env) {
  const result = spawnSync('opencode', ['--version'], { env, encoding: 'utf8', timeout: 30_000 });
  return !result.error && result.status === 0;
}

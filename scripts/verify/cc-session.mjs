// One turn of a real Claude Code session, for the tests with real agents (cc-notes.mjs, cc-pieces.mjs).
import { execFile } from 'node:child_process';

export const MODEL = 'haiku';
/** Claude Code's own variables: with them the new session would be a child of the one that runs the script. */
const OF_THE_PARENT = new Set(['CLAUDE_CODE_SESSION_ID', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT']);
let dollars = 0;
export const spent = () => `$${dollars.toFixed(2)}`;

/**
 * @param {string} root
 * @param {string} session a new id with `first`, else the one to go on with
 * @param {string} prompt
 * @param {{ first?: boolean, tools?: string[], flags?: string[], variables?: Record<string, string> }} [options] `tools`: allowed without asking
 * @returns {Promise<{ answer: string, denied: string[] }>} `denied`: the calls it was not allowed to make
 */
export function turn(root, session, prompt, { first = false, tools = [], flags = [], variables = {} } = {}) {
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !OF_THE_PARENT.has(name))), ...variables };
  const args = ['-p', prompt, first ? '--session-id' : '--resume', session, '--model', MODEL, '--setting-sources', 'project,local', '--output-format', 'json', ...flags];
  if (tools.length) args.push('--allowedTools', ...tools);
  return new Promise((resolve, reject) => {
    const child = execFile('claude', args, { cwd: root, env, maxBuffer: 1e8, timeout: 240_000 }, (error, stdout) => {
      if (error && !stdout) return reject(error);
      const result = JSON.parse(stdout);
      dollars += result.total_cost_usd ?? 0;
      return resolve({ answer: result.result ?? '', denied: (result.permission_denials ?? []).map((call) => JSON.stringify(call.tool_input)) });
    });
    child.stdin.end();
  });
}

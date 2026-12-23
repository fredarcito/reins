// reins doctor: local, informational process rules. Exit 0 unless --strict. Skipped in CI.
// Reads triage.log, the current branch's notebook, AGENTS.md and the local diff. No baseline, no adapter.
import { execFileSync } from 'node:child_process';
import { runDoctor, formatText, formatJson, scopeSignals, taskState } from '@agentreins/core';
import { ARCHITECTURE_FILE, CliError, isGitRepo } from '../context.js';
import { DOCTOR_FILE, listNotebooks, listRepoFiles, loadNotes, readDoctorConfig, readDomains, readText as read } from '../project.js';
import { TRIAGE_LOG, readTriage, taskFiles } from '../triage-log.js';
import { baseBranch } from '../base.js';
import { caughtSummary } from '../caught.js';
import { sessionId } from '../notebooks.js';
import { seenBy } from '../notes-seen.js';
import { readImporters } from '../impact-map.js';
import { CONFIG_FILE as REVIEW_CONFIG_FILE, opencodeBehind } from '../review/config.js';

export const options = {
  strict: { type: 'boolean' },
  json: { type: 'boolean' },
  base: { type: 'string' },
};

export const help = `Usage: reins doctor [options]

Local, informational checks of the workflow: the current task's level vs. its diff (since the commit on its
triage line, or the branch diff when the line has none), AGENTS.md size, the format of every progress notebook
of the branch, the module notes of what the branch touched (missing, not updated, still a draft, too long) and, for every
note, paths that match no file and files it names that no longer exist; with the AI review on, an opencode pin older than
the one reins was checked with. Never blocks (exit 0) unless --strict. Not meant for CI or git hooks: it is skipped when CI is set.
Thresholds: ${DOCTOR_FILE}.

Options:
  --strict      Exit 1 when there is any warning
  --json        JSON output
  --base <ref>  Base branch for the branch diff and for tasks already merged (default: as in reins check)`;

const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

/**
 * @param {{ root: string, values: Record<string, any>, out: (s: string) => void, env?: NodeJS.ProcessEnv }} ctx
 * @returns {Promise<number>}
 */
export async function doctor(ctx) {
  const { root, values, out } = ctx;
  const env = ctx.env ?? process.env;
  if (env.CI) {
    out('reins doctor is local-only and was skipped because CI is set. Use `reins check` in CI.');
    return 0;
  }

  const { result, notes, state } = doctorResult(root, values, env);
  if (values.json) out(formatJson(result, { warnings: notes }));
  else {
    out(formatText(result, { title: 'reins doctor', warnings: notes, baseline: false }));
    const caught = caughtSummary(root);
    if (caught) out(caught);
    const ready = readyToClose(state, result.violations, env);
    if (ready) out(ready);
  }
  return values.strict && result.violations.length ? 1 : 0;
}

/**
 * The line that proposes closing the task, at the moment it can be closed: a medium or large task still open, with
 * nothing left for the doctor to flag (`check` asks only when it passes too). Null otherwise, and always in CI.
 * The agent follows the output of the command it just ran far more reliably than a rule in AGENTS.md (DEV-8914:
 * a large task was never proposed for closing).
 * @param {ReturnType<typeof taskState>} state
 * @param {unknown[]} violations the doctor's
 * @param {NodeJS.ProcessEnv} env
 * @returns {string | null}
 */
export function readyToClose(state, violations, env) {
  if (env.CI || !state || state.closed || state.level === 'small' || violations.length) return null;
  return `Ready to close${state.task ? ` task ${state.task}` : ''} (${state.level}): nothing left for check or doctor to flag. When the person confirms it works, follow the done skill (\`reins-done\`) and close it with \`npx @agentreins/cli progress close\`.`;
}

/**
 * The warning to show mid-task when the task's diff already looks bigger than its declared level, or null.
 * Never throws: it runs after commands whose own work must not fail because of it.
 * @returns {{ message: string, fix: string } | null}
 */
export function levelDrift(root, env) {
  try {
    const v = doctorResult(root, {}, env).result.violations.find((x) => x.rule === 'triage-mismatch');
    return v ? { message: v.message, fix: v.fix } : null;
  } catch {
    return null;
  }
}

/**
 * The doctor's findings for the current branch and task, without printing. Shared with `progress close`, `check`
 * and `triage`. `state`: the current task from triage.log (`taskState`), null outside git, without a line, or when
 * the task's diff has no counted file.
 * @param {string} root
 * @param {Record<string, any>} values
 * @param {NodeJS.ProcessEnv} env
 */
export function doctorResult(root, values, env) {
  const config = readDoctorConfig(root);

  const notes = [];
  let branch = 'HEAD';
  let files = [];
  let anchor = null;
  let triage = { text: read(root, TRIAGE_LOG), log: null };
  if (!isGitRepo(root)) notes.push('Not a git repository: triage rules were skipped.');
  else {
    branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
    if (values.base) {
      try {
        git(root, ['rev-parse', '--verify', '--quiet', `${values.base}^{commit}`]);
      } catch {
        throw new CliError(`Base ref "${values.base}" not found.`);
      }
    }
    const base = baseBranch(root, values.base, env);
    triage = readTriage(root, base.ref);
    const task = taskFiles(root, triage.log, branch, { explicit: values.base, env, base });
    ({ files, anchor } = task);
    notes.push(...task.warnings);
    if (!task.since) notes.push('No base branch found: only uncommitted changes were compared.');
  }

  const result = runDoctor({
    config,
    branch,
    changedFiles: files,
    domains: readDomains(root, notes),
    importers: readImporters(root),
    architectureFile: ARCHITECTURE_FILE,
    triageLog: { file: TRIAGE_LOG, text: triage.text, log: triage.log },
    anchor,
    agentsMd: { file: 'AGENTS.md', text: read(root, 'AGENTS.md') },
    notebooks: listNotebooks(root, branch).map((n) => ({ file: n.file, text: n.text })),
    notes: loadNotes(root).notes,
    repoFiles: listRepoFiles(root),
    // the notes this agent session received; a person's terminal or CI has no session and skips note-unseen
    seenNotes: seenBy(root, sessionId(env)),
  });

  const behind = opencodeBehind(root);
  if (behind) notes.push(`${REVIEW_CONFIG_FILE} pins opencode ${behind.pinned}, older than ${behind.verified}, the version this reins was checked with: change its opencode: line to ${behind.verified} (the AI review installs it on its next run).`);

  // a task is only "current" while it has changes: once its work landed, its lines are stale and an older line
  // (written before lines had a commit) would otherwise read as an open task with nothing to close
  const signals = scopeSignals(files, [], ARCHITECTURE_FILE, config.triage.not_counted);
  const state = triage.log && (signals.files || signals.architecture) ? taskState(triage.log.entries, branch) : null;
  return { result, notes, state };
}

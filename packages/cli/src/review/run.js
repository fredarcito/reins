// `reins review --executor opencode`: the AI review. Collects the change, picks what is new since the last review,
// runs the passes through opencode and renders the summary comment. Plan: docs/proposals/ai-review.md, section 4.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { matchesAny } from '@agentreins/core';
import { CliError } from '../context.js';
import { CONFIG_FILE, CONFIG_TEMPLATE, loadReviewConfig } from './config.js';
import { hashFileDiff, parseMarker, planRange, splitDiff } from './marker.js';
import { opencodeInstalled, runPass } from './opencode.js';
import { asKnown, edgeFilesOf, edgeInstructions, extractJson, findInstructions, overviewOf, singleInstructions, stablePrefix, validateFindings, verifyInstructions } from './passes.js';
import { renderJson, renderSummary, unpriced } from './render.js';
import { hunksOf, inlinePlan } from './inline.js';

export const DEFAULT_IGNORE = [
  '**/package-lock.json', '**/pnpm-lock.yaml', '**/yarn.lock', '**/bun.lockb', '**/Gemfile.lock', '**/Cargo.lock',
  '**/composer.lock', '**/poetry.lock', '**/*.min.*', '**/dist/**', '**/build/**', '**/*.snap',
];
export const DIFF_BUDGET = 40_000;
const LATER = /(^|\/)(test|tests|spec|__tests__|docs?)\/|\.(test|spec)\.[^/]+$|\.md$/; // tests and docs go after the code

// core.quotepath=off: non-ASCII names stay readable (`café.js`, not `"caf\303\251.js"`) in diffs and name lists
const git = (root, args) => execFileSync('git', ['-c', 'core.quotepath=off', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
const tryGit = (root, args) => {
  try {
    return git(root, args);
  } catch {
    return null;
  }
};

/**
 * Code first, tests and docs after; whole files while they fit in the budget, the rest listed to be read from the repo.
 * @param {string[]} files
 * @param {Map<string, string>} chunks
 */
export function budgetDiff(files, chunks, budget = DIFF_BUDGET) {
  const ordered = [...files].sort((a, b) => Number(LATER.test(a)) - Number(LATER.test(b)) || a.localeCompare(b));
  let diff = '';
  const omitted = [];
  for (const file of ordered) {
    const chunk = chunks.get(file) ?? '';
    const room = budget - Buffer.byteLength(diff);
    if (Buffer.byteLength(chunk) <= room) diff += chunk;
    else if (!diff && room > 0) diff += `${Buffer.from(chunk).subarray(0, room).toString()}\n… [${file}: diff cut for size; read the file]\n`;
    else omitted.push(file);
  }
  return { diff, omitted };
}

/** Runs a pass; on a provider failure, once more with the fallback model; on an answer without JSON, once more. */
function runStage(stage, instructions, { root, config, env, warn }, usage) {
  const attempt = (model) => {
    const run = runPass({ root, model, instructions, timeoutMinutes: config.timeoutMinutes, env });
    usage.push({ stage, model, steps: run.steps, tokens: run.tokens, cost: run.cost });
    return run;
  };
  let run = attempt(config.models[stage === 'verify' ? 'verify' : 'find']);
  if (run.missing) return { run, json: null };
  if (!run.ok && run.providerError && config.models.fallback) {
    // the first failure would be lost once the fallback answers: the job log keeps it
    warn?.(`! warning  the ${stage} pass failed with ${run.model} (${run.error}); retrying with ${config.models.fallback}`);
    run = attempt(config.models.fallback);
  }
  if (!run.ok) return { run, json: null };
  // what an answer without JSON looked like, for the CI log: its size and how it ended (cut by a limit, or prose only)
  const noJson = (text) => warn?.(`! warning  the ${stage} pass answered without a valid JSON block (${text.length} characters); it ended with: ${JSON.stringify(text.slice(-300))}`);
  let json = extractJson(run.text);
  if (!json) {
    noJson(run.text);
    run = attempt(run.model);
    json = run.ok ? extractJson(run.text) : null;
    if (run.ok && !json) {
      noJson(run.text);
      run = { ...run, ok: false, error: 'the answer had no valid JSON block, twice' };
    }
  }
  return { run, json };
}

/** What the marker keeps of an open finding: enough to list it for the agent and to re-check it next push. */
const keep = ({ id, file, line, kind, title, severity, origin, status, likelihood, needs, why, fix, reason, found, anchor, anchor_start, suggestion, posted, unverified }) =>
  ({ id, file, line, kind, title, severity, ...(origin === 'touched' ? { origin } : {}), status, ...(likelihood ? { likelihood, needs } : {}), why, fix, reason, found, anchor, anchor_start, suggestion, ...(posted ? { posted } : {}), ...(unverified ? { unverified } : {}) });

// What a dismissal keeps to restore its finding when the thread reopens: not the inline suggestion and its anchors, only
// used to post the thread, which already exists. So a dismissal never takes more room in the marker (inside the summary
// comment, GitHub's limit: 65,536 characters) than its finding took while open; the marker itself has no size bound.
const closedFields = (finding) => {
  const { suggestion: _suggestion, anchor: _anchor, anchor_start: _anchorStart, ...kept } = keep(finding);
  return kept;
};

/**
 * @param {{ root: string, values: Record<string, any>, out: (s: string) => void, err?: (s: string) => void, env: NodeJS.ProcessEnv }} ctx
 * @param {{ base: string, label: string, files: string[], diff: string, checklist: string, notes: { file: string, body: string }[] }} collected
 */
export async function reviewWithOpencode(ctx, collected) {
  const { root, values, out, env } = ctx;
  const loaded = loadReviewConfig(root);
  if (!loaded) throw new CliError(`AI review is not configured: copy ${CONFIG_TEMPLATE} to ${CONFIG_FILE} and set the models.`);
  if (loaded.errors.length) throw new CliError(`${CONFIG_FILE} is not valid:\n${loaded.errors.map((e) => `  - ${e}`).join('\n')}`);
  const config = /** @type {import('./config.js').ReviewConfig} */ (loaded.config);

  let previous = null;
  // --full reviews every file again, but the previous marker still says which threads exist (not posted twice, resolved when fixed)
  if (values.previous) {
    const file = path.resolve(ctx.cwd ?? root, values.previous);
    if (!existsSync(file)) throw new CliError(`--previous: file not found: ${values.previous}`);
    previous = parseMarker(readFileSync(file, 'utf8'));
  }
  // Findings a person closed (their thread resolved, usually with a reason): out of the open list while their thread
  // stays resolved. Each keeps the whole finding, so reopening the thread brings it back as it was.
  let dismissed = new Map((previous?.dismissed ?? []).map((d) => [d.id, d]));
  if (values.dismissed) {
    const file = path.resolve(ctx.cwd ?? root, values.dismissed);
    let list;
    try {
      list = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      throw new CliError(`--dismissed: not a JSON list of {"id", "reason"} (${error.message.split('\n')[0]})`);
    }
    if (!Array.isArray(list)) throw new CliError('--dismissed: not a JSON list of {"id", "reason"}');
    // The list is every thread a person resolved now: a past dismissal missing from it had its thread reopened.
    const open = new Map((previous?.open ?? []).map((f) => [f.id, f]));
    const closedNow = new Map();
    for (const item of list) {
      const finding = dismissed.get(item?.id) ?? open.get(item?.id);
      if (!finding || closedNow.has(finding.id)) continue;
      const by = typeof item.by === 'string' && /^[A-Za-z0-9-]{1,39}(\[bot\])?$/.test(item.by) ? { by: item.by } : {}; // a GitHub login
      const { reason: _reason, by: _by, ...kept } = finding;
      closedNow.set(finding.id, { ...(dismissed.has(finding.id) ? kept : closedFields(finding)), reason: String(item.reason ?? '').trim().slice(0, 300), ...by });
    }
    // A dismissal saved by an older reins has no finding to restore (only id, title, file): it leaves the list and comes back
    // when a review finds it again.
    const reopened = [...dismissed.values()].filter((d) => !closedNow.has(d.id) && d.kind && d.status);
    dismissed = closedNow;
    if (previous) previous = { ...previous, open: [...previous.open, ...reopened.map(({ reason: _reason, by: _by, ...finding }) => finding)] };
  }
  if (previous) previous = { ...previous, open: previous.open.filter((f) => !dismissed.has(f.id)) };
  const head = git(root, ['rev-parse', 'HEAD']).trim();

  const chunks = splitDiff(collected.diff);
  const ignoreGlobs = [...DEFAULT_IGNORE, ...config.ignore];
  const ignored = collected.files.filter((f) => matchesAny(f, ignoreGlobs));
  const hashes = {};
  for (const file of collected.files) if (!ignored.includes(file) && chunks.has(file)) hashes[file] = hashFileDiff(chunks.get(file));
  const plan = planRange({ previous, hashes, full: values.full });
  const deleted = plan.review.filter((f) => /^deleted file mode /m.test(chunks.get(f) ?? ''));
  const toRead = plan.review.filter((f) => !deleted.includes(f));
  const reviewedSet = new Set(plan.review);
  const previousOpen = (previous?.open ?? []).map(asKnown);
  const recheck = previousOpen.filter((f) => reviewedSet.has(f.file) || !hashes[f.file]);
  const carried = previousOpen.filter((f) => !recheck.includes(f)).map((f) => ({ ...f, previous: true }));

  const usage = [];
  const result = {
    status: 'done',
    incremental: plan.incremental,
    since: plan.since,
    findings: carried,
    severities: config.severities,
    maxFindings: config.maxFindings,
    files: { reviewed: plan.review.length, total: collected.files.length, unchanged: plan.unchanged.length, ignored: ignored.length },
    notes: [],
    passes: usage,
    message: null,
    overview: null,
    // links to the reviewed lines, when the CLI runs in GitHub Actions (the workflow checks out the PR head)
    linkBase: env.GITHUB_REPOSITORY ? `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${env.GITHUB_REPOSITORY}/blob/${head}` : null,
    inline: { comments: [], resolve: [] },
    dismissed: [...dismissed.values()],
    marker: { v: 1, sha: head, files: hashes, open: carried.map(keep), dismissed: [...dismissed.values()] },
  };
  const spent = () => usage.reduce((total, p) => total + p.cost, 0);
  // The pull request's running total: the previous comment's plus this run's (a failed run costs too). A run with a model
  // that has no price counts apart, so the total never passes off its tokens as $0. A run cancelled by a newer push is
  // killed before it writes its comment, so what it spent is not counted.
  const pullRequestSpent = () => {
    const before = previous?.spent ?? { cost: 0, reviews: 0 };
    const total = { cost: Math.round((before.cost + spent()) * 1e6) / 1e6, reviews: before.reviews };
    const withoutPrice = (before.unpriced ?? 0) + (usage.length && unpriced(usage) ? 1 : 0);
    if (usage.length && !unpriced(usage)) total.reviews++;
    return withoutPrice ? { ...total, unpriced: withoutPrice } : total;
  };
  const finish = () => {
    result.marker.spent = pullRequestSpent();
    out(values.json ? renderJson(result) : renderSummary(result).trimEnd());
    return result.status === 'incomplete' ? 2 : 0;
  };

  // a deletion is reviewed too: something left in the repo may still use what it removed
  if (!toRead.length && !deleted.length && !recheck.length) {
    result.status = plan.review.length ? 'done' : 'nothing';
    return finish();
  }
  if (!opencodeInstalled(env)) throw new CliError(`opencode is not installed. Install the version pinned in ${CONFIG_FILE}: npm i -g opencode-ai@${config.opencode}`);

  // The change shown to the model: since the last review when that commit is still in the history, else the PR diff.
  let shown = chunks;
  let shownSince = null;
  if (plan.since && toRead.length && tryGit(root, ['merge-base', '--is-ancestor', plan.since, 'HEAD']) !== null) {
    const since = splitDiff(git(root, ['diff', plan.since, '--', ...toRead]));
    shown = new Map(toRead.map((f) => [f, since.get(f) ?? chunks.get(f) ?? '']));
    shownSince = plan.since;
  }
  const { diff, omitted } = budgetDiff(toRead, shown);
  const notes = collected.notes.filter((n) => n.applies.some((f) => reviewedSet.has(f)));
  result.notes = notes.map((n) => path.basename(n.file, '.md'));
  const prefix = stablePrefix({ checklist: collected.checklist, notes, language: config.language });
  const change = { files: toRead, diff, omitted, deleted, since: shownSince, base: collected.label };
  const files = new Set(plan.review);
  const openIds = new Map(previousOpen.map((f) => [f.id, f]));
  const closedList = [...dismissed.values()];
  const stage = { root, config, env, warn: ctx.err };
  const fail = (what, run, partial = []) => {
    result.status = 'incomplete';
    result.message = `The ${what} did not complete (${run.model}): ${run.error}. ${partial.length ? 'Below: what it found, not verified.' : 'This is not a clean review.'}`;
    ctx.err?.(`! warning  the ${what} did not complete (${run.model}): ${run.error}`); // the job log, beside the comment
    result.findings = [...carried, ...recheck.map((f) => ({ ...f, previous: true })), ...partial];
    // Keep the previous marker: the next run reviews these files again.
    result.marker = previous ? { ...previous, dismissed: [...dismissed.values()] } : { v: 1, sha: '', files: {}, open: [], dismissed: [...dismissed.values()] };
    return finish();
  };

  let final;
  if (!config.models.verify) {
    const { run, json } = runStage('find', singleInstructions(prefix, change, recheck, closedList), stage, usage);
    if (!json) return fail('review', run);
    result.overview = overviewOf(json);
    final = validateFindings(json.findings, { files, openIds, dismissed, stage: 'final', sha: head });
  } else {
    let candidates = [];
    if (toRead.length || deleted.length) {
      const { run, json } = runStage('find', findInstructions(prefix, change), stage, usage);
      if (!json) return fail('find pass', run);
      result.overview = overviewOf(json);
      candidates = validateFindings(json.findings, { files, stage: 'find', sha: head });
      // the rare cases, only where the find pass saw parsing or state kept for later; its candidates are verified like the rest
      const edgeFiles = edgeFilesOf(json, new Set(toRead));
      if (edgeFiles.length && !(config.maxCostPerRun !== null && spent() >= config.maxCostPerRun)) {
        const edges = runStage('edges', edgeInstructions(prefix, change, edgeFiles), stage, usage);
        const seen = new Set(candidates.map((c) => c.id));
        if (edges.json) candidates.push(...validateFindings(edges.json.findings, { files, stage: 'find', sha: head }).filter((c) => !seen.has(c.id)));
        else ctx.err?.(`! warning  the edge pass did not complete (${edges.run.model}): ${edges.run.error ?? 'no valid JSON block'}; the review goes on without it`);
      }
    }
    // Candidates nobody verified, for the cost cap and a failed verify pass. An open finding the find pass named again
    // (same id) is listed once, as the open one: a second copy would post a second thread. One a person closed stays closed.
    const unchecked = (reason) => candidates.filter((c) => !openIds.has(c.id) && !dismissed.has(c.id)).map((c) => ({ ...c, status: 'plausible', severity: c.kind === 'maintainability' ? 'minor' : 'major', why: c.trigger, fix: '', reason, found: head, unverified: true }));
    if (!candidates.length && !recheck.length) final = [];
    else if (config.maxCostPerRun !== null && spent() >= config.maxCostPerRun) {
      result.message = `Not verified: the find pass already spent $${spent().toFixed(2)} of max-cost-per-run ($${config.maxCostPerRun.toFixed(2)}).`;
      // not verified, so not known to be the change's own (it may predate it): listed, never blocking, no thread
      final = unchecked('not verified (cost cap)');
      final.push(...recheck.map((f) => ({ ...f, previous: true })));
    } else {
      // opencode prices tokens with its models.dev catalog: a cost of 0 means the model has no price there (local, free
      // or not listed), so there is nothing to compare with the cap; say so instead of implying it held
      const usedTokens = usage.some((p) => p.tokens.input + p.tokens.output + p.tokens.cacheRead > 0);
      if (config.maxCostPerRun !== null && usedTokens && spent() === 0) {
        result.message = `max-cost-per-run was not applied: ${[...new Set(usage.map((p) => p.model))].join(', ')} has no price in opencode's model catalog (models.dev), so the cost of this review is unknown.`;
      }
      const { run, json } = runStage('verify', verifyInstructions(prefix, change, candidates, recheck, closedList), stage, usage);
      if (!json) return fail('verify pass', run, unchecked('not verified'));
      result.overview = overviewOf(json) ?? result.overview; // the verify pass read the code around it: its words first
      final = validateFindings(json.findings, { files, openIds, dismissed, stage: 'final', sha: head });
    }
  }
  // Open findings the model did not mention stay open.
  const answered = new Set(final.map((f) => f.id));
  final.push(...recheck.filter((f) => !answered.has(f.id)).map((f) => ({ ...f, previous: true })));
  // Found again, in the same words or reworded: still closed. Listed under the rejected ones, so a different problem the
  // model matched with a dismissal is visible, never dropped in silence.
  const closedAgain = (f) => {
    const { by } = dismissed.get(f.id);
    return { ...f, status: 'rejected', reason: `the same problem as one ${by ? `@${by}` : 'a person'} closed` };
  };
  result.findings = [...carried, ...final.map((f) => (dismissed.has(f.id) ? closedAgain(f) : f))];
  const hunks = new Map([...chunks].map(([file, chunk]) => [file, hunksOf(chunk)]));
  result.inline = inlinePlan(result.findings, { inline: config.inline, severities: config.severities, hunks, previousOpen });
  result.marker.open = result.findings.filter((f) => f.status === 'confirmed' || f.status === 'plausible').map(keep);
  return finish();
}

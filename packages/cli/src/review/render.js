// The summary comment of the AI review (Markdown, edited in place on every push) and its JSON form.
import { SEVERITY_ORDER } from './config.js';
import { renderMarker } from './marker.js';

/** `@name` in model text never pings anyone: a zero-width space after the @. */
export const neutralize = (text) => String(text ?? '').replace(/@(?=[\w-])/g, '@​');

const OPEN = new Set(['confirmed', 'plausible']);
const rank = (finding) => SEVERITY_ORDER.indexOf(finding.severity) * 2 + (finding.kind === 'bug' ? 0 : 1);
const where = (finding) => `\`${finding.file}${finding.line ? `:${finding.line}` : ''}\``;

/**
 * @typedef {{ stage: string, model: string, steps: number, cost: number,
 *   tokens: { input: number, output: number, reasoning: number, cacheRead: number, cacheWrite: number } }} PassUsage
 * @typedef {{ status: 'done' | 'nothing' | 'incomplete', incremental: boolean, since: string | null, findings: object[],
 *   severities: string[], maxFindings: number, files: { reviewed: number, total: number, unchanged: number, ignored: number },
 *   notes: string[], passes: PassUsage[], message: string | null, inline?: { comments: object[], resolve: string[] }, marker: import('./marker.js').MarkerState }} ReviewResult
 */

/** Splits the findings for display. */
export function classify(result) {
  const active = result.findings.filter((f) => OPEN.has(f.status)).sort((a, b) => rank(a) - rank(b));
  const shown = active.filter((f) => result.severities.includes(f.severity));
  return {
    active,
    full: shown.slice(0, result.maxFindings),
    collapsed: shown.slice(result.maxFindings),
    hidden: active.filter((f) => !result.severities.includes(f.severity)),
    fixed: result.findings.filter((f) => f.status === 'fixed'),
    rejected: result.findings.filter((f) => f.status === 'rejected'),
  };
}

function headline(result, groups) {
  if (result.status === 'incomplete') return '### reins review · not completed';
  if (result.status === 'nothing') return `### reins review · nothing new to review${result.since ? ` since ${result.since.slice(0, 7)}` : ''}`;
  if (result.incremental) {
    const shown = [...groups.full, ...groups.collapsed]; // severities not shown are counted in the footer only
    const stillOpen = shown.filter((f) => f.previous).length;
    const fresh = shown.length - stillOpen;
    return `### reins review · this push: ${groups.fixed.length} fixed, ${stillOpen} still open, ${fresh} new`;
  }
  const count = groups.full.length + groups.collapsed.length;
  return count ? `### reins review · ${count} finding${count === 1 ? '' : 's'}` : '### reins review · no findings';
}

function full(finding) {
  const plausible = finding.status === 'plausible' ? ` (plausible: ${neutralize(finding.reason || 'depends on something the review could not see')})` : '';
  const found = finding.found ? ` · found in ${finding.found.slice(0, 7)}` : '';
  return [
    `**${finding.severity}** ${where(finding)}. ${neutralize(finding.title)}${plausible}`,
    [finding.why && `Why: ${neutralize(finding.why)}`, finding.fix && `Fix: ${neutralize(finding.fix)}`].filter(Boolean).join(' ') + found,
    '',
  ];
}

const oneLine = (finding, extra = '') => `- **${finding.severity ?? finding.kind}** ${where(finding)}. ${neutralize(finding.title)}${extra}`;

function details(summary, lines) {
  return lines.length ? ['<details><summary>' + summary + '</summary>', '', ...lines, '', '</details>', ''] : [];
}

const thousands = (n) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : String(n));

/** One line per review run: models, steps, tokens and cost. */
export function usageLine(passes) {
  if (!passes.length) return null;
  const parts = passes.map((p) => `${p.model} ${p.stage} ${p.steps} step${p.steps === 1 ? '' : 's'}`);
  const sum = (key) => passes.reduce((total, p) => total + (p.tokens[key] ?? 0), 0);
  const cached = sum('cacheRead');
  const input = sum('input') + cached;
  const cost = passes.reduce((total, p) => total + p.cost, 0);
  return `${parts.join(' + ')} · ${thousands(input)} in${cached ? ` (${thousands(cached)} cached)` : ''} / ${thousands(sum('output') + sum('reasoning'))} out · $${cost.toFixed(2)}`;
}

/**
 * @param {ReviewResult} result
 * @returns {string}
 */
export function renderSummary(result) {
  const groups = classify(result);
  const bugs = groups.full.filter((f) => f.kind === 'bug');
  const maintainability = groups.full.filter((f) => f.kind !== 'bug');
  const lines = [renderMarker(result.marker), headline(result, groups), ''];
  if (result.message) lines.push(neutralize(result.message), '');
  if (result.status === 'done' && !groups.full.length && !groups.collapsed.length) lines.push(result.incremental ? 'No open findings.' : 'Nothing found in the reviewed files.', '');
  for (const finding of bugs) lines.push(...full(finding));
  if (maintainability.length) lines.push('Maintainability (does not block):', '', ...maintainability.flatMap(full));
  lines.push(...details(`More findings (${groups.collapsed.length})`, groups.collapsed.map((f) => oneLine(f))));
  lines.push(...details(`Fixed by this push (${groups.fixed.length})`, groups.fixed.map((f) => oneLine(f))));
  lines.push(...details(`Checked and rejected (${groups.rejected.length})`, groups.rejected.map((f) => oneLine(f, f.reason ? `: ${neutralize(f.reason)}` : ''))));
  const { reviewed, total, unchanged, ignored } = result.files;
  const skipped = [unchanged && `${unchanged} unchanged since the last review`, ignored && `${ignored} ignored`].filter(Boolean).join(', ');
  const footer = [
    `Reviewed ${reviewed} of ${total} file${total === 1 ? '' : 's'}${skipped ? ` (${skipped})` : ''}`,
    result.notes.length && `notes: ${result.notes.join(', ')}`,
    groups.hidden.length && `${groups.hidden.length} ${[...new Set(groups.hidden.map((f) => f.severity))].join('/')} not shown`,
  ].filter(Boolean);
  lines.push(footer.join(' · '));
  const usage = usageLine(result.passes);
  if (usage) lines.push(usage);
  return lines.join('\n').trimEnd() + '\n';
}

/** @param {ReviewResult} result */
export function renderJson(result) {
  const groups = classify(result);
  return JSON.stringify(
    {
      status: result.status,
      incremental: result.incremental,
      since: result.since,
      message: result.message,
      findings: [...groups.full, ...groups.collapsed],
      hidden: groups.hidden,
      fixed: groups.fixed,
      rejected: groups.rejected,
      files: result.files,
      inline: result.inline ?? { comments: [], resolve: [] },
      usage: result.passes,
      marker: result.marker,
      summary: renderSummary(result),
    },
    null,
    2,
  );
}

/**
 * The open findings of a summary comment's marker, as a list for the coding agent (`reins review --findings <file>`).
 * @param {import('./marker.js').MarkerState} state
 */
export function renderFindingsList(state) {
  const open = [...state.open].sort((a, b) => rank(a) - rank(b));
  if (!open.length) return `No open findings in the reins review${state.sha ? ` of ${state.sha.slice(0, 7)}` : ''}.`;
  const lines = [`Open findings of the reins review of ${state.sha.slice(0, 7)} (${open.length}):`, ''];
  open.forEach((f, index) => {
    lines.push(`${index + 1}. **${f.severity}** ${where(f)}. ${f.title} (id ${f.id}${f.status === 'plausible' ? ', plausible' : ''}${f.posted ? ', has a thread on its line' : ''})`);
    if (f.why) lines.push(`   Why: ${f.why}`);
    if (f.fix) lines.push(`   Fix: ${f.fix}`);
    if (f.status === 'plausible' && f.reason) lines.push(`   To check: ${f.reason}`);
    if (typeof f.suggestion === 'string') lines.push(`   Suggested replacement for lines ${f.anchor_start ?? f.anchor}-${f.anchor}:`, '   ```', ...f.suggestion.split('\n').map((l) => `   ${l}`), '   ```');
  });
  return lines.join('\n');
}

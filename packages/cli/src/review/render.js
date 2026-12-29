// The summary comment of the AI review (Markdown, edited in place on every push) and its JSON form.
import { LIKELIHOOD_ORDER, SEVERITY_ORDER } from './config.js';
import { renderMarker } from './marker.js';

/** `@name` in model text never pings anyone: a zero-width space after the @. */
export const neutralize = (text) => String(text ?? '').replace(/@(?=[\w-])/g, '@​');

const OPEN = new Set(['confirmed', 'plausible']);
/** A problem (bug, security, performance), not maintainability: its alert color and its place in the order. */
const isProblem = (finding) => finding.kind !== 'maintainability';
/** Problems block, unless they were already there before the change or were never verified (cost cap, failed pass). */
export const blocks = (finding) => isProblem(finding) && finding.origin !== 'touched' && !finding.unverified;
/** Most likely first: a finding without the model's estimate counts as likely, so it is never buried. */
const likelihoodIndex = (finding) => Math.max(0, LIKELIHOOD_ORDER.indexOf(finding.likelihood));
const rank = (finding) => (SEVERITY_ORDER.indexOf(finding.severity) * 2 + (isProblem(finding) ? 0 : 1)) * LIKELIHOOD_ORDER.length + likelihoodIndex(finding);
/** Rare or very rare: the review's own estimate that it needs a hand edit or two failures at once. */
const isUnlikely = (finding) => likelihoodIndex(finding) >= LIKELIHOOD_ORDER.indexOf('rare');
const where = (finding) => `\`${finding.file}${finding.line ? `:${finding.line}` : ''}\``; // plain, for the agent's list

/**
 * @typedef {{ stage: string, model: string, steps: number, cost: number,
 *   tokens: { input: number, output: number, reasoning: number, cacheRead: number, cacheWrite: number } }} PassUsage
 * @typedef {{ status: 'done' | 'nothing' | 'incomplete', incremental: boolean, since: string | null, findings: object[],
 *   severities: string[], maxFindings: number, files: { reviewed: number, total: number, unchanged: number, ignored: number },
 *   notes: string[], passes: PassUsage[], message: string | null, overview?: string | null, linkBase?: string | null, dismissed?: { id: string, title?: string, file?: string, kind?: string, reason: string, by?: string }[], inline?: { comments: object[], resolve: string[] }, marker: import('./marker.js').MarkerState }} ReviewResult
 */

/** Splits the findings for display. */
export function classify(result) {
  const active = result.findings.filter((f) => OPEN.has(f.status)).sort((a, b) => rank(a) - rank(b));
  const visible = (f) => result.severities.includes(f.severity);
  const shown = active.filter((f) => visible(f) && f.origin !== 'touched');
  return {
    active,
    full: shown.slice(0, result.maxFindings),
    collapsed: shown.slice(result.maxFindings),
    // already there before this change, in lines it moves or rewrites: listed apart, never blocking
    touched: active.filter((f) => visible(f) && f.origin === 'touched'),
    hidden: active.filter((f) => !visible(f)),
    fixed: result.findings.filter((f) => f.status === 'fixed'),
    rejected: result.findings.filter((f) => f.status === 'rejected'),
  };
}

/**
 * The reins rider (8-bit, a four-frame gallop, outlined so it reads on light and dark themes), next to the title.
 * Source: docs/assets/reins-mascot.py, served from the main branch.
 */
export const MASCOT_URL = 'https://raw.githubusercontent.com/fredarcito/reins/main/docs/assets/reins-mascot.svg';

/** The severity and kind pills and the robot icon (docs/assets/review-badges.mjs), from the main branch like the rider. */
export const ASSETS_URL = 'https://raw.githubusercontent.com/fredarcito/reins/main/docs/assets/review';
const BADGES = new Set(['critical', 'major', 'minor', 'maintainability', 'security', 'performance', 'fixed', 'rejected', 'closed']);

/**
 * An image in the light or dark version of the reader's theme. Its alt text is the word itself, so the line still reads
 * where images are not shown (mail notifications, a terminal).
 * @param {string} name
 * @param {number} height
 */
export function themedImage(name, height = 18) {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="${ASSETS_URL}/${name}-dark.svg"><img src="${ASSETS_URL}/${name}.svg" alt="${name}" height="${height}" align="absmiddle"></picture>`;
}
const badge = (name) => (BADGES.has(name) ? themedImage(name) : name);

const LIKELIHOOD_WORD = { likely: 'Likely', uncommon: 'Uncommon', rare: 'Rare', 'very rare': 'Very rare' };
/**
 * The model's likelihood under a finding, small (<sub>) so the title stays what is read first: a signal meter, the word
 * and what it needs. Null when the model gave none (an older review, a failed field).
 * @param {object} finding
 */
export function likelihoodLine(finding) {
  if (!LIKELIHOOD_ORDER.includes(finding.likelihood)) return null;
  const file = `likelihood-${finding.likelihood.replace(' ', '-')}`;
  const meter = `<picture><source media="(prefers-color-scheme: dark)" srcset="${ASSETS_URL}/${file}-dark.svg"><img src="${ASSETS_URL}/${file}.svg" alt="" height="11" align="absmiddle"></picture>`;
  return `<sub>${meter} **${LIKELIHOOD_WORD[finding.likelihood]}**${finding.needs ? ` · needs ${prose(finding.needs)}` : ''}</sub>`;
}
const PROMPT_SUMMARY = `<summary>${themedImage('robot', 16)} Prompt for your coding agent</summary>`;

/** GitHub alert per finding: red for critical, orange for major, blue for minor, purple for maintainability (green reads as fixed). */
const ALERT = { critical: 'CAUTION', major: 'WARNING', minor: 'NOTE' };
const alertOf = (finding) => (isProblem(finding) ? ALERT[finding.severity] ?? 'NOTE' : 'IMPORTANT');
const flat = (text) => neutralize(text).replace(/\s*\n\s*/g, ' ').trim();
/**
 * Model text placed in the comment's Markdown: `<` outside code spans becomes `&lt;`, so a title that names a tag
 * (`the <sub> line`) shows as text instead of opening it (reins' review of PR #4 found it, and its own title showed it).
 * Inside backticks GitHub prints entities as typed, so code spans keep their `<`. The agent prompt (a code fence) uses flat.
 */
const CODE_SPAN = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g; // CommonMark: closed by a run of the same length only
const prose = (text) => {
  const plain = flat(text);
  let out = '';
  let last = 0;
  for (const span of plain.matchAll(CODE_SPAN)) {
    out += plain.slice(last, span.index).replace(/</g, '&lt;') + span[0];
    last = span.index + span[0].length;
  }
  return out + plain.slice(last).replace(/</g, '&lt;'); // a run never closed is plain text: escaped like the rest
};

/** `file:line`, linked to the reviewed commit when the repo is known (CI). */
export function location(finding, linkBase) {
  const label = `\`${finding.file}${finding.line ? `:${finding.line}` : ''}\``;
  return linkBase ? `[${label}](${linkBase}/${finding.file.split('/').map(encodeURIComponent).join('/')}${finding.line ? `#L${finding.line}` : ''})` : label;
}

/**
 * A collapsed prompt to paste into a coding agent: where, what, why, the fix, and to check it before changing code.
 * @param {object} finding
 */
export function agentPrompt(finding) {
  const text = [
    `In \`${finding.file}\`${finding.line ? ` around line ${finding.line}` : ''}: ${flat(finding.title)}`,
    finding.why && `Why: ${flat(finding.why)}`,
    LIKELIHOOD_ORDER.includes(finding.likelihood) && `Likelihood (the review's estimate): ${finding.likelihood}${finding.needs ? `, needs ${flat(finding.needs)}` : ''}`,
    finding.fix && `Suggested fix: ${flat(finding.fix)}`,
    finding.status === 'plausible' && `Not certain: ${flat(finding.reason || 'it depends on something the review could not see')}`,
    'Check it against the current code first. If it still applies, make the smallest change that fixes it and run the related tests. If it does not, say why and leave the code as it is.',
  ].filter(Boolean).join('\n\n');
  const fence = text.includes('```') ? '~~~~' : '```';
  return [`<details>${PROMPT_SUMMARY}`, '', `${fence}text`, text, fence, '', '</details>', ''];
}

/**
 * One finding as a GitHub alert block (shared by the summary and the inline comments), then its agent prompt.
 * @param {object} finding
 * @param {{ where?: string | null, extra?: string[], prompt?: boolean }} [options] where: the location line (none inline: the comment sits on it)
 */
export function findingBlock(finding, { where = null, extra = [], prompt = true } = {}) {
  const kind = finding.kind === 'security' || finding.kind === 'performance' ? finding.kind : null; // a bug needs no label
  const meta = [where, badge(finding.severity), kind && badge(kind), finding.status === 'plausible' ? 'plausible' : null, ...extra].filter(Boolean).join(' · ');
  const body = [
    finding.why && `**Why:** ${prose(finding.why)}`,
    finding.fix && `**Fix:** ${prose(finding.fix)}`,
    finding.status === 'plausible' && `**To check:** ${prose(finding.reason || 'it depends on something the review could not see')}`,
  ].filter(Boolean);
  const likelihood = likelihoodLine(finding);
  return [`> [!${alertOf(finding)}]`, `> **${prose(finding.title)}**`, `> ${meta}${likelihood ? `<br>${likelihood}` : ''}`, ...(body.length ? ['>', ...body.map((line) => `> ${line}`)] : []), '', ...(prompt ? agentPrompt(finding) : [])];
}

/**
 * The state in the title, readable from a notification or the comment list without opening it: bugs to fix, nothing
 * blocking (only maintainability or minor findings), all clear, or not completed.
 */
function headline(result, groups) {
  if (result.status === 'incomplete') return 'not completed';
  const shown = [...groups.full, ...groups.collapsed];
  const bugs = shown.filter(blocks).length;
  // A problem already there does not block, but it is named in the title: "to consider" buried a catch that returned
  // the error as data (~100 Bugsnag errors an hour) in the bench against plain Haiku (proposal 3.7).
  const touched = groups.touched.filter(isProblem).length;
  const others = shown.length - bugs + groups.touched.length - touched + groups.hidden.length;
  // every open finding rare or very rare: said in the title, so nobody feels the list must be emptied
  const open = [...shown, ...groups.touched, ...groups.hidden];
  const allRare = open.length > 0 && open.every(isUnlikely);
  const parts = [bugs ? `${bugs} to fix` : 'nothing blocking', touched && `${touched} already there`, !bugs && others && `${others} to consider${allRare ? ', all rare' : ''}`].filter(Boolean);
  return parts.length === 1 && !bugs ? 'all clear' : parts.join(' · ');
}

function status(result, groups) {
  if (result.status === 'incomplete') return `**Not completed.** ${neutralize(result.message ?? '')}`.trim();
  if (result.status === 'nothing') return `**Nothing new to review**${result.since ? ` since ${result.since.slice(0, 7)}` : ''}.`;
  const shown = [...groups.full, ...groups.collapsed];
  // severities outside `severities` (minor by default) are counted apart, so the line agrees with the title and the list
  const touched = groups.touched.length ? ` · ${groups.touched.length} already there` : '';
  const hiddenPills = [...SEVERITY_ORDER, 'maintainability'].filter((pill) => groups.hidden.some((f) => pillOf(f) === pill)); // the counts row's order
  const others = `${touched}${hiddenPills.map((pill) => ` · ${groups.hidden.filter((f) => pillOf(f) === pill).length} ${pill}`).join('')}`;
  if (result.incremental) {
    const stillOpen = shown.filter((f) => f.previous).length;
    return `**This push:** ${groups.fixed.length} fixed · ${stillOpen} still open · ${shown.length - stillOpen} new${others}`;
  }
  const files = `${result.files.reviewed} reviewed file${result.files.reviewed === 1 ? '' : 's'}`;
  if (shown.length) return `**${shown.length} finding${shown.length === 1 ? '' : 's'}** in ${files}${others}`;
  return others ? `**Nothing blocking** in ${files}${others}` : `**No findings** in ${files}.`;
}

/** One pill per severity with its count, problems first, then maintainability: what the review holds at a glance. */
function countsRow(groups) {
  const open = [...groups.full, ...groups.collapsed, ...groups.touched, ...groups.hidden];
  const count = (test) => open.filter(test).length;
  const cells = [
    ...SEVERITY_ORDER.map((severity) => [severity, count((f) => isProblem(f) && f.severity === severity)]),
    ['maintainability', count((f) => !isProblem(f))],
  ].filter(([, n]) => n > 0);
  return cells.length ? cells.map(([name, n]) => `${themedImage(name)} **${n}**`).join(' &nbsp; ') : null;
}

/** The pill a finding is listed under: its severity, or maintainability, the same split as the counts row. */
const pillOf = (finding) => (isProblem(finding) ? (finding.severity ?? finding.kind) : 'maintainability');

/**
 * A finding as a list line, its likelihood under it. In a list of one severity the section title already shows the pill,
 * so `pill: false` leaves it out of each line (the same word twice per line was noise).
 */
const oneLine = (finding, linkBase, extra = '', { pill = true } = {}) => {
  const likelihood = likelihoodLine(finding);
  const toCheck = finding.status === 'plausible' && !finding.unverified ? `. **Not confirmed, to check:** ${prose(finding.reason || 'it depends on something the review could not see')}` : '';
  return `- ${pill ? `${badge(pillOf(finding))} ` : ''}${location(finding, linkBase)} ${prose(finding.title)}${extra}${toCheck}${likelihood ? `<br>${likelihood}` : ''}`;
};

/** A collapsed section's title: its pill and the words after it (the pill's alt text starts the phrase), then the count. */
const sectionTitle = (pill, words, count) => `${themedImage(pill)} ${words} (${count})`;

/**
 * A collapsed list. Its items are separated by a blank line (a loose list): GitHub then gives each one its paragraph
 * margin, so the first does not sit tight under the title and a finding with its likelihood line has room around it.
 */
function details(summary, lines) {
  return lines.length ? ['<details><summary>' + summary + '</summary>', '', ...lines.flatMap((line) => [line, '']), '</details>', ''] : [];
}

const thousands = (n) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : String(n));

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** A pass that spent tokens and reported no cost: a free model, or one with no price in models.dev (opencode can't tell). */
const noCost = (p) => p.cost === 0 && p.tokens.input + p.tokens.output + p.tokens.cacheRead > 0;

/**
 * Whether a run had a pass with no cost reported. run.js counts such runs apart in the pull request's total.
 * @param {PassUsage[]} passes
 */
export function unpriced(passes) {
  return passes.some(noCost);
}

/**
 * How each model is named in the comment: without its provider (`anthropic/claude-haiku-5-5` → `claude-haiku-5-5`),
 * unless two models of the run would then read the same. Escaped: the ids come from the pull request's config.
 * @param {string[]} ids
 * @returns {Map<string, string>}
 */
function modelNames(ids) {
  const short = (id) => (id.includes('/') ? id.slice(id.indexOf('/') + 1) : id);
  const counts = new Map();
  for (const id of ids) counts.set(short(id), (counts.get(short(id)) ?? 0) + 1);
  return new Map(ids.map((id) => [id, prose(counts.get(short(id)) > 1 ? id : short(id))]));
}

/**
 * The cost of a review for the reader: the money first, the model once, the technical detail folded. Once the pull
 * request has had more than one review, its running total follows the push's cost. A run with no passes (nothing new
 * to review) still shows the total, even after a single review: it has no push cost to stand for it. A pass with no cost
 * reported is said, never shown as $0.00.
 * @param {PassUsage[]} passes
 * @param {import('./marker.js').Spent} [spent]
 * @returns {{ line: string | null, details: string | null }}
 */
export function usageLine(passes, spent) {
  const withoutCost = spent?.unpriced ?? 0;
  const reviews = spent ? spent.reviews + withoutCost : 0;
  let total = null;
  if (reviews > 1 || (reviews && !passes.length)) {
    total = spent.reviews
      ? `$${spent.cost.toFixed(2)} for this pull request over ${plural(reviews, 'review')}${withoutCost ? ` (${withoutCost} with no cost reported)` : ''}`
      : `no cost reported for this pull request over ${plural(reviews, 'review')}`;
  }
  if (!passes.length) return { line: total, details: null };
  const ids = [...new Set(passes.map((p) => p.model))];
  const names = modelNames(ids);
  const cost = passes.reduce((sumSoFar, p) => sumSoFar + p.cost, 0);
  const missing = passes.filter(noCost).length;
  let pushCost = `**$${cost.toFixed(2)}**`;
  if (missing === passes.length) pushCost = 'no cost reported (a free model, or no price in models.dev)';
  else if (missing) pushCost += ` + no cost reported for ${plural(missing, 'pass')}`;
  const line = [`${pushCost} this push`, total, ids.length === 1 ? names.get(ids[0]) : plural(ids.length, 'model')].filter(Boolean).join(' · ');
  const sum = (key) => passes.reduce((sumSoFar, p) => sumSoFar + (p.tokens[key] ?? 0), 0);
  const cached = sum('cacheRead');
  const input = sum('input') + cached;
  const stages = passes.map((p) => `${p.stage}${ids.length > 1 ? ` (${names.get(p.model)})` : ''} ${plural(p.steps, 'step')}`);
  const tokens = `${thousands(input)} tokens in${cached ? (cached === input ? ' (all cached)' : ` (${thousands(cached)} cached)`) : ''} / ${thousands(sum('output') + sum('reasoning'))} out`;
  return { line, details: `${stages.join(', ')} · ${tokens}` };
}

/**
 * @param {ReviewResult} result
 * @returns {string}
 */
export function renderSummary(result) {
  const groups = classify(result);
  const linkBase = result.linkBase ?? null;
  const bugs = groups.full.filter(isProblem);
  const maintainability = groups.full.filter((f) => !isProblem(f));
  const block = (f) => findingBlock(f, { where: location(f, linkBase), extra: f.found ? [`found in ${f.found.slice(0, 7)}`] : [] });
  const lines = [renderMarker(result.marker), `### <img src="${MASCOT_URL}" width="48" height="36" alt=""> reins review · ${headline(result, groups)}`, '', status(result, groups), ''];
  const counts = countsRow(groups);
  if (counts && result.status !== 'incomplete') lines.push(counts, '');
  // what the change does, by behavior, so the findings land on a shape the reader already has
  if (result.overview && result.status !== 'incomplete') lines.push(`**What this ${result.incremental ? 'push' : 'pull request'} changes:** ${prose(result.overview)}`, '');
  if (result.message && result.status !== 'incomplete') lines.push('> [!NOTE]', `> ${prose(result.message)}`, '');
  for (const finding of bugs) lines.push(...block(finding));
  if (groups.touched.length) {
    // max-findings counts these too, after the change's own: the rest is listed collapsed
    const room = Math.max(0, result.maxFindings - groups.full.length);
    lines.push('**Already there, in code this change touched** (does not block: fix it while you are here)', '');
    lines.push(...groups.touched.slice(0, room).flatMap((f) => findingBlock(f, { where: location(f, linkBase), extra: ['already there'] })));
    lines.push(...details(`More already there (${groups.touched.length - Math.min(room, groups.touched.length)})`, groups.touched.slice(room).map((f) => oneLine(f, linkBase))));
  }
  // after the change's own problems and the ones already there: maintainability never blocks
  if (maintainability.length) lines.push('**Maintainability** (does not block)', '', ...maintainability.flatMap(block));
  lines.push(...details(`More findings (${groups.collapsed.length})`, groups.collapsed.map((f) => oneLine(f, linkBase))));
  // the severities not shown in full: one collapsed list each, its pill and count as the title (like the counts row);
  // maintainability gets its own list, so a maintainability finding of a hidden severity is not counted as that severity
  for (const pill of [...SEVERITY_ORDER, 'maintainability']) {
    const hidden = groups.hidden.filter((f) => pillOf(f) === pill);
    lines.push(...details(sectionTitle(pill, 'findings', hidden.length), hidden.map((f) => oneLine(f, linkBase, f.origin === 'touched' ? ' (already there)' : '', { pill: false }))));
  }
  lines.push(...details(sectionTitle('fixed', 'by this push', groups.fixed.length), groups.fixed.map((f) => oneLine(f, linkBase))));
  const dismissed = result.dismissed ?? [];
  lines.push(...details(sectionTitle('closed', 'by a person', dismissed.length), dismissed.map((d) => `- \`${d.file ?? '?'}\` ${prose(d.title ?? d.id)}${d.by ? ` (closed by ${neutralize(`@${d.by}`)})` : ''}${d.reason ? `: ${prose(d.reason)}` : ''}`)));
  lines.push(...details(sectionTitle('rejected', 'after checking', groups.rejected.length), groups.rejected.map((f) => oneLine(f, linkBase, f.reason ? `: ${prose(f.reason)}` : ''))));
  const { reviewed, total, unchanged, ignored } = result.files;
  const skipped = [unchanged && `${unchanged} unchanged since the last review`, ignored && `${ignored} ignored`].filter(Boolean).join(', ');
  const footer = [
    `Reviewed ${reviewed} of ${total} file${total === 1 ? '' : 's'}${skipped ? ` (${skipped})` : ''}`,
    result.notes.length && `notes: ${result.notes.join(', ')}`,
  ].filter(Boolean);
  const usage = usageLine(result.passes, result.marker?.spent);
  lines.push(`<sub>${[footer.join(' · '), usage.line].filter(Boolean).join('<br>')}</sub>`);
  if (usage.details) lines.push('', `<details><summary><sub>Cost details</sub></summary>`, '', `<sub>${usage.details}</sub>`, '', '</details>');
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
      overview: result.overview ?? null,
      findings: [...groups.full, ...groups.collapsed],
      touched: groups.touched,
      hidden: groups.hidden,
      fixed: groups.fixed,
      rejected: groups.rejected,
      dismissed: result.dismissed ?? [],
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
    lines.push(`${index + 1}. **${f.severity}** ${where(f)}. ${f.title} (id ${f.id}${f.status === 'plausible' ? ', plausible' : ''}${f.origin === 'touched' ? ', already there before this pull request' : ''}${f.posted ? ', has a thread on its line' : ''})`);
    if (f.why) lines.push(`   Why: ${f.why}`);
    if (LIKELIHOOD_ORDER.includes(f.likelihood)) lines.push(`   Likelihood (the review's estimate): ${f.likelihood}${f.needs ? `, needs ${f.needs}` : ''}`);
    if (f.fix) lines.push(`   Fix: ${f.fix}`);
    if (f.status === 'plausible' && f.reason) lines.push(`   To check: ${f.reason}`);
    if (typeof f.suggestion === 'string') lines.push(`   Suggested replacement for lines ${f.anchor_start ?? f.anchor}-${f.anchor}:`, '   ```', ...f.suggestion.split('\n').map((l) => `   ${l}`), '   ```');
  });
  return lines.join('\n');
}

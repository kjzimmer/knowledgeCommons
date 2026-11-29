// app/src/site/pages/question.ts
// The question page (change brief 0.1, section 12; SRF-PUB-004, SRF-PUB-005): the reading at the top (collapsible
// on a phone, beside the dialog on a wide screen) with each point's status, level, provenance, sources, strongest
// objection, the challenger's case and the audit; what we don't know; the revision history; then the dialog.
// The same components render the design sample on /design, with sample data labelled as such.

import { commons } from '../../content/load';
import { html, Html } from '../../lib/html';
import { LEVEL_LABEL, PROVENANCE_LABEL, provenanceSummary, PointLike, RevisionLike, SourceLike } from '../../loop/format';
import { fileAccess } from '../../ops/artifact-files';
import { markdown } from '../ui';

export const ORIGIN_LABEL: Record<string, string> = {
  karl: 'Posed by Karl (seed question)',
  participant: 'Posed by a participant',
  'holon-gap': 'A gap from a Holon conversation, shared by the asker',
  mined: 'Mined from an artifact',
  dialog: 'Raised in a dialog',
  challenge: 'A challenge question',
};

const STATUS_NAME: Record<string, string> = {
  settled: 'Settled', leaning: 'Leaning', contested: 'Contested', unknown: 'Unknown', 'not-studied': 'Not studied',
};

export interface CheckResult { pass: boolean; note: string }
export interface PointCheck {
  pointKey: string;
  integrity: CheckResult;
  reasoning: CheckResult;
  independence: CheckResult;
  selfReinforcement: CheckResult;
}
export interface ChallengeView { pointKey: string; text: string; sources: { artifactId?: string; citation?: string; location?: string }[]; questions: string[]; model: string }
export interface AuditView { targetKind: string; checks: unknown; passed: boolean; model: string; createdAt: Date }
export interface RevisionView extends RevisionLike {
  id: string;
  missing: { what: string; why?: string }[];
  challenges: ChallengeView[];
  audits: AuditView[];
}
export interface QuestionView {
  id: string;
  text: string;
  origin: string;
  originDetail: string | null;
  domains: string[];
  status: string;
  seed: boolean;
}

const when = (d: Date) => d.toISOString().slice(0, 10);

function sourceCard(s: SourceLike): Html {
  const c = commons();
  if (s.entryId) {
    const e = c.entries.get(s.entryId);
    return html`<div class="source-card"><span class="src-title"><a href="/entries/${s.entryId}">${e?.claim ?? s.entryId}</a></span><span class="badge ai">Earlier AI-drafted entry</span><span class="src-note">An entry is not evidence: it is material drafted earlier by an AI and not yet reviewed.${s.provenance ? ` Provenance: ${PROVENANCE_LABEL[s.provenance] ?? s.provenance}.` : ''}</span></div>`;
  }
  const a = s.artifactId ? c.artifacts.get(s.artifactId) : undefined;
  const held = a && (a.fullText || (a.storedFile && fileAccess(a.rights) !== 'none'));
  return html`<div class="source-card">
  <span class="src-title">${a ? html`<a href="/artifacts/${a.id}">${a.citation}</a>` : s.artifactId}${s.location ? html` <span class="muted">· ${s.location}</span>` : ''}</span>
  ${held ? html`<span class="badge ok">Full text held</span>` : html`<span class="badge">Citation only</span>`}
  ${s.provenance ? html`<span class="badge ${s.provenance === 'verified-full-text' ? 'ok' : s.provenance === 'unverifiable' ? 'warn' : ''}">${PROVENANCE_LABEL[s.provenance] ?? s.provenance}</span>` : ''}
  ${s.independenceNote ? html`<span class="src-note">Independence: ${s.independenceNote}</span>` : ''}
  ${s.provenance === 'unverifiable' ? html`<span class="src-note">The commons does not hold this text, so what the point says about this source rests on the model's knowledge of it.</span>` : ''}
</div>`;
}

function checkLine(name: string, c: CheckResult | undefined): Html {
  if (!c) return html``;
  return html`<li class="${c.pass ? 'pass' : 'fail'}"><strong>${name}:</strong> ${c.pass ? 'passed' : 'failed'}${c.note ? html`. ${c.note}` : ''}</li>`;
}

export function pointBlock(p: PointLike, n: number, challenge: ChallengeView | undefined, check: PointCheck | undefined, opts: { canEndorse: boolean }): Html {
  const prov = provenanceSummary(p.sources);
  const failed = check && !(check.integrity.pass && check.reasoning.pass && check.independence.pass);
  return html`<article class="point st-${p.status}" id="point-${p.key}">
  <p class="claim-text">${n}. ${p.claim}</p>
  <div class="meta">
    <span class="badge status-${p.status}">${STATUS_NAME[p.status] ?? p.status}</span>
    <span class="badge level-${p.level}">${LEVEL_LABEL[p.level] ?? p.level}</span>
    ${failed ? html`<span class="badge level-failed">Failed a check</span>` : ''}
    <span class="badge ai">AI-made</span>
    ${prov ? html`<span class="prov-summary">${prov}</span>` : ''}
  </div>
  <p class="rationale">${p.rationale}</p>
  <p class="objection"><strong>Strongest objection:</strong> ${p.objection}</p>
  <details><summary>Sources (${p.sources.length})</summary>${p.sources.length ? p.sources.map(sourceCard) : html`<p class="muted">No sources: this point rests on the curator's reasoning alone.</p>`}</details>
  ${challenge ? html`<details><summary>The challenger's case</summary><div class="challenge"><p>${challenge.text}</p><p class="muted">${challenge.sources.length ? html`Sources: ${challenge.sources.map((s) => s.artifactId ?? s.citation ?? '').join('; ')}` : 'Unsourced.'} Written by the challenger (${challenge.model}).</p></div></details>` : ''}
  ${check ? html`<details${failed ? ' open' : ''}><summary>The audit</summary><ul class="audit-checks">${checkLine('Integrity', check.integrity)}${checkLine('Reasoning', check.reasoning)}${checkLine('Independence', check.independence)}${checkLine('Self-reinforcement', check.selfReinforcement)}</ul></details>` : ''}
  <div class="endorse" aria-label="Your response to this point">
    <button type="button" disabled>Endorse</button><button type="button" disabled>Accept with reservations</button><button type="button" disabled>Dispute</button>
  </div>
  ${opts.canEndorse ? '' : html`<p class="muted" style="font-size: var(--text-xs)">Endorsing opens when you join as a participant (later in change brief 0.1).</p>`}
</article>`;
}

/** The checks on each point, from the revision's audit of the reading */
export function pointChecks(r: RevisionView): Map<string, PointCheck> {
  const audit = [...r.audits].filter((a) => a.targetKind === 'revision').sort((a, b) => +b.createdAt - +a.createdAt)[0];
  const checks = (audit?.checks ?? []) as PointCheck[];
  return new Map(checks.map((c) => [c.pointKey, c]));
}

export function readingBlock(q: QuestionView, revisions: RevisionView[], opts: { canEndorse: boolean }): Html {
  const latest = revisions[revisions.length - 1];
  if (!latest) {
    return html`<details class="reading-panel" open><summary>The reading</summary><div class="empty-state">No reading yet. When the curator drafts one, it is challenged and audited before it shows here as audited.</div></details>`;
  }
  const recorded = [...revisions].reverse().find((r) => r.kind === 'recorded');
  const shown = latest.kind === 'working-draft' && recorded ? recorded : latest;
  const checks = pointChecks(shown);
  const challengeBy = new Map(shown.challenges.map((c) => [c.pointKey, c]));
  const points = [...shown.points].sort((a, b) => a.order - b.order);
  const audited = shown.audits.some((a) => a.targetKind === 'revision');
  return html`<details class="reading-panel" open>
<summary>The reading <span class="badge">revision ${shown.number}</span></summary>
${latest.kind === 'working-draft' ? html`<p class="working-draft"><strong>A working draft is open (revision ${latest.number}), not yet audited.</strong> ${latest.changeNote}</p>` : ''}
<p class="muted" style="font-size: var(--text-s)">Written by the curator (AI, ${shown.model}), ${when(shown.createdAt)}. ${audited ? 'Challenged and audited.' : shown.challenges.length ? 'Challenged; the audit is in progress.' : 'Not yet challenged or audited.'}</p>
<p class="reading-summary">${shown.summary}</p>
${points.map((p, i) => pointBlock(p, i + 1, challengeBy.get(p.key), checks.get(p.key), opts))}
<h3>What we don't know</h3>
<div>${markdown(shown.unknowns)}</div>
${shown.missing.length ? html`<h3>What the commons is missing</h3><ul>${shown.missing.map((m) => html`<li>${m.what}${m.why ? html` <span class="muted">${m.why}</span>` : ''}</li>`)}</ul><p class="muted" style="font-size: var(--text-s)">The scout looks for open works to fill these.</p>` : ''}
<p class="endorsed-note"><strong>About the "endorsed" level:</strong> it is not active yet. A point is meant to reach it when people who usually disagree endorse it, and how to tell that their positions differ still needs design. With one participant, nothing could reach it anyway, and the commons says so rather than pretend.</p>
${revisions.length > 1 ? html`<details><summary>Revision history (${revisions.length})</summary><ol>${revisions.map((r) => html`<li>Revision ${r.number}, ${r.kind === 'working-draft' ? 'working draft' : 'recorded'}, ${when(r.createdAt)}${r.changeNote ? html`: ${r.changeNote}` : ''}${r.reason ? html` <span class="muted">Why: ${r.reason}</span>` : ''}</li>`)}</ol></details>` : ''}
</details>`;
}

export function questionHeader(q: QuestionView): Html {
  const c = commons();
  const domains = q.domains.map((d) => c.map.areas.find((a) => a.id === d)?.name ?? c.map.topics.find((t) => t.id === d)?.name ?? d);
  return html`<p class="crumbs"><a href="/questions">Questions</a></p>
<h1 class="question-text">${q.text}</h1>
<p class="origin">${ORIGIN_LABEL[q.origin] ?? q.origin}${domains.length ? html` · ${domains.join(', ')}` : ''}${q.status !== 'open' ? html` · <span class="badge warn">${q.status}</span>` : ''}</p>`;
}

export function questionPage(q: QuestionView, revisions: RevisionView[], opts: { canEndorse: boolean }): Html {
  return html`${questionHeader(q)}
<div class="qpage">
  ${readingBlock(q, revisions, opts)}
  <section class="dialog" aria-label="Dialog">
    <h2 style="margin-top:0">Dialog</h2>
    <div class="empty-state">The dialog on this question opens later in change brief 0.1 (stage 6): posts, replies, the facilitator, Holon when invited, and what the curator takes from each post.</div>
  </section>
</div>`;
}

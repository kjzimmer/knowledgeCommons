// app/src/site/pages/steward.ts
// The steward view (SRF-STW-*). Built so far: the record mode and the sandbox wipe (change brief 0.1, section 5).
// Invitations, the moderation hold queue, the budget and the feedback log join it in later stages.

import prisma, { dbConfigured } from '../../lib/db';
import { html, Html } from '../../lib/html';
import { recordMode, sandboxCounts, SANDBOX_TABLES, SandboxTable } from '../../ops/record-mode';
import { budget, spend } from '../../ops/budget';
import { loopQuestions, LoopQuestionRow } from '../../loop/views';

const TABLE_LABEL: Record<SandboxTable, string> = {
  notice: 'Notices',
  endorsement: 'Endorsements',
  extractionCorrection: 'Corrections of extractions',
  extraction: 'Extractions',
  contribution: 'Dialog posts',
  auditReport: 'Audit reports',
  challenge: 'Challenges',
  pointSource: 'Point sources',
  point: 'Points',
  readingRevision: 'Reading revisions',
  disclosure: 'Disclosures',
  event: 'Events',
  question: 'Questions created during the draft',
};

const KEPT = [
  'Artifacts and their files, and the permission log (real works with real rights records)',
  'The seed questions and their first audited readings',
  'Agent specifications and instructions, requirements and decisions (in the repository)',
  'Participants (their accounts; their disclosures are sandbox records)',
  'The call log and costs, the monitor\'s history, scheduled jobs and steward actions, this wipe included',
];

const when = (d: Date) => `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

function countsTable(counts: Partial<Record<SandboxTable, number>>): Html {
  const rows = [...SANDBOX_TABLES].reverse();
  return html`<div class="scroll"><table class="table"><thead><tr><th>Sandbox records</th><th>Count</th></tr></thead><tbody>${rows.map((t) => html`<tr><td>${TABLE_LABEL[t]}</td><td>${counts[t] ?? 0}</td></tr>`)}</tbody></table></div>`;
}

function seedSection(rows: LoopQuestionRow[], seeding: { usd: number; used: number } | null): Html {
  const seeds = rows.filter((r) => r.seed);
  return html`<h2>Seed questions: first readings</h2>
<p>Each seed question's first reading goes through the curator, the challenger and the auditor (about four model calls, roughly $0.30 to $0.80, from the seeding allowance${seeding ? html`: ${'$'}${seeding.used.toFixed(2)} of ${'$'}${seeding.usd.toFixed(2)} used` : ''}). Start them one at a time; Q6 first. Progress shows under Events on <a href="/operations">Operations</a>.</p>
<div class="scroll"><table class="table"><thead><tr><th>Question</th><th>Reading</th><th></th></tr></thead><tbody>${seeds.map((r) => html`<tr>
  <td><a href="/questions/${r.id}">${r.text}</a></td>
  <td>${r.inProgress ? 'In progress' : r.revisions === 0 ? 'None yet' : `${r.revisions} revision${r.revisions === 1 ? '' : 's'}; ${r.audited} of ${r.points} points audited`}</td>
  <td>${r.revisions === 0 && !r.inProgress ? html`<form method="post" action="/steward/seed/${r.id}"><button type="submit" class="secondary">Draft the first reading</button></form>` : ''}</td>
</tr>`)}</tbody></table></div>`;
}

export async function stewardPage(notice?: string): Promise<Html> {
  const mode = recordMode();
  if (!dbConfigured()) return html`<h1>Steward</h1><p class="notice">No database is configured on this deployment.</p>`;
  const [counts, actions, rows, spent] = await Promise.all([
    sandboxCounts(),
    prisma.stewardAction.findMany({ where: { action: { in: ['sandbox-wipe', 'record-mode', 'seed-reading'] } }, orderBy: { createdAt: 'desc' }, take: 10 }),
    loopQuestions(),
    spend(),
  ]);
  const b = budget();
  const seeding = b.seeding ? { usd: b.seeding.usd, used: spent.seeding } : null;
  const total = Object.values(counts).reduce((s, n) => s + n, 0);
  return html`
<h1>Steward</h1>
<p class="lede">What only a steward can do. Today: the record mode and the sandbox wipe. Invitations, the moderation hold queue, the budget and the feedback log will join it as they are built. See also <a href="/operations">Operations</a> and <a href="/sessions">Sessions</a>.</p>
${notice ? html`<p class="notice">${notice}</p>` : ''}

${seedSection(rows, seeding)}

<h2>Record mode: <span class="badge ${mode === 'sandbox' ? 'warn' : 'ok'}">${mode}</span></h2>
${mode === 'sandbox'
    ? html`<p>Questions created during the draft, reading revisions, dialog posts, extractions, endorsements, disclosures and events are marked as sandbox records, and every page says "Draft site: what happens here may be deleted."</p>`
    : html`<p>Records are permanent, attributed and part of the commons.</p>`}
<p class="muted">The mode is the deployment setting <code>RECORD_MODE</code> on Railway (<code>sandbox</code> unless set to <code>keep</code>). Changing it is a steward action: the app records each change it sees at start-up, below, and the switch to <code>keep</code> belongs in <code>CHANGELOG.md</code> as a Governance entry.</p>

<h2>Sandbox records</h2>
${countsTable(counts)}
${total > 0
    ? html`<p><a class="button" href="/steward/wipe">Wipe the sandbox records…</a> <span class="muted">You will see exactly what is deleted and kept, and confirm twice.</span></p>`
    : html`<p class="muted">There is nothing to wipe.</p>`}

<h2>History</h2>
${actions.length
    ? html`<ul class="plain">${actions.map((a) => html`<li>${when(a.createdAt)}: ${a.action === 'sandbox-wipe' ? `sandbox wipe by ${a.steward}` : a.action === 'seed-reading' ? `first reading of ${(a.detail as { questionId?: string }).questionId} started by ${a.steward}` : ((a.detail as { note?: string }).note ?? `record mode ${(a.detail as { mode?: string }).mode}`)}</li>`)}</ul>`
    : html`<p class="muted">No wipes or mode changes yet.</p>`}`;
}

export async function wipeConfirmPage(): Promise<Html> {
  const counts = await sandboxCounts();
  return html`
<p class="crumbs"><a href="/steward">Steward</a></p>
<h1>Wipe the sandbox records</h1>
<p class="lede"><strong>This cannot be undone.</strong> The nightly export keeps a copy of what was there; a wipe does not delete exports.</p>
<h2>Deleted</h2>
${countsTable(counts)}
<h2>Kept</h2>
<ul>${KEPT.map((k) => html`<li>${k}</li>`)}</ul>
<form method="post" action="/steward/wipe" class="panel">
  <p><label>To confirm, type <strong>wipe</strong>: <input name="confirm" autocomplete="off" required></label></p>
  <p><button type="submit">Wipe the sandbox records</button> <a href="/steward">Cancel</a></p>
</form>`;
}

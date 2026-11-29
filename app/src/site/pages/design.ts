// app/src/site/pages/design.ts
// /design: the design system's first pass (decision 0005, provisional), shown with sample data so Karl can look at
// it on a phone and a desktop before Q6 has a real reading. Everything on this page is labelled as sample.

import { html, Html } from '../../lib/html';
import { pointBlock, PointCheck, QuestionView, readingBlock, RevisionView } from './question';

const q: QuestionView = {
  id: 'sample',
  text: 'Is "polycrisis" a useful description of the present, or does it obscure more than it reveals?',
  origin: 'karl',
  originDetail: 'seed',
  domains: ['condition'],
  status: 'open',
  seed: true,
};

const pass = (note = '') => ({ pass: true, note });
const fail = (note: string) => ({ pass: false, note });

const revision: RevisionView = {
  id: 'sample-r1',
  number: 1,
  kind: 'recorded',
  summary: 'Sample text: the term has a precise working definition, but whether today fits it, and whether it adds to older ideas of systemic risk, is contested and little studied.',
  unknowns: 'Sample text: how to measure causal entanglement between crises, and whether it is increasing.',
  changeNote: '',
  reason: '',
  agent: 'curator',
  provider: 'anthropic',
  model: 'claude-sonnet-5-5',
  instructionVersion: 'curator 0.2.0',
  sandbox: true,
  createdAt: new Date(Date.UTC(2026, 10, 29)),
  missing: [{ what: 'Sample: a sourced criticism of the polycrisis concept.', why: 'The commons holds none.' }],
  points: [
    {
      key: 'p1', order: 1, claim: 'Sample: "polycrisis" has a precise working definition: crises in several global systems becoming causally entangled.',
      status: 'leaning', rationale: 'Sample: one well-cited working definition; others are looser.', objection: 'Sample: the definition may be precise in wording but hard to apply.',
      level: 'audited', changed: false,
      sources: [
        { artifactId: 'lawrence-2022', entryId: null, location: 'definition (web page)', independenceNote: 'one research group', provenance: 'abstract-metadata' },
      ],
    },
    {
      key: 'p2', order: 2, claim: 'Sample: the present is a polycrisis in that sense.',
      status: 'contested', rationale: 'Sample: argued from examples; no agreed measure of entanglement.', objection: 'Sample: older crises were also entangled; the novelty may be in attention, not in the world.',
      level: 'agents-reading', changed: true,
      sources: [
        { artifactId: null, entryId: 'global-polycrisis', location: '', independenceNote: '', provenance: 'unverifiable' },
      ],
    },
  ],
  challenges: [
    { pointKey: 'p1', text: 'Sample: a definition is not evidence that the thing it defines is useful to name.', sources: [], questions: [], model: 'claude-opus-5-5' },
  ],
  audits: [
    {
      targetKind: 'revision', passed: false, model: 'claude-opus-5-5', createdAt: new Date(Date.UTC(2026, 10, 29)),
      checks: [
        { pointKey: 'p1', integrity: pass(), reasoning: pass(), independence: pass('Single group, noted.'), selfReinforcement: pass() },
        { pointKey: 'p2', integrity: pass(), reasoning: fail('Sample: generalizes from a few examples.'), independence: pass(), selfReinforcement: fail('Sample: rests on an earlier AI-drafted entry alone.') },
      ] as PointCheck[],
    },
  ],
};

export function designPage(): Html {
  return html`
<h1>Design system: first pass</h1>
<p class="lede">How the commons' pages look and behave (decision 0005, provisional: revisited with early adopters). One set of colours, type, spacing and components, phone first, in both light and dark. <strong>Everything below is sample data.</strong></p>

<h2>The question page</h2>
<p class="muted">On a phone the reading comes first and can be folded away; on a wide screen it sits beside the dialog.</p>
<div class="panel">
  <h1 class="question-text">${q.text}</h1>
  <p class="origin">Posed by Karl (seed question) · Our condition</p>
  <div class="qpage">
    ${readingBlock(q, [revision], { canEndorse: false })}
    <section class="dialog" aria-label="Sample dialog">
      <h2 style="margin-top:0">Dialog</h2>
      <article class="post"><p class="who-label"><a href="#">Karl Zimmer</a> <span class="when">· 29 Nov, 10:02</span></p><p>Sample post: isn't this just systemic risk with a new name?</p><details class="extraction"><summary>What the curator took from this</summary><p>Claim: polycrisis may add nothing to systemic risk. Responds to point 1. No source cited. <a href="#">Correct this</a></p></details></article>
      <article class="post agent reply"><p class="who-label">Facilitator (AI) <span class="when">· 10:03</span></p><p>Sample: that's the crux point 1's objection names. Would you endorse, accept with reservations, or dispute point 1 as it stands?</p></article>
      <article class="post agent"><p class="who-label">Holon (the commons' agent) · as the challenger's <span class="when">· 10:05</span></p><p>Sample: the challenger's case against point 2, posted when invited.</p><div class="source-card"><span class="src-title">Sample source card</span><span class="badge">Citation only</span><span class="src-note">Not openly available; the scout recorded why.</span></div></article>
    </section>
  </div>
</div>

<h2>Levels and labels</h2>
<div class="meta">
  <span class="badge level-agents-reading">Agent's reading</span>
  <span class="badge level-audited">Audited</span>
  <span class="badge level-endorsed">Endorsed</span>
  <span class="badge level-failed">Failed a check</span>
  <span class="badge ai">AI-made</span>
  <span class="badge ok">Full text held</span>
  <span class="badge">Citation only</span>
</div>
<div class="meta">
  <span class="badge status-settled">Settled</span>
  <span class="badge status-leaning">Leaning</span>
  <span class="badge status-contested">Contested</span>
  <span class="badge status-unknown">Unknown</span>
  <span class="badge status-not-studied">Not studied</span>
</div>

<h2>Actions</h2>
<p class="actions"><a class="button" href="#">A main action</a> <a class="button secondary" href="#">A secondary action</a> <button type="button" disabled>Not available yet</button></p>
<p class="muted">Actions are buttons with a touch target of at least 44 pixels, never words inside a sentence (finding F15).</p>

<h2>A single point, on its own</h2>
${pointBlock(revision.points[1], 2, undefined, (revision.audits[0].checks as PointCheck[])[1], { canEndorse: false })}

<p class="muted">The tokens and components are in <code>app/public/style.css</code> and listed in <code>requirements/20-system/design-system/README.md</code>.</p>`;
}

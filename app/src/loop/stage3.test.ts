// app/src/loop/stage3.test.ts
// Acceptance tests for change brief 0.1, stage 3, that need no model and no database (tests/acceptance.yaml).
// The agents' behaviour is tested by their harnesses (npm run harness -- <agent>), results in tested-on.yaml.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelFor, safeValidate, unstringify } from '../agents/run';
import { Allowed, validateAuditReading, validateCurator, validateChallenger } from '../agents/schemas';
import { readingBlock, QuestionView, RevisionView } from '../site/pages/question';
import { questionPage as filedQuestionPage } from '../site/pages/knowledge';

const allowed: Allowed = { artifacts: new Set(['a1', 'a2']), entries: new Set(['e1']), textGiven: new Set(['a1']) };

test('T-AGT-004: no agent is challenged or audited by the model that produced its work', () => {
  const curator = modelFor('curator', 'curate').model;
  const challenger = modelFor('challenger', 'challenge').model;
  assert.notEqual(challenger, curator, 'the challenger runs on a different model from the curator');
  assert.notEqual(modelFor('auditor', 'audit', 'curator-reading').model, curator, "the curator's readings are audited on another model");
  assert.notEqual(modelFor('auditor', 'audit', 'challenge').model, challenger, "the challenger's cases are audited on another model");
  assert.notEqual(modelFor('auditor', 'audit', 'holon-post').model, modelFor('holon', 'ask').model, "Holon's posts are audited on another model");
});

const point = (over: Record<string, unknown> = {}) => ({ key: 'p1', claim: 'A claim.', status: 'leaning', rationale: 'Because.', objection: 'But.', sources: [{ artifact: 'a1', location: '', independenceNote: '' }], ...over });
const reading = (points: unknown[]) => ({ summary: 'S.', unknowns: 'U.', points, missing: [], newQuestions: [], changeNote: '', reason: '' });

test('T-AGT-002: invalid agent output is rejected with its problems named', () => {
  assert.deepEqual(validateCurator(reading([point()]), allowed).problems, []);
  assert.match(validateCurator(reading([]), allowed).problems.join(' '), /no points/);
  assert.match(validateCurator(reading([point({ status: 'probably' })]), allowed).problems.join(' '), /status "probably"/);
  assert.match(validateCurator(reading([point({ sources: [{ artifact: 'invented-2024', location: '', independenceNote: '' }] })]), allowed).problems.join(' '), /not in the material/);
  assert.match(validateCurator(reading([point(), point()]), allowed).problems.join(' '), /used twice/);
  // Found on the draft site (Q6, revision 2): a list sent as a JSON string crashed the validator, so the agent was
  // never told and the event failed. A string that holds a list is read as the list; any other odd shape is a problem.
  const stringified = { ...reading([]), points: JSON.stringify([point()]) };
  assert.deepEqual(safeValidate((x) => validateCurator(x, allowed), unstringify(stringified)).problems, []);
  assert.match(safeValidate((x) => validateCurator(x, allowed), { ...reading([]), points: 'not a list' }).problems.join(' '), /no points/);
  assert.match(safeValidate((x) => validateCurator(x, allowed), reading([point({ sources: 7 })])).problems.join(' '), /expected shape/);
  const ch = validateChallenger({ challenges: [{ pointKey: 'p1', case: 'x', sources: [], unsourced: false }], questions: [] }, ['p1', 'p2'], allowed).problems.join(' ');
  assert.match(ch, /unsourced must be true/);
  assert.match(ch, /"p2" has no challenge/);
});

test('T-QR-016 (code): "verified against full text" is refused where the text was not given; entries alone fail self-reinforcement', () => {
  const pts = [{ key: 'p1', sources: [{ artifact: 'a2' }] }, { key: 'p2', sources: [{ entry: 'e1' }] }];
  const check = { pass: true, note: '' };
  const audit = (result: string) => ({
    overall: '',
    points: [
      { pointKey: 'p1', integrity: check, reasoning: check, independence: check, selfReinforcement: check, provenance: [{ sourceIndex: 0, result, note: '' }] },
      { pointKey: 'p2', integrity: check, reasoning: check, independence: check, selfReinforcement: check, provenance: [{ sourceIndex: 0, result: 'unverifiable', note: '' }] },
    ],
  });
  assert.match(validateAuditReading(audit('verified-full-text'), pts, allowed).problems.join(' '), /only possible where the source's full text was in the material/);
  const ok = validateAuditReading(audit('abstract-metadata'), pts, allowed);
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.value!.points.find((p) => p.pointKey === 'p2')!.selfReinforcement.pass, false);
});

const q: QuestionView = { id: 'q', text: 'Q?', origin: 'karl', originDetail: 'seed', domains: [], status: 'open', seed: true };
const rev = (over: Partial<RevisionView> = {}): RevisionView => ({
  id: 'r1', number: 1, kind: 'recorded', summary: 'Summary.', unknowns: 'Unknowns.', changeNote: '', reason: '', agent: 'curator', provider: 'anthropic',
  model: 'claude-sonnet-5-5', instructionVersion: 'curator 0.2.0', sandbox: false, createdAt: new Date(Date.UTC(2026, 10, 29)), missing: [], challenges: [], audits: [],
  points: [{
    key: 'p1', order: 1, claim: 'A claim.', status: 'leaning', rationale: 'R.', objection: 'O.', level: 'agents-reading', changed: true,
    sources: [
      { artifactId: null, entryId: 'global-polycrisis', location: '', independenceNote: '', provenance: 'unverifiable' },
      { artifactId: 'lawrence-2022', entryId: null, location: 'definition', independenceNote: '', provenance: 'unverifiable' },
    ],
  }],
  ...over,
});

test('T-QR-007, T-QR-021, T-QR-022: labels on the question page', () => {
  const page = readingBlock(q, [rev()], { canEndorse: false }).value;
  assert.match(page, /Earlier AI-drafted entry/, 'an entry cited by a point is labelled as earlier AI-drafted material');
  assert.match(page, /About the &quot;endorsed&quot; level|About the "endorsed" level/, 'the endorsed level is shown as not yet active');
  assert.match(page, /not active yet/);
  assert.match(page, /AI-made/);
  assert.match(page, /rests on the model&#39;s knowledge|rests on the model's knowledge/, 'an unverifiable source says so');
  const draft = readingBlock(q, [rev(), rev({ id: 'r2', number: 2, kind: 'working-draft', changeNote: 'Point 1 changed.' })], { canEndorse: false }).value;
  assert.match(draft, /working draft is open \(revision 2\), not yet audited/);
});

test('T-QR-009: a retired sample question points to its seed question', () => {
  const page = filedQuestionPage('polycrisis-useful')?.value ?? '';
  assert.match(page, /This sample question is retired/);
  assert.match(page, /href="\/questions\/q6-polycrisis"/);
});

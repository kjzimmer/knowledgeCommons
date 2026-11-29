// app/src/ops/stage2.test.ts
// Acceptance tests for change brief 0.1, stage 2, that need no database (tests/acceptance.yaml). Run: npm test
// The database parts (claims, the wipe, the export from real records) are checked on the draft site (T-EVT-001,
// T-REC-004, T-REC-007).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordMode, SANDBOX_BANNER, SANDBOX_TABLES } from './record-mode';
import { fileAccess, validFileKey, exportable } from './artifact-files';
import { retryDelayMs, MAX_ATTEMPTS } from './events';
import { checkQueue } from './monitor';
import { readTar, writeTar } from '../lib/tar';
import { provenanceSummary, revisionMarkdown, RevisionLike } from '../loop/format';
import { selectReadings } from '../scripts/readings-pull';
import { page } from '../site/layout';
import { html } from '../lib/html';

test('T-REC-001: record mode is sandbox unless RECORD_MODE is keep', () => {
  assert.equal(recordMode({}), 'sandbox');
  assert.equal(recordMode({ RECORD_MODE: '' }), 'sandbox');
  assert.equal(recordMode({ RECORD_MODE: 'something else' }), 'sandbox');
  assert.equal(recordMode({ RECORD_MODE: 'keep' }), 'keep');
  assert.equal(recordMode({ RECORD_MODE: ' KEEP ' }), 'keep');
});

test('T-REC-003: every page carries the sandbox banner in sandbox mode, and not in keep mode', () => {
  const render = () => page({ title: 'x', path: '/', reviewer: null, body: html`<p>body</p>` });
  const saved = process.env.RECORD_MODE;
  try {
    delete process.env.RECORD_MODE;
    assert.ok(render().includes(SANDBOX_BANNER));
    process.env.RECORD_MODE = 'keep';
    assert.ok(!render().includes(SANDBOX_BANNER));
  } finally {
    if (saved === undefined) delete process.env.RECORD_MODE;
    else process.env.RECORD_MODE = saved;
  }
});

test('T-REC-004 (part): the wipe covers every sandbox table, children before their parents', () => {
  const order = [...SANDBOX_TABLES];
  const before = (a: string, b: string) => order.indexOf(a as never) < order.indexOf(b as never);
  assert.ok(before('point', 'readingRevision') && before('pointSource', 'point') && before('readingRevision', 'question'));
  assert.ok(before('extraction', 'contribution') && before('extractionCorrection', 'extraction') && before('contribution', 'question'));
  for (const kept of ['participant', 'stewardAction', 'modelCall', 'monitorRun', 'jobRun', 'holonSession', 'gapNote']) {
    assert.ok(!order.includes(kept as never), `${kept} is kept through a wipe`);
  }
});

test('T-ART-003: access to an artifact file follows its rights status', () => {
  assert.equal(fileAccess({ status: 'own-work' }), 'public');
  assert.equal(fileAccess({ status: 'open-licence' }), 'public');
  assert.equal(fileAccess({ status: 'public-domain' }), 'public');
  assert.equal(fileAccess({ status: 'permission-granted' }), 'agents');
  assert.equal(fileAccess({ status: 'permission-granted', terms: 'public' }), 'public');
  for (const s of ['not-held', 'permission-requested', 'permission-declined']) assert.equal(fileAccess({ status: s }), 'none');
  assert.equal(exportable({ status: 'permission-granted' }), false);
});

test('T-ART-005 (part): a stored file key must sit under its own artifact', () => {
  assert.ok(validFileKey('walker-2004', 'artifacts/walker-2004/walker-2004.pdf'));
  assert.ok(!validFileKey('walker-2004', 'artifacts/other/walker-2004.pdf'));
  assert.ok(!validFileKey('walker-2004', 'artifacts/walker-2004/../secret.pdf'));
  assert.ok(!validFileKey('walker-2004', 'exports/2026-11-28/commons-export.tar.gz'));
});

test('T-EVT-002 (part): retries wait longer each time, and give up after the set attempts', () => {
  assert.deepEqual([1, 2, 3, 4].map((n) => retryDelayMs(n) / 60_000), [1, 2, 4, 8]);
  assert.equal(MAX_ATTEMPTS, 5);
});

test('T-EVT-003 (part): the monitor fails on failed events, a stopped worker, or an event waiting too long', () => {
  const now = new Date(Date.UTC(2026, 10, 28, 12));
  assert.equal(checkQueue({ failed: 0, oldestReady: null }, true, now).result, 'ok');
  assert.equal(checkQueue({ failed: 2, oldestReady: null }, true, now).result, 'fail');
  assert.equal(checkQueue({ failed: 0, oldestReady: null }, false, now).result, 'fail');
  assert.equal(checkQueue({ failed: 0, oldestReady: new Date(now.getTime() - 20 * 60_000) }, true, now).result, 'fail');
  assert.equal(checkQueue({ failed: 0, oldestReady: new Date(now.getTime() - 2 * 60_000) }, true, now).result, 'ok');
});

test('T-REC-007 (part): the export archive is a tar any tool reads; files and long paths survive', () => {
  const files = [
    { path: 'README.md', content: Buffer.from('hello') },
    { path: `questions/${'q'.repeat(60)}/revisions/${'r'.repeat(60)}.md`, content: Buffer.from('é'.repeat(700)) },
    { path: 'empty.yaml', content: Buffer.alloc(0) },
  ];
  const back = readTar(writeTar(files));
  assert.deepEqual(back.map((f) => f.path), files.map((f) => f.path));
  back.forEach((f, i) => assert.ok(f.content.equals(files[i].content)));
});

const revision = (over: Partial<RevisionLike> = {}): RevisionLike => ({
  number: 1,
  kind: 'recorded',
  summary: 'A summary.',
  unknowns: 'Much.',
  changeNote: '',
  reason: '',
  agent: 'curator',
  provider: 'anthropic',
  model: 'claude-sonnet-5-5',
  instructionVersion: 'curator 0.2.0',
  sandbox: false,
  createdAt: new Date(Date.UTC(2026, 10, 28)),
  points: [
    {
      key: 'p1', order: 1, claim: 'A claim.', status: 'leaning', rationale: 'Because.', objection: 'But.', level: 'audited', changed: true,
      sources: [
        { artifactId: 'walker-2004', entryId: null, location: 'p. 2', independenceNote: '', provenance: 'verified-full-text' },
        { artifactId: 'holling-1973', entryId: null, location: '', independenceNote: 'same research group', provenance: 'unverifiable' },
        { artifactId: null, entryId: 'resilience-definition', location: '', independenceNote: '', provenance: 'abstract-metadata' },
      ],
    },
  ],
  ...over,
});

test('T-QR-016 (part): provenance is summarized beside the level, and each source is labelled', () => {
  const md = revisionMarkdown({ id: 'q3', text: 'What makes a system resilient?', seed: true }, revision());
  assert.match(md, /Audited · provenance: 1 of 3 sources verified/);
  assert.match(md, /unverifiable \(text not held\)/);
  assert.match(md, /earlier AI-drafted entry `resilience-definition`/);
  assert.match(md, /label: AI-made/);
  assert.equal(provenanceSummary([{ artifactId: 'a', entryId: null, location: '', independenceNote: '', provenance: null }]), null);
});

test('T-REC-009: the readings command picks first audited seed readings in sandbox mode, the latest recorded in keep mode', () => {
  const q = { id: 'q6', text: 'Is polycrisis useful?', seed: true };
  const audited = { audits: [{}] };
  const files = [
    // Revision 1 of q6 is kept but was never audited (it does not count); revision 2 is kept and audited
    { path: 'questions/q6/revisions/001.md', content: Buffer.from(revisionMarkdown(q, revision({ number: 1, sandbox: false }))) },
    { path: 'questions/q6/revisions/002.md', content: Buffer.from(revisionMarkdown(q, { ...revision({ number: 2, sandbox: false }), ...audited })) },
    { path: 'questions/q6/revisions/003.md', content: Buffer.from(revisionMarkdown(q, { ...revision({ number: 3, sandbox: true }), ...audited })) },
    { path: 'questions/q6/revisions/004.md', content: Buffer.from(revisionMarkdown(q, revision({ number: 4, sandbox: true, kind: 'working-draft' }))) },
    { path: 'questions/other/revisions/001.md', content: Buffer.from(revisionMarkdown({ id: 'other', text: 'x', seed: false }, { ...revision({ sandbox: true }), ...audited })) },
  ];
  assert.deepEqual(selectReadings(files, 'sandbox').map((s) => `${s.question}#${s.revision}`), ['q6#2']);
  assert.deepEqual(selectReadings(files, 'keep').map((s) => `${s.question}#${s.revision}`).sort(), ['other#1', 'q6#3']);
});

// app/src/loop/handlers.ts
// The question loop on events (agent definitions 0.2, section 3; CAP-QR-010..015; decision 0006):
//
//   question.reading-requested ──curator──▶ reading.drafted ──challenger──▶ reading.challenged ──auditor──▶ reading.audited
//                                              ▲                                                        │ failed checks
//                                              └──────────curator (revise)── question.revision-requested ◀┘ (at most once)
//
// Every handler first looks for its own results for the event (SYS-EVT-004), and stores its results together with
// the next event in one transaction (SYS-EVT-001). Seeding calls are charged to the seeding allowance and stop
// when it is used up (CAP-GRW-013). New questions the curator or challenger proposes are created with their origin
// (CAP-QR-032) but not started: a steward starts each question's first reading, so cost stays bounded.

import prisma from '../lib/db';
import { emit, EventRow, registerHandler } from '../ops/events';
import { budget, spend } from '../ops/budget';
import { sandboxFlag } from '../ops/record-mode';
import { CuratorOutput, pointPasses } from '../agents/schemas';
import { questionMaterial } from './material';
import { auditChallenge, auditReading, challengeReading, draftReading, forCheck, ReadingForCheck, reviseReading } from './steps';

/** One automatic revision after a failed audit; after that the failures stay visible for a person */
export const MAX_AUTO_REVISIONS = 1;

interface Ctx { questionId: string; revisionId?: string }

async function question(id: string) {
  const q = await prisma.question.findUnique({ where: { id } });
  if (!q) throw new Error(`Question ${id} not found`);
  return q;
}

/** Seed questions' loop runs before any dialog are seeding work, kept through a wipe and paid by the allowance */
async function seedingRun(q: { seed: boolean }): Promise<{ servedFor: string; sandbox: boolean }> {
  if (!q.seed) return { servedFor: 'commons', sandbox: sandboxFlag() };
  const b = budget();
  if (b.seeding) {
    const s = await spend();
    if (s.seeding >= b.seeding.usd) throw new Error(`The seeding allowance ($${b.seeding.usd}) is used up; seeding paused.`);
  }
  return { servedFor: b.seeding?.servedFor ?? 'seeding', sandbox: false };
}

async function readingForCheck(revisionId: string): Promise<ReadingForCheck> {
  const r = await prisma.readingRevision.findUniqueOrThrow({
    where: { id: revisionId },
    include: { points: { orderBy: { order: 'asc' }, include: { sources: { orderBy: { id: 'asc' } } } } },
  });
  return {
    summary: r.summary,
    unknowns: r.unknowns,
    points: r.points.map((p) => ({
      key: p.key, claim: p.claim, status: p.status, rationale: p.rationale, objection: p.objection,
      sources: p.sources.map((s) => ({ artifact: s.artifactId, entry: s.entryId, location: s.location, independenceNote: s.independenceNote })),
    })),
  };
}

/** Stores a curator output as a new revision with its points, and emits reading.drafted, in one transaction */
async function storeRevision(event: EventRow, qId: string, out: CuratorOutput, run: { provider: string; model: string; instructionVersion: string }, sandbox: boolean, previous?: ReadingForCheck & { id: string }) {
  return prisma.$transaction(async (tx) => {
    const last = await tx.readingRevision.findFirst({ where: { questionId: qId }, orderBy: { number: 'desc' }, select: { number: true } });
    const before = new Map((previous?.points ?? []).map((p) => [p.key, p]));
    const revision = await tx.readingRevision.create({
      data: {
        questionId: qId,
        number: (last?.number ?? 0) + 1,
        kind: 'recorded',
        summary: out.summary,
        unknowns: out.unknowns,
        changeNote: out.changeNote,
        reason: out.reason,
        missing: out.missing,
        newQuestions: out.newQuestions,
        triggerEventId: event.id,
        revisesId: previous?.id,
        agent: 'curator',
        provider: run.provider,
        model: run.model,
        instructionVersion: run.instructionVersion,
        sandbox,
      },
    });
    for (const [i, p] of out.points.entries()) {
      const old = before.get(p.key);
      const changed = !old || old.claim !== p.claim || old.status !== p.status || JSON.stringify(old.sources.map((s) => [s.artifact, s.entry])) !== JSON.stringify(p.sources.map((s) => [s.artifact ?? null, s.entry ?? null]));
      await tx.point.create({
        data: {
          revisionId: revision.id, key: p.key, order: i + 1, claim: p.claim, status: p.status, rationale: p.rationale, objection: p.objection, changed, sandbox,
          sources: { create: p.sources.map((s) => ({ artifactId: s.artifact ?? null, entryId: s.entry ?? null, location: s.location, independenceNote: s.independenceNote, sandbox })) },
        },
      });
    }
    // New questions the curator proposes: created with their origin, not started (a steward starts them)
    for (const nq of out.newQuestions) {
      await tx.question.create({ data: { id: `q-${revision.id.slice(-8)}-${Math.random().toString(36).slice(2, 6)}`, text: nq.text, origin: 'mined', originDetail: `reading revision ${revision.id}: ${nq.why}`.slice(0, 500), domains: [], sandbox: sandboxFlag() } });
    }
    const next = await emit(tx, { type: 'reading.drafted', subjectKind: 'question', subjectId: qId, causeKind: 'revision', causeId: revision.id, data: { revisionId: revision.id } });
    return { note: `Revision ${revision.number} drafted: ${out.points.length} points, ${out.missing.length} missing notes, ${out.newQuestions.length} new questions.`, records: [revision.id], events: [next] };
  });
}

registerHandler('question.reading-requested', async (event) => {
  const existing = await prisma.readingRevision.findUnique({ where: { triggerEventId: event.id }, select: { id: true } });
  if (existing) return { note: 'Already drafted for this event.', records: [existing.id] };
  const q = await question(event.subjectId);
  const { servedFor, sandbox } = await seedingRun(q);
  const run = await draftReading(questionMaterial(q), servedFor);
  return storeRevision(event, q.id, run.output, run, sandbox);
});

registerHandler('reading.drafted', async (event) => {
  const { revisionId } = event.data as Ctx;
  if ((await prisma.challenge.count({ where: { revisionId } })) > 0) return { note: 'Already challenged.' };
  const q = await question(event.subjectId);
  const { servedFor } = await seedingRun(q);
  const revision = await prisma.readingRevision.findUniqueOrThrow({ where: { id: revisionId }, select: { sandbox: true } });
  const reading = await readingForCheck(revisionId!);
  const run = await challengeReading(questionMaterial(q), reading, servedFor);
  return prisma.$transaction(async (tx) => {
    const records: string[] = [];
    for (const c of run.output.challenges) {
      const row = await tx.challenge.create({
        data: {
          revisionId: revisionId!, pointKey: c.pointKey, text: c.unsourced ? `${c.case} (Unsourced.)` : c.case, sources: c.sources, questions: run.output.questions.map((x) => x.text),
          agent: 'challenger', provider: run.provider, model: run.model, instructionVersion: run.instructionVersion, sandbox: revision.sandbox,
        },
      });
      records.push(row.id);
    }
    for (const cq of run.output.questions) {
      await tx.question.create({ data: { id: `c-${revisionId!.slice(-8)}-${Math.random().toString(36).slice(2, 6)}`, text: cq.text, origin: 'challenge', originDetail: `challenge to reading revision ${revisionId}: ${cq.why}`.slice(0, 500), domains: [], sandbox: sandboxFlag() } });
    }
    const next = await emit(tx, { type: 'reading.challenged', subjectKind: 'question', subjectId: q.id, causeKind: 'revision', causeId: revisionId, data: { revisionId } });
    return { note: `${run.output.challenges.length} challenges, ${run.output.questions.length} challenge questions.`, records, events: [next] };
  });
});

registerHandler('reading.challenged', async (event) => {
  const { revisionId } = event.data as Ctx;
  if ((await prisma.auditReport.count({ where: { targetKind: 'revision', targetId: revisionId } })) > 0) return { note: 'Already audited.' };
  const q = await question(event.subjectId);
  const { servedFor } = await seedingRun(q);
  const revision = await prisma.readingRevision.findUniqueOrThrow({
    where: { id: revisionId },
    include: { points: { orderBy: { order: 'asc' }, include: { sources: { orderBy: { id: 'asc' } } } }, challenges: true },
  });
  const m = questionMaterial(q);
  const reading = await readingForCheck(revisionId!);
  const challenge = {
    challenges: revision.challenges.map((c) => ({ pointKey: c.pointKey, case: c.text, sources: c.sources as { artifact?: string; citation?: string }[], unsourced: (c.sources as unknown[]).length === 0 })),
    questions: [],
  };
  const audit = await auditReading(m, reading, challenge, servedFor);
  const challengeAudit = await auditChallenge(m, reading, challenge, servedFor);
  const passed = audit.output.points.every(pointPasses);
  const priorRevisions = await prisma.readingRevision.count({ where: { questionId: q.id, revisesId: { not: null } } });
  const revise = !passed && priorRevisions < MAX_AUTO_REVISIONS;

  return prisma.$transaction(async (tx) => {
    const report = await tx.auditReport.create({
      data: { targetKind: 'revision', targetId: revisionId!, revisionId, checks: audit.output.points as unknown as object, passed, agent: 'auditor', provider: audit.provider, model: audit.model, instructionVersion: audit.instructionVersion, sandbox: revision.sandbox },
    });
    await tx.auditReport.create({
      data: {
        targetKind: 'challenge', targetId: revisionId!, revisionId, checks: challengeAudit.output.challenges as unknown as object,
        passed: challengeAudit.output.challenges.every((c) => c.sourcesReal.pass && c.fair.pass),
        agent: 'auditor', provider: challengeAudit.provider, model: challengeAudit.model, instructionVersion: challengeAudit.instructionVersion, sandbox: revision.sandbox,
      },
    });
    // The audit sets each point's level and each source's provenance, once (SYS-DATA-001's one exception)
    for (const a of audit.output.points) {
      const point = revision.points.find((p) => p.key === a.pointKey)!;
      await tx.point.update({ where: { id: point.id }, data: { level: pointPasses(a) ? 'audited' : 'agents-reading' } });
      for (const pr of a.provenance) {
        const source = point.sources[pr.sourceIndex];
        if (source) await tx.pointSource.update({ where: { id: source.id }, data: { provenance: pr.result, provenanceNote: pr.note } });
      }
    }
    const events = [await emit(tx, { type: 'reading.audited', subjectKind: 'question', subjectId: q.id, causeKind: 'audit', causeId: report.id, data: { revisionId, passed } })];
    if (revise) {
      const failures = audit.output.points.filter((a) => !pointPasses(a));
      events.push(await emit(tx, { type: 'question.revision-requested', subjectKind: 'question', subjectId: q.id, causeKind: 'audit', causeId: report.id, data: { revisionId, reason: 'failed audit checks', failures } as unknown as object }));
    }
    return {
      note: `${passed ? 'Passed' : 'Failed'}: ${audit.output.points.filter(pointPasses).length} of ${audit.output.points.length} points audited.${revise ? ' A revision was requested.' : !passed ? ' No automatic revision left: the failed checks stay visible.' : ''}`,
      records: [report.id],
      events,
    };
  });
});

// "reading.audited" is the end of a pass through the loop; notices to followers come in stage 7
registerHandler('reading.audited', async (event) => ({ note: `Loop pass complete (${(event.data as { passed?: boolean }).passed ? 'passed' : 'failed checks shown'}).` }));

registerHandler('question.revision-requested', async (event) => {
  const existing = await prisma.readingRevision.findUnique({ where: { triggerEventId: event.id }, select: { id: true } });
  if (existing) return { note: 'Already revised for this event.', records: [existing.id] };
  const { revisionId, reason, failures } = event.data as Ctx & { reason: string; failures: unknown };
  const q = await question(event.subjectId);
  const { servedFor, sandbox } = await seedingRun(q);
  const previous = { id: revisionId!, ...(await readingForCheck(revisionId!)) };
  const run = await reviseReading(questionMaterial(q), previous, { reason, detail: { failedChecks: failures } }, servedFor);
  return storeRevision(event, q.id, run.output, run, sandbox, previous);
});

/** Loads the seed questions into the loop (they are kept through a wipe). Never starts a reading */
export async function syncSeedQuestions(seeds: { id: string; text: string; origin: string; domains: string[] }[]): Promise<number> {
  let created = 0;
  for (const s of seeds) {
    const existing = await prisma.question.findUnique({ where: { id: s.id }, select: { text: true } });
    if (!existing) {
      await prisma.question.create({ data: { id: s.id, text: s.text, origin: s.origin, originDetail: 'seed', domains: s.domains, seed: true, sandbox: false } });
      created++;
    } else if (existing.text !== s.text) {
      await prisma.question.update({ where: { id: s.id }, data: { text: s.text, domains: s.domains } });
    }
  }
  return created;
}

/** A steward starts a question's first reading (seeding: one question at a time, Q6 first) */
export async function requestFirstReading(questionId: string, steward: string): Promise<'started' | 'exists' | 'pending'> {
  return prisma.$transaction(async (tx) => {
    if ((await tx.readingRevision.count({ where: { questionId } })) > 0) return 'exists';
    if ((await tx.event.count({ where: { subjectKind: 'question', subjectId: questionId, state: { in: ['pending', 'claimed'] } } })) > 0) return 'pending';
    await emit(tx, { type: 'question.reading-requested', subjectKind: 'question', subjectId: questionId, causeKind: 'steward', causeId: steward, data: { by: steward } });
    await tx.stewardAction.create({ data: { action: 'seed-reading', steward, detail: { questionId } } });
    return 'started';
  });
}

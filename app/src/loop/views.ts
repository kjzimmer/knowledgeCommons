// app/src/loop/views.ts
// Reads the question record for the pages: one question with every revision, and the list of loop questions.

import prisma, { dbConfigured } from '../lib/db';
import { QuestionView, RevisionView } from '../site/pages/question';

export async function questionWithRevisions(id: string): Promise<{ q: QuestionView; revisions: RevisionView[] } | null> {
  if (!dbConfigured()) return null;
  const q = await prisma.question.findUnique({
    where: { id },
    include: {
      revisions: {
        orderBy: { number: 'asc' },
        include: { points: { orderBy: { order: 'asc' }, include: { sources: { orderBy: { id: 'asc' } } } }, challenges: true, audits: true },
      },
    },
  });
  if (!q) return null;
  const revisions: RevisionView[] = q.revisions.map((r) => ({
    ...r,
    missing: (r.missing as { what: string; why?: string }[]) ?? [],
    challenges: r.challenges.map((c) => ({ pointKey: c.pointKey, text: c.text, sources: c.sources as { artifactId?: string; citation?: string }[], questions: c.questions, model: c.model })),
    audits: r.audits.map((a) => ({ targetKind: a.targetKind, checks: a.checks, passed: a.passed, model: a.model, createdAt: a.createdAt })),
  }));
  return { q: { id: q.id, text: q.text, origin: q.origin, originDetail: q.originDetail, domains: q.domains, status: q.status, seed: q.seed }, revisions };
}

export interface LoopQuestionRow {
  id: string;
  text: string;
  origin: string;
  seed: boolean;
  revisions: number;
  points: number;
  audited: number;
  inProgress: boolean;
}

/** Every question in the loop, with how far its reading has got */
export async function loopQuestions(): Promise<LoopQuestionRow[]> {
  if (!dbConfigured()) return [];
  const [qs, busy] = await Promise.all([
    prisma.question.findMany({
      where: { kind: 'knowledge', status: { not: 'retired' } },
      orderBy: [{ seed: 'desc' }, { id: 'asc' }],
      include: { revisions: { orderBy: { number: 'desc' }, take: 1, include: { points: { select: { level: true } } } }, _count: { select: { revisions: true } } },
    }),
    prisma.event.findMany({ where: { subjectKind: 'question', state: { in: ['pending', 'claimed'] } }, select: { subjectId: true }, distinct: ['subjectId'] }),
  ]);
  const working = new Set(busy.map((b) => b.subjectId));
  return qs.map((q) => {
    const latest = q.revisions[0];
    return {
      id: q.id,
      text: q.text,
      origin: q.origin,
      seed: q.seed,
      revisions: q._count.revisions,
      points: latest?.points.length ?? 0,
      audited: latest?.points.filter((p) => p.level === 'audited').length ?? 0,
      inProgress: working.has(q.id),
    };
  });
}

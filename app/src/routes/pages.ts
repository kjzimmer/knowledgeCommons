// app/src/routes/pages.ts
// Reviewer-facing pages and the Ask endpoint behind the Ask Holon page. All behind the review gate.

import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { commons } from '../content/load';
import { Html, html } from '../lib/html';
import { reviewerOf, stewardOnly } from '../lib/review';
import { ask, shareQuestion } from '../holon/holon';
import { anthropicConfigured } from '../holon/anthropic';
import { limitReached } from '../holon/usage';
import prisma from '../lib/db';
import { runChecks } from '../ops/monitor';
import { emit, retryEvent } from '../ops/events';
import { exportArchive } from '../ops/export';
import { wipeSandbox } from '../ops/record-mode';
import { fileAccess } from '../ops/artifact-files';
import { getObject, storageConfigured } from '../ops/storage';
import { stewardPage, wipeConfirmPage } from '../site/pages/steward';
import { designPage } from '../site/pages/design';
import { questionPage as loopQuestionPage } from '../site/pages/question';
import { loopQuestions, questionWithRevisions } from '../loop/views';
import { requestFirstReading } from '../loop/handlers';
import { page } from '../site/layout';
import { operationsPage } from '../site/pages/operations';
import { renderAnswer, usd } from '../site/ui';
import { askPage } from '../site/pages/ask';
import {
  artifactPage, artifactsPage, entriesPage, entryPage, questionPage, questionsPage, searchPage,
} from '../site/pages/knowledge';
import { contributePage, growthPage, reviewPage } from '../site/pages/process';
import {
  agentPage, agentsPage, changelogPage, changesPage, costsPage, fundingPage, howItWorksPage, interfacePage, permissionsPage,
  sessionsPage, statePage,
} from '../site/pages/transparency';

const router = Router();

function send(req: Request, res: Response, title: string, body: Html, extra: { sample?: string; scripts?: string[]; wide?: boolean } = {}) {
  res.type('html').send(page({ title, path: req.path, reviewer: reviewerOf(res), body, ...extra }));
}

function notFound(req: Request, res: Response) {
  res.status(404);
  send(req, res, 'Not found', html`<h1>Not found</h1><p>The commons holds nothing at this address.</p>`);
}

const q = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

router.get('/', (req, res) => send(req, res, 'Ask Holon', askPage(), { scripts: ['/assets/ask.js'] }));
router.get('/entries', (req, res) => send(req, res, 'Entries', entriesPage({ status: q(req.query.status) || undefined, topic: q(req.query.topic) || undefined })));
router.get('/entries/:id', (req, res) => {
  const e = commons().entries.get(req.params.id);
  if (!e) return notFound(req, res);
  send(req, res, e.claim.slice(0, 60), entryPage(e));
});
router.get('/artifacts', (req, res) => send(req, res, 'Artifacts', artifactsPage()));
router.get('/artifacts/:id', (req, res) => {
  const body = artifactPage(req.params.id);
  if (!body) return notFound(req, res);
  send(req, res, 'Artifact', body);
});
// An artifact's file, where its rights let anyone read it (CAP-ART-003); agents read other permitted files directly
router.get('/artifacts/:id/file', async (req, res) => {
  const a = commons().artifacts.get(req.params.id);
  if (!a?.storedFile || fileAccess(a.rights) !== 'public' || !storageConfigured()) return notFound(req, res);
  const obj = await getObject(a.storedFile.key).catch(() => null);
  if (!obj) return notFound(req, res);
  res.setHeader('Content-Type', a.storedFile.contentType ?? obj.contentType);
  res.setHeader('Content-Disposition', `inline; filename="${a.storedFile.key.split('/').pop()}"`);
  res.send(obj.body);
});
router.get('/questions', async (req, res) => send(req, res, 'Questions', questionsPage(await loopQuestions().catch(() => []))));
router.get('/questions/:id', async (req, res) => {
  // Earlier questions live in the repository; questions in the loop live in the database (decision 0007)
  const body = questionPage(req.params.id);
  if (body) return send(req, res, 'Question', body);
  const loop = await questionWithRevisions(req.params.id).catch(() => null);
  if (loop) return send(req, res, loop.q.text.slice(0, 60), loopQuestionPage(loop.q, loop.revisions, { canEndorse: false }), { wide: true });
  const seed = commons().seedQuestions.find((s) => s.id === req.params.id);
  if (seed) return send(req, res, seed.text.slice(0, 60), loopQuestionPage({ id: seed.id, text: seed.text, origin: seed.origin, originDetail: 'seed', domains: seed.domains, status: 'open', seed: true }, [], { canEndorse: false }), { wide: true });
  notFound(req, res);
});
router.get('/search', (req, res) => send(req, res, 'Search', searchPage(q(req.query.q).slice(0, 200))));
router.get('/contribute', (req, res) => send(req, res, 'Contribute', contributePage()));
router.get('/review', (req, res) =>
  send(req, res, 'Review', reviewPage(), { sample: 'These proposals and auditor reports were written to show how review works. No agent produced them, and the buttons do nothing in the demo.' }));
router.get('/growth', async (req, res) =>
  send(req, res, 'Growth', await growthPage(), { sample: 'The loops are not running in the demo, except gap notes from Holon. Loop status, candidates and the watchlist are illustrative; spend and gaps are live.' }));
router.get('/how-it-works', (req, res) => send(req, res, 'How this commons works', howItWorksPage()));
router.get('/agents', (req, res) => send(req, res, 'Agents', agentsPage()));
router.get('/agents/:id', (req, res) => {
  const body = agentPage(req.params.id);
  if (!body) return notFound(req, res);
  send(req, res, 'Agent', body);
});
router.get('/costs', async (req, res) => send(req, res, 'Costs', await costsPage()));
router.get('/funding', (req, res) => send(req, res, 'Funding', fundingPage()));
const OPS_NOTICES: Record<string, string> = {
  ran: 'The checks ran. Results below.',
  test: 'A test event was sent. The worker should handle it within a few seconds: reload to see it under Events.',
  retried: 'The event is back in the queue.',
  notretried: 'That event could not be retried (it is not failed, or does not exist).',
};
router.get('/operations', async (req, res) => {
  send(req, res, 'Operations', await operationsPage(reviewerOf(res)?.role === 'steward', OPS_NOTICES[q(req.query.done)]));
});
router.post('/operations/run', stewardOnly, async (_req, res) => {
  try {
    await runChecks('steward');
  } catch (err) {
    console.error('[monitor] steward run failed:', err);
  }
  res.redirect(303, '/operations?done=ran');
});
// The worker end to end: a steward sends a test event and sees it handled (T-EVT-001)
router.post('/operations/test-event', stewardOnly, async (_req, res) => {
  await emit(prisma, { type: 'ops.test', subjectKind: 'ops', subjectId: 'test', data: { sentBy: reviewerOf(res)?.name ?? 'steward' } });
  res.redirect(303, '/operations?done=test');
});
router.post('/operations/events/:id/retry', stewardOnly, async (req, res) => {
  const ok = await retryEvent(String(req.params.id), reviewerOf(res)?.name ?? 'steward');
  res.redirect(303, `/operations?done=${ok ? 'retried' : 'notretried'}`);
});

// The full export (CAP-REC-007): everything publishable, as plain files with a manifest
router.get('/export.tar.gz', async (_req, res) => {
  try {
    const { archive, manifest } = await exportArchive();
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', `attachment; filename="commons-export-${manifest.createdAt.slice(0, 10)}.tar.gz"`);
    res.send(archive);
  } catch (err) {
    console.error('[export] failed:', err);
    res.status(503).type('text').send('The export could not be built just now.');
  }
});

// The steward view: record mode and the sandbox wipe (CAP-REC-004, SRF-STW-003)
router.get('/steward', stewardOnly, async (req, res) => {
  const wiped = q(req.query.wiped);
  const note = q(req.query.note).slice(0, 300);
  send(req, res, 'Steward', await stewardPage(wiped ? `The sandbox records were wiped (${wiped} deleted). The wipe is logged below.` : req.query.cancelled ? 'Nothing was wiped: the confirmation did not match.' : note || undefined));
});
router.post('/steward/seed/:id', stewardOnly, async (req, res) => {
  const id = String(req.params.id);
  if (!commons().seedQuestions.some((s) => s.id === id)) return notFound(req, res);
  const r = await requestFirstReading(id, reviewerOf(res)?.name ?? 'steward');
  const notices = { started: `The first reading of ${id} is started. It takes a few minutes; follow it under Events on Operations.`, exists: `${id} already has a reading.`, pending: `${id} is already being worked on.` };
  res.redirect(303, `/steward?note=${encodeURIComponent(notices[r])}`);
});
router.get('/steward/wipe', stewardOnly, async (req, res) => send(req, res, 'Wipe the sandbox records', await wipeConfirmPage()));
router.post('/steward/wipe', stewardOnly, async (req, res) => {
  if (q(req.body?.confirm).toLowerCase() !== 'wipe') return res.redirect(303, '/steward?cancelled=1');
  const deleted = await wipeSandbox(reviewerOf(res)?.name ?? 'steward');
  res.redirect(303, `/steward?wiped=${Object.values(deleted).reduce((s, n) => s + n, 0)}`);
});

router.get('/design', (req, res) =>
  send(req, res, 'Design system', designPage(), { wide: true, sample: 'The question, reading, posts and checks on this page are samples written to show the design. No agent produced them.' }));

router.get('/state',(req, res) => send(req, res, 'State of the commons', statePage()));
router.get('/changelog', (req, res) => send(req, res, 'Changelog', changelogPage()));
router.get('/changes', async (req, res) => send(req, res, 'Changes', await changesPage()));
router.get('/permissions', (req, res) => send(req, res, 'Permissions', permissionsPage()));
router.get('/interface', (req, res) => send(req, res, 'Interface', interfacePage()));
router.get('/sessions', stewardOnly, async (req, res) => send(req, res, 'Sessions', await sessionsPage()));

// ─── Ask (JSON, called by public/ask.js) ───────────────────────────────────────────────────────────────────

const askLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 8,
  keyGenerator: (_req, res) => reviewerOf(res)?.email ?? 'anonymous',
  message: { error: 'Too many questions in a minute. Please wait a moment.' },
});

router.post('/ask', askLimiter, async (req, res) => {
  const reviewer = reviewerOf(res)!;
  const question = q(req.body?.question).slice(0, 2000);
  const sessionId = q(req.body?.sessionId) || null;
  if (!question) return res.status(400).json({ error: 'Please type a question.' });
  if (!anthropicConfigured()) return res.status(503).json({ error: 'Holon is not connected on this deployment.' });
  const limit = await limitReached(reviewer.email);
  if (limit) return res.status(429).json({ error: limit });
  try {
    const r = await ask(question, { kind: 'reviewer', name: reviewer.name, email: reviewer.email }, sessionId);
    res.json({
      sessionId: r.sessionId,
      html: renderAnswer(r.answer).value,
      cited: r.cited,
      unknownCitations: r.unknownCitations,
      gaps: r.gaps.length,
      meta: `${r.model} · ${r.instructionVersion} · ${usd(r.costUsd)}`,
    });
  } catch (err) {
    console.error('[holon] ask failed:', err);
    res.status(502).json({ error: 'Holon could not answer just now. Please try again in a moment.' });
  }
});

router.post('/ask/share', async (req, res) => {
  const reviewer = reviewerOf(res)!;
  const ok = await shareQuestion(q(req.body?.sessionId), reviewer.email);
  res.json({ ok });
});

router.use(notFound);

export default router;

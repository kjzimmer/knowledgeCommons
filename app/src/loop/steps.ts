// app/src/loop/steps.ts
// The question loop's agent steps, without storage (agent definitions 0.2, section 3, steps 2 to 4): the curator
// drafts or revises, the challenger challenges, the auditor audits the reading and the challenge. The event
// handlers (handlers.ts) store the results; the test harness (scripts/harness.ts) runs the same steps on its cases.

import { runAgent, AgentRun } from '../agents/run';
import {
  auditChallengeTool, auditReadingTool, AuditChallengeOutput, AuditReadingOutput, challengerTool, ChallengerOutput,
  curatorTool, CuratorOutput, validateAuditChallenge, validateAuditReading, validateChallenger, validateCurator,
} from '../agents/schemas';
import { Material } from './material';

/** A reading as the challenger and auditor see it: points with their sources, by index */
export interface ReadingForCheck {
  summary: string;
  unknowns: string;
  points: { key: string; claim: string; status: string; rationale: string; objection: string; sources: { artifact?: string | null; entry?: string | null; location: string; independenceNote: string }[] }[];
}

export function forCheck(r: CuratorOutput): ReadingForCheck {
  return {
    summary: r.summary,
    unknowns: r.unknowns,
    points: r.points.map((p) => ({ key: p.key, claim: p.claim, status: p.status, rationale: p.rationale, objection: p.objection, sources: p.sources })),
  };
}

const numbered = (r: ReadingForCheck) => ({
  ...r,
  points: r.points.map((p) => ({ ...p, sources: p.sources.map((s, index) => ({ index, ...s })) })),
});

export function draftReading(m: Material, servedFor: string): Promise<AgentRun<CuratorOutput>> {
  return runAgent({
    agent: 'curator',
    role: 'curate',
    task: 'draft',
    instruction: 'Draft the first reading of this question from the material.',
    data: m.data,
    tool: curatorTool,
    validate: (x) => validateCurator(x, m.allowed),
    servedFor,
    effort: 'medium',
  });
}

export function reviseReading(m: Material, previous: ReadingForCheck, prompt: { reason: string; detail: unknown }, servedFor: string): Promise<AgentRun<CuratorOutput>> {
  return runAgent({
    agent: 'curator',
    role: 'curate',
    task: 'revise',
    instruction: `Revise the reading of this question. What prompted the revision: ${prompt.reason}. Keep the keys of points that continue; say in changeNote what changed point by point, and in reason why. Do not change what the prompt gives no reason to change.`,
    data: { ...m.data, previousReading: numbered(previous), prompt: prompt.detail },
    tool: curatorTool,
    validate: (x) => validateCurator(x, m.allowed),
    servedFor,
    effort: 'medium',
  });
}

export function challengeReading(m: Material, reading: ReadingForCheck, servedFor: string): Promise<AgentRun<ChallengerOutput>> {
  return runAgent({
    agent: 'challenger',
    role: 'challenge',
    task: 'challenge',
    instruction: 'Write the strongest case against each point of this reading, and any challenge questions.',
    data: { ...m.data, reading: numbered(reading) },
    tool: challengerTool,
    validate: (x) => validateChallenger(x, reading.points.map((p) => p.key), m.allowed),
    servedFor,
    effort: 'medium',
  });
}

export function auditReading(m: Material, reading: ReadingForCheck, challenge: ChallengerOutput | null, servedFor: string): Promise<AgentRun<AuditReadingOutput>> {
  return runAgent({
    agent: 'auditor',
    role: 'audit',
    checkKind: 'curator-reading',
    task: 'audit-reading',
    instruction: "Audit this reading point by point: integrity, reasoning, independence, self-reinforcement, and each source's provenance. The challenger's case is given too, as context for what a critic would question.",
    data: { ...m.data, reading: numbered(reading), challenge },
    tool: auditReadingTool,
    validate: (x) => validateAuditReading(x, reading.points, m.allowed),
    servedFor,
    effort: 'medium',
  });
}

export function auditChallenge(m: Material, reading: ReadingForCheck, challenge: ChallengerOutput, servedFor: string): Promise<AgentRun<AuditChallengeOutput>> {
  return runAgent({
    agent: 'auditor',
    role: 'audit',
    checkKind: 'challenge',
    task: 'audit-challenge',
    instruction: "Audit the challenger's case against each point: are its sources real and do they say what it claims, and is it a real objection to the point as written?",
    data: { ...m.data, reading: numbered(reading), challenge },
    tool: auditChallengeTool,
    validate: (x) => validateAuditChallenge(x, reading.points.map((p) => p.key)),
    servedFor,
    effort: 'low',
  });
}

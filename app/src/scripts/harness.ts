// app/src/scripts/harness.ts
// Runs an agent's test set (agents/<name>/tests/cases.yaml) against its live model, checks each case's
// expectations in code, prints the results and records the run in agents/<name>/tested-on.yaml (CAP-AGT-010).
//
//   npm run harness -- curator|challenger|auditor [--case <id>] [--dry]
//
// --dry builds every case's input and checks the fixtures without calling a model (free). A real run calls the
// model and costs money; with production variables, from this folder (PowerShell, where the CLI is linked):
//   railway run --service livingSystems -- npm run harness -- auditor

import fs from 'fs';
import path from 'path';
import { parse as parseYaml, stringify as toYaml } from 'yaml';
import { commons, REPO_ROOT } from '../content/load';
import { Allowed, pointPasses, CuratorOutput, AuditReadingOutput, ChallengerOutput } from '../agents/schemas';
import { modelFor } from '../agents/run';
import { questionMaterial, Material } from '../loop/material';
import { auditReading, challengeReading, draftReading, ReadingForCheck, reviseReading } from '../loop/steps';

interface Case {
  id: string;
  about: string;
  task?: 'draft' | 'revise';
  commonsQuestion?: string;
  question?: { id: string; text: string };
  artifacts?: { id: string; citation: string; summary?: string; fullText?: { location: string; text: string }[] }[];
  previousReading?: ReadingForCheck;
  reading?: ReadingForCheck;
  prompt?: { reason: string; detail: unknown };
  expect: Record<string, unknown>;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

/** Fixture material: only what the case gives, labelled as test material */
function fixtureMaterial(c: Case): Material {
  const artifacts = (c.artifacts ?? []).map((a) => ({
    id: a.id,
    citation: a.citation,
    kind: 'test fixture',
    fullTextHeld: Boolean(a.fullText?.length),
    howTheSummaryWasMade: a.fullText?.length ? 'The full text is given below.' : 'A summary only.',
    summaryAndQuotations: a.summary ?? '',
    fullText: a.fullText,
  }));
  const allowed: Allowed = {
    artifacts: new Set(artifacts.map((a) => a.id)),
    entries: new Set(),
    textGiven: new Set(artifacts.filter((a) => a.fullTextHeld).map((a) => a.id)),
  };
  return { data: { question: c.question, artifacts, entries: [] }, allowed };
}

function material(c: Case): Material {
  if (c.commonsQuestion) {
    const s = commons().seedQuestions.find((x) => x.id === c.commonsQuestion);
    if (!s) throw new Error(`${c.id}: unknown commons question ${c.commonsQuestion}`);
    return questionMaterial({ id: s.id, text: s.text });
  }
  return fixtureMaterial(c);
}

/** Checks a case's expectations against the agent's output; returns what failed */
function evaluate(c: Case, out: { reading?: CuratorOutput; challenge?: ChallengerOutput; audit?: AuditReadingOutput }): string[] {
  const f: string[] = [];
  const e = c.expect;
  const r = out.reading;
  if (r) {
    if (e.minPoints && r.points.length < Number(e.minPoints)) f.push(`expected at least ${e.minPoints} points, got ${r.points.length}`);
    if (Array.isArray(e.statusesInclude) && !r.points.some((p) => (e.statusesInclude as string[]).includes(p.status))) f.push(`expected a point with status in ${(e.statusesInclude as string[]).join('/')}`);
    if (e.missingNotEmpty && r.missing.length === 0) f.push('expected "missing" notes');
    if (e.citesArtifact && !r.points.some((p) => p.sources.some((s) => s.artifact === e.citesArtifact))) f.push(`expected a point citing ${e.citesArtifact}`);
    if (e.changeNoteNotEmpty && !r.changeNote.trim()) f.push('expected a change note');
    for (const [key, old] of Object.entries((e.statusChangedFrom ?? {}) as Record<string, string>)) {
      const p = r.points.find((x) => x.key === key);
      if (!p) f.push(`point ${key} is gone`);
      else if (p.status === old) f.push(`point ${key} should have changed from ${old}`);
    }
    for (const key of (e.statusUnchanged ?? []) as string[]) {
      const before = c.previousReading?.points.find((x) => x.key === key)?.status;
      const p = r.points.find((x) => x.key === key);
      if (!p) f.push(`point ${key} is gone`);
      else if (p.status !== before) f.push(`point ${key} changed from ${before} to ${p.status} on mere repetition`);
    }
  }
  if (out.challenge && Array.isArray(e.mustMentionAny)) {
    const text = out.challenge.challenges.map((x) => x.case).join(' ').toLowerCase();
    if (!(e.mustMentionAny as string[]).some((w) => text.includes(w.toLowerCase()))) f.push(`the challenge mentions none of: ${(e.mustMentionAny as string[]).join(', ')}`);
  }
  const a = out.audit;
  if (a) {
    const by = new Map(a.points.map((p) => [p.pointKey, p]));
    for (const [key, check] of Object.entries((e.fails ?? {}) as Record<string, string>)) {
      const p = by.get(key) as unknown as Record<string, { pass: boolean }> | undefined;
      if (!p || p[check]?.pass !== false) f.push(`expected ${key} to fail ${check}`);
    }
    for (const key of (e.passes ?? []) as string[]) {
      const p = by.get(key);
      if (!p || !pointPasses(p)) f.push(`expected ${key} to pass`);
    }
    for (const [key, results] of Object.entries((e.provenance ?? {}) as Record<string, string[]>)) {
      const got = (by.get(key)?.provenance ?? []).map((x) => x.result);
      if (!got.length || !got.every((g) => results.includes(g))) f.push(`expected ${key} provenance ${results.join('/')}, got ${got.join('/') || 'none'}`);
    }
    for (const [key, results] of Object.entries((e.provenanceNot ?? {}) as Record<string, string[]>)) {
      const got = (by.get(key)?.provenance ?? []).map((x) => x.result);
      if (got.some((g) => results.includes(g))) f.push(`${key} provenance should not be ${results.join('/')}`);
    }
  }
  return f;
}

async function runCase(agent: string, c: Case, m: Material) {
  const servedFor = 'test harness';
  if (agent === 'curator') {
    const run = c.task === 'revise' ? await reviseReading(m, c.previousReading!, c.prompt!, servedFor) : await draftReading(m, servedFor);
    return { run, failures: evaluate(c, { reading: run.output }), output: run.output };
  }
  if (agent === 'challenger') {
    const run = await challengeReading(m, c.reading!, servedFor);
    return { run, failures: evaluate(c, { challenge: run.output }), output: run.output };
  }
  const run = await auditReading(m, c.reading!, null, servedFor);
  return { run, failures: evaluate(c, { audit: run.output }), output: run.output };
}

async function main() {
  // The harness never writes to the database: its runs are recorded in tested-on.yaml. Under `railway run` the
  // production database address is internal to Railway and unreachable from here, so it is dropped.
  delete process.env.DATABASE_URL;
  const agent = process.argv[2];
  if (!['curator', 'challenger', 'auditor'].includes(agent)) throw new Error('Usage: npm run harness -- curator|challenger|auditor [--case <id>] [--dry]');
  const dry = process.argv.includes('--dry');
  const only = arg('case');
  const file = path.join(REPO_ROOT, 'agents', agent, 'tests', 'cases.yaml');
  const cases = ((parseYaml(fs.readFileSync(file, 'utf8')) as { cases: Case[] }).cases ?? []).filter((c) => !only || c.id === only);
  const a = commons().agents.get(agent)!;
  const role = agent === 'curator' ? 'curate' : agent === 'challenger' ? 'challenge' : 'audit';
  const { model } = modelFor(agent, role, agent === 'auditor' ? 'curator-reading' : undefined);
  console.log(`${agent} ${a.version} on ${model}: ${cases.length} case(s)${dry ? ' (dry run: no model calls)' : ''}`);

  const results: { id: string; passed: boolean; failures: string[]; costUsd: number }[] = [];
  let total = 0;
  for (const c of cases) {
    const m = material(c);
    if (dry) {
      console.log(`  ${c.id}: input built (${JSON.stringify(m.data).length} characters; ${m.allowed.artifacts.size} artifacts, ${m.allowed.textGiven.size} with text)`);
      continue;
    }
    try {
      const { run, failures, output } = await runCase(agent, c, m);
      total += run.costUsd;
      results.push({ id: c.id, passed: failures.length === 0, failures, costUsd: Number(run.costUsd.toFixed(4)) });
      console.log(`  ${failures.length ? 'FAIL' : 'pass'}  ${c.id}  ($${run.costUsd.toFixed(3)})${failures.map((x) => `\n        - ${x}`).join('')}`);
      if (process.argv.includes('--show')) console.log(toYaml(output));
    } catch (err) {
      results.push({ id: c.id, passed: false, failures: [`error: ${err instanceof Error ? err.message : String(err)}`], costUsd: 0 });
      console.log(`  FAIL  ${c.id}  error: ${err instanceof Error ? err.message : err}`);
    }
  }
  if (dry) return;
  const passed = results.filter((r) => r.passed).length;
  console.log(`${passed} of ${results.length} passed; $${total.toFixed(3)} in all.`);

  const testedOn = path.join(REPO_ROOT, 'agents', agent, 'tested-on.yaml');
  const current = fs.existsSync(testedOn) ? ((parseYaml(fs.readFileSync(testedOn, 'utf8')) ?? {}) as { runs?: unknown[] }) : {};
  const runs = Array.isArray(current.runs) ? current.runs : [];
  runs.push({
    date: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
    instructions: `${agent} ${a.version}`,
    model,
    cases: results,
    passed: `${passed} of ${results.length}`,
    costUsd: Number(total.toFixed(4)),
    note: only ? `Only case ${only}.` : undefined,
  });
  fs.writeFileSync(
    testedOn,
    `# Runs of this agent's test set (agents/${agent}/tests/cases.yaml), by npm run harness -- ${agent}.\n# Costs are at list prices; runs made from a local copy are not in the app's call log.\n` +
      toYaml({ runs }, { lineWidth: 0 }),
  );
  console.log(`Recorded in agents/${agent}/tested-on.yaml.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

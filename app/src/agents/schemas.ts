// app/src/agents/schemas.ts
// The output formats of the curator, challenger and auditor (JSON schemas for their tools) and the code that
// validates them before anything is stored (CAP-AGT-002). Validation also enforces rules no model is trusted with:
// sources must be ones the agent was given; "verified against full text" only where the text was given; a point
// resting on AI-drafted entries alone fails the self-reinforcement check (CAP-QR-007, auditor spec).

export const STATUSES = ['settled', 'leaning', 'contested', 'unknown', 'not-studied'] as const;
export const PROVENANCE = ['verified-full-text', 'abstract-metadata', 'unverifiable'] as const;

const str = { type: 'string' };
const obj = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const list = (items: unknown, extra: Record<string, unknown> = {}) => ({ type: 'array', items, ...extra });
const check = obj({ pass: { type: 'boolean' }, note: str });

/** What the agent may cite: artifact ids, entry ids, and which artifacts' text it was given */
export interface Allowed {
  artifacts: Set<string>;
  entries: Set<string>;
  textGiven: Set<string>;
}

// ─── Curator ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface CuratorSource { artifact?: string; entry?: string; location: string; independenceNote: string }
export interface CuratorPoint { key: string; claim: string; status: (typeof STATUSES)[number]; rationale: string; objection: string; sources: CuratorSource[] }
export interface CuratorOutput {
  summary: string;
  unknowns: string;
  points: CuratorPoint[];
  missing: { what: string; why: string; pointKey?: string }[];
  newQuestions: { text: string; why: string }[];
  changeNote: string;
  reason: string;
}

export const curatorTool = {
  name: 'submit_reading',
  description: "Submit the reading: its points, what we don't know, what the commons is missing, and any new questions.",
  schema: obj({
    summary: { ...str, description: 'A short summary across the points, in plain language.' },
    unknowns: { ...str, description: "What we don't know." },
    points: list(
      obj({
        key: { ...str, description: 'p1, p2, …; a point that continues from the previous revision keeps its key.' },
        claim: { ...str, description: 'One claim, in one plain sentence.' },
        status: { type: 'string', enum: [...STATUSES] },
        rationale: { ...str, description: 'Why this status: what the evidence in the material shows, and its limits.' },
        objection: { ...str, description: 'The strongest objection, with its source; or "unsourced:" followed by the objection.' },
        sources: list(
          obj(
            {
              artifact: { ...str, description: 'An artifact id from the material.' },
              entry: { ...str, description: 'An entry id from the material, only as earlier AI-drafted material.' },
              location: { ...str, description: 'Where in the source: section, page or passage; empty if not known.' },
              independenceNote: { ...str, description: 'Whether this source is independent of the others on this point.' },
            },
            ['location', 'independenceNote'],
          ),
        ),
      }),
      { minItems: 1, maxItems: 8 },
    ),
    missing: list(obj({ what: str, why: str, pointKey: str }, ['what', 'why']), { description: 'What the commons holds too little of, for the scout to look for.' }),
    newQuestions: list(obj({ text: str, why: str }), { description: 'Open questions the material raises that the commons does not hold.' }),
    changeNote: { ...str, description: 'For a revision: what changed from the previous revision, point by point. Empty for a first reading.' },
    reason: { ...str, description: 'For a revision: why it changed (the new source, argument or failed check). Empty for a first reading.' },
  }),
};

export function validateCurator(input: unknown, allowed: Allowed): { problems: string[]; value?: CuratorOutput } {
  const p: string[] = [];
  const o = input as CuratorOutput;
  if (!o || typeof o !== 'object') return { problems: ['Output is not an object.'] };
  if (!o.summary?.trim()) p.push('summary is empty.');
  if (!o.unknowns?.trim()) p.push('unknowns is empty.');
  if (!Array.isArray(o.points) || o.points.length === 0) p.push('There are no points.');
  const keys = new Set<string>();
  if (p.length && !Array.isArray(o.points)) return { problems: p };
  for (const [i, pt] of o.points.entries()) {
    const at = `points[${i}]`;
    if (!/^p\d+$/.test(pt.key ?? '')) p.push(`${at}.key must be p1, p2, ….`);
    if (keys.has(pt.key)) p.push(`${at}.key "${pt.key}" is used twice.`);
    keys.add(pt.key);
    if (!pt.claim?.trim()) p.push(`${at}.claim is empty.`);
    if (!STATUSES.includes(pt.status)) p.push(`${at}.status "${pt.status}" is not one of ${STATUSES.join(', ')}.`);
    if (!pt.rationale?.trim()) p.push(`${at}.rationale is empty.`);
    if (!pt.objection?.trim()) p.push(`${at}.objection is empty.`);
    for (const [j, s] of (pt.sources ?? []).entries()) {
      const sat = `${at}.sources[${j}]`;
      if (!!s.artifact === !!s.entry) p.push(`${sat} must name exactly one of artifact or entry.`);
      if (s.artifact && !allowed.artifacts.has(s.artifact)) p.push(`${sat}.artifact "${s.artifact}" is not in the material.`);
      if (s.entry && !allowed.entries.has(s.entry)) p.push(`${sat}.entry "${s.entry}" is not in the material.`);
    }
  }
  for (const m of o.missing ?? []) if (m.pointKey && !keys.has(m.pointKey)) p.push(`missing names unknown point "${m.pointKey}".`);
  if (p.length) return { problems: p };
  return {
    problems: [],
    value: {
      summary: o.summary.trim(),
      unknowns: o.unknowns.trim(),
      points: o.points.map((pt) => ({ ...pt, sources: (pt.sources ?? []).map((s) => ({ ...s, location: s.location ?? '', independenceNote: s.independenceNote ?? '' })) })),
      missing: o.missing ?? [],
      newQuestions: o.newQuestions ?? [],
      changeNote: o.changeNote ?? '',
      reason: o.reason ?? '',
    },
  };
}

// ─── Challenger ───────────────────────────────────────────────────────────────────────────────────────────────

export interface ChallengerOutput {
  challenges: { pointKey: string; case: string; sources: { artifact?: string; citation?: string; location?: string }[]; unsourced: boolean }[];
  questions: { text: string; why: string }[];
}

export const challengerTool = {
  name: 'submit_challenge',
  description: 'Submit the strongest case against each point, and any challenge questions.',
  schema: obj({
    challenges: list(
      obj(
        {
          pointKey: str,
          case: { ...str, description: 'The strongest case against the point, as a sharp critic would put it.' },
          sources: list(obj({ artifact: { ...str, description: 'An artifact id from the material.' }, citation: { ...str, description: 'A work outside the commons, cited from memory and marked as such.' }, location: str }, [])),
          unsourced: { type: 'boolean', description: 'True when the case rests on no source in the material.' },
        },
        ['pointKey', 'case', 'sources', 'unsourced'],
      ),
      { minItems: 1 },
    ),
    questions: list(obj({ text: str, why: str }), { description: 'Challenge questions a sharp critic of the living-systems view would ask.' }),
  }),
};

export function validateChallenger(input: unknown, pointKeys: string[], allowed: Allowed): { problems: string[]; value?: ChallengerOutput } {
  const p: string[] = [];
  const o = input as ChallengerOutput;
  if (!o || !Array.isArray(o.challenges)) return { problems: ['There are no challenges.'] };
  const seen = new Set<string>();
  for (const [i, c] of o.challenges.entries()) {
    if (!pointKeys.includes(c.pointKey)) p.push(`challenges[${i}].pointKey "${c.pointKey}" is not a point of the reading.`);
    if (seen.has(c.pointKey)) p.push(`Point "${c.pointKey}" is challenged twice; give one case per point.`);
    seen.add(c.pointKey);
    if (!c.case?.trim()) p.push(`challenges[${i}].case is empty.`);
    for (const s of c.sources ?? []) {
      if (s.artifact && !allowed.artifacts.has(s.artifact)) p.push(`challenges[${i}] cites artifact "${s.artifact}", which is not in the material; cite it as a citation instead.`);
      if (!s.artifact && !s.citation) p.push(`challenges[${i}] has a source with neither artifact nor citation.`);
    }
    if ((c.sources ?? []).length === 0 && !c.unsourced) p.push(`challenges[${i}] has no sources, so unsourced must be true.`);
  }
  for (const k of pointKeys) if (!seen.has(k)) p.push(`Point "${k}" has no challenge; every point gets the strongest case against it.`);
  return p.length ? { problems: p } : { problems: [], value: { challenges: o.challenges, questions: o.questions ?? [] } };
}

// ─── Auditor ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface CheckResult { pass: boolean; note: string }
export interface AuditPoint {
  pointKey: string;
  integrity: CheckResult;
  reasoning: CheckResult;
  independence: CheckResult;
  selfReinforcement: CheckResult;
  provenance: { sourceIndex: number; result: (typeof PROVENANCE)[number]; note: string }[];
}
export interface AuditReadingOutput { points: AuditPoint[]; overall: string }

export const auditReadingTool = {
  name: 'submit_audit',
  description: "Submit the audit of the reading: per point, the four checks and each source's provenance.",
  schema: obj({
    points: list(
      obj({
        pointKey: str,
        integrity: { ...check, description: 'Dropped or weakened positions, double-counted sources, the reading faithful to its sources.' },
        reasoning: { ...check, description: 'Method and reasoning: isolated variables, mismatched scales, single causes for emergent outcomes, conclusions beyond the evidence.' },
        independence: { ...check, description: 'Are the sources independent of one another, including disclosed interests?' },
        selfReinforcement: { ...check, description: 'Does the point rest on earlier AI-made content (entries) rather than sources?' },
        provenance: list(
          obj({
            sourceIndex: { type: 'integer', description: 'The index of the source in the point, starting at 0.' },
            result: { type: 'string', enum: [...PROVENANCE] },
            note: str,
          }),
        ),
      }),
      { minItems: 1 },
    ),
    overall: { ...str, description: 'A short overall note.' },
  }),
};

export function validateAuditReading(
  input: unknown,
  points: { key: string; sources: { artifact?: string | null; entry?: string | null }[] }[],
  allowed: Allowed,
): { problems: string[]; value?: AuditReadingOutput } {
  const p: string[] = [];
  const o = input as AuditReadingOutput;
  if (!o || !Array.isArray(o.points)) return { problems: ['There are no audited points.'] };
  const byKey = new Map(points.map((pt) => [pt.key, pt]));
  const seen = new Set<string>();
  for (const [i, a] of o.points.entries()) {
    const pt = byKey.get(a.pointKey);
    if (!pt) {
      p.push(`points[${i}].pointKey "${a.pointKey}" is not a point of the reading.`);
      continue;
    }
    seen.add(a.pointKey);
    for (const name of ['integrity', 'reasoning', 'independence', 'selfReinforcement'] as const) {
      if (typeof a[name]?.pass !== 'boolean') p.push(`points[${i}].${name}.pass must be true or false.`);
    }
    const indexes = new Set((a.provenance ?? []).map((x) => x.sourceIndex));
    pt.sources.forEach((s, j) => {
      if (!indexes.has(j)) p.push(`points[${i}] (${a.pointKey}) has no provenance result for source ${j}.`);
    });
    for (const pr of a.provenance ?? []) {
      const s = pt.sources[pr.sourceIndex];
      if (!s) p.push(`points[${i}] has a provenance result for source ${pr.sourceIndex}, which does not exist.`);
      else if (!PROVENANCE.includes(pr.result)) p.push(`points[${i}] source ${pr.sourceIndex}: unknown result "${pr.result}".`);
      else if (pr.result === 'verified-full-text' && !(s.artifact && allowed.textGiven.has(s.artifact))) {
        p.push(`points[${i}] source ${pr.sourceIndex}: "verified-full-text" is only possible where the source's full text was in the material; it was not.`);
      }
    }
  }
  for (const k of byKey.keys()) if (!seen.has(k)) p.push(`Point "${k}" was not audited.`);
  if (p.length) return { problems: p };
  // A point resting on AI-drafted entries alone fails self-reinforcement, whatever the auditor said
  const value: AuditReadingOutput = {
    overall: o.overall ?? '',
    points: o.points.map((a) => {
      const pt = byKey.get(a.pointKey)!;
      const entriesOnly = pt.sources.length > 0 && pt.sources.every((s) => !!s.entry && !s.artifact);
      return entriesOnly
        ? { ...a, selfReinforcement: { pass: false, note: `Rests on earlier AI-drafted entries alone (checked by code).${a.selfReinforcement?.note ? ` ${a.selfReinforcement.note}` : ''}` } }
        : a;
    }),
  };
  return { problems: [], value };
}

export interface AuditChallengeOutput { challenges: { pointKey: string; sourcesReal: CheckResult; fair: CheckResult }[] }

export const auditChallengeTool = {
  name: 'submit_challenge_audit',
  description: "Submit the audit of the challenger's case against each point.",
  schema: obj({
    challenges: list(
      obj({
        pointKey: str,
        sourcesReal: { ...check, description: 'Do the cited sources exist and say what the case claims? Unsourced cases pass if labelled unsourced.' },
        fair: { ...check, description: 'Is it a real objection to the point as written, not to a weaker version of it?' },
      }),
      { minItems: 1 },
    ),
  }),
};

export function validateAuditChallenge(input: unknown, pointKeys: string[]): { problems: string[]; value?: AuditChallengeOutput } {
  const o = input as AuditChallengeOutput;
  if (!o || !Array.isArray(o.challenges)) return { problems: ['There are no audited challenges.'] };
  const p: string[] = [];
  const seen = new Set(o.challenges.map((c) => c.pointKey));
  for (const k of pointKeys) if (!seen.has(k)) p.push(`The challenge on point "${k}" was not audited.`);
  for (const c of o.challenges) {
    if (!pointKeys.includes(c.pointKey)) p.push(`"${c.pointKey}" is not a point of the reading.`);
    if (typeof c.sourcesReal?.pass !== 'boolean' || typeof c.fair?.pass !== 'boolean') p.push(`The audit of "${c.pointKey}" needs pass true or false on both checks.`);
  }
  return p.length ? { problems: p } : { problems: [], value: o };
}

/** A point reaches "audited" when integrity, reasoning and independence pass (answers to change brief 0.1, B2) */
export function pointPasses(a: Pick<AuditPoint, 'integrity' | 'reasoning' | 'independence'>): boolean {
  return a.integrity.pass && a.reasoning.pass && a.independence.pass;
}

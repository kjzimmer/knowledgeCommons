// app/src/loop/format.ts
// Plain-text shapes of the question record, shared by the export, the readings command and (later) the pages.

import { stringify as toYaml } from 'yaml';

export const LEVEL_LABEL: Record<string, string> = {
  'agents-reading': "Agent's reading",
  audited: 'Audited',
  endorsed: 'Endorsed',
};

export const PROVENANCE_LABEL: Record<string, string> = {
  'verified-full-text': 'verified against full text',
  'abstract-metadata': 'checked against abstract or metadata only',
  unverifiable: 'unverifiable (text not held)',
};

export interface SourceLike {
  artifactId: string | null;
  entryId: string | null;
  location: string;
  independenceNote: string;
  provenance: string | null;
  provenanceNote?: string | null;
}

/** "provenance: 1 of 3 sources verified" (CAP-QR-017); null before the audit */
export function provenanceSummary(sources: SourceLike[]): string | null {
  if (sources.length === 0) return 'provenance: no sources';
  if (sources.every((s) => !s.provenance)) return null;
  const verified = sources.filter((s) => s.provenance === 'verified-full-text').length;
  return `provenance: ${verified} of ${sources.length} source${sources.length === 1 ? '' : 's'} verified`;
}

export interface PointLike {
  key: string;
  order: number;
  claim: string;
  status: string;
  rationale: string;
  objection: string;
  level: string;
  changed: boolean;
  sources: SourceLike[];
}

export interface RevisionLike {
  number: number;
  kind: string;
  summary: string;
  unknowns: string;
  changeNote: string;
  reason: string;
  agent: string;
  provider: string;
  model: string;
  instructionVersion: string;
  sandbox: boolean;
  createdAt: Date;
  points: PointLike[];
}

function sourceLine(s: SourceLike): string {
  const what = s.artifactId ? `artifact \`${s.artifactId}\`` : `earlier AI-drafted entry \`${s.entryId}\``;
  const parts = [what, s.location, s.independenceNote ? `independence: ${s.independenceNote}` : '', s.provenance ? PROVENANCE_LABEL[s.provenance] ?? s.provenance : ''];
  return `  - ${parts.filter(Boolean).join('; ')}`;
}

/** A reading revision as Markdown with a YAML header: the export's and the repository's reading.md shape */
export function revisionMarkdown(question: { id: string; text: string; seed: boolean }, r: RevisionLike & { audits?: unknown[] }): string {
  const audited = (r.audits?.length ?? 0) > 0;
  const header = {
    question: question.id,
    revision: r.number,
    kind: r.kind,
    madeBy: { agent: r.agent, provider: r.provider, model: r.model, instructions: r.instructionVersion },
    label: 'AI-made',
    createdAt: r.createdAt.toISOString(),
    sandbox: r.sandbox,
    keptSeedReading: question.seed && !r.sandbox && r.kind === 'recorded',
    /** The revision went through the auditor (its points show their levels) */
    audited,
  };
  const points = [...r.points].sort((a, b) => a.order - b.order);
  const lines = [
    '---',
    toYaml(header).trim(),
    '---',
    '',
    `# ${question.text}`,
    '',
    r.kind === 'working-draft' ? '*Working draft, not yet audited.*\n' : '',
    `**Summary.** ${r.summary}`,
    '',
    '## Points',
    '',
    ...points.flatMap((p, i) => {
      const prov = provenanceSummary(p.sources);
      return [
        `### ${i + 1}. ${p.claim}`,
        '',
        `- **Agreement status:** ${p.status}. ${p.rationale}`,
        `- **Level:** ${LEVEL_LABEL[p.level] ?? p.level}${prov ? ` · ${prov}` : ''}`,
        `- **Strongest objection:** ${p.objection}`,
        `- **Sources:**`,
        ...(p.sources.length ? p.sources.map(sourceLine) : ['  - none']),
        '',
      ];
    }),
    "## What we don't know",
    '',
    r.unknowns,
    '',
    ...(r.changeNote ? ['## What changed', '', r.changeNote, '', r.reason ? `Why: ${r.reason}` : '', ''] : []),
  ];
  return lines.filter((l, i, all) => !(l === '' && all[i - 1] === '')).join('\n');
}

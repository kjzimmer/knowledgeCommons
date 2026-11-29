// app/src/loop/material.ts
// What a knowledge agent is given for one question (P-07: one question's record at a time; agent definitions 0.2,
// section 7.3: structured lookup first, search for related material). Full text only where the commons holds it;
// entries are labelled as earlier AI-drafted material, not evidence (answers to change brief 0.1, B5).

import { commons } from '../content/load';
import { search } from '../content/search';
import { Allowed } from '../agents/schemas';

const MAX_ARTIFACTS = 10;
const MAX_ENTRIES = 8;
const MAX_TEXT_CHARS = 40_000;

export interface Material {
  data: Record<string, unknown>;
  allowed: Allowed;
}

/** The material for a question: its text, the works it draws on, related artifacts and entries */
export function questionMaterial(q: { id: string; text: string }): Material {
  const c = commons();
  const seed = c.seedQuestions.find((s) => s.id === q.id);
  const artifactIds: string[] = [];
  const add = (id: string | undefined) => {
    if (id && c.artifacts.has(id) && !artifactIds.includes(id) && artifactIds.length < MAX_ARTIFACTS) artifactIds.push(id);
  };
  for (const d of seed?.drawsOn ?? []) add(d.artifact);
  for (const hit of search(q.text, { kinds: ['artifact'], limit: MAX_ARTIFACTS })) add(hit.id);

  const entryIds: string[] = [];
  const addEntry = (id: string) => {
    if (c.entries.has(id) && !entryIds.includes(id) && entryIds.length < MAX_ENTRIES) entryIds.push(id);
  };
  for (const hit of search(q.text, { kinds: ['entry'], limit: MAX_ENTRIES })) addEntry(hit.id);
  for (const e of c.entries.values()) if (e.sources.some((s) => artifactIds.includes(s.artifact))) addEntry(e.id);
  // Artifacts the related entries rest on are material too
  for (const id of entryIds) for (const s of c.entries.get(id)!.sources) add(s.artifact);

  let textBudget = MAX_TEXT_CHARS;
  const textGiven = new Set<string>();
  const artifacts = artifactIds.map((id) => {
    const a = c.artifacts.get(id)!;
    const passages = c.passages.filter((p) => p.artifact === id);
    let fullText: { location: string; text: string }[] | undefined;
    if (passages.length) {
      fullText = [];
      for (const p of passages) {
        if (textBudget <= 0) break;
        const text = p.text.slice(0, textBudget);
        textBudget -= text.length;
        fullText.push({ location: p.location, text });
      }
      textGiven.add(id);
    }
    return {
      id: a.id,
      citation: a.citation,
      kind: a.kind,
      year: a.year,
      rights: a.rights.status,
      fullTextHeld: Boolean(fullText),
      howTheSummaryWasMade:
        a.basis === 'checked-against-text'
          ? 'Checked against the work\'s text (see note).'
          : 'Drafted from an AI model\'s knowledge of the work, not checked against its text.',
      note: a.note,
      summaryAndQuotations: a.body,
      fullText,
    };
  });

  const entries = entryIds.map((id) => {
    const e = c.entries.get(id)!;
    return {
      id: e.id,
      label: 'Earlier AI-drafted entry, unreviewed: material, not evidence. Cite it only as an entry, never as a source.',
      claim: e.claim,
      agreement: e.agreement,
      objection: e.objection,
      unknowns: e.unknowns,
      restsOn: e.sources.map((s) => s.artifact),
    };
  });

  const replaced = seed?.replaces ? c.questions.get(seed.replaces) : undefined;
  const data: Record<string, unknown> = {
    question: { id: q.id, text: q.text, origin: seed ? (seed.origin === 'challenge' ? 'challenge question (seed)' : 'posed by Karl (seed)') : 'question', domains: seed?.domains ?? [] },
    worksTheQuestionDrawsOnButTheCommonsDoesNotHold: (seed?.drawsOn ?? []).filter((d) => !d.artifact).map((d) => d.citation),
    artifacts,
    entries,
    ...(replaced
      ? {
          earlierSampleQuestion: {
            note: 'An earlier sample question this one replaces, drafted for the concept demo. Its positions are material to consider, not evidence.',
            question: replaced.question,
            positions: replaced.positions,
            cruxes: replaced.cruxes,
            gaps: replaced.gaps,
          },
        }
      : {}),
  };
  return { data, allowed: { artifacts: new Set(artifactIds), entries: new Set(entryIds), textGiven } };
}

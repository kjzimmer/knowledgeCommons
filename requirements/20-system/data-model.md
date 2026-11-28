# L2: data model

The question record and where each part lives (change brief 0.1, section 6; agent definitions 0.2, section 2;
decision 0007, accepted as interim). Ids `SYS-DATA-NNN`. Written in change brief 0.1, stage 2.

## Where things live

| Lives in | What |
|---|---|
| **The repository** (canonical knowledge) | Artifacts' metadata, entries, the map, agent files, requirements, decisions, the seed questions, and `questions/<id>/reading.md` for recorded readings (decision 0007) |
| **Postgres** (dialog and operational data, full history, exported) | Questions created in the loop; reading revisions, points, sources and provenance; challenges; audit reports; contributions; extractions and corrections; endorsements; participants and disclosures; follows and notices; events; steward actions; plus the operational tables built earlier (sessions, call log, gap notes, jobs, monitor runs) |
| **R2** (decision 0010) | Artifact files the rights allow; the nightly export |

## Records

Every record below has an id and a creation time. Records marked **S** carry the sandbox flag (CAP-REC-002).
Records marked **AI** record the agent, provider, model and instruction version that made them (CAP-AGT-001).

| Record | Holds | Flags |
|---|---|---|
| **Question** | Text, origin (Karl, participant, Holon gap shared by the asker, mined from an artifact, raised in a dialog, challenge), origin detail (who or what), domains, status (open, paused), kind (knowledge, about the commons), seed or not, the question that replaces it if retired | S |
| **Reading revision** | Question; number (1, 2, … per question); kind (working draft, recorded); summary; what we don't know; what changed and why; the trigger (an event); the revision it revises | S, AI |
| **Point** | Revision; a stable key (the same point keeps its key across revisions); order; claim; agreement status (settled, leaning, contested, unknown, not studied); rationale; strongest objection; level (agent's reading, audited, endorsed); whether it changed from the revision before | S |
| **Point source** | Point; an artifact (by its repository id) or an entry (labelled "earlier AI-drafted entry", CAP-QR-007); location; note on independence; provenance result (verified against full text, abstract or metadata only, unverifiable) and note | S |
| **Challenge** | Revision; point key; the strongest case against it; its sources, or "unsourced"; challenge questions proposed | S, AI |
| **Audit report** | What it audited (a revision, a challenge or a post); per point: integrity, reasoning, independence and self-reinforcement results, each pass or fail with a note; passed or not | S, AI |
| **Contribution** | Question; kind (post, transcript segment); author (participant, facilitator, Holon); posted as the challenger's or not; the post it replies to; text; for a segment: speaker, start, end, session; visibility (visible, held) | S, AI for agents' posts |
| **Extraction** | Contribution; claims; sources cited; what it responds to | S, AI |
| **Extraction correction** | Extraction; the author's corrected claims, sources and responses; the original stays | S |
| **Endorsement** | Participant; question; point key; the revision it responds to; response (endorse, accept with reservations, dispute); the reservation or reason; the participant's stated position on the question (optional) | S |
| **Participant** | Email (private), name to show, role (steward, participant), when they joined, the consent version and record mode they accepted | — |
| **Disclosure** | Participant; interests, affiliations, funding, employment (each optional, shown as "not disclosed" when empty). A change makes a new disclosure; the old one stays | S |
| **Follow** | Participant, question | — |
| **Notice** | Participant; question; revision; per changed point what changed, why and the new level; read or not | S |
| **Event** | Type; subject (kind and id); cause (the record that caused it); data; state (pending, claimed, done, failed); attempts; lease end; when it may next run; last error; what it triggered (decision 0006) | S |
| **Steward action** | Action (sandbox wipe, record-mode change, event retry); steward; time; detail. Never wiped | — |

## Standards

### SYS-DATA-001 · History, not overwriting

```yaml
statement: The system shall keep every earlier version of a reading, point, disclosure and extraction when a new one is made, and shall not change a stored version in place.
rationale: Every revision's history is public (agent definitions 0.2, section 3); the export must be able to show what was said when.
parents: [P-01, P-02]
phase: now
status: built
```

### SYS-DATA-002 · Sandbox flag at creation

```yaml
statement: The system shall set the sandbox flag on every sandbox-eligible record when it is created, from the record mode then in force.
rationale: A record's flag never changes afterwards, except that the first audited reading of a seed question is created as kept (answers to change brief 0.1, B4).
parents: [P-02]
phase: now
status: built
```

### SYS-DATA-003 · Private fields

```yaml
statement: The system shall keep participants' email addresses and private Holon sessions out of every page other than the steward's, and out of every export.
rationale: Only private Holon sessions and personal account data are private (P-02).
parents: [P-02, P-06]
phase: now
status: built
```

### SYS-DATA-004 · Repository ids

```yaml
statement: The system shall refer to artifacts, entries and agents by their repository ids, and shall check that every such id exists when a record is stored.
rationale: The repository is canonical for these; the database only points to them.
parents: [P-01]
phase: now
status: proposed
```

### SYS-DATA-005 · Export shapes

```yaml
statement: The system shall export each kind of record as plain files (YAML, and Markdown for readings) whose fields are the ones listed in this standard.
rationale: The export is a plain-file copy of the commons (P-01), readable without the app.
parents: [P-01]
phase: now
status: built
```

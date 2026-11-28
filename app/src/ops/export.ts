// app/src/ops/export.ts
// The full export (decision 0007; CAP-REC-007, CAP-REC-008; SYS-DATA-003, SYS-DATA-005): everything the commons
// may publish from its database and object store, as plain files in one tar.gz, with a manifest of every file and
// its checksum, the database schema version and the code commit that wrote it. With the repository at that commit,
// it is the whole commons. Never included: participants' email addresses, private Holon sessions, private events,
// held posts, and files whose rights do not allow redistribution.

import crypto from 'crypto';
import zlib from 'zlib';
import { stringify as toYaml } from 'yaml';
import prisma, { dbConfigured } from '../lib/db';
import { commons } from '../content/load';
import { TarFile, writeTar } from '../lib/tar';
import { revisionMarkdown } from '../loop/format';
import { exportable } from './artifact-files';
import { recordMode } from './record-mode';
import { getObject, putObject, storageConfigured } from './storage';
import { Job } from './scheduler';

export const EXPORT_FORMAT = 'commons-export/1';

export interface Manifest {
  format: string;
  createdAt: string;
  recordMode: string;
  schemaVersion: string | null;
  codeCommit: string;
  repository: string;
  counts: Record<string, number>;
  excluded: string[];
  files: { path: string; bytes: number; sha256: string }[];
}

const sha256 = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const yamlFile = (path: string, data: unknown): TarFile => ({ path, content: Buffer.from(toYaml(data, { lineWidth: 0 })) });

async function schemaVersion(): Promise<string | null> {
  try {
    const rows = await prisma.$queryRaw<{ migration_name: string }[]>`
      SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1`;
    return rows[0]?.migration_name ?? null;
  } catch {
    return null;
  }
}

const README = `# A full export of the commons

Everything the commons holds in its database and object store that may be published, as plain files.
Together with the commons' repository at the commit named in manifest.json, it is the whole commons.

- \`manifest.json\`: every file with its size and SHA-256 checksum, the database schema version, the code commit
  and the record mode at the time of the export; what is never included.
- \`questions/<id>/question.yaml\`: the question and its origin.
- \`questions/<id>/revisions/<n>.md\`: each reading revision, with its points, levels, sources and provenance.
- \`questions/<id>/revisions/<n>.checks.yaml\`: the challenger's case and the auditor's reports on it.
- \`questions/<id>/dialog.yaml\`: posts, with what the curator took from each and the authors' corrections.
- \`questions/<id>/endorsements.yaml\`: endorsements, reservations and disputes, with stated positions.
- \`participants.yaml\`: names shown, roles and disclosures (no email addresses).
- \`events.yaml\`, \`steward-actions.yaml\`: what happened, what it caused, and steward actions.
- \`artifacts/<id>/...\`: artifact files whose rights allow anyone to read them.

Records marked \`sandbox: true\` were made during the draft period and may be wiped.
`;

/** Builds every file of the export, with the manifest last */
export async function buildExport(): Promise<{ files: TarFile[]; manifest: Manifest }> {
  if (!dbConfigured()) throw new Error('No database is configured.');
  const files: TarFile[] = [{ path: 'README.md', content: Buffer.from(README) }];
  const counts: Record<string, number> = {};

  const questions = await prisma.question.findMany({
    orderBy: { id: 'asc' },
    include: {
      revisions: { orderBy: { number: 'asc' }, include: { points: { include: { sources: true } }, challenges: true, audits: true } },
      contributions: { where: { visibility: 'visible' }, orderBy: { createdAt: 'asc' }, include: { extractions: { include: { corrections: true } } } },
      endorsements: { orderBy: { createdAt: 'asc' } },
    },
  });
  counts.questions = questions.length;
  counts.revisions = 0;
  counts.posts = 0;
  counts.endorsements = 0;
  for (const q of questions) {
    const dir = `questions/${q.id}`;
    const { revisions, contributions, endorsements, ...question } = q;
    files.push(yamlFile(`${dir}/question.yaml`, question));
    for (const r of revisions) {
      const n = String(r.number).padStart(3, '0');
      files.push({ path: `${dir}/revisions/${n}.md`, content: Buffer.from(revisionMarkdown(q, r)) });
      if (r.challenges.length || r.audits.length) files.push(yamlFile(`${dir}/revisions/${n}.checks.yaml`, { challenges: r.challenges, audits: r.audits }));
      counts.revisions++;
    }
    if (contributions.length) files.push(yamlFile(`${dir}/dialog.yaml`, { posts: contributions }));
    if (endorsements.length) files.push(yamlFile(`${dir}/endorsements.yaml`, { endorsements }));
    counts.posts += contributions.length;
    counts.endorsements += endorsements.length;
  }

  const participants = await prisma.participant.findMany({
    orderBy: { joinedAt: 'asc' },
    select: { id: true, displayName: true, role: true, joinedAt: true, consentVersion: true, consentMode: true, disclosures: { orderBy: { createdAt: 'asc' } } },
  });
  counts.participants = participants.length;
  files.push(yamlFile('participants.yaml', { note: 'Email addresses are never exported.', participants }));

  const events = await prisma.event.findMany({ where: { private: false }, orderBy: { createdAt: 'asc' } });
  counts.events = events.length;
  files.push(yamlFile('events.yaml', { events }));
  files.push(yamlFile('steward-actions.yaml', { actions: await prisma.stewardAction.findMany({ orderBy: { createdAt: 'asc' } }) }));

  counts.artifactFiles = 0;
  if (storageConfigured()) {
    for (const a of commons().artifacts.values()) {
      if (!a.storedFile || !exportable(a.rights)) continue;
      const obj = await getObject(a.storedFile.key);
      if (obj) {
        files.push({ path: a.storedFile.key, content: obj.body });
        counts.artifactFiles++;
      }
    }
  }

  const manifest: Manifest = {
    format: EXPORT_FORMAT,
    createdAt: new Date().toISOString(),
    recordMode: recordMode(),
    schemaVersion: await schemaVersion(),
    codeCommit: process.env.RAILWAY_GIT_COMMIT_SHA ?? 'unknown',
    repository: `https://github.com/${process.env.COMMONS_REPO ?? 'kjzimmer/knowledgeCommons'}`,
    counts,
    excluded: [
      "participants' email addresses",
      'private Holon sessions and their events',
      'posts held for review',
      'artifact files whose rights do not allow redistribution',
      storageConfigured() ? '' : 'artifact files (the object store is not configured on this deployment)',
    ].filter(Boolean),
    files: files.map((f) => ({ path: f.path, bytes: f.content.length, sha256: sha256(f.content) })),
  };
  files.push({ path: 'manifest.json', content: Buffer.from(JSON.stringify(manifest, null, 2)) });
  return { files, manifest };
}

export async function exportArchive(): Promise<{ archive: Buffer; manifest: Manifest }> {
  const { files, manifest } = await buildExport();
  return { archive: zlib.gzipSync(writeTar(files)), manifest };
}

/** The nightly export, stored in the object store when one is configured */
export function exportJob(): Job {
  return {
    name: 'export',
    everyMinutes: 24 * 60,
    run: async () => {
      const { archive, manifest } = await exportArchive();
      const summary = `${manifest.files.length} files, ${(archive.length / 1024).toFixed(0)} KB`;
      if (!storageConfigured()) return `Export built (${summary}); not stored: the object store is not configured.`;
      const key = `exports/${manifest.createdAt.slice(0, 10)}/commons-export.tar.gz`;
      await putObject(key, archive, 'application/gzip');
      return `Export stored at ${key} (${summary}).`;
    },
  };
}

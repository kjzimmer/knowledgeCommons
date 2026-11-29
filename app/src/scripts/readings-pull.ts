// app/src/scripts/readings-pull.ts
// Writes recorded readings from a full export into the repository as questions/<id>/reading.md, for a person to
// review and commit (decision 0007; CAP-REC-009, CAP-REC-010). The app never writes to the repository itself.
//
//   npm run readings:pull -- --file path/to/commons-export.tar.gz
//   npm run readings:pull -- --url https://livingsystems-production.up.railway.app/export.tar.gz
//
// --url needs a steward's or reviewer's link token in COMMONS_LINK_TOKEN (the part after /r/ in the link); it is
// read from the environment so it stays out of the shell history. Which readings are written:
//   sandbox mode (from the export's manifest): only each seed question's first audited reading;
//   keep mode: each question's latest recorded revision.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import zlib from 'zlib';
import { parse as parseYaml } from 'yaml';
import { REPO_ROOT } from '../content/load';
import { readTar, TarFile } from '../lib/tar';
import { Manifest } from '../ops/export';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function archive(): Promise<Buffer> {
  const file = arg('file');
  if (file) return fs.readFileSync(path.resolve(file));
  const url = arg('url');
  if (!url) throw new Error('Give --file <export.tar.gz> or --url <address of /export.tar.gz>.');
  const token = process.env.COMMONS_LINK_TOKEN;
  if (!token) throw new Error('Set COMMONS_LINK_TOKEN to the token from your link (the part after /r/).');
  const res = await fetch(url, { headers: { Cookie: `kc_review=${token}` } });
  if (!res.ok) throw new Error(`The site returned ${res.status}.`);
  return Buffer.from(await res.arrayBuffer());
}

interface Selected { question: string; revision: number; content: Buffer }

/** Picks the reading to write for each question, by the export's record mode */
export function selectReadings(files: TarFile[], mode: string): Selected[] {
  const byQuestion = new Map<string, Selected[]>();
  for (const f of files) {
    const m = f.path.match(/^questions\/([^/]+)\/revisions\/(\d+)\.md$/);
    if (!m) continue;
    const head = f.content.toString('utf8').match(/^---\n([\s\S]*?)\n---/);
    const h = (head ? parseYaml(head[1]) : {}) as { kind?: string; keptSeedReading?: boolean; audited?: boolean };
    // Only readings that went through the auditor; in sandbox mode, only kept seed readings (answers B1)
    const eligible = h.audited === true && (mode === 'keep' ? h.kind === 'recorded' : h.keptSeedReading === true);
    if (!eligible) continue;
    const list = byQuestion.get(m[1]) ?? [];
    list.push({ question: m[1], revision: Number(m[2]), content: f.content });
    byQuestion.set(m[1], list);
  }
  return [...byQuestion.values()].map((list) => {
    list.sort((a, b) => a.revision - b.revision);
    // Sandbox: the first kept seed reading. Keep: the latest recorded revision
    return mode === 'keep' ? list[list.length - 1] : list[0];
  });
}

async function main() {
  const files = readTar(zlib.gunzipSync(await archive()));
  const manifestFile = files.find((f) => f.path === 'manifest.json');
  if (!manifestFile) throw new Error('Not a commons export: no manifest.json.');
  const manifest = JSON.parse(manifestFile.content.toString('utf8')) as Manifest;
  // Every file must match its checksum in the manifest
  const sums = new Map(manifest.files.map((f) => [f.path, f.sha256]));
  for (const f of files) {
    if (f.path === 'manifest.json') continue;
    if (sums.get(f.path) !== crypto.createHash('sha256').update(f.content).digest('hex')) throw new Error(`Checksum mismatch: ${f.path}`);
  }
  console.log(`Export of ${manifest.createdAt}, record mode ${manifest.recordMode}, schema ${manifest.schemaVersion}, code ${manifest.codeCommit.slice(0, 7)}.`);

  const selected = selectReadings(files, manifest.recordMode);
  if (selected.length === 0) console.log('No readings to write.');
  for (const s of selected) {
    if (!/^[\w-]+$/.test(s.question)) throw new Error(`Unexpected question id: ${s.question}`);
    const target = path.join(REPO_ROOT, 'questions', s.question, 'reading.md');
    const old = fs.existsSync(target) ? fs.readFileSync(target) : null;
    if (old && old.equals(s.content)) {
      console.log(`  unchanged  questions/${s.question}/reading.md (revision ${s.revision})`);
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, s.content);
    console.log(`  ${old ? 'updated  ' : 'written  '}  questions/${s.question}/reading.md (revision ${s.revision})`);
  }
  console.log('Review the files, then commit them.');
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

// app/src/ops/record-mode.ts
// Record mode (change brief 0.1, section 5; CAP-REC-001..006). "sandbox" (the default) marks what happens during
// the draft as sandbox records, which a steward can wipe; "keep" makes records permanent. The mode is a deployment
// setting (RECORD_MODE), so changing it is a steward action in Railway; the app records each change it sees.

import prisma, { dbConfigured } from '../lib/db';

export type RecordMode = 'sandbox' | 'keep';

/** The record mode in force: keep only when RECORD_MODE says so (CAP-REC-001) */
export function recordMode(env: NodeJS.ProcessEnv = process.env): RecordMode {
  return (env.RECORD_MODE ?? '').trim().toLowerCase() === 'keep' ? 'keep' : 'sandbox';
}

/** The sandbox flag for a record created now (SYS-DATA-002) */
export function sandboxFlag(): boolean {
  return recordMode() === 'sandbox';
}

export const SANDBOX_BANNER = 'Draft site: what happens here may be deleted.';

/**
 * The sandbox-eligible tables, children first, so a wipe deletes in an order the foreign keys allow.
 * Kept through a wipe (CAP-REC-005): artifacts and agent files (repository), seed questions and their first
 * audited readings (created with sandbox=false), participants, the call log, the monitor's history, jobs, steward
 * actions, Holon sessions and gap notes (operational, not sandbox records).
 */
export const SANDBOX_TABLES = [
  'notice',
  'endorsement',
  'extractionCorrection',
  'extraction',
  'contribution',
  'auditReport',
  'challenge',
  'pointSource',
  'point',
  'readingRevision',
  'disclosure',
  'event',
  'question',
] as const;
export type SandboxTable = (typeof SANDBOX_TABLES)[number];

type CountDelegate = { count: (args: { where: { sandbox: boolean } }) => Promise<number> };
type DeleteDelegate = { deleteMany: (args: { where: { sandbox: boolean } }) => Promise<{ count: number }> };

/** How many sandbox records each table holds (shown before a wipe) */
export async function sandboxCounts(): Promise<Record<SandboxTable, number>> {
  const out = {} as Record<SandboxTable, number>;
  if (!dbConfigured()) return out;
  for (const t of SANDBOX_TABLES) {
    out[t] = await ((prisma as unknown as Record<string, CountDelegate>)[t]).count({ where: { sandbox: true } });
  }
  return out;
}

/**
 * Deletes every sandbox record, in one transaction, and logs the wipe (CAP-REC-004). A sandbox question's
 * non-sandbox children cannot exist (children inherit the flag), so the cascade deletes only sandbox rows.
 */
export async function wipeSandbox(steward: string): Promise<Record<SandboxTable, number>> {
  const deleted = {} as Record<SandboxTable, number>;
  await prisma.$transaction(async (tx) => {
    for (const t of SANDBOX_TABLES) {
      const r = await ((tx as unknown as Record<string, DeleteDelegate>)[t]).deleteMany({ where: { sandbox: true } });
      deleted[t] = r.count;
    }
    await tx.stewardAction.create({ data: { action: 'sandbox-wipe', steward, detail: { deleted, mode: recordMode() } } });
  });
  return deleted;
}

/** Records a change of record mode seen at start-up (CAP-REC-006). The steward set it in the deployment settings */
export async function noteRecordMode(): Promise<void> {
  if (!dbConfigured()) return;
  const mode = recordMode();
  const last = await prisma.stewardAction.findFirst({ where: { action: 'record-mode' }, orderBy: { createdAt: 'desc' } });
  const lastMode = (last?.detail as { mode?: string } | undefined)?.mode;
  if (lastMode === mode) return;
  await prisma.stewardAction.create({
    data: {
      action: 'record-mode',
      steward: 'deployment settings',
      detail: { mode, previous: lastMode ?? null, note: lastMode ? `Record mode changed from ${lastMode} to ${mode}.` : `Record mode first recorded: ${mode}.` },
    },
  });
  console.log(`[record-mode] ${mode}${lastMode ? ` (was ${lastMode})` : ''}`);
}

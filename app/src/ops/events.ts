// app/src/ops/events.ts
// Events between the parts of the app (decision 0006, accepted 2026-11-28; requirements/20-system/events.md).
//
// - emit() writes an event inside the caller's transaction, with the change that causes it (SYS-EVT-001).
// - The worker claims one event at a time with a lease (SYS-EVT-002), never two workers the same event
//   (FOR UPDATE SKIP LOCKED, SYS-EVT-008), never ahead of an unfinished earlier event on the same subject
//   (SYS-EVT-006), runs its handler, and records the result (SYS-EVT-007). Failures retry with growing waits; after
//   MAX_ATTEMPTS the event is marked failed, reported and retryable by a steward (SYS-EVT-003).
// - Handlers must be safe to run twice (SYS-EVT-004): check for your own results against event.id first.
// - Only events whose type has a handler are claimed; others wait (and hold back later events on their subject)
//   until a handler for them is registered.

import { Prisma } from '@prisma/client';
import prisma, { dbConfigured } from '../lib/db';
import { sandboxFlag } from './record-mode';

export type Tx = Prisma.TransactionClient;

export interface EventInput {
  type: string;
  subjectKind: string;
  subjectId: string;
  causeKind?: string;
  causeId?: string;
  data?: Prisma.InputJsonValue;
  /** Events about private Holon sessions: never shown or exported */
  private?: boolean;
  /** Earliest time to handle it (e.g. "after the pause"); default now */
  availableAt?: Date;
}

export interface EventRow {
  id: string;
  type: string;
  subjectKind: string;
  subjectId: string;
  causeKind: string | null;
  causeId: string | null;
  data: unknown;
  attempts: number;
  createdAt: Date;
}

export interface HandlerResult {
  note?: string;
  /** Ids of records the handler created */
  records?: string[];
  /** Ids of events the handler emitted */
  events?: string[];
}

export type Handler = (event: EventRow) => Promise<HandlerResult>;

/** The lease length; also written into the claim query below as interval '10 minutes' */
export const LEASE_MINUTES = 10;
export const MAX_ATTEMPTS = 5;

/** Wait before the next attempt: 1, 2, 4, 8 minutes … (attempts so far, starting at 1) */
export function retryDelayMs(attempts: number): number {
  return Math.min(60, 2 ** Math.max(0, attempts - 1)) * 60_000;
}

/** Writes an event in the given transaction (or on its own when there is no transaction yet) */
export async function emit(tx: Tx | typeof prisma, e: EventInput): Promise<string> {
  const row = await tx.event.create({
    data: {
      type: e.type,
      subjectKind: e.subjectKind,
      subjectId: e.subjectId,
      causeKind: e.causeKind,
      causeId: e.causeId,
      data: e.data ?? {},
      private: e.private ?? false,
      availableAt: e.availableAt ?? new Date(),
      sandbox: sandboxFlag(),
    },
    select: { id: true },
  });
  return row.id;
}

const handlers = new Map<string, Handler>();

export function registerHandler(type: string, handler: Handler): void {
  handlers.set(type, handler);
}

export function handledTypes(): string[] {
  return [...handlers.keys()];
}

/** Claims the next event that may run now, or null. One SQL statement, so two workers never claim the same event */
async function claimNext(): Promise<EventRow | null> {
  const types = handledTypes();
  if (types.length === 0) return null;
  const rows = await prisma.$queryRaw<EventRow[]>`
    UPDATE "Event" SET state = 'claimed',
                       attempts = attempts + 1,
                       "leaseUntil" = now() + interval '10 minutes'
    WHERE id = (
      SELECT e.id FROM "Event" e
      WHERE e.type = ANY(${types}::text[])
        AND ((e.state = 'pending' AND e."availableAt" <= now())
          OR (e.state = 'claimed' AND e."leaseUntil" < now()))
        AND NOT EXISTS (
          SELECT 1 FROM "Event" p
          WHERE p."subjectKind" = e."subjectKind" AND p."subjectId" = e."subjectId"
            AND p."createdAt" < e."createdAt" AND p.state IN ('pending', 'claimed'))
      ORDER BY e."createdAt"
      FOR UPDATE SKIP LOCKED
      LIMIT 1)
    RETURNING id, type, "subjectKind", "subjectId", "causeKind", "causeId", data, attempts, "createdAt"`;
  return rows[0] ?? null;
}

/** Runs one claimed event's handler and records the outcome. Never throws */
async function handle(event: EventRow): Promise<void> {
  const handler = handlers.get(event.type);
  // A claim that ran out on its last attempt (the app stopped while handling it) ends as failed
  if (event.attempts > MAX_ATTEMPTS || !handler) {
    await prisma.event.update({
      where: { id: event.id },
      data: { state: 'failed', leaseUntil: null, lastError: handler ? `Gave up after ${MAX_ATTEMPTS} attempts.` : 'No handler is registered for this type.' },
    });
    return;
  }
  try {
    const result = await handler(event);
    await prisma.event.update({
      where: { id: event.id },
      data: { state: 'done', leaseUntil: null, finishedAt: new Date(), lastError: null, triggered: result as Prisma.InputJsonValue },
    });
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 2000);
    const failed = event.attempts >= MAX_ATTEMPTS;
    console.error(`[events] ${event.type} ${event.id} attempt ${event.attempts} failed:`, err);
    await prisma.event.update({
      where: { id: event.id },
      data: failed
        ? { state: 'failed', leaseUntil: null, lastError: message }
        : { state: 'pending', leaseUntil: null, lastError: message, availableAt: new Date(Date.now() + retryDelayMs(event.attempts)) },
    });
  }
}

let timer: NodeJS.Timeout | null = null;
let busy = false;
let lastTick: Date | null = null;

/** Handles events until none is ready (at most `max` per call) */
export async function drain(max = 20): Promise<number> {
  let n = 0;
  while (n < max) {
    const event = await claimNext();
    if (!event) break;
    await handle(event);
    n++;
  }
  return n;
}

/** Checks for ready events every few seconds. Needs the database */
export function startEventWorker(everyMs = 5_000): void {
  if (timer || !dbConfigured()) return;
  timer = setInterval(() => {
    if (busy) return;
    busy = true;
    lastTick = new Date();
    drain()
      .catch((err) => console.error('[events] worker tick failed:', err))
      .finally(() => {
        busy = false;
      });
  }, everyMs);
  timer.unref();
  console.log(`[events] worker started: ${handledTypes().join(', ') || 'no handlers yet'}`);
}

export function workerState(): { running: boolean; lastTick: Date | null; types: string[] } {
  return { running: timer !== null, lastTick, types: handledTypes() };
}

/** Queue state for the Operations page and the monitor */
export async function queueState(): Promise<{ pending: number; claimed: number; failed: number; done: number; oldestReady: Date | null }> {
  const [groups, oldest] = await Promise.all([
    prisma.event.groupBy({ by: ['state'], _count: { _all: true } }),
    prisma.event.findFirst({
      where: { state: 'pending', availableAt: { lte: new Date() }, type: { in: handledTypes() } },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    }),
  ]);
  const count = (s: string) => groups.find((g) => g.state === s)?._count._all ?? 0;
  return { pending: count('pending'), claimed: count('claimed'), failed: count('failed'), done: count('done'), oldestReady: oldest?.createdAt ?? null };
}

/** A steward puts a failed event back in the queue; recorded as a steward action */
export async function retryEvent(id: string, steward: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const e = await tx.event.findUnique({ where: { id }, select: { state: true, type: true } });
    if (!e || e.state !== 'failed') return false;
    await tx.event.update({ where: { id }, data: { state: 'pending', attempts: 0, availableAt: new Date(), leaseUntil: null } });
    await tx.stewardAction.create({ data: { action: 'event-retry', steward, detail: { eventId: id, type: e.type } } });
    return true;
  });
}

// ─── The test event: lets a steward check the worker end to end from the Operations page ──────────────────────

registerHandler('ops.test', async (event) => ({ note: `Test event handled on attempt ${event.attempts}.` }));

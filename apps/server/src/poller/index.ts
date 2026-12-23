import { ingestReport } from '../telemetry/ingest';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { getDb, getSqlite, schema } from '../db';
import { getAdapter } from '../providers/registry';
import { decryptJson } from '../crypto/vault';
import {
  accountRowToLike,
  applySnapshot,
  evaluateAlerts,
  flushQueuedAlerts,
  notifyTelemetryDirty,
  pruneOldData,
  recordSnapshots,
  refreshProxyBuckets,
  reportPollerProblem,
  resolvePollerProblems,
  runDigestIfDue,
} from '../engine/monitor';
import { getPollerState, pollingControl, resetPollerState } from '../lib/runtimeState';

let schedulerRunning = false;
let tickTimer: NodeJS.Timeout | null = null;
let engineTimer: NodeJS.Timeout | null = null;
let housekeepingTimer: NodeJS.Timeout | null = null;
const inProgress = new Set<string>();

function jitter(ms: number): number {
  const factor = 0.9 + Math.random() * 0.2;
  return Math.max(1000, Math.round(ms * factor));
}

function parseStatusFromError(message: string): number {
  const match = /\((\d{3})\)|\bHTTP (\d{3})\b|\b(401|403|404|429|500|502|503)\b/.exec(message);
  return match ? Number(match[1] || match[2] || match[3]) : 0;
}

function looksLikeAuthError(message: string, status: number): boolean {
  if (status === 401 || status === 403) return true;
  return /auth|unauthorized|forbidden|invalid.*key|api key/i.test(message);
}

export interface PollResult {
  ok: boolean;
  error?: string;
  snapshots?: number;
}

/** Poll one account now. Safe to call manually from the API. */
export async function pollAccount(
  accountId: string,
  opts: { manual?: boolean; db?: Db } = {},
): Promise<PollResult> {
  const db = opts.db || getDb();
  const account = db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, accountId)).get();
  if (!account) return { ok: false, error: 'Account not found' };
  const adapter = getAdapter(account.adapterId);
  if (!adapter) return { ok: false, error: `No adapter for "${account.adapterId}"` };
  if (account.demo === 1 || accountRowToLike(account).config.manualOnly === true) {
    return { ok: true, snapshots: 0 };
  }
  if (inProgress.has(accountId)) return { ok: false, error: 'Poll already in progress' };

  inProgress.add(accountId);
  const state = getPollerState(accountId);
  const now = Date.now();
  try {
    const secrets = decryptJson<Record<string, string>>(account.encryptedSecretsJson);
    const snapshots = await adapter.poll(accountRowToLike(account), secrets, { now });
    if (!snapshots.length) {
      getSqlite().prepare('INSERT OR REPLACE INTO telemetry_sync VALUES (?, ?, NULL, ?, ?)')
        .run(account.id, 'poll', adapter.telemetryModes.includes('LIVE_API') ? 'missing_credentials_or_no_data' : 'unsupported', now);
      state.lastPollAt = now;
      state.nextPollAt = now + jitter((account.pollIntervalSec || 300) * 1000);
      state.lastError = 'No direct observations available.';
      notifyTelemetryDirty();
      return { ok: false, snapshots: 0, error: state.lastError };
    }
    let applied = 0;
    let failures = 0;
    for (const snap of snapshots) {
      const stream = String(snap.rawMetadata?.source || snap.bucketKind);
      try {
        getSqlite().transaction(() => {
          if (snap.status && /ERROR/.test(snap.status)) throw new Error('Report unavailable.');
          applySnapshot(db, account, snap, now);
          for (const report of snap.reports || []) ingestReport(getSqlite(), account, report);
          const partial = snap.reports?.some(r => !r.complete) || snap.rawMetadata?.costStatus === 'unavailable' || snap.rawMetadata?.managementStatus === 'unavailable';
          getSqlite().prepare('INSERT OR REPLACE INTO telemetry_sync VALUES (?, ?, ?, ?, ?)')
            .run(account.id, stream, JSON.stringify({ through: now }), partial ? 'partial' : 'healthy', now);
          applied++;
        })();
      } catch {
        failures++;
        getSqlite().prepare('INSERT OR REPLACE INTO telemetry_sync VALUES (?, ?, NULL, ?, ?)').run(account.id, stream, 'error', now);
      }
    }
    if (!applied) throw new Error('No report streams could be applied.');
    getSqlite().prepare('INSERT OR REPLACE INTO telemetry_sync VALUES (?, ?, ?, ?, ?)')
      .run(account.id, 'poll', JSON.stringify({ through: now }), failures || snapshots.some(s => s.reports?.some(r => !r.complete) || s.rawMetadata?.costStatus === 'unavailable' || s.rawMetadata?.managementStatus === 'unavailable') ? 'partial' : 'healthy', now);
    refreshProxyBuckets(db, [account.id], now);
    state.lastPollAt = now;
    state.lastSuccessAt = now;
    state.lastError = failures ? 'Some report streams are unavailable.' : null;
    state.failures = 0;
    state.stale = false;
    state.nextPollAt = now + jitter((account.pollIntervalSec || 300) * 1000);
    try {
      // Recovery clears auth_error / stale_poller alerts and re-arms them for the future.
      resolvePollerProblems(db, account.id, now);
    } catch {
      /* alerting must not break polling */
    }
    notifyTelemetryDirty();
    return { ok: true, snapshots: applied };
  } catch (error: any) {
    const rawMessage = String(error?.message || error);
    const statusHint = parseStatusFromError(rawMessage);
    const message = statusHint ? 'Provider poll failed (HTTP ' + statusHint + ').' : 'Provider poll failed; check credentials, permissions and report format.';
    getSqlite().prepare('INSERT OR REPLACE INTO telemetry_sync VALUES (?, ?, NULL, ?, ?)').run(account.id, 'poll', 'error', now);
    const status = parseStatusFromError(message);
    state.lastPollAt = now;
    state.lastError = message.slice(0, 500);
    state.failures += 1;
    state.stale = state.failures >= 3;
    const baseMs = (account.pollIntervalSec || 300) * 1000;
    state.nextPollAt = now + jitter(Math.min(1_800_000, baseMs * 2 ** Math.min(state.failures, 5)));
    try {
      if (looksLikeAuthError(rawMessage, statusHint)) {
        await reportPollerProblem(db, account, 'auth_error', `Balance/usage poll failed with ${message}`, now);
      }
      if (state.stale) {
        await reportPollerProblem(
          db,
          account,
          'stale_poller',
          `Poll failed ${state.failures} times in a row. Last error: ${message}`,
          now,
        );
      }
    } catch {
      /* alerting must not break polling */
    }
    notifyTelemetryDirty();
    return { ok: false, error: message };
  } finally {
    inProgress.delete(accountId);
  }
}

/** Poll all enabled accounts immediately (Refresh All). */
export async function pollAllAccounts(db: Db = getDb()): Promise<PollResult[]> {
  const accounts = db.select().from(schema.providerAccounts).all();
  for (const account of accounts) {
    if (account.isEnabled !== 1) continue;
    const state = getPollerState(account.id);
    state.nextPollAt = Date.now();
  }
  return [];
}

async function tick(): Promise<void> {
  if (pollingControl.paused) return;
  const db = getDb();
  const now = Date.now();
  let accounts: ReturnType<typeof db.select> extends never ? never : any[] = [];
  try {
    accounts = db.select().from(schema.providerAccounts).all();
  } catch {
    return;
  }
  for (const account of accounts) {
    if (account.isEnabled !== 1) continue;
    if (account.demo === 1) continue; // demo data is static and clearly badged
    const state = getPollerState(account.id);
    if (state.nextPollAt == null) {
      // Initial poll shortly after startup (+ small jitter).
      state.nextPollAt = now + jitter(1500);
      continue;
    }
    if (state.nextPollAt <= now && !inProgress.has(account.id) && inProgress.size < 4) {
      void pollAccount(account.id, { db });
    }
  }
}

async function engineTick(): Promise<void> {
  const db = getDb();
  const now = Date.now();
  try {
    refreshProxyBuckets(db, undefined, now);
  } catch {
    /* ignore */
  }
  try {
    await evaluateAlerts(db, now);
  } catch {
    /* ignore */
  }
  try {
    await flushQueuedAlerts(db, now);
  } catch {
    /* ignore */
  }
  notifyTelemetryDirty();
}

async function housekeepingTick(): Promise<void> {
  const db = getDb();
  const now = Date.now();
  try {
    refreshProxyBuckets(db, undefined, now);
    recordSnapshots(db, now);
    pruneOldData(db, now);
    await runDigestIfDue(db, now);
  } catch {
    /* ignore */
  }
}

/** Start the background scheduler, 15s alert engine and minute-level housekeeping. */
export function startBackground(): void {
  if (schedulerRunning) return;
  schedulerRunning = true;
  tickTimer = setInterval(() => void tick(), 5000);
  engineTimer = setInterval(() => void engineTick(), 15_000);
  housekeepingTimer = setInterval(() => void housekeepingTick(), 60_000);
  tickTimer.unref?.();
  engineTimer.unref?.();
  housekeepingTimer.unref?.();
  // Immediate first pass.
  setTimeout(() => void engineTick(), 1500).unref?.();
  setTimeout(() => void tick(), 1000).unref?.();
}

export function stopBackground(): void {
  schedulerRunning = false;
  if (tickTimer) clearInterval(tickTimer);
  if (engineTimer) clearInterval(engineTimer);
  if (housekeepingTimer) clearInterval(housekeepingTimer);
  tickTimer = null;
  engineTimer = null;
  housekeepingTimer = null;
}

/** Reschedule one account (called after edits). */
export function rescheduleAccount(accountId: string): void {
  const state = getPollerState(accountId);
  state.nextPollAt = Date.now() + 500;
  state.failures = 0;
  state.stale = false;
}

export function forgetAccount(accountId: string): void {
  resetPollerState(accountId);
  inProgress.delete(accountId);
}

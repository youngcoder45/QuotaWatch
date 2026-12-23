import { reconcileScope, reconcileMetric } from './reconcile';
import { ensureScope } from '../telemetry/ingest';
import { ingestObservation } from '../telemetry/ingest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { getDb, getSqlite, schema } from '../db';
import type { AlertEventRow, AlertRuleRow, ProviderAccountRow, QuotaBucketRow } from '../db/schema';
import { getAdapter, getPresetsForAccount } from '../providers/registry';
import type {
  AccountLike,
  BucketKind,
  NormalizedSnapshot,
  ParsedLimitSignal,
  ProviderAdapter,
  ResetRule,
  TelemetryMode,
  UsageNumbers,
  WindowKind,
} from '../providers/types';
import { computeBucketMetrics, RISK_ORDER, type BucketMetrics, type RiskLevel } from './predictor';
import {
  currentMonthlyCycleStart,
  formatDuration,
  nextMidnightInZone,
  nextMonthlyCycleReset,
  nextMondayUtc,
  nextResetAt,
  nextUtcMidnight,
  windowMs,
  zonedDateParts,
  zonedTimeToUtc,
} from './windows';
import { cooldownKey, inQuietHours, is429Spike, quietHoursEnd, shouldAutoResolve } from './evaluator';
import { concurrency } from '../proxy/concurrency';
import { bus } from '../lib/events';
import { loadSettings, redactConfigForClient, type AppSecrets, type AppSettings } from '../lib/settings';
import { dispatchAlert, isEmailConfigured, sendEmail } from '../alerts/dispatcher';
import { maskSecrets, decryptJson } from '../crypto/vault';
import { modelMatches } from '../lib/models';
import { getPollerState } from '../lib/runtimeState';
import { isDeepSeekPeak } from '../providers/adapters/deepseek';
import { isOllamaOffPeak } from '../providers/adapters/ollama_cloud';
import type { ProxyCompletionPayload, ProxyLogRecord } from '../proxy/handler';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export function accountRowToLike(row: ProviderAccountRow): AccountLike {
  return {
    id: row.id,
    slug: row.slug,
    adapter_id: row.adapterId,
    label: row.label,
    base_url: row.baseUrl,
    region: row.region,
    currency: row.currency,
    tier_preset: row.tierPreset,
    key_type: row.keyType,
    project_group_id: row.projectGroupId,
    poll_interval_sec: row.pollIntervalSec,
    config: parseJson<Record<string, any>>(row.configJson, {}),
    demo: row.demo,
  };
}

export function bucketResetRule(row: QuotaBucketRow): ResetRule {
  const parsed = parseJson<Partial<ResetRule>>(row.resetRuleJson, {});
  return { type: (parsed.type as WindowKind) || (row.windowKind as WindowKind), ...parsed };
}

export function bucketLabel(row: QuotaBucketRow): string {
  const meta = parseJson<Record<string, any>>(row.rawMetadataJson, {});
  if (typeof meta.label === 'string' && meta.label.trim()) return meta.label;
  return `${row.modelPattern} · ${row.bucketKind}`;
}

function tablePlaceholders(count: number): string {
  return new Array(count).fill('?').join(',');
}

interface LogLite {
  accountId: string;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  costUsd: number;
  neuronsEst: number;
  statusCode: number;
  errorClass: string;
  createdAt: number;
}

function queryLogs(db: Db, accountIds: string[], from: number, to: number): LogLite[] {
  if (accountIds.length === 0) return [];
  const sqlite = getSqlite();
  const stmt = sqlite.prepare(
    `SELECT account_id as accountId, model, input_tokens as inputTokens, output_tokens as outputTokens,
            cached_tokens as cachedTokens, cost_usd as costUsd, neurons_est as neuronsEst,
            status_code as statusCode, error_class as errorClass, created_at as createdAt
     FROM request_logs
     WHERE account_id IN (${tablePlaceholders(accountIds.length)}) AND created_at >= ? AND created_at <= ?
     ORDER BY created_at ASC`,
  );
  return stmt.all(...accountIds, from, to) as LogLite[];
}

function tokensForBucket(row: LogLite, bucket: QuotaBucketRow, adapterId: string): number {
  const unit = bucket.unit;
  if (unit === 'output_tokens') return row.outputTokens || 0;
  if (unit === 'input_tokens') return row.inputTokens || 0;
  // Groq: cached tokens are excluded from token bucket math.
  if (adapterId === 'groq') {
    return Math.max(0, (row.inputTokens || 0) - (row.cachedTokens || 0)) + (row.outputTokens || 0);
  }
  return (row.inputTokens || 0) + (row.outputTokens || 0);
}

function consumptionForRows(rows: LogLite[], bucket: QuotaBucketRow, adapterId: string): number {
  let total = 0;
  for (const row of rows) {
    if (!modelMatches(bucket.modelPattern, row.model || '')) continue;
    switch (bucket.bucketKind as BucketKind) {
      case 'REQUESTS':
      case 'RPM':
      case 'RPD':
      case 'RPH':
      case 'MONTHLY_CALLS':
      case 'CONCURRENCY':
        total += 1;
        break;
      case 'TOKENS':
      case 'TPM':
      case 'TPD':
        total += tokensForBucket(row, bucket, adapterId);
        break;
      case 'CREDITS': {
        // Plan credits are not USD. Only convert when an explicit USD-per-credit
        // rate is configured (bucket metadata creditToUsd); otherwise a USD-unit credit bucket uses cost.
        const meta = rawMetaOf(bucket);
        const creditToUsd = Number(meta.creditToUsd);
        if (Number.isFinite(creditToUsd) && creditToUsd > 0) total += (row.costUsd || 0) / creditToUsd;
        else if (bucket.unit === 'USD') total += row.costUsd || 0;
        break;
      }
      case 'USD_BALANCE':
      case 'SPEND':
        total += row.costUsd || 0;
        break;
      case 'NEURONS':
        total += row.neuronsEst || 0;
        break;
      default:
        total += 1;
        break;
    }
  }
  return total;
}

function projectAccountIds(db: Db, account: ProviderAccountRow): string[] {
  if (account.adapterId === 'gemini_api' && account.projectGroupId) {
    const rows = db.select().from(schema.providerAccounts).all();
    const ids = rows
      .filter((a) => a.adapterId === 'gemini_api' && a.projectGroupId === account.projectGroupId)
      .map((a) => a.id);
    return ids.length > 0 ? ids : [account.id];
  }
  return [account.id];
}

interface WindowBounds {
  start: number;
  resetAt: number | null;
}

function windowStartFor(bucket: QuotaBucketRow, now: number): WindowBounds | null {
  const kind = bucket.windowKind as WindowKind;
  const rule = bucketResetRule(bucket);
  const ms = windowMs(kind);
  if (ms != null) {
    return { start: now - ms, resetAt: now + ms };
  }
  switch (kind) {
    case 'fixed_daily_utc': {
      const start = Math.floor(now / 86_400_000) * 86_400_000;
      return { start, resetAt: nextUtcMidnight(now) };
    }
    case 'fixed_daily_pt': {
      const parts = zonedDateParts(now, 'America/Los_Angeles');
      const start = zonedTimeToUtc(parts.year, parts.month, parts.day, 0, 0, 0, 'America/Los_Angeles');
      return { start, resetAt: nextMidnightInZone(now, 'America/Los_Angeles') };
    }
    case 'weekly_monday_utc': {
      const resetAt = nextMondayUtc(now);
      return { start: resetAt - 7 * 86_400_000, resetAt };
    }
    case 'monthly_cycle_day': {
      const day = Number(rule.resetDayOfMonth || 1);
      const resetAt = nextMonthlyCycleReset(now, day);
      const start = currentMonthlyCycleStart(now, day);
      return { start, resetAt };
    }
    case 'manual':
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Bucket seeding
// ---------------------------------------------------------------------------

export function seedAccountBuckets(db: Db, account: ProviderAccountRow): number {
  const adapter = getAdapter(account.adapterId);
  if (!adapter) return 0;
  const like = accountRowToLike(account);
  const presets = getPresetsForAccount(adapter, like);
  const now = Date.now();
  let count = 0;
  for (const p of presets) {
    const rule: ResetRule = p.resetRule || {
      type: p.windowKind,
      resetDayOfMonth: Number(like.config?.resetDayOfMonth || 1),
    };
    const resetAt =
      p.windowKind === 'manual' || p.windowKind === 'rolling_5h' && !rule.fromFirstUse && false
        ? null
        : nextResetAt(p.windowKind, rule, now);
    db.insert(schema.quotaBuckets)
      .values({
        id: randomUUID(),
        accountId: account.id,
        modelPattern: p.modelPattern,
        bucketKind: p.bucketKind,
        windowKind: p.windowKind,
        limitValue: p.limit,
        usedValue: null,
        remainingValue: null,
        resetAt,
        resetRuleJson: JSON.stringify(rule),
        unit: p.unit,
        telemetrySource: p.telemetrySource,
        confidence: 'medium',
        manualOverride: 0,
        rawMetadataJson: JSON.stringify({ ...(p.rawMetadata || {}), label: p.label || undefined, preset: true }),
        updatedAt: now,
      })
      .run();
    count += 1;
  }
  return count;
}

// ---------------------------------------------------------------------------
// Snapshot / signal upsert
// ---------------------------------------------------------------------------

function rawMetaOf(row: QuotaBucketRow): Record<string, any> {
  return parseJson<Record<string, any>>(row.rawMetadataJson, {});
}

function computeResetForSnapshot(
  snap: NormalizedSnapshot,
  rule: ResetRule,
  now: number,
): number | null {
  if (snap.resetAt != null) return snap.resetAt;
  const kind = snap.windowKind as WindowKind;
  if (kind === 'manual') return null;
  return nextResetAt(kind, rule, now);
}

/** Upsert one normalized snapshot into quota_buckets. Returns the bucket id. */
export function applySnapshot(db: Db, account: ProviderAccountRow, snap: NormalizedSnapshot, now = Date.now()): string {
  for (const [index, value] of [snap.limit, snap.used, snap.remaining].entries()) {
    if (value != null && (!Number.isFinite(value) || value < 0 && !(index === 1 && snap.bucketKind === 'SPEND'))) throw new Error('Invalid quota observation.');
  }
  if (!Number.isSafeInteger(now) || now < 0) throw new Error('Invalid quota observation time.');
  const rows = db.select().from(schema.quotaBuckets).where(eq(schema.quotaBuckets.accountId, account.id)).all();
  let existing: QuotaBucketRow | undefined;
  if (snap.bucketId) existing = rows.find((r) => r.id === snap.bucketId);
  if (!existing) {
    existing = rows.find(
      (r) =>
        r.modelPattern === snap.modelPattern &&
        r.bucketKind === snap.bucketKind &&
        r.windowKind === snap.windowKind &&
        r.unit === snap.unit,
    );
  }
  // Z.ai unofficial poller may report percentages or credits for a preset bucket. Reuse the proxy preset row.
  if (!existing && account.adapterId === 'zai') {
    existing = rows.find(
      (r) => r.bucketKind === snap.bucketKind && r.windowKind === snap.windowKind && r.modelPattern === '*',
    );
  }

  if (existing && existing.updatedAt > now) return existing.id;
  const meta = existing ? rawMetaOf(existing) : {};
  // A concrete per-model header bucket replaces the empty placeholder template.
  if (existing && meta.placeholder === true && snap.modelPattern !== '*' && snap.telemetrySource === 'LIVE_HEADER') {
    for (const placeholder of rows.filter(
      (r) => rawMetaOf(r).placeholder === true && r.bucketKind === snap.bucketKind && r.windowKind === snap.windowKind && r.unit === snap.unit,
    )) {
      db.delete(schema.quotaBuckets).where(eq(schema.quotaBuckets.id, placeholder.id)).run();
    }
    existing = undefined;
  }

  if (existing?.manualOverride) return existing.id;

  const rule: ResetRule = {
    ...(snap.resetRule || (existing ? bucketResetRule(existing) : { type: snap.windowKind })),
    type: snap.windowKind,
  };
  const limit = snap.limit ?? existing?.limitValue ?? null;
  let used = snap.used;
  if (used == null && snap.remaining != null && limit != null) used = Math.max(0, limit - snap.remaining);
  if (used == null && existing && (existing.resetAt == null || existing.resetAt > now) && !snap.status) used = existing.usedValue;
  let remaining = snap.remaining;
  if (remaining == null && limit != null && used != null) remaining = Math.max(0, limit - used);
  const resetAt = computeResetForSnapshot(snap, rule, now);
  const mergedMeta: Record<string, any> = { ...meta, ...(snap.rawMetadata || {}) };
  delete mergedMeta.placeholder;
  if (snap.status) mergedMeta.status = snap.status;
  if (meta.label) mergedMeta.label = meta.label;
  if (snap.telemetrySource !== 'LIVE_HEADER') mergedMeta.lastLiveAt = now;

  if (existing) {
    db.update(schema.quotaBuckets)
      .set({
        limitValue: limit,
        usedValue: used ?? null,
        remainingValue: remaining ?? null,
        resetAt: resetAt ?? existing.resetAt,
        resetRuleJson: JSON.stringify(rule),
        unit: snap.unit || existing.unit,
        telemetrySource: snap.telemetrySource,
        confidence: snap.confidence,
        rawMetadataJson: JSON.stringify(mergedMeta),
        updatedAt: now,
      })
      .where(eq(schema.quotaBuckets.id, existing.id))
      .run();
    return existing.id;
  }

  const id = randomUUID();
  db.insert(schema.quotaBuckets)
    .values({
      id,
      accountId: account.id,
      modelPattern: snap.modelPattern,
      bucketKind: snap.bucketKind,
      windowKind: snap.windowKind,
      limitValue: limit,
      usedValue: used ?? null,
      remainingValue: remaining ?? null,
      resetAt,
      resetRuleJson: JSON.stringify(rule),
      unit: snap.unit || 'requests',
      telemetrySource: snap.telemetrySource as TelemetryMode,
      confidence: snap.confidence,
      manualOverride: 0,
      rawMetadataJson: JSON.stringify(mergedMeta),
      updatedAt: now,
    })
    .run();
  return id;
}

export function signalToSnapshot(signal: ParsedLimitSignal): NormalizedSnapshot {
  const windowKind: WindowKind = signal.windowKind || 'rolling_1m';
  const limit = signal.limit ?? null;
  let remaining = signal.remaining ?? null;
  let used = signal.used ?? null;
  if (used == null && limit != null && remaining != null) used = Math.max(0, limit - remaining);
  if (remaining == null && limit != null && used != null) remaining = Math.max(0, limit - used);
  return {
    modelPattern: signal.modelPattern || '*',
    bucketKind: signal.bucketKind,
    windowKind,
    limit,
    used,
    remaining,
    resetAt: signal.resetAt ?? null,
    resetRule: { type: windowKind },
    unit: signal.unit || 'requests',
    telemetrySource: 'LIVE_HEADER',
    confidence: 'high',
    rawMetadata: { ...(signal.meta || {}), source: 'response_headers' },
  };
}

// ---------------------------------------------------------------------------
// Proxy bucket refresh (exact local counting)
// ---------------------------------------------------------------------------

function updateBucketRow(db: Db, row: QuotaBucketRow, patch: { used: number | null; remaining: number | null; resetAt: number | null; resetRule?: ResetRule; rawMetadata?: Record<string, any>; confidence?: string; telemetrySource?: TelemetryMode; updatedAt: number }): void {
  db.update(schema.quotaBuckets)
    .set({
      telemetrySource: patch.telemetrySource ?? row.telemetrySource,
      usedValue: patch.used,
      remainingValue: patch.remaining,
      resetAt: patch.resetAt,
      ...(patch.resetRule ? { resetRuleJson: JSON.stringify(patch.resetRule) } : {}),
      ...(patch.rawMetadata ? { rawMetadataJson: JSON.stringify(patch.rawMetadata) } : {}),
      ...(patch.confidence ? { confidence: patch.confidence } : {}),
      updatedAt: patch.updatedAt,
    })
    .where(eq(schema.quotaBuckets.id, row.id))
    .run();
}

/**
 * Recompute PROXY_METER bucket values from request_logs and live concurrency.
 * Also merges Cloudflare GraphQL neurons with the local proxy estimate.
 */
export function refreshProxyBuckets(db: Db, onlyAccountIds?: string[], now = Date.now()): void {
  const accounts = db.select().from(schema.providerAccounts).all();
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const allBuckets = db.select().from(schema.quotaBuckets).all();
  const bucketsByAccount = new Map<string, QuotaBucketRow[]>();
  for (const bucket of allBuckets) {
    const list = bucketsByAccount.get(bucket.accountId);
    if (list) list.push(bucket);
    else bucketsByAccount.set(bucket.accountId, [bucket]);
  }
  // Gemini API project groups share request logs across accounts. Build the index once.
  const groupIndex = new Map<string, string[]>();
  for (const account of accounts) {
    if (account.adapterId !== 'gemini_api' || !account.projectGroupId) continue;
    const list = groupIndex.get(account.projectGroupId) ?? [];
    list.push(account.id);
    groupIndex.set(account.projectGroupId, list);
  }
  const idsFor = (account: ProviderAccountRow): string[] =>
    account.adapterId === 'gemini_api' && account.projectGroupId
      ? groupIndex.get(account.projectGroupId) ?? [account.id]
      : [account.id];

  // One log query per log-source account set per refresh, reused by every bucket.
  const logCache = new Map<string, { rows: LogLite[]; from: number }>();
  const logsSince = (ids: string[], from: number, to: number): LogLite[] => {
    if (ids.length === 0) return [];
    const key = [...ids].sort().join(',');
    const cached = logCache.get(key);
    if (cached && cached.from <= from) return cached.rows.filter((r) => r.createdAt >= from && r.createdAt <= to);
    const fetchFrom = cached ? Math.min(cached.from, from) : from;
    const rows = queryLogs(db, ids, fetchFrom, now);
    logCache.set(key, { rows, from: fetchFrom });
    return rows.filter((r) => r.createdAt >= from && r.createdAt <= to);
  };

  for (const account of accounts) {
    if (account.demo === 1) continue; // demo data stays exactly as seeded
    if (onlyAccountIds && onlyAccountIds.length > 0 && !onlyAccountIds.includes(account.id)) continue;
    const accountBuckets = bucketsByAccount.get(account.id);
    if (!accountBuckets || accountBuckets.length === 0) continue;
    const adapterId = account.adapterId;
    const accountIds = idsFor(account);

    for (const bucket of accountBuckets) {
      if (bucket.manualOverride) continue;
      const meta = rawMetaOf(bucket);
      const limit = bucket.limitValue;

      // Cloudflare: max(GraphQL, local proxy estimate). Never wipe local tracking with an empty GraphQL array.
      if (adapterId === 'cloudflare' && bucket.bucketKind === 'NEURONS') {
        const bounds = windowStartFor(bucket, now);
        const start = bounds?.start ?? Math.floor(now / 86_400_000) * 86_400_000;
        const logs = logsSince(accountIds, start, now);
        let local = 0;
        for (const row of logs) local += row.neuronsEst || 0;
        const graphqlEmpty = meta.graphqlEmpty === true;
        const graphqlNeurons = typeof meta.graphqlNeurons === 'number' ? meta.graphqlNeurons : null;
        let used: number | null;
        if (graphqlEmpty) {
          used = local > 0 ? local : graphqlNeurons ?? null;
        } else {
          used = graphqlNeurons;
          if (used === 0 && graphqlNeurons == null) used = null;
        }
        const newMeta = {
          ...meta,
          localProxyEstimatedNeurons: local,
          graphqlNeurons,
          graphqlEmpty,
          // Keep the explicit GraphQL error status; an empty array does not mean "delayed" when the API errored.
          status: graphqlEmpty
            ? meta.status === 'GRAPHQL_ERROR'
              ? 'GRAPHQL_ERROR'
              : 'GRAPHQL_EMPTY_OR_DELAYED'
            : meta.status || 'OK',
          displayFormula: 'provider report; local estimate shown separately',
        };
        const remaining = used != null && limit != null ? Math.max(0, limit - used) : null;
        if (used !== bucket.usedValue || remaining !== bucket.remainingValue || JSON.stringify(newMeta) !== bucket.rawMetadataJson) {
          updateBucketRow(db, bucket, { used, remaining, resetAt: bounds?.resetAt ?? bucket.resetAt, rawMetadata: newMeta, updatedAt: bucket.updatedAt, confidence: graphqlEmpty ? 'low' : bucket.confidence, telemetrySource: graphqlEmpty ? 'PROXY_METER' : 'LIVE_API' });
        }
        continue;
      }

      if (bucket.telemetrySource !== 'PROXY_METER') continue;

      // Live concurrency from the in-memory tracker.
      if (bucket.bucketKind === 'CONCURRENCY') {
        const used = concurrency.getForPattern(account.id, bucket.modelPattern);
        const remaining = limit != null ? Math.max(0, limit - used) : null;
        if (used !== bucket.usedValue || remaining !== bucket.remainingValue) {
          updateBucketRow(db, bucket, { used, remaining, resetAt: null, updatedAt: now });
        }
        continue;
      }

      const bounds = windowStartFor(bucket, now);
      if (!bounds) continue; // manual window: values are user-managed
      const logs = logsSince(accountIds, bounds.start, now).filter((row) =>
        modelMatches(bucket.modelPattern, row.model || ''),
      );
      let used: number | null = consumptionForRows(logs, bucket, adapterId);
      const metric = ['REQUESTS', 'RPM', 'RPD', 'RPH', 'MONTHLY_CALLS'].includes(bucket.bucketKind) ? 'requests' :
        ['TOKENS', 'TPM', 'TPD'].includes(bucket.bucketKind) && bucket.unit === 'tokens' ? 'tokens' :
        ['SPEND', 'USD_BALANCE'].includes(bucket.bucketKind) && bucket.unit === 'USD' ? 'cost' : null;
      if (metric && account.demo !== 1) {
        const scopes = new Set(accountIds.map(id => ensureScope(getSqlite(), accountMap.get(id)!)));
        const totals = [...scopes].map(scope => reconcileMetric(getSqlite(), scope, metric, bounds.start, now, { localOnly: true, accountIds, modelPattern: bucket.modelPattern }));
        used = totals.some(t => t.unknownEvents) ? null : totals.reduce((sum, t) => sum + (t.provisional || 0), 0);
      }

      // Rolling windows: resetAt tracks the oldest activity still inside the window.
      let resetAt = bounds.resetAt;
      const ms = windowMs(bucket.windowKind as WindowKind);
      if (ms != null) {
        const oldest = logs.length > 0 ? logs[0].createdAt : null;
        if (oldest != null) resetAt = oldest + ms;
        else resetAt = now + ms;
      }
      const remaining = limit != null && used != null ? Math.max(0, limit - used) : null;

      if (
        used !== bucket.usedValue ||
        remaining !== bucket.remainingValue ||
        Math.abs((resetAt ?? 0) - (bucket.resetAt ?? 0)) > 1000
      ) {
        updateBucketRow(db, bucket, { used, remaining, resetAt, updatedAt: now, confidence: 'low', rawMetadata: { ...meta, coverage: 'observed local traffic only' } });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------

const FIXED_WINDOW_KINDS = new Set(['fixed_daily_utc', 'fixed_daily_pt', 'weekly_monday_utc', 'monthly_cycle_day']);

/** Earliest moment the burn-rate window may include: never before the current fixed window started. */
function burnWindowFloor(bucket: QuotaBucketRow, now: number, windowMsValue: number): number {
  if (FIXED_WINDOW_KINDS.has(bucket.windowKind)) {
    const bounds = windowStartFor(bucket, now);
    if (bounds) return Math.max(now - windowMsValue, bounds.start);
  }
  return now - windowMsValue;
}

function rateFromLogs(db: Db, account: ProviderAccountRow, bucket: QuotaBucketRow, windowMsValue: number, now: number): number {
  if (bucket.bucketKind === 'CONCURRENCY') return 0;
  if (bucket.modelPattern.startsWith('@')) return 0;
  const from = burnWindowFloor(bucket, now, windowMsValue);
  const elapsedMin = (now - from) / 60_000;
  if (elapsedMin <= 0) return 0;
  const logs = queryLogs(db, projectAccountIds(db, account), from, now).filter((row) =>
    modelMatches(bucket.modelPattern, row.model || ''),
  );
  if (logs.length === 0) return 0;
  const consumed = consumptionForRows(logs, bucket, account.adapterId);
  return consumed / elapsedMin;
}

function ratesForBucket(db: Db, account: ProviderAccountRow, bucket: QuotaBucketRow, now: number): { burn5m: number; burn30m: number } {
  if (bucket.bucketKind === 'CONCURRENCY' || bucket.modelPattern.startsWith('@')) return { burn5m: 0, burn30m: 0 };
  const sqlite = getSqlite();
  const fixedFloor = FIXED_WINDOW_KINDS.has(bucket.windowKind) ? windowStartFor(bucket, now)?.start ?? null : null;
  const snapsFrom = fixedFloor != null ? Math.max(now - 30 * 60_000, fixedFloor) : now - 30 * 60_000;
  const snaps = sqlite
    .prepare('SELECT ts, used, remaining FROM usage_snapshots WHERE bucket_id = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC')
    .all(bucket.id, snapsFrom, now) as { ts: number; used: number | null; remaining: number | null }[];
  const useRemaining = bucket.limitValue == null;
  const fromSnaps = (window: number): number | null => {
    if (bucket.telemetrySource === 'LIVE_HEADER' && bucket.windowKind.startsWith('rolling_')) return null;
    if (bucket.telemetrySource === 'PROXY_METER' && accountRowToLike(account).config.completeLocalCoverage !== true) return null;
    const floor = burnWindowFloor(bucket, now, window);
    const pts = snaps.filter((s) => s.ts >= floor);
    if (pts.length < 2) return null;
    const first = pts[0];
    const last = pts[pts.length - 1];
    const minutes = (last.ts - first.ts) / 60_000;
    if (minutes <= 0) return null;
    if (!useRemaining && first.used != null && last.used != null) {
      const delta = last.used - first.used;
      if (delta < 0) return null; // usage fell (reset): fall back to logs
      return delta / minutes;
    }
    if (first.remaining != null && last.remaining != null) {
      const delta = first.remaining - last.remaining;
      if (delta < 0) return null;
      return Math.max(0, delta / minutes);
    }
    return null;
  };
  let burn5m = fromSnaps(5 * 60_000);
  let burn30m = fromSnaps(30 * 60_000);
  const completeLocal = accountRowToLike(account).config.completeLocalCoverage === true;
  if (burn5m == null && completeLocal) burn5m = rateFromLogs(db, account, bucket, 5 * 60_000, now);
  if (burn30m == null && completeLocal) burn30m = rateFromLogs(db, account, bucket, 30 * 60_000, now);
  return { burn5m: burn5m ?? 0, burn30m: burn30m ?? 0 };
}

function errors429ForBucket(db: Db, account: ProviderAccountRow, bucket: QuotaBucketRow, now: number): { errors429: number; total: number } {
  if (bucket.modelPattern.startsWith('@')) return { errors429: 0, total: 0 };
  const logs = queryLogs(db, [account.id], now - 5 * 60_000, now);
  let errors429 = 0;
  let total = 0;
  for (const row of logs) {
    if (!modelMatches(bucket.modelPattern, row.model || '')) continue;
    total += 1;
    if (row.statusCode === 429 || row.errorClass === 'rate_limit' || row.errorClass === 'concurrency_limit') errors429 += 1;
  }
  return { errors429, total };
}

export interface BucketMetricsEx extends BucketMetrics {
  burnRate5m: number;
  burnRate30m: number;
  active429Spike: boolean;
}

export function isBucketStale(account: ProviderAccountRow, bucket: QuotaBucketRow, now: number): boolean {
  if (account.demo || bucket.manualOverride || bucket.telemetrySource === 'MANUAL' || bucket.telemetrySource === 'PROXY_METER') return false;
  if (bucket.telemetrySource === 'LIVE_HEADER') {
    const duration = windowMs(bucket.windowKind as WindowKind);
    return (bucket.resetAt != null && bucket.resetAt <= now) || now - bucket.updatedAt > (duration ?? 900_000);
  }
  return now - bucket.updatedAt > Math.max(900_000, account.pollIntervalSec * 3000);
}

export function computeMetricsForBucket(
  db: Db,
  account: ProviderAccountRow,
  bucket: QuotaBucketRow,
  now: number,
): BucketMetricsEx {
  let used = bucket.usedValue;
  let remaining = bucket.remainingValue;
  const limit = bucket.limitValue;
  const meta = rawMetaOf(bucket);
  if (bucket.bucketKind === 'CONCURRENCY') {
    used = concurrency.getForPattern(account.id, bucket.modelPattern);
    remaining = limit != null ? Math.max(0, limit - used) : null;
  }
  const stale = isBucketStale(account, bucket, now);
  if (stale) { used = null; remaining = null; }
  const rates = stale ? { burn5m: 0, burn30m: 0 } : ratesForBucket(db, account, bucket, now);
  const err = errors429ForBucket(db, account, bucket, now);
  const tokenLike = ['REQUESTS', 'RPM', 'RPD', 'RPH', 'TOKENS', 'TPM', 'TPD'].includes(bucket.bucketKind);
  const spike = tokenLike && (is429Spike({ total: err.total, errors429: err.errors429, sinceMs: 300_000 }, 3, 0.1, 5) || err.errors429 >= 3);
  const depleted =
    meta.depleted === true ||
    meta.isAvailable === false ||
    bucket.telemetrySource === 'LIVE_API' && typeof meta.status === 'string' && /DEPLETED|CASH_DEFICIT/.test(meta.status);
  const burn = rates.burn5m > 0 ? rates.burn5m : rates.burn30m;
  const metrics = computeBucketMetrics({
    limit,
    used,
    remaining,
    resetAt: bucket.resetAt,
    now,
    burnRatePerMin: burn,
    active429Spike: spike,
    depleted: !stale && depleted,
  });
  return { ...metrics, burnRate5m: rates.burn5m, burnRate30m: rates.burn30m, active429Spike: spike };
}

// ---------------------------------------------------------------------------
// Alert engine
// ---------------------------------------------------------------------------

interface AlertRuleLite {
  row: AlertRuleRow;
  config: Record<string, any>;
}

function scopeRank(rule: AlertRuleRow, accountId: string, bucketId: string): number {
  if (rule.scope === 'bucket' && rule.bucketId === bucketId) return 3;
  if (rule.scope === 'account' && rule.accountId === accountId) return 2;
  if (rule.scope === 'global') return 1;
  return 0;
}

function applicableRules(rules: AlertRuleLite[], ruleType: string, accountId: string, bucketId: string): AlertRuleLite[] {
  return rules
    .filter((r) => r.row.enabled === 1 && r.row.ruleType === ruleType && scopeRank(r.row, accountId, bucketId) > 0)
    .sort((a, b) => scopeRank(b.row, accountId, bucketId) - scopeRank(a.row, accountId, bucketId));
}

export interface RaiseAlertInput {
  dedupKey: string;
  ruleId?: string | null;
  accountId?: string | null;
  bucketId?: string | null;
  severity: 'OK' | 'WATCH' | 'WARNING' | 'CRITICAL' | 'EXHAUSTED' | string;
  ruleType: string;
  title: string;
  body: string;
  now?: number;
}

export interface RaiseAlertContext {
  settings?: AppSettings;
  secrets?: AppSecrets;
}

/** Create an alert event with cooldown + dedup, dispatch channels and emit SSE. */
export async function raiseAlert(
  db: Db,
  input: RaiseAlertInput,
  ctx: RaiseAlertContext = {},
): Promise<string | null> {
  const now = input.now ?? Date.now();
  const sqlite = getSqlite();
  const existingActive = sqlite
    .prepare("SELECT id FROM alert_events WHERE state = 'FIRING' AND dedup_key = ? ORDER BY created_at DESC LIMIT 1")
    .get(input.dedupKey) as { id: string } | undefined;
  if (existingActive) return existingActive.id;

  const latest = sqlite
    .prepare(
      `SELECT id, state, created_at as createdAt, silenced_until as silencedUntil, resolved_by as resolvedBy
       FROM alert_events WHERE dedup_key = ? ORDER BY created_at DESC LIMIT 1`,
    )
    .get(input.dedupKey) as
    | { id: string; state: string; createdAt: number; silencedUntil: number | null; resolvedBy: string | null }
    | undefined;
  if (latest) {
    // Snoozed events stay quiet until the snooze ends.
    if (latest.silencedUntil != null && latest.silencedUntil > now) return null;
    // A manual resolve holds while the condition stays true; clearing the condition re-arms it.
    if (latest.state === 'RESOLVED' && latest.resolvedBy === 'manual') return null;
  }

  let settings: AppSettings;
  let secrets: AppSecrets;
  if (ctx.settings || ctx.secrets) {
    const loaded = loadSettings(db);
    settings = ctx.settings ?? loaded.settings;
    secrets = ctx.secrets ?? loaded.secrets;
  } else {
    const loaded = loadSettings(db);
    settings = loaded.settings;
    secrets = loaded.secrets;
  }
  const cooldownMs = Math.max(1, Number(settings.cooldownMinutes) || 30) * 60_000;
  if (latest && now - latest.createdAt < cooldownMs) return null;

  const quiet = inQuietHours(now, settings.quietHours) && input.severity !== 'CRITICAL';
  const deliverAfter = quiet ? quietHoursEnd(now, settings.quietHours) : null;
  const id = randomUUID();
  sqlite
    .prepare(
      `INSERT INTO alert_events (id, dedup_key, rule_id, account_id, bucket_id, severity, state, rule_type, title, body,
        channels_sent_json, acked_at, silenced_until, deliver_after, resolved_by, created_at, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, 'FIRING', ?, ?, ?, ?, NULL, NULL, ?, NULL, ?, NULL)`,
    )
    .run(
      id,
      input.dedupKey,
      input.ruleId ?? null,
      input.accountId ?? null,
      input.bucketId ?? null,
      input.severity,
      input.ruleType,
      input.title,
      input.body,
      '{}',
      deliverAfter,
      now,
    );

  let channels: Record<string, any> = {};
  if (quiet) {
    // Queued: flushed by flushQueuedAlerts() when quiet hours end.
    channels = { queued: true, quietHours: true, deliverAfter, browser: null, flushAttempts: 0 };
  } else {
    const result = await dispatchAlert(
      settings,
      secrets,
      {
        eventId: id,
        title: input.title,
        body: input.body,
        severity: input.severity,
        ruleType: input.ruleType,
        accountId: input.accountId ?? null,
        bucketId: input.bucketId ?? null,
        createdAt: now,
      },
      { silent: false },
    );
    channels = {
      browser: 'sse',
      email: result.email ? (result.email.ok ? 'sent' : `failed: ${result.email.error || 'unknown'}`) : null,
      webhook: result.webhook ? (result.webhook.ok ? 'sent' : `failed: ${result.webhook.error || 'unknown'}`) : null,
    };
    bus.emit('alert', {
      id,
      dedupKey: input.dedupKey,
      ruleId: input.ruleId ?? null,
      accountId: input.accountId ?? null,
      bucketId: input.bucketId ?? null,
      severity: input.severity,
      state: 'FIRING',
      ruleType: input.ruleType,
      title: input.title,
      body: input.body,
      channelsSent: channels,
      createdAt: now,
    });
  }

  sqlite.prepare('UPDATE alert_events SET channels_sent_json = ? WHERE id = ?').run(JSON.stringify(channels), id);
  return id;
}

/** Resolve active events for a dedup key (auto-resolution with hysteresis). */
export function resolveAlert(db: Db, dedupKey: string, now = Date.now()): boolean {
  const sqlite = getSqlite();
  const active = sqlite
    .prepare("SELECT * FROM alert_events WHERE state = 'FIRING' AND dedup_key = ?")
    .all(dedupKey) as AlertEventRow[];
  if (active.length === 0) return false;
  for (const event of active) {
    sqlite
      .prepare("UPDATE alert_events SET state = 'RESOLVED', resolved_at = ?, resolved_by = 'auto' WHERE id = ?")
      .run(now, event.id);
    bus.emit('alert_resolved', {
      id: event.id,
      dedupKey,
      accountId: event.accountId,
      bucketId: event.bucketId,
      ruleType: event.ruleType,
      resolvedAt: now,
    });
  }
  return true;
}

/** Re-arm a manually resolved dedup key once its condition is no longer true. */
export function clearManualResolve(db: Db, dedupKey: string): void {
  getSqlite()
    .prepare("UPDATE alert_events SET resolved_by = 'cleared' WHERE dedup_key = ? AND state = 'RESOLVED' AND resolved_by = 'manual'")
    .run(dedupKey);
}

/** Deliver alerts that were queued during quiet hours. Returns the number delivered now. */
export async function flushQueuedAlerts(db: Db, now = Date.now()): Promise<number> {
  const sqlite = getSqlite();
  const due = sqlite
    .prepare(
      "SELECT * FROM alert_events WHERE state = 'FIRING' AND deliver_after IS NOT NULL AND deliver_after <= ? ORDER BY deliver_after ASC LIMIT 50",
    )
    .all(now) as AlertEventRow[];
  if (due.length === 0) return 0;
  const { settings, secrets } = loadSettings(db);
  let delivered = 0;
  for (const event of due) {
    let channels = parseJson<Record<string, any>>(event.channelsSentJson, {});
    if (event.silencedUntil != null && event.silencedUntil > now) {
      sqlite.prepare('UPDATE alert_events SET deliver_after = ? WHERE id = ?').run(event.silencedUntil, event.id);
      continue;
    }
    const result = await dispatchAlert(settings, secrets, {
      eventId: event.id,
      title: event.title,
      body: event.body,
      severity: event.severity,
      ruleType: event.ruleType,
      accountId: event.accountId,
      bucketId: event.bucketId,
      createdAt: event.createdAt,
    });
    const emailOk = result.email ? result.email.ok : null;
    const webhookOk = result.webhook ? result.webhook.ok : null;
    const failed = emailOk === false || webhookOk === false;
    const channelStatus = {
      email: emailOk == null ? channels.email ?? null : emailOk ? 'sent' : `failed: ${result.email?.error || 'unknown'}`,
      webhook: webhookOk == null ? channels.webhook ?? null : webhookOk ? 'sent' : `failed: ${result.webhook?.error || 'unknown'}`,
    };
    if (failed) {
      const attempts = Number(channels.flushAttempts || 0) + 1;
      const retryAt = now + Math.min(3600_000, 5 * 60_000 * 2 ** Math.min(attempts - 1, 6));
      const updated = {
        ...channels,
        ...channelStatus,
        queued: attempts < 5,
        quietHours: false,
        gaveUp: attempts >= 5,
        flushAttempts: attempts,
        lastAttemptAt: now,
      };
      sqlite
        .prepare('UPDATE alert_events SET deliver_after = ?, channels_sent_json = ? WHERE id = ?')
        .run(attempts < 5 ? retryAt : null, JSON.stringify(updated), event.id);
      continue;
    }
    channels = {
      ...channels,
      ...channelStatus,
      queued: false,
      quietHours: false,
      browser: 'sse',
      deliveredAt: now,
    };
    sqlite
      .prepare('UPDATE alert_events SET deliver_after = NULL, channels_sent_json = ? WHERE id = ?')
      .run(JSON.stringify(channels), event.id);
    bus.emit('alert', {
      id: event.id,
      dedupKey: event.dedupKey,
      ruleId: event.ruleId,
      accountId: event.accountId,
      bucketId: event.bucketId,
      severity: event.severity,
      state: event.state,
      ruleType: event.ruleType,
      title: event.title,
      body: event.body,
      channelsSent: channels,
      createdAt: event.createdAt,
    });
    delivered += 1;
  }
  return delivered;
}

/** Resolve poller health alerts after a successful poll and allow future failures to fire again. */
export function resolvePollerProblems(db: Db, accountId: string, now = Date.now()): void {
  const combos: Array<['auth_error' | 'stale_poller', string]> = [
    ['auth_error', 'CRITICAL'],
    ['stale_poller', 'WARNING'],
  ];
  for (const [kind, severity] of combos) {
    const key = `account:${accountId}:${kind}:${severity}`;
    resolveAlert(db, key, now);
    clearManualResolve(db, key);
  }
}

function pickThresholdRules(rules: AlertRuleLite[], accountId: string, bucketId: string): AlertRuleLite[] {
  const all = applicableRules(rules, 'threshold', accountId, bucketId).sort(
    (a, b) => scopeRank(b.row, accountId, bucketId) - scopeRank(a.row, accountId, bucketId),
  );
  const bySeverity = new Map<string, AlertRuleLite>();
  for (const rule of all) {
    if (!bySeverity.has(rule.row.severity)) bySeverity.set(rule.row.severity, rule);
  }
  return [...bySeverity.values()];
}

function cacheHitStats(db: Db, accountId: string, from: number, to: number): { rate: number; totalInput: number } {
  const sqlite = getSqlite();
  const row = sqlite
    .prepare(
      `SELECT COALESCE(SUM(input_tokens),0) as inputTokens, COALESCE(SUM(cached_tokens),0) as cachedTokens
       FROM request_logs WHERE account_id = ? AND created_at >= ? AND created_at <= ?`,
    )
    .get(accountId, from, to) as { inputTokens: number; cachedTokens: number };
  const input = row?.inputTokens ?? 0;
  const cached = row?.cachedTokens ?? 0;
  const denom = input + cached;
  return { rate: denom > 0 ? cached / denom : 0, totalInput: denom };
}

/** Run all alert rules. */
export async function evaluateAlerts(db: Db, now = Date.now()): Promise<void> {
  const accounts = db.select().from(schema.providerAccounts).all();
  const buckets = db.select().from(schema.quotaBuckets).all();
  const ruleRows = db.select().from(schema.alertRules).all();
  const rules: AlertRuleLite[] = ruleRows.map((row) => ({ row, config: parseJson<Record<string, any>>(row.configJson, {}) }));
  if (rules.length === 0) return;
  const rulesByType = new Map<string, AlertRuleLite[]>();
  for (const rule of rules) {
    if (rule.row.enabled !== 1) continue;
    const list = rulesByType.get(rule.row.ruleType) ?? [];
    list.push(rule);
    rulesByType.set(rule.row.ruleType, list);
  }
  const rulesOf = (type: string): AlertRuleLite[] => rulesByType.get(type) ?? [];
  const bucketsByAccount = new Map<string, QuotaBucketRow[]>();
  for (const bucket of buckets) {
    const list = bucketsByAccount.get(bucket.accountId);
    if (list) list.push(bucket);
    else bucketsByAccount.set(bucket.accountId, [bucket]);
  }
  const loaded = loadSettings(db);
  const alertCtx: RaiseAlertContext = { settings: loaded.settings, secrets: loaded.secrets };

  for (const account of accounts) {
    if (!account.isEnabled) continue;
    const accountBuckets = bucketsByAccount.get(account.id) ?? [];
    for (const bucket of accountBuckets) {
      const metrics = computeMetricsForBucket(db, account, bucket, now);
      const label = bucketLabel(bucket);

      // Threshold rules (75 / 90 / 98 by default) with hysteresis auto-resolve.
      const thresholds = pickThresholdRules(rulesOf('threshold'), account.id, bucket.id);
      for (const rule of thresholds) {
        const threshold = rule.row.threshold;
        if (threshold == null) continue;
        const severity = rule.row.severity;
        const key = cooldownKey(account.id, bucket.id, `threshold:${threshold}`, severity);
        const pct = metrics.percentUsed;
        const firing = pct != null && pct >= threshold;
        if (firing) {
          await raiseAlert(db, {
            dedupKey: key,
            ruleId: rule.row.id,
            accountId: account.id,
            bucketId: bucket.id,
            severity,
            ruleType: 'threshold',
            title: `${account.label}: ${label} at ${Math.round(pct!)}%`,
            body: `${label} is at ${pct!.toFixed(1)}% (${formatNumber(metrics.used)} used / ${formatNumber(metrics.limit)} limit, ${formatNumber(metrics.remaining)} remaining).\nTelemetry: ${bucket.telemetrySource}. Resets in ${formatDuration(metrics.timeUntilResetSeconds)}.`,
            now,
          }, alertCtx);
        } else if (pct != null && shouldAutoResolve(threshold, pct)) {
          resolveAlert(db, key, now);
          clearManualResolve(db, key);
        }
      }

      // Projected exhaustion warning.
      const projected = applicableRules(rulesOf('projected_exhaustion'), 'projected_exhaustion', account.id, bucket.id)[0];
      if (projected) {
        const severity = projected.row.severity;
        const key = cooldownKey(account.id, bucket.id, 'projected_exhaustion', severity);
        if (metrics.willExhaustBeforeReset && metrics.etaSecondsToExhaustion != null) {
          const eta = formatDuration(metrics.etaSecondsToExhaustion);
          const reset = formatDuration(metrics.timeUntilResetSeconds);
          await raiseAlert(db, {
            dedupKey: key,
            ruleId: projected.row.id,
            accountId: account.id,
            bucketId: bucket.id,
            severity,
            ruleType: 'projected_exhaustion',
            title: `Projected exhaustion: ${account.label} · ${label}`,
            body: `At the current rate, ${label} hits 0 in ${eta} — reset is in ${reset}. Burn rate: ${(metrics.burnRatePerMin ?? 0).toFixed(2)} ${bucket.unit}/min.`,
            now,
          }, alertCtx);
        } else {
          resolveAlert(db, key, now);
          clearManualResolve(db, key);
        }
      }
    }

    // Sudden 429 spike (account level).
    const spikeRule = applicableRules(rulesOf('rate_limit_spike'), 'rate_limit_spike', account.id, '').sort(
      (a, b) => scopeRank(b.row, account.id, '') - scopeRank(a.row, account.id, ''),
    )[0];
    if (spikeRule) {
      const logs = queryLogs(db, [account.id], now - 5 * 60_000, now);
      const errors429 = logs.filter((l) => l.statusCode === 429 || l.errorClass === 'rate_limit').length;
      const minCount = Number(spikeRule.config?.minCount ?? 3);
      const minShare = Number(spikeRule.config?.minShare ?? 0.1);
      const spike = is429Spike({ total: logs.length, errors429, sinceMs: 300_000 }, minCount, minShare, 5);
      const severity = spikeRule.row.severity;
      const key = `account:${account.id}:rate_limit_spike:${severity}`;
      if (spike) {
        await raiseAlert(db, {
          dedupKey: key,
          ruleId: spikeRule.row.id,
          accountId: account.id,
          bucketId: null,
          severity,
          ruleType: 'rate_limit_spike',
          title: `429 spike on ${account.label}`,
          body: `${errors429} rate-limit responses out of ${logs.length} requests in the last 5 minutes.`,
          now,
        }, alertCtx);
      } else {
        resolveAlert(db, key, now);
        clearManualResolve(db, key);
      }
    }

    // Cache hit rate drop (Anthropic / OpenAI / DeepSeek cache-capable providers).
    const cacheRule = applicableRules(rulesOf('cache_hit_drop'), 'cache_hit_drop', account.id, '')[0];
    if (cacheRule) {
      const current = cacheHitStats(db, account.id, now - 3600_000, now);
      const baseline = cacheHitStats(db, account.id, now - 25 * 3600_000, now - 3600_000);
      const severity = cacheRule.row.severity;
      const key = `account:${account.id}:cache_hit_drop:${severity}`;
      const minCurrent = Number(cacheRule.config?.minTokens ?? 1000);
      const minBaseline = Number(cacheRule.config?.minBaselineTokens ?? 5000);
      const dropping =
        current.totalInput >= minCurrent &&
        baseline.totalInput >= minBaseline &&
        baseline.rate >= 0.15 &&
        current.rate < baseline.rate * 0.5;
      if (dropping) {
        await raiseAlert(db, {
          dedupKey: key,
          ruleId: cacheRule.row.id,
          accountId: account.id,
          bucketId: null,
          severity,
          ruleType: 'cache_hit_drop',
          title: `Cache hit rate drop on ${account.label}`,
          body: `Cache hit rate fell from ${(baseline.rate * 100).toFixed(1)}% (previous 24h) to ${(current.rate * 100).toFixed(1)}% in the last hour.`,
          now,
        }, alertCtx);
      } else if (!dropping && current.rate >= baseline.rate * 0.8) {
        resolveAlert(db, key, now);
        clearManualResolve(db, key);
      } else if (!dropping) {
        clearManualResolve(db, key);
      }
    }
  }
  notifyTelemetryDirty();
}

function formatNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (Math.abs(value) >= 10_000) return `${(value / 1000).toFixed(1)}K`;
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2);
}

// ---------------------------------------------------------------------------
// Proxy completion handling
// ---------------------------------------------------------------------------

export async function handleProxyCompletion(db: Db, payload: ProxyCompletionPayload): Promise<void> {
  const { account, log, signals, classified } = payload;
  const now = log.createdAt;
  const insertedLog = getSqlite()
    .prepare(
      `INSERT INTO request_logs (account_id, client_request_id, model, endpoint, is_stream, status_code, error_class,
        error_code, error_message, retry_after_sec, is_retry, is_estimated, is_aborted, input_tokens, output_tokens,
        cached_tokens, cache_write_tokens, reasoning_tokens, cost_usd, cost_microdollars, neurons_est, latency_ms,
        ttft_ms, upstream_request_id, raw_headers_json, is_byok, demo, created_at)
       VALUES (@accountId, @clientRequestId, @model, @endpoint, @isStream, @statusCode, @errorClass, @errorCode,
        @errorMessage, @retryAfterSec, @isRetry, @isEstimated, @isAborted, @inputTokens, @outputTokens, @cachedTokens,
        @cacheWriteTokens, @reasoningTokens, @costUsd, @costMicrodollars, @neuronsEst, @latencyMs, @ttftMs,
        @upstreamRequestId, @rawHeadersJson, @isByok, @demo, @createdAt)`,
    )
    .run({
      accountId: log.accountId,
      clientRequestId: log.clientRequestId,
      model: log.model,
      endpoint: log.endpoint,
      isStream: log.isStream ? 1 : 0,
      statusCode: log.statusCode,
      errorClass: log.errorClass,
      errorCode: log.errorCode,
      errorMessage: log.errorMessage,
      retryAfterSec: log.retryAfterSec,
      isRetry: log.isRetry ? 1 : 0,
      isEstimated: log.isEstimated ? 1 : 0,
      isAborted: log.isAborted ? 1 : 0,
      inputTokens: log.inputTokens,
      outputTokens: log.outputTokens,
      cachedTokens: log.cachedTokens,
      cacheWriteTokens: log.cacheWriteTokens,
      reasoningTokens: log.reasoningTokens,
      costUsd: log.costUsd,
      costMicrodollars: log.costMicrodollars,
      neuronsEst: log.neuronsEst,
      latencyMs: log.latencyMs,
      ttftMs: log.ttftMs,
      upstreamRequestId: log.upstreamRequestId,
      rawHeadersJson: log.rawHeadersJson,
      isByok: log.isByok ? 1 : 0,
      demo: log.demo ? 1 : 0,
      createdAt: log.createdAt,
    });

  if (!account.demo) {
    ingestObservation(getSqlite(), account, {
      source: 'proxy', eventId: String(insertedLog.lastInsertRowid), occurredAt: log.createdAt,
      attemptId: log.clientRequestId?.startsWith('qw-attempt:') ? log.clientRequestId.slice(11) : undefined,
      upstreamRequestId: log.upstreamRequestId || undefined, model: log.model || undefined,
      requests: 1, tokens: log.inputTokens + log.outputTokens,
      costUsd: log.accountedCostUsd ?? null, estimated: true,
    });
  }

  for (const signal of signals) {
    try {
      applySnapshot(db, account, signalToSnapshot(signal), now);
    } catch {
      /* a malformed header signal must never break request logging */
    }
  }

  bus.emit('request', {
    accountId: account.id,
    id: undefined,
    model: log.model,
    endpoint: log.endpoint,
    isStream: log.isStream,
    statusCode: log.statusCode,
    errorClass: log.errorClass,
    latencyMs: log.latencyMs,
    ttftMs: log.ttftMs,
    inputTokens: log.inputTokens,
    outputTokens: log.outputTokens,
    cachedTokens: log.cachedTokens,
    costUsd: log.costUsd,
    isEstimated: log.isEstimated,
    isRetry: log.isRetry,
    createdAt: log.createdAt,
  });

  await refreshProxyBuckets(db, [account.id], now);

  // Billing / account-action alerts are immediate; never downgraded to temporary.
  if (classified?.accountActionRequired) {
    const severity = 'CRITICAL';
    const key = `account:${account.id}:account_action_required:${severity}`;
    await raiseAlert(db, {
      dedupKey: key,
      accountId: account.id,
      bucketId: null,
      severity,
      ruleType: 'account_action_required',
      title: `Account action required: ${account.label}`,
      body: `HTTP ${log.statusCode} (${classified.class}${classified.code ? ` · ${classified.code}` : ''}): ${classified.message || 'Billing or credit exhaustion reported.'}\nThis is not a temporary rate limit. Top up credits or raise the spend limit.`,
      now,
    });
  } else if (log.statusCode === 429 || log.statusCode === 401 || log.statusCode === 403) {
    await evaluateAlerts(db, now);
  }
  notifyTelemetryDirty();
}

/** Called by the poller when a poll fails, to raise auth / stale alerts. */
export async function reportPollerProblem(
  db: Db,
  account: ProviderAccountRow,
  kind: 'auth_error' | 'stale_poller',
  message: string,
  now = Date.now(),
): Promise<void> {
  const severity = kind === 'auth_error' ? 'CRITICAL' : 'WARNING';
  const key = `account:${account.id}:${kind}:${severity}`;
  await raiseAlert(db, {
    dedupKey: key,
    accountId: account.id,
    bucketId: null,
    severity,
    ruleType: kind,
    title: kind === 'auth_error' ? `Authentication failed: ${account.label}` : `Poller stale: ${account.label}`,
    body: message,
    now,
  });
  notifyTelemetryDirty();
}

// ---------------------------------------------------------------------------
// Telemetry snapshot
// ---------------------------------------------------------------------------

export interface BucketTelemetry {
  id: string;
  accountId: string;
  label: string;
  modelPattern: string;
  bucketKind: string;
  windowKind: string;
  limit: number | null;
  used: number | null;
  remaining: number | null;
  resetAt: number | null;
  resetRule: ResetRule;
  unit: string;
  telemetrySource: TelemetryMode;
  confidence: string;
  manualOverride: boolean;
  rawMetadata: Record<string, any>;
  updatedAt: number;
  metrics: BucketMetricsEx;
  sparkline: number[];
  isPlaceholder: boolean;
  isStale: boolean;
}

export interface AccountTelemetry {
  id: string;
  slug: string;
  adapterId: string;
  adapterName: string;
  category: string;
  description: string;
  label: string;
  baseUrl: string | null;
  region: string | null;
  currency: string | null;
  tierPreset: string | null;
  keyType: string | null;
  projectGroupId: string | null;
  pollIntervalSec: number;
  isEnabled: boolean;
  demo: boolean;
  config: Record<string, any>;
  maskedSecrets: Record<string, string>;
  telemetryModes: TelemetryMode[];
  needsKey: boolean;
  docsHint: string;
  poller: {
    lastPollAt: number | null;
    nextPollAt: number | null;
    lastError: string | null;
    failures: number;
    stale: boolean;
    lastSuccessAt: number | null;
  };
  buckets: BucketTelemetry[];
  tightestBucket: BucketTelemetry | null;
  riskLevel: RiskLevel;
  telemetrySources: TelemetryMode[];
  accounting: ReturnType<typeof reconcileScope> | null;
  accounting24h: ReturnType<typeof reconcileScope> | null;
  sourceHealth: { status: string; observedAt: number } | null;
  /** Proxy-log estimates only; kept for older clients. */
  spend24h: number;
}

export interface TelemetrySnapshot {
  serverTime: number;
  timezone: string;
  accounts: AccountTelemetry[];
  summary: {
    activeProviders: number;
    totalProviders: number;
    tightest: {
      accountId: string;
      accountLabel: string;
      bucketId: string;
      bucketLabel: string;
      unit: string;
      telemetrySource: string;
      remaining: number | null;
      limit: number | null;
      percentUsed: number | null;
      etaSecondsToExhaustion: number | null;
      timeUntilResetSeconds: number | null;
      riskLevel: RiskLevel;
    } | null;
    alertsFiring: number;
    requests24h: number;
    tokens24h: number;
    spend24h: number;
    inFlight: number;
    peakDeepSeek: boolean;
    ollamaOffPeak: boolean;
    utcNow: string;
    demoAccounts: number;
    accounting: { reportedUsd: number | null; provisionalUsd: number | null; unknownScopes: number; scopeCount: number; unverifiedScopes: number; requestsReported: number | null; requestsLocal: number | null; tokensReported: number | null; tokensLocal: number | null };
  };
  priority: Array<{
    accountId: string;
    accountLabel: string;
    bucketId: string;
    bucketLabel: string;
    bucketKind: string;
    unit: string;
    remaining: number | null;
    limit: number | null;
    percentUsed: number | null;
    etaSecondsToExhaustion: number;
    timeUntilResetSeconds: number | null;
    riskLevel: RiskLevel;
    telemetrySource: string;
    demo: boolean;
  }>;
  activeAlerts: AlertEventRow[];
  sseClients: number;
}

function sparklineFromRows(rows: Array<{ ts: number; used: number | null; remaining: number | null }>): number[] {
  if (rows.length === 0) return [];
  const step = Math.max(1, Math.ceil(rows.length / 60));
  const out: number[] = [];
  for (let i = 0; i < rows.length; i += step) {
    const row = rows[i];
    const value = row.used ?? row.remaining;
    if (value != null && Number.isFinite(value)) out.push(value);
  }
  return out;
}

/** One snapshot query per account instead of one per bucket. */
function sparklinesForAccount(db: Db, accountId: string, now: number): Map<string, number[]> {
  const sqlite = getSqlite();
  const rows = sqlite
    .prepare(
      'SELECT bucket_id as bucketId, ts, used, remaining FROM usage_snapshots WHERE account_id = ? AND ts >= ? AND ts <= ? ORDER BY bucket_id, ts ASC',
    )
    .all(accountId, now - 60 * 60_000, now) as Array<{ bucketId: string; ts: number; used: number | null; remaining: number | null }>;
  const grouped = new Map<string, Array<{ ts: number; used: number | null; remaining: number | null }>>();
  for (const row of rows) {
    const list = grouped.get(row.bucketId);
    if (list) list.push(row);
    else grouped.set(row.bucketId, [row]);
  }
  const out = new Map<string, number[]>();
  for (const [bucketId, pts] of grouped) out.set(bucketId, sparklineFromRows(pts));
  return out;
}

export function buildTelemetry(db: Db): TelemetrySnapshot {
  const now = Date.now();
  const { settings } = loadSettings(db);
  const accounts = db.select().from(schema.providerAccounts).all();
  const buckets = db.select().from(schema.quotaBuckets).all();
  const activeAlerts = getSqlite()
    .prepare("SELECT * FROM alert_events WHERE state = 'FIRING' ORDER BY created_at DESC")
    .all()
    .map((row: any) => ({
      id: row.id,
      dedupKey: row.dedup_key,
      ruleId: row.rule_id,
      accountId: row.account_id,
      bucketId: row.bucket_id,
      severity: row.severity,
      state: row.state,
      ruleType: row.rule_type,
      title: row.title,
      body: row.body,
      channelsSentJson: row.channels_sent_json,
      ackedAt: row.acked_at,
      silencedUntil: row.silenced_until,
      deliverAfter: row.deliver_after,
      resolvedBy: row.resolved_by,
      createdAt: row.created_at,
      resolvedAt: row.resolved_at,
    })) as AlertEventRow[];

  const accountTelemetry: AccountTelemetry[] = [];
  const priority: TelemetrySnapshot['priority'] = [];
  let tightest: TelemetrySnapshot['summary']['tightest'] = null;

  const sqlite = getSqlite();
  const spendByAccount = new Map<string, number>();
  const spendRows = sqlite
    .prepare(
      `SELECT account_id as accountId, COALESCE(SUM(cost_usd), 0) as spend
       FROM request_logs WHERE demo = 0 AND created_at >= ? GROUP BY account_id`,
    )
    .all(now - 24 * 3600_000) as { accountId: string; spend: number }[];
  for (const row of spendRows) spendByAccount.set(row.accountId, Number(row.spend) || 0);

  for (const account of accounts) {
    const adapter = getAdapter(account.adapterId);
    const secrets = decryptJson<Record<string, string>>(account.encryptedSecretsJson);
    const like = accountRowToLike(account);
    const poller = getPollerState(account.id);
    const scope = account.demo ? null : ensureScope(sqlite, account);
    const monthStart = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1);
    const accounting = scope && now > monthStart ? reconcileScope(sqlite, scope, monthStart, now) : null;
    const accounting24h = scope ? reconcileScope(sqlite, scope, now - 86_400_000, now) : null;
    const sync = sqlite.prepare('SELECT status, observed_at FROM telemetry_sync WHERE account_id = ? AND stream = ?').get(account.id, 'poll') as { status: string; observed_at: number } | undefined;
    const accountBuckets = buckets.filter((b) => b.accountId === account.id);
    const sparklines = sparklinesForAccount(db, account.id, now);

    const bucketTelemetry: BucketTelemetry[] = accountBuckets.map((bucket) => {
      const meta = rawMetaOf(bucket);
      const metrics = computeMetricsForBucket(db, account, bucket, now);
      return {
        id: bucket.id,
        accountId: bucket.accountId,
        label: bucketLabel(bucket),
        modelPattern: bucket.modelPattern,
        bucketKind: bucket.bucketKind,
        windowKind: bucket.windowKind,
        limit: bucket.limitValue,
        used: isBucketStale(account, bucket, now) ? null : bucket.usedValue,
        remaining: isBucketStale(account, bucket, now) ? null : bucket.remainingValue,
        resetAt: bucket.resetAt,
        resetRule: bucketResetRule(bucket),
        unit: bucket.unit,
        telemetrySource: bucket.telemetrySource as TelemetryMode,
        confidence: bucket.confidence,
        manualOverride: bucket.manualOverride === 1,
        rawMetadata: meta,
        updatedAt: bucket.updatedAt,
        metrics,
        sparkline: sparklines.get(bucket.id) ?? [],
        isStale: isBucketStale(account, bucket, now),
        isPlaceholder: meta.placeholder === true && bucket.limitValue == null && bucket.usedValue == null,
      };
    });

    // Hide empty header-template placeholders once real per-model buckets exist.
    const hasReal = bucketTelemetry.some((b) => !b.isPlaceholder && b.modelPattern !== '*');
    const visibleBuckets = bucketTelemetry.filter((b) => !(hasReal && b.isPlaceholder));

    const sorted = [...visibleBuckets].sort((a, b) => {
      const risk = RISK_ORDER[a.metrics.riskLevel] - RISK_ORDER[b.metrics.riskLevel];
      if (risk !== 0) return risk;
      return (b.metrics.percentUsed ?? -1) - (a.metrics.percentUsed ?? -1);
    });
    const tightestBucket = sorted[0] ?? null;
    const riskLevel: RiskLevel = tightestBucket?.metrics.riskLevel ?? 'OK';
    const sources = [...new Set(visibleBuckets.map((b) => b.telemetrySource))];

    for (const bucket of visibleBuckets) {
      if (bucket.metrics.willExhaustBeforeReset && bucket.metrics.etaSecondsToExhaustion != null && metricsIsExhausting(bucket)) {
        priority.push({
          accountId: account.id,
          accountLabel: account.label,
          bucketId: bucket.id,
          bucketLabel: bucket.label,
          bucketKind: bucket.bucketKind,
          unit: bucket.unit,
          remaining: bucket.metrics.remaining,
          limit: bucket.metrics.limit,
          percentUsed: bucket.metrics.percentUsed,
          etaSecondsToExhaustion: bucket.metrics.etaSecondsToExhaustion,
          timeUntilResetSeconds: bucket.metrics.timeUntilResetSeconds,
          riskLevel: bucket.metrics.riskLevel,
          telemetrySource: bucket.telemetrySource,
          demo: account.demo === 1,
        });
      }
    }

    const candidateForTightest = sorted.find((b) => b.metrics.percentUsed != null || b.metrics.remaining != null) ?? null;
    if (candidateForTightest) {
      const m = candidateForTightest.metrics;
      const candidate = {
        accountId: account.id,
        accountLabel: account.label,
        bucketId: candidateForTightest.id,
        bucketLabel: candidateForTightest.label,
        unit: candidateForTightest.unit,
        telemetrySource: candidateForTightest.telemetrySource,
        remaining: m.remaining,
        limit: m.limit,
        percentUsed: m.percentUsed,
        etaSecondsToExhaustion: m.etaSecondsToExhaustion,
        timeUntilResetSeconds: m.timeUntilResetSeconds,
        riskLevel: m.riskLevel,
      };
      if (!tightest || isTighter(candidate, tightest)) tightest = candidate;
    }

    accountTelemetry.push({
      id: account.id,
      slug: account.slug,
      adapterId: account.adapterId,
      adapterName: adapter?.displayName || account.adapterId,
      category: adapter?.category || 'api',
      description: adapter?.description || '',
      label: account.label,
      baseUrl: account.baseUrl,
      region: account.region,
      currency: account.currency,
      tierPreset: account.tierPreset,
      keyType: account.keyType,
      projectGroupId: account.projectGroupId,
      pollIntervalSec: account.pollIntervalSec,
      isEnabled: account.isEnabled === 1,
      demo: account.demo === 1,
      config: redactConfigForClient(like.config),
      maskedSecrets: maskSecrets(secrets),
      telemetryModes: adapter?.telemetryModes || [],
      needsKey: adapter?.needsKey ?? false,
      docsHint: adapter?.docsHint || '',
      poller: {
        lastPollAt: poller.lastPollAt,
        nextPollAt: poller.nextPollAt,
        lastError: poller.lastError,
        failures: poller.failures,
        stale: poller.stale,
        lastSuccessAt: poller.lastSuccessAt,
      },
      buckets: visibleBuckets,
      tightestBucket,
      riskLevel,
      telemetrySources: sources as TelemetryMode[],
      accounting, accounting24h,
      sourceHealth: sync ? { status: now - sync.observed_at > Math.max(900_000, account.pollIntervalSec * 3000) ? 'stale' : sync.status, observedAt: sync.observed_at } : null,
      spend24h: Number((spendByAccount.get(account.id) ?? 0).toFixed(6)),
    });
  }

  priority.sort((a, b) => a.etaSecondsToExhaustion - b.etaSecondsToExhaustion);

  // 24h usage rollup.
  const usage24 = sqlite
    .prepare(
      `SELECT COUNT(*) as requests,
              COALESCE(SUM(input_tokens + output_tokens), 0) as tokens,
              COALESCE(SUM(cost_usd), 0) as spend
       FROM request_logs WHERE demo = 0 AND created_at >= ?`,
    )
    .get(now - 24 * 3600_000) as { requests: number; tokens: number; spend: number };

  const uniqueScopes = new Map(accountTelemetry.filter(a => !a.demo && a.accounting && a.config.billingScope).map(a => [a.accounting!.scopeId, a.accounting!]));
  const values = [...uniqueScopes.values()].map(a => a.cost);
  const tally = (metric: 'requests' | 'tokens', part: 'reported' | 'provisional'): number | null => {
    const known = [...uniqueScopes.values()].map(a => a[metric][part]).filter((n): n is number => n != null);
    return known.length ? known.reduce((sum, n) => sum + n, 0) : null;
  };
  const reported = values.filter(v => v.reported != null);
  const provisional = values.filter(v => v.provisional != null);

  return {
    serverTime: now,
    timezone: settings.timezone,
    accounts: accountTelemetry,
    summary: {
      activeProviders: accountTelemetry.filter((a) => a.isEnabled).length,
      totalProviders: accountTelemetry.length,
      tightest,
      alertsFiring: activeAlerts.length,
      requests24h: usage24?.requests ?? 0,
      tokens24h: usage24?.tokens ?? 0,
      spend24h: Number((usage24?.spend ?? 0).toFixed(6)),
      inFlight: concurrency.total(),
      peakDeepSeek: isDeepSeekPeak(now),
      ollamaOffPeak: isOllamaOffPeak(now),
      utcNow: new Date(now).toISOString(),
      demoAccounts: accountTelemetry.filter((a) => a.demo).length,
      accounting: {
        requestsReported: tally('requests', 'reported'), requestsLocal: tally('requests', 'provisional'),
        tokensReported: tally('tokens', 'reported'), tokensLocal: tally('tokens', 'provisional'),
        reportedUsd: reported.length ? reported.reduce((n, v) => n + v.reported!, 0) : null,
        provisionalUsd: provisional.length ? provisional.reduce((n, v) => n + v.provisional!, 0) : null,
        unknownScopes: values.filter(v => v.coverage === 'unknown' || v.coverage === 'partial' || v.coverage === 'local_only' || v.unknownEvents > 0).length,
        scopeCount: values.length,
        unverifiedScopes: new Set(accountTelemetry.filter(a => !a.demo && a.accounting && !a.config.billingScope).map(a => a.accounting!.scopeId)).size,
      },
    },
    priority,
    activeAlerts,
    sseClients: bus.count(),
  };
}

function metricsIsExhausting(bucket: BucketTelemetry): boolean {
  if (bucket.metrics.riskLevel === 'EXHAUSTED') return false;
  return bucket.metrics.remaining != null && bucket.metrics.remaining > 0;
}

function isTighter(
  a: NonNullable<TelemetrySnapshot['summary']['tightest']>,
  b: NonNullable<TelemetrySnapshot['summary']['tightest']>,
): boolean {
  const risk = RISK_ORDER[a.riskLevel] - RISK_ORDER[b.riskLevel];
  if (risk !== 0) return risk < 0;
  const etaA = a.etaSecondsToExhaustion ?? Number.POSITIVE_INFINITY;
  const etaB = b.etaSecondsToExhaustion ?? Number.POSITIVE_INFINITY;
  if (etaA !== etaB) return etaA < etaB;
  return (a.percentUsed ?? -1) > (b.percentUsed ?? -1);
}

// ---------------------------------------------------------------------------
// Snapshots, pruning and digest
// ---------------------------------------------------------------------------

let lastSnapshotAt = 0;
let lastPruneAt = 0;
let lastDigestDate = '';

/** Persist time-series rollups (at most once per minute) for sparklines and burn-rate history. */
export function recordSnapshots(db: Db, now = Date.now(), force = false): number {
  if (!force && now - lastSnapshotAt < 60_000) return 0;
  lastSnapshotAt = now;
  const buckets = db.select().from(schema.quotaBuckets).all();
  let count = 0;
  for (const bucket of buckets) {
    db.insert(schema.usageSnapshots)
      .values({
        accountId: bucket.accountId,
        bucketId: bucket.id,
        ts: now,
        used: bucket.usedValue,
        remaining: bucket.remainingValue,
        limitValue: bucket.limitValue,
      })
      .run();
    count += 1;
  }
  return count;
}

/** Delete old request logs and snapshots according to retention settings. */
export function pruneOldData(db: Db, now = Date.now(), force = false): void {
  if (!force && now - lastPruneAt < 3600_000) return;
  lastPruneAt = now;
  const { settings } = loadSettings(db);
  const retentionDays = Math.max(1, Number(settings.retentionDays) || 30);
  const sqlite = getSqlite();
  sqlite.prepare('DELETE FROM request_logs WHERE created_at < ? AND demo = 0').run(now - retentionDays * 86_400_000);
  sqlite.prepare('DELETE FROM usage_snapshots WHERE ts < ?').run(now - 7 * 86_400_000);
  sqlite.prepare('DELETE FROM alert_events WHERE state = ? AND created_at < ?').run('RESOLVED', now - 30 * 86_400_000);
}

/** Send the optional daily digest once per day at the configured local hour. */
export async function runDigestIfDue(db: Db, now = Date.now()): Promise<boolean> {
  const { settings, secrets } = loadSettings(db);
  if (!settings.digest.enabled) return false;
  if (!isEmailConfigured(settings, secrets)) return false;
  const to = (settings.digest.to || settings.email.to || '').trim();
  if (!to) return false;
  const timezone = settings.digest.timezone || settings.timezone || 'Asia/Kolkata';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(new Date(now));
  const map: Record<string, string> = {};
  for (const p of parts) if (p.type !== 'literal') map[p.type] = p.value;
  const dateKey = `${map.year}-${map.month}-${map.day}`;
  const hour = Number(map.hour) % 24;
  if (hour !== Number(settings.digest.hour) || lastDigestDate === dateKey) return false;
  lastDigestDate = dateKey;

  const snap = buildTelemetry(db);
  const top = snap.priority.slice(0, 5);
  const lines: string[] = [];
  lines.push(`QuotaWatch daily digest — ${dateKey} (${timezone})`);
  lines.push('');
  lines.push(`Active providers: ${snap.summary.activeProviders}`);
  lines.push(`24h requests: ${snap.summary.requests24h}, tokens: ${snap.summary.tokens24h}, estimated spend: $${snap.summary.spend24h.toFixed(4)}`);
  lines.push(`Alerts firing: ${snap.summary.alertsFiring}`);
  lines.push('');
  lines.push('Top 5 tightest quotas:');
  if (top.length === 0) {
    lines.push('  No projected exhaustion right now.');
  } else {
    for (const item of top) {
      lines.push(
        `  - ${item.accountLabel} · ${item.bucketLabel}: ${item.remaining ?? '—'} ${item.unit} left (${item.percentUsed != null ? item.percentUsed.toFixed(1) + '%' : 'n/a'}), ETA ${formatDuration(item.etaSecondsToExhaustion)}, reset ${formatDuration(item.timeUntilResetSeconds)}`,
      );
    }
  }
  lines.push('');
  lines.push('Resets in the next 24h:');
  const resets: string[] = [];
  for (const account of snap.accounts) {
    for (const bucket of account.buckets) {
      if (bucket.resetAt != null && bucket.resetAt > now && bucket.resetAt <= now + 86_400_000) {
        resets.push(`  - ${account.label} · ${bucket.label}: in ${formatDuration(Math.floor((bucket.resetAt - now) / 1000))}`);
      }
    }
  }
  lines.push(...(resets.length > 0 ? resets : ['  No resets scheduled.']));

  const result = await sendEmail(settings, secrets, `QuotaWatch digest — ${dateKey}`, lines.join('\n'), to);
  return result.ok;
}

// ---------------------------------------------------------------------------
// SSE telemetry dirty notifications (debounced)
// ---------------------------------------------------------------------------

let dirtyTimer: NodeJS.Timeout | null = null;

export function notifyTelemetryDirty(): void {
  if (dirtyTimer) return;
  dirtyTimer = setTimeout(() => {
    dirtyTimer = null;
    try {
      bus.emit('telemetry', buildTelemetry(getDb()));
    } catch {
      /* ignore */
    }
  }, 300);
  dirtyTimer.unref?.();
}

export function emitTelemetryNow(db: Db): void {
  bus.emit('telemetry', buildTelemetry(db));
}

export { getAdapter };

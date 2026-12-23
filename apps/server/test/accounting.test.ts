import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { initDb, closeDb, getSqlite, getDb, schema } from '../src/db';
import { ensureDefaults } from '../src/lib/defaults';
import { ensureScope, ingestReport } from '../src/telemetry/ingest';
import { backfillProxyLogs } from '../src/telemetry/backfill';
import { buildTelemetry } from '../src/engine/monitor';
import type { ProviderAccountRow } from '../src/db/schema';
let a: ProviderAccountRow;
beforeEach(() => {
  const { db } = initDb(':memory:');
  ensureDefaults(db);
  a = db.insert(schema.providerAccounts).values({ id: 'a', slug: 'a', adapterId: 'openai', label: 'A', configJson: '{"billingScope":"shared"}', createdAt: 1, updatedAt: 1 }).returning().get();
  db.insert(schema.providerAccounts).values({ ...a, id: 'b', slug: 'b' }).run();
});
afterEach(() => { closeDb(); vi.restoreAllMocks(); });
it('counts a shared provider report once globally while both account views show it', () => {
  const now = Date.UTC(2026, 11, 23, 12);
  const start = Date.UTC(2026, 11, 1);
  ingestReport(getSqlite(), a, { stream: 'costs', metric: 'cost', unit: 'USD', startAt: start, endAt: now, value: 10, observedAt: now, complete: false, revision: '1' });
  vi.spyOn(Date, 'now').mockReturnValue(now);
  const snap = buildTelemetry(getDb());
  expect(snap.summary.accounting.reportedUsd).toBe(10);
  expect(snap.summary.accounting.scopeCount).toBe(1);
  expect(snap.accounts.every(row => row.accounting?.cost.reported === 10)).toBe(true);
});
it('backfills once and preserves evidence after proxy logs are deleted', () => {
  const now = Date.now() - 1000;
  getSqlite().prepare("INSERT INTO request_logs (account_id, endpoint, status_code, cost_usd, created_at) VALUES ('a','/v1/chat/completions',200,2,?)").run(now);
  expect(backfillProxyLogs(getSqlite())).toBe(1);
  expect(backfillProxyLogs(getSqlite())).toBe(0);
  getSqlite().prepare('DELETE FROM request_logs').run();
  expect(getSqlite().prepare('SELECT COUNT(*) as n FROM telemetry_observations WHERE scope_id = ?').get(ensureScope(getSqlite(), a))).toEqual({ n: 1 });
});

it('excludes unverified billing identities from global sums instead of risking duplicates', () => {
  const now = Date.UTC(2026, 11, 23, 12);
  const { db } = initDb(':memory:');
  ensureDefaults(db);
  const unknown = db.insert(schema.providerAccounts).values({ id: 'x', slug: 'x', adapterId: 'openai', label: 'X', createdAt: 1, updatedAt: 1 }).returning().get();
  ingestReport(getSqlite(), unknown, { stream: 'costs', metric: 'cost', unit: 'USD', startAt: Date.UTC(2026, 11, 1), endAt: now, value: 10, observedAt: now, complete: false, revision: '1' });
  vi.spyOn(Date, 'now').mockReturnValue(now);
  expect(buildTelemetry(db).summary.accounting).toMatchObject({ reportedUsd: null, unverifiedScopes: 1 });
});

it('meters SDK and proxy evidence once in local quota buckets', async () => {
  const { ingestObservation } = await import('../src/telemetry/ingest');
  const { refreshProxyBuckets } = await import('../src/engine/monitor');
  const now = Date.now();
  getDb().insert(schema.quotaBuckets).values({ id: 'meter', accountId: a.id, bucketKind: 'REQUESTS', windowKind: 'rolling_1m',
    modelPattern: '*', limitValue: 100, unit: 'requests', telemetrySource: 'PROXY_METER', updatedAt: now }).run();
  for (const source of ['sdk', 'proxy'] as const) ingestObservation(getSqlite(), a, { source, eventId: source, upstreamRequestId: 'same', requests: 1, occurredAt: now - 1000 });
  refreshProxyBuckets(getDb(), [a.id], now);
  expect(getDb().select().from(schema.quotaBuckets).get()?.usedValue).toBe(1);
  expect(buildTelemetry(getDb()).summary.accounting.requestsLocal).toBe(1);
});

it('labels Cloudflare fallback as local evidence and accepts signed spend corrections', async () => {
  const { applySnapshot, refreshProxyBuckets } = await import('../src/engine/monitor');
  const now = Date.now();
  const cf = getDb().insert(schema.providerAccounts).values({ id: 'cf', slug: 'cf', adapterId: 'cloudflare', label: 'CF', createdAt: now, updatedAt: now }).returning().get();
  getDb().insert(schema.quotaBuckets).values({ id: 'neurons', accountId: cf.id, bucketKind: 'NEURONS', windowKind: 'fixed_daily_utc',
    limitValue: 10000, telemetrySource: 'LIVE_API', unit: 'neurons', updatedAt: now,
    rawMetadataJson: '{"graphqlEmpty":true,"graphqlNeurons":null}' }).run();
  getSqlite().prepare("INSERT INTO request_logs(account_id,endpoint,status_code,neurons_est,created_at) VALUES ('cf','/ai/run/model',200,10,?)").run(now - 1);
  refreshProxyBuckets(getDb(), [cf.id], now);
  const bucket = getDb().select().from(schema.quotaBuckets).get();
  expect(bucket).toMatchObject({ usedValue: 10, telemetrySource: 'PROXY_METER', confidence: 'low' });
  const id = applySnapshot(getDb(), a, { modelPattern: '*', bucketKind: 'SPEND', windowKind: 'fixed_daily_utc', limit: null,
    used: -0.5, remaining: null, resetAt: null, unit: 'USD', telemetrySource: 'LIVE_API', confidence: 'high' }, now);
  expect(getSqlite().prepare('SELECT used_value FROM quota_buckets WHERE id = ?').get(id)).toEqual({ used_value: -0.5 });
});

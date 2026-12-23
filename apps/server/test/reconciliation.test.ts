import { afterEach, beforeEach, expect, it } from 'vitest';
import { initDb, closeDb, getSqlite, schema } from '../src/db';
import { ensureScope, ingestObservation, ingestReport } from '../src/telemetry/ingest';
import { reconcileMetric } from '../src/engine/reconcile';
import type { ProviderAccountRow } from '../src/db/schema';
let account: ProviderAccountRow;
let scope: string;
beforeEach(() => {
  const { db } = initDb(':memory:');
  account = db.insert(schema.providerAccounts).values({ id: 'a', slug: 'a', adapterId: 'openai', label: 'A', createdAt: 1, updatedAt: 1 }).returning().get();
  scope = ensureScope(getSqlite(), account);
});
afterEach(closeDb);
function event(id: string, at: number, cost: number | null, source: 'sdk' | 'proxy' = 'sdk', upstream = id) {
  ingestObservation(getSqlite(), account, { source, eventId: id, upstreamRequestId: upstream, occurredAt: at, costUsd: cost });
}
function report(start: number, end: number, cost: number, observed = end, complete = true, stream = 'costs') {
  ingestReport(getSqlite(), account, { stream, metric: 'cost', unit: 'USD', startAt: start, endAt: end, value: cost, observedAt: observed, complete, revision: String(observed) });
}
it('counts proxy + SDK once but counts genuine retries separately', () => {
  event('s1', 10, 1, 'sdk', 'req1');
  event('p1', 11, 1, 'proxy', 'req1');
  event('retry', 20, 2);
  expect(reconcileMetric(getSqlite(), scope, 'cost', 0, 100).total).toBe(3);
});
it('replaces covered local usage with provider totals and keeps disjoint events provisional', () => {
  event('old', 10, 3);
  event('new', 100, 0.4);
  report(0, 100, 10);
  expect(reconcileMetric(getSqlite(), scope, 'cost', 0, 200)).toMatchObject({ reported: 10, provisional: 0.4, total: 10.4 });
  report(0, 100, 11, 150);
  expect(reconcileMetric(getSqlite(), scope, 'cost', 0, 200).total).toBe(11.4);
});
it('never asserts an exact total for partial, overlapping or misaligned reports', () => {
  report(0, 100, 10, 100, false);
  expect(reconcileMetric(getSqlite(), scope, 'cost', 0, 200).total).toBeNull();
  report(0, 100, 10, 101);
  report(50, 150, 5, 150, true, 'other');
  expect(reconcileMetric(getSqlite(), scope, 'cost', 0, 200).total).toBeNull();
  expect(reconcileMetric(getSqlite(), scope, 'cost', 10, 90).total).toBeNull();
});
it('preserves unknown costs and half-open intervals', () => {
  expect(reconcileMetric(getSqlite(), scope, 'cost', 0, 100).coverage).toBe('unknown');
  event('unknown', 100, null);
  expect(reconcileMetric(getSqlite(), scope, 'cost', 0, 100).coverage).toBe('unknown');
  expect(reconcileMetric(getSqlite(), scope, 'cost', 100, 200)).toMatchObject({ total: null, unknownEvents: 1 });
});

it('replaces a growing current-period report instead of adding overlapping revisions', () => {
  report(0, 100, 10);
  report(0, 150, 12, 150, false);
  expect(reconcileMetric(getSqlite(), scope, 'cost', 0, 200).reported).toBe(12);
});

it('joins early attempt observations to late provider IDs, including aborted attempts', () => {
  ingestObservation(getSqlite(), account, { source: 'sdk', eventId: 'start', attemptId: 'physical-1', occurredAt: 10, requests: 1, costUsd: null });
  ingestObservation(getSqlite(), account, { source: 'proxy', eventId: 'proxy', attemptId: 'physical-1', upstreamRequestId: 'req-late', occurredAt: 20, requests: 1, costUsd: 2 });
  ingestObservation(getSqlite(), account, { source: 'sdk', eventId: 'end', attemptId: 'physical-1', upstreamRequestId: 'req-late', occurredAt: 10, requests: 1, costUsd: 2 });
  expect(reconcileMetric(getSqlite(), scope, 'requests', 0, 100).total).toBe(1);
  expect(reconcileMetric(getSqlite(), scope, 'cost', 0, 100).total).toBe(2);
});

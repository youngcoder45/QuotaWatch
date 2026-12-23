import { afterEach, beforeEach, expect, it } from 'vitest';
import { initDb, closeDb, getSqlite, schema } from '../src/db';
import { ensureScope, ingestObservation, ingestReport } from '../src/telemetry/ingest';
import type { ProviderAccountRow } from '../src/db/schema';
let account: ProviderAccountRow;
beforeEach(() => {
  const { db } = initDb(':memory:');
  account = db.insert(schema.providerAccounts).values({ id: 'a', slug: 'a', adapterId: 'openai', label: 'A', createdAt: 1, updatedAt: 1 }).returning().get();
});
afterEach(closeDb);
it('acknowledges identical replay and rejects conflicting or malformed evidence', () => {
  const event = { source: 'sdk' as const, eventId: '1', occurredAt: 1000, tokens: 12, costUsd: null };
  expect(ingestObservation(getSqlite(), account, event)).toBe(true);
  expect(ingestObservation(getSqlite(), account, event)).toBe(false);
  expect(() => ingestObservation(getSqlite(), account, { ...event, tokens: 13 })).toThrow(/different content/);
  expect(() => ingestObservation(getSqlite(), account, { ...event, eventId: '2', costUsd: NaN })).toThrow();
  expect(() => ingestObservation(getSqlite(), account, { ...event, occurredAt: Date.now() + 600_000 })).toThrow();
});
it('joins explicitly shared billing scopes and validates report dimensions', () => {
  const first = ensureScope(getSqlite(), { ...account, configJson: '{"billingScope":"org-1"}' });
  getSqlite().prepare("INSERT INTO provider_accounts (id, slug, adapter_id, label, created_at, updated_at) VALUES ('b','b','openai','B',1,1)").run();
  expect(ensureScope(getSqlite(), { ...account, id: 'b', configJson: '{"billingScope":"org-1"}' })).toBe(first);
  expect(() => ingestReport(getSqlite(), account, { stream: 'costs', metric: 'cost', unit: 'EUR', startAt: 0, endAt: 100, observedAt: 100, value: 1, complete: true, revision: '1' })).toThrow();
});

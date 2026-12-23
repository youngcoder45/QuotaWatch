import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { closeDb, getDb, getSqlite, initDb, schema } from '../src/db';
import { ensureDefaults } from '../src/lib/defaults';
import { refreshProxyBuckets } from '../src/engine/monitor';
import cloudflare from '../src/providers/adapters/cloudflare';
import zai from '../src/providers/adapters/zai';
import type { AccountLike } from '../src/providers/types';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function account(overrides: Partial<AccountLike> & { adapter_id: string }): AccountLike {
  return {
    id: 'acc-1',
    slug: 'acc',
    label: 'Test',
    base_url: null,
    region: null,
    currency: null,
    tier_preset: null,
    key_type: null,
    project_group_id: null,
    config: {},
    ...overrides,
  };
}

describe('Z.ai raw Authorization header (NO Bearer prefix)', () => {
  it('sends the key as raw Authorization to the monitor endpoint', async () => {
    const captured: Array<{ url: string; auth: string; ua: string }> = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = (init?.headers || {}) as Record<string, string>;
      captured.push({ url, auth: String(headers.Authorization ?? ''), ua: String(headers['User-Agent'] ?? '') });
      if (url.includes('/api/monitor/usage/quota/limit')) {
        return jsonResponse({
          data: {
            limits: [
              { type: 'TOKENS_LIMIT', percentage: 72, resetTime: Date.now() + 3 * 3600_000 },
              { type: 'CREDIT_LIMIT', currentValue: 8640, limit: 12000, resetTime: Date.now() + 2 * 3600_000 },
            ],
          },
        });
      }
      if (url.includes('/api/monitor/usage/model-usage')) return jsonResponse({ data: { list: [{ model: 'glm-4.6' }] } });
      return jsonResponse({ data: { list: [] } });
    };

    const acc = account({
      adapter_id: 'zai',
      key_type: 'coding',
      tier_preset: 'pro',
      config: { keyType: 'coding', tierPreset: 'pro', unofficialMonitor: true },
    });
    const snaps = await zai.poll(acc, { apiKey: 'raw-secret-key' }, { fetchImpl: fakeFetch, now: Date.now() });

    const limitCall = captured.find((c) => c.url.includes('/api/monitor/usage/quota/limit'));
    expect(limitCall).toBeDefined();
    expect(limitCall?.url).toBe('https://api.z.ai/api/monitor/usage/quota/limit');
    expect(limitCall?.auth).toBe('raw-secret-key');
    expect(limitCall?.auth.startsWith('Bearer')).toBe(false);
    expect(snaps.length).toBeGreaterThanOrEqual(1);
    const percentSnap = snaps.find((s) => s.unit === '%');
    expect(percentSnap).toBeDefined();
    expect(percentSnap?.limit).toBe(100);
    expect(percentSnap?.used).toBe(72);
    expect(percentSnap?.telemetrySource).toBe('LIVE_API');
    const creditSnap = snaps.find((s) => s.unit === 'credits');
    expect(creditSnap?.used).toBe(8640);
    expect(creditSnap?.limit).toBe(12000);
  });

  it('fails closed (no snapshots) on schema drift', async () => {
    const fakeFetch: typeof fetch = async () => jsonResponse({ data: { somethingElse: true } });
    const snaps = await zai.poll(account({ adapter_id: 'zai', key_type: 'coding', config: { unofficialMonitor: true } }), { apiKey: 'k' }, { fetchImpl: fakeFetch });
    expect(snaps).toEqual([]);
  });

  it('uses different base URLs for Coding Plan vs Standard API', () => {
    const base = account({ adapter_id: 'zai', key_type: 'coding' });
    expect(zai.resolveBaseUrl!(base)).toBe('https://api.z.ai/api/coding/paas/v4');
    expect(zai.resolveBaseUrl!({ ...base, key_type: 'standard' })).toBe('https://api.z.ai/api/paas/v4');
    expect(zai.resolveBaseUrl!({ ...base, key_type: 'compatible' })).toBe('https://api.z.ai/api/paas/v4');
  });
});

describe('Cloudflare GraphQL empty-array guard', () => {
  it('marks status GRAPHQL_EMPTY_OR_DELAYED and returns tool: null used on []', async () => {
    const fakeFetch: typeof fetch = async () =>
      jsonResponse({ data: { viewer: { accounts: [{ aiInferenceAdaptiveGroups: [] }] } } });
    const snaps = await cloudflare.poll(
      account({ adapter_id: 'cloudflare', config: {} }),
      { accountId: 'acct', apiToken: 'token' },
      { fetchImpl: fakeFetch, now: Date.now() },
    );
    expect(snaps).toHaveLength(1);
    expect(snaps[0].status).toBe('GRAPHQL_EMPTY_OR_DELAYED');
    expect(snaps[0].used).toBeNull();
    expect(snaps[0].rawMetadata?.graphqlEmpty).toBe(true);
    expect(snaps[0].bucketKind).toBe('NEURONS');
  });

  it('sums neurons when GraphQL returns rows', async () => {
    const fakeFetch: typeof fetch = async () =>
      jsonResponse({
        data: {
          viewer: {
            accounts: [
              {
                aiInferenceAdaptiveGroups: [
                  { count: 2, sum: { totalNeurons: 3000 } },
                  { count: 1, sum: { totalNeurons: 1200 } },
                ],
              },
            ],
          },
        },
      });
    const snaps = await cloudflare.poll(
      account({ adapter_id: 'cloudflare', config: {} }),
      { accountId: 'acct', apiToken: 'token' },
      { fetchImpl: fakeFetch, now: Date.now() },
    );
    expect(snaps[0].status).toBe('OK');
    expect(snaps[0].used).toBe(4200);
    expect(snaps[0].remaining).toBe(5800);
  });
});

describe('Cloudflare empty GraphQL must never wipe local proxy neuron estimate', () => {
  beforeEach(() => {
    initDb(':memory:');
    ensureDefaults(getDb());
  });
  afterEach(() => {
    closeDb();
  });

  it('keeps a local estimate with explicit fallback provenance when GraphQL is empty', () => {
    const db = getDb();
    const now = Date.now();
    const accountId = randomUUID();
    const bucketId = randomUUID();
    db.insert(schema.providerAccounts)
      .values({
        id: accountId,
        slug: 'cf',
        adapterId: 'cloudflare',
        label: 'CF',
        baseUrl: null,
        region: null,
        currency: null,
        tierPreset: null,
        keyType: null,
        projectGroupId: null,
        pollIntervalSec: 300,
        isEnabled: 1,
        authMode: 'cloudflare_token',
        encryptedSecretsJson: null,
        configJson: '{}',
        demo: 0,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    db.insert(schema.quotaBuckets)
      .values({
        id: bucketId,
        accountId,
        modelPattern: '*',
        bucketKind: 'NEURONS',
        windowKind: 'fixed_daily_utc',
        limitValue: 10000,
        usedValue: null,
        remainingValue: null,
        resetAt: now + 3600_000,
        resetRuleJson: JSON.stringify({ type: 'fixed_daily_utc' }),
        unit: 'neurons',
        telemetrySource: 'LIVE_API',
        confidence: 'low',
        manualOverride: 0,
        rawMetadataJson: JSON.stringify({ graphqlNeurons: null, graphqlEmpty: true, status: 'GRAPHQL_EMPTY_OR_DELAYED' }),
        updatedAt: now,
      })
      .run();
    // Local proxy traffic today: 1700 neurons.
    getSqlite()
      .prepare(
        `INSERT INTO request_logs (account_id, endpoint, status_code, error_class, neurons_est, created_at)
         VALUES (?, '/v1/chat/completions', 200, 'none', 1700, ?)`,
      )
      .run(accountId, now - 60_000);

    refreshProxyBuckets(db, [accountId], now);
    const bucket = db.select().from(schema.quotaBuckets).get()!;
    expect(bucket.usedValue).toBe(1700);
    expect(bucket.remainingValue).toBe(8300);
    expect(bucket.telemetrySource).toBe('PROXY_METER');
    expect(bucket.confidence).toBe('low');
    const meta = JSON.parse(bucket.rawMetadataJson);
    expect(meta.graphqlEmpty).toBe(true);
    expect(meta.status).toBe('GRAPHQL_EMPTY_OR_DELAYED');
    expect(meta.localProxyEstimatedNeurons).toBe(1700);
  });
});

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import openai from '../src/providers/adapters/openai';
import openrouter from '../src/providers/adapters/openrouter';
import cloudflare from '../src/providers/adapters/cloudflare';
import opencode from '../src/providers/adapters/opencode';
import zai from '../src/providers/adapters/zai';
import type { AccountLike } from '../src/providers/types';

const NOW = Date.UTC(2026, 11, 22, 12, 0, 0);
const DAY_START_SEC = Date.UTC(2026, 11, 22) / 1000;

function fixture(name: string): any {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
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

describe('OpenRouter poll (fixtures)', () => {
  it('reads /key usage and /credits with the key and management key', async () => {
    const calls: Array<{ url: string; auth: string }> = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = (init?.headers || {}) as Record<string, string>;
      calls.push({ url, auth: String(headers.Authorization ?? '') });
      if (url.endsWith('/key')) return jsonResponse(fixture('openrouter-key.json'));
      if (url.endsWith('/credits')) return jsonResponse(fixture('openrouter-credits.json'));
      return jsonResponse({ error: 'unexpected' }, 404);
    };

    const snaps = await openrouter.poll(
      account({ adapter_id: 'openrouter' }),
      { apiKey: 'sk-or-test-key', managementKey: 'sk-or-mgmt-key' },
      { fetchImpl: fakeFetch, now: NOW },
    );

    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe('https://openrouter.ai/api/v1/key');
    expect(calls[0].auth).toBe('Bearer sk-or-test-key');
    expect(calls[1].url).toBe('https://openrouter.ai/api/v1/credits');
    expect(calls[1].auth).toBe('Bearer sk-or-mgmt-key');

    const main = snaps.find((s) => s.modelPattern === '*');
    expect(main).toBeDefined();
    expect(main?.bucketKind).toBe('USD_BALANCE');
    expect(main?.limit).toBe(100);
    expect(main?.used).toBe(37.5);
    expect(main?.remaining).toBe(62.5);
    expect(main?.unit).toBe('USD');
    expect(main?.telemetrySource).toBe('LIVE_API');
    expect(main?.rawMetadata?.usageDaily).toBe(1.25);

    const mgmt = snaps.find((s) => s.modelPattern === '@management');
    expect(mgmt).toBeDefined();
    expect(mgmt?.limit).toBe(100);
    expect(mgmt?.used).toBe(37.5);
    expect(mgmt?.remaining).toBe(62.5);
  });

  it('uses the account base URL when set', async () => {
    const urls: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      urls.push(String(input));
      return jsonResponse(fixture('openrouter-key.json'));
    };
    await openrouter.poll(
      account({ adapter_id: 'openrouter', base_url: 'https://gateway.example.com/api/v1' }),
      { apiKey: 'k' },
      { fetchImpl: fakeFetch, now: NOW },
    );
    expect(urls[0]).toBe('https://gateway.example.com/api/v1/key');
  });

  it('returns no snapshots for an unexpected payload and throws on auth error', async () => {
    const emptyFetch: typeof fetch = async () => jsonResponse({ data: {} });
    const empty = await openrouter.poll(
      account({ adapter_id: 'openrouter' }),
      { apiKey: 'k' },
      { fetchImpl: emptyFetch, now: NOW },
    );
    expect(empty).toEqual([]);

    const authFetch: typeof fetch = async () =>
      jsonResponse({ error: { message: 'No auth credentials found' } }, 401);
    await expect(
      openrouter.poll(account({ adapter_id: 'openrouter' }), { apiKey: 'bad' }, { fetchImpl: authFetch, now: NOW }),
    ).rejects.toThrow(/OpenRouter key 401/);
  });
});

describe('OpenAI admin poll (fixtures)', () => {
  it('sums today usage across pages and today costs only', async () => {
    const usageUrls: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/organization/usage/completions')) {
        usageUrls.push(url);
        if (url.includes('page=page_2')) return jsonResponse(fixture('openai-usage-page2.json'));
        return jsonResponse(fixture('openai-usage-page1.json'));
      }
      if (url.includes('/organization/costs')) return jsonResponse(fixture('openai-costs.json'));
      return jsonResponse({ error: 'unexpected' }, 404);
    };

    const snaps = await openai.poll(
      account({ adapter_id: 'openai' }),
      { adminKey: 'sk-admin-test' },
      { fetchImpl: fakeFetch, now: NOW },
    );

    expect(usageUrls).toHaveLength(2);
    expect(usageUrls[0]).toContain('bucket_width=1h');
    expect(usageUrls[0]).toContain('limit=24');
    expect(usageUrls[0]).toContain(`start_time=${DAY_START_SEC}`);
    expect(usageUrls[1]).toContain('page=page_2');

    const usage = snaps.find((s) => s.bucketKind === 'REQUESTS');
    expect(usage).toBeDefined();
    expect(usage?.windowKind).toBe('fixed_daily_utc');
    expect(usage?.used).toBe(7);
    expect(usage?.limit).toBeNull();
    expect(usage?.telemetrySource).toBe('LIVE_API');
    expect(usage?.rawMetadata?.inputTokens).toBe(2100);
    expect(usage?.rawMetadata?.outputTokens).toBe(550);

    const spend = snaps.find((s) => s.bucketKind === 'SPEND');
    expect(spend).toBeDefined();
    expect(spend?.used).toBe(0.5);
    expect(spend?.unit).toBe('USD');
  });

  it('returns nothing without an admin key and throws on admin auth error', async () => {
    const none = await openai.poll(account({ adapter_id: 'openai' }), { apiKey: 'sk-user' }, { now: NOW });
    expect(none).toEqual([]);

    const authFetch: typeof fetch = async () =>
      jsonResponse({ error: { message: 'Incorrect API key provided' } }, 401);
    await expect(
      openai.poll(account({ adapter_id: 'openai' }), { adminKey: 'sk-admin-bad' }, { fetchImpl: authFetch, now: NOW }),
    ).rejects.toThrow(/report streams failed/);
  });
});

describe('Cloudflare GraphQL poll (fixtures)', () => {
  it('sends the verified query and sums neurons', async () => {
    let sentBody: any = null;
    let sentAuth = '';
    const fakeFetch: typeof fetch = async (_input, init) => {
      sentAuth = String(((init?.headers || {}) as Record<string, string>).Authorization ?? '');
      sentBody = JSON.parse(String(init?.body ?? '{}'));
      return jsonResponse(fixture('cloudflare-neurons.json'));
    };
    const snaps = await cloudflare.poll(
      account({ adapter_id: 'cloudflare' }),
      { accountId: 'acct_demo', apiToken: 'cf-token' },
      { fetchImpl: fakeFetch, now: NOW },
    );
    expect(sentAuth).toBe('Bearer cf-token');
    expect(String(sentBody.query)).toContain('aiInferenceAdaptiveGroups');
    expect(String(sentBody.query)).toContain('totalNeurons');
    expect(sentBody.variables).toEqual({ accountTag: 'acct_demo', utcToday: '2026-12-22' });
    expect(snaps).toHaveLength(1);
    expect(snaps[0].used).toBe(1500);
    expect(snaps[0].remaining).toBe(8500);
    expect(snaps[0].status).toBe('OK');
  });

  it('keeps used null and marks GRAPHQL_ERROR when GraphQL returns errors', async () => {
    const fakeFetch: typeof fetch = async () => jsonResponse(fixture('cloudflare-errors.json'));
    const snaps = await cloudflare.poll(
      account({ adapter_id: 'cloudflare' }),
      { accountId: 'acct_demo', apiToken: 'cf-token' },
      { fetchImpl: fakeFetch, now: NOW },
    );
    expect(snaps).toHaveLength(1);
    expect(snaps[0].used).toBeNull();
    expect(snaps[0].status).toBe('GRAPHQL_ERROR');
    expect(snaps[0].rawMetadata?.graphqlEmpty).toBe(true);
  });

  it('throws a clear auth error on HTTP 403', async () => {
    const fakeFetch: typeof fetch = async () => jsonResponse({ success: false, errors: [] }, 403);
    await expect(
      cloudflare.poll(
        account({ adapter_id: 'cloudflare' }),
        { accountId: 'acct_demo', apiToken: 'bad-token' },
        { fetchImpl: fakeFetch, now: NOW },
      ),
    ).rejects.toThrow(/Cloudflare GraphQL auth 403/);
  });
});

describe('OpenCode usage poll (fixtures)', () => {
  it('polls usageEndpoint from config and maps rolling, weekly and monthly percentages', async () => {
    const fakeFetch: typeof fetch = async (input) => {
      expect(String(input)).toBe('https://opencode.ai/console/usage');
      return jsonResponse(fixture('opencode-usage.json'));
    };
    const snaps = await opencode.poll(
      account({
        adapter_id: 'opencode',
        key_type: 'go',
        config: { mode: 'go', usageEndpoint: 'https://opencode.ai/console/usage' },
      }),
      { apiKey: 'oc_sk_test' },
      { fetchImpl: fakeFetch, now: NOW },
    );

    expect(snaps).toHaveLength(3);
    const rolling = snaps.find((s) => s.windowKind === 'rolling_5h');
    expect(rolling?.limit).toBe(100);
    expect(rolling?.used).toBe(37);
    expect(rolling?.remaining).toBe(63);
    expect(rolling?.unit).toBe('%');
    expect(rolling?.resetAt).toBe(Date.parse('2026-12-22T15:00:00Z'));
    expect(rolling?.telemetrySource).toBe('LIVE_API');

    const weekly = snaps.find((s) => s.windowKind === 'weekly_monday_utc');
    expect(weekly?.used).toBe(12.5);
    expect(weekly?.remaining).toBe(87.5);
    expect(weekly?.resetAt).toBe(Date.parse('2026-12-28T00:00:00Z'));

    const monthly = snaps.find((s) => s.windowKind === 'monthly_cycle_day');
    expect(monthly?.used).toBe(64);
    expect(monthly?.remaining).toBe(36);
    expect(monthly?.resetAt).toBe(Date.parse('2027-01-01T00:00:00Z'));
  });

  it('still reads usageEndpoint saved as a secret on older accounts', async () => {
    const fakeFetch: typeof fetch = async () => jsonResponse(fixture('opencode-usage.json'));
    const snaps = await opencode.poll(
      account({ adapter_id: 'opencode', key_type: 'go', config: {} }),
      { apiKey: 'oc_sk_test', usageEndpoint: 'https://opencode.ai/console/usage' },
      { fetchImpl: fakeFetch, now: NOW },
    );
    expect(snaps).toHaveLength(3);
  });

  it('sums today export rows, including ISO timestamps, and skips earlier days', async () => {
    const fakeFetch: typeof fetch = async (input) => {
      expect(String(input)).toBe('https://opencode.ai/console/api/v2/usage/export');
      return jsonResponse(fixture('opencode-export.json'));
    };
    const snaps = await opencode.poll(
      account({
        adapter_id: 'opencode',
        key_type: 'go',
        config: { exportUrl: 'https://opencode.ai/console/api/v2/usage/export' },
      }),
      { apiKey: 'oc_sk_test' },
      { fetchImpl: fakeFetch, now: NOW },
    );
    const spend = snaps.find((s) => s.bucketKind === 'SPEND');
    expect(spend).toBeDefined();
    expect(spend?.used).toBe(0.2);
    expect(spend?.unit).toBe('USD');
  });

  it('throws on auth failure from the usage endpoint', async () => {
    const fakeFetch: typeof fetch = async () => jsonResponse({ error: 'unauthorized' }, 401);
    await expect(
      opencode.poll(
        account({ adapter_id: 'opencode', key_type: 'go', config: { usageEndpoint: 'https://opencode.ai/console/usage' } }),
        { apiKey: 'bad' },
        { fetchImpl: fakeFetch, now: NOW },
      ),
    ).rejects.toThrow(/OpenCode usage auth 401/);
  });
});

describe('Z.ai monitor poll (fixtures)', () => {
  it('reads real CREDIT_LIMIT and TIME_LIMIT entries with rawType, usage and remaining', async () => {
    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/api/monitor/usage/quota/limit')) return jsonResponse(fixture('zai-quota.json'));
      if (url.endsWith('/api/monitor/usage/model-usage')) return jsonResponse({ data: { list: [] } });
      return jsonResponse({ data: { list: [] } });
    };

    const snaps = await zai.poll(
      account({
        adapter_id: 'zai',
        key_type: 'coding',
        tier_preset: 'lite',
        config: { keyType: 'coding', tierPreset: 'lite', unofficialMonitor: true },
      }),
      { apiKey: 'zai-raw-key' },
      { fetchImpl: fakeFetch, now: NOW },
    );

    expect(snaps).toHaveLength(3);
    const fiveHour = snaps.find((s) => s.windowKind === 'rolling_5h');
    expect(fiveHour?.bucketKind).toBe('CREDITS');
    expect(fiveHour?.limit).toBe(2000);
    expect(fiveHour?.used).toBe(402);
    expect(fiveHour?.remaining).toBe(1597);
    expect(fiveHour?.unit).toBe('credits');
    expect(fiveHour?.resetAt).toBe(1788351145586);
    expect(fiveHour?.telemetrySource).toBe('LIVE_API');

    const weekly = snaps.find((s) => s.windowKind === 'weekly_monday_utc');
    expect(weekly?.limit).toBe(10000);
    expect(weekly?.used).toBe(5207);
    expect(weekly?.remaining).toBe(4792);

    const mcp = snaps.find((s) => s.bucketKind === 'REQUESTS');
    expect(mcp).toBeDefined();
    expect(mcp?.windowKind).toBe('monthly_cycle_day');
    expect(mcp?.limit).toBe(1000);
    expect(mcp?.used).toBe(42);
    expect(mcp?.remaining).toBe(958);
    expect(mcp?.unit).toBe('requests');
  });

  it('throws on a rejected key inside an HTTP 200 envelope', async () => {
    const fakeFetch: typeof fetch = async () => jsonResponse(fixture('zai-rejected.json'));
    await expect(
      zai.poll(
        account({ adapter_id: 'zai', key_type: 'coding', config: { unofficialMonitor: true } }),
        { apiKey: 'bad-key' },
        { fetchImpl: fakeFetch, now: NOW },
      ),
    ).rejects.toThrow(/Z.ai monitor error 1001: Invalid API key/);
  });

  it('still fails closed on unknown schema without limits', async () => {
    const fakeFetch: typeof fetch = async () => jsonResponse({ code: 200, success: true, data: { somethingElse: true } });
    const snaps = await zai.poll(
      account({ adapter_id: 'zai', key_type: 'coding', config: { unofficialMonitor: true } }),
      { apiKey: 'k' },
      { fetchImpl: fakeFetch, now: NOW },
    );
    expect(snaps).toEqual([]);
  });
});

it('rejects OpenAI truncated pagination and records scoped interval reports', async () => {
  const looping: typeof fetch = async () => jsonResponse({ data: [], has_more: true, next_page: 'same' });
  await expect(openai.poll(account({ adapter_id: 'openai' }), { adminKey: 'k' }, { now: NOW, fetchImpl: looping })).rejects.toThrow(/report streams failed/);
  const urls: string[] = [];
  const fake: typeof fetch = async input => {
    urls.push(String(input));
    return jsonResponse(fixture(String(input).includes('/costs') ? 'openai-costs.json' : 'openai-usage-page2.json'));
  };
  const snaps = await openai.poll(account({ adapter_id: 'openai', config: { projectId: 'proj_A' } }), { adminKey: 'k' }, { now: NOW, fetchImpl: fake });
  expect(urls.every(url => url.includes('project_ids=proj_A'))).toBe(true);
  expect(snaps.find(s => s.bucketKind === 'SPEND')?.reports?.[0]).toMatchObject({ metric: 'cost', unit: 'USD', complete: false });
});

it('paginates Anthropic usage and preserves decimal-cent cost reports', async () => {
  const { default: anthropic } = await import('../src/providers/adapters/anthropic');
  const fake: typeof fetch = async input => {
    const url = String(input);
    if (url.includes('cost_report')) return jsonResponse({ data: [{ starting_at: '2026-12-22T00:00:00Z', ending_at: '2026-12-23T00:00:00Z', results: [{ amount: '125.5', currency: 'USD' }] }], has_more: false });
    return jsonResponse({ data: [{ starting_at: '2026-12-22T00:00:00Z', ending_at: '2026-12-22T01:00:00Z', results: [{ input_tokens: 10, output_tokens: 5 }] }], has_more: !url.includes('page=next'), next_page: 'next' });
  };
  const snaps = await anthropic.poll(account({ adapter_id: 'anthropic' }), { adminKey: 'k' }, { now: NOW, fetchImpl: fake });
  expect(snaps[0].used).toBe(30);
  expect(snaps.find(s => s.bucketKind === 'SPEND')?.used).toBe(1.255);
});

it('polls OpenRouter management credits without a standard key', async () => {
  const snaps = await openrouter.poll(account({ adapter_id: 'openrouter' }), { managementKey: 'm' }, {
    now: NOW, fetchImpl: async input => {
      expect(String(input)).toContain('/credits');
      return jsonResponse(fixture('openrouter-credits.json'));
    },
  });
  expect(snaps[0].modelPattern).toBe('@management');
});
it('does not relabel OpenRouter lifetime usage as monthly usage', async () => {
  const snaps = await openrouter.poll(account({ adapter_id: 'openrouter' }), { apiKey: 'k' }, {
    now: NOW, fetchImpl: async () => jsonResponse({ data: { usage: 99, limit: 100 } }),
  });
  expect(snaps[0]).toMatchObject({ windowKind: 'manual', used: 99 });
  expect(snaps.some(s => s.reports?.length)).toBe(false);
});
it('marks partial Cloudflare GraphQL errors and ignores absent numeric headers', async () => {
  const payload = fixture('cloudflare-neurons.json');
  payload.errors = [{ message: 'partial' }];
  const snaps = await cloudflare.poll(account({ adapter_id: 'cloudflare' }), { accountId: 'a', apiToken: 't' }, { now: NOW, fetchImpl: async () => jsonResponse(payload) });
  expect(snaps[0].status).toBe('GRAPHQL_ERROR');
  expect(snaps[0].confidence).toBe('low');
  expect(cloudflare.parseResponseHeaders(new Headers(), 'm', 200)).toEqual([]);
});

it('keeps OpenAI costs when usage permissions fail', async () => {
  const snaps = await openai.poll(account({ adapter_id: 'openai' }), { adminKey: 'k' }, {
    now: NOW, fetchImpl: async input => String(input).includes('/costs') ? jsonResponse(fixture('openai-costs.json')) : jsonResponse({}, 403),
  });
  expect(snaps.find(s => s.bucketKind === 'REQUESTS')?.status).toBe('POLL_ERROR');
  expect(snaps.find(s => s.bucketKind === 'SPEND')?.used).toBe(0.5);
});

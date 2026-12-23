import { num, getHeader } from '../parsers/headers';
import { safeFetch } from '../../lib/safeFetch';
import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter, UsageNumbers } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { preset, snapshot, utcDateString, utcDayStart } from './common';
import { estimateNeurons } from '../../lib/pricing';

const GRAPHQL_QUERY = `query WorkersAiNeurons($accountTag: String!, $utcToday: Date!) {
  viewer {
    accounts(filter: { accountTag: $accountTag }) {
      aiInferenceAdaptiveGroups(filter: { date: $utcToday }, limit: 100) {
        count
        sum { totalNeurons }
      }
    }
  }
}`;

const cloudflare: ProviderAdapter = {
  id: 'cloudflare',
  displayName: 'Cloudflare Workers AI',
  category: 'cloud_subscription',
  description: 'Workers AI neuron tracking (daily 10,000 free) via GraphQL with local proxy fallback, plus per-model neuron rates.',
  defaultBaseUrl: 'https://api.cloudflare.com/client/v4',
  authType: 'cloudflare_token',
  telemetryModes: ['LIVE_API', 'PROXY_METER'],
  needsKey: true,
  docsHint:
    'Needs CLOUDFLARE_ACCOUNT_ID and a read-only API token with Account Analytics Read. Free allowance is 10,000 neurons/day, resets 00:00 UTC. If GraphQL returns an empty array [] the local proxy estimate is kept (never overwritten with 0).',
  credentialFields: [
    { key: 'apiKey', label: 'Inference API token (optional, proxy only)', type: 'password', help: 'Separate token authorized for Workers AI inference. Analytics polling keeps its read-only token.' },
    { key: 'accountId', label: 'Cloudflare Account ID', type: 'text', required: true },
    { key: 'apiToken', label: 'Read-only API token (Account Analytics Read)', type: 'password', required: true },
  ],
  configFields: [
    {
      key: 'neuronRates',
      label: 'Per-model neuron rates JSON (optional)',
      type: 'json',
      help: 'Object keyed by model substring: {"llama-3.1-8b":{"input":4119,"output":34868}} (neurons per 1M tokens).',
    },
  ],
  defaultLimitsPreset: [],
  buildDefaultPresets() {
    return [
      preset({
        label: 'Neurons / day (free allowance)',
        modelPattern: '*',
        bucketKind: 'NEURONS',
        windowKind: 'fixed_daily_utc',
        limit: 10000,
        unit: 'neurons',
        telemetrySource: 'LIVE_API',
        rawMetadata: { graphqlEmptyFallback: 'local estimate only when provider data is unavailable' },
      }),
      preset({
        label: 'Text generation RPM (300 default)',
        modelPattern: '*',
        bucketKind: 'REQUESTS',
        windowKind: 'rolling_1m',
        limit: 300,
        unit: 'requests',
        telemetrySource: 'PROXY_METER',
        rawMetadata: { note: '20 RPM paid-only standard / 50 RPM prepaid AI Gateway may apply' },
      }),
    ];
  },
  async poll(account, secrets, opts = {}) {
    const accountId = secrets.accountId?.trim();
    const apiToken = secrets.apiToken?.trim();
    if (!accountId || !apiToken) return [];
    const now = opts.now ?? Date.now();
    const fetchImpl = opts.fetchImpl || safeFetch;
    let status = 0;
    let json: any = null;
    let text = '';
    try {
      const res = await fetchImpl('https://api.cloudflare.com/client/v4/graphql', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          query: GRAPHQL_QUERY,
          variables: { accountTag: accountId, utcToday: utcDateString(now) },
        }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
      });
      status = res.status;
      text = await res.text();
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
    } catch (error: any) {
      throw new Error(`Cloudflare GraphQL network error: ${String(error?.message || error)}`);
    }
    if (status === 401 || status === 403) {
      throw new Error(`Cloudflare GraphQL auth ${status}: ${text.slice(0, 200)}`);
    }
    if (status < 200 || status >= 300) {
      throw new Error(`Cloudflare GraphQL ${status}: ${text.slice(0, 200)}`);
    }

    const accounts: any[] = Array.isArray(json?.data?.viewer?.accounts) ? json.data.viewer.accounts : [];
    const cfAccount = accounts[0];
    const groups: any[] | undefined = cfAccount?.aiInferenceAdaptiveGroups;
    const graphqlEmpty = !Array.isArray(groups) || groups.length === 0;
    const hasErrors = Array.isArray(json?.errors) && json.errors.length > 0;
    let graphqlNeurons: number | null = null;
    if (!graphqlEmpty) {
      graphqlNeurons = 0;
      for (const row of groups) {
        graphqlNeurons += Number(row?.sum?.totalNeurons ?? 0);
      }
    }
    // Empty array (or errors with empty data) must NOT overwrite local proxy neuron tracking with 0.
    return [
      snapshot({
        modelPattern: '*',
        bucketKind: 'NEURONS',
        windowKind: 'fixed_daily_utc',
        limit: 10000,
        used: graphqlEmpty ? null : graphqlNeurons,
        remaining: graphqlEmpty || graphqlNeurons == null ? null : Math.max(0, 10000 - graphqlNeurons),
        unit: 'neurons',
        telemetrySource: 'LIVE_API',
        confidence: graphqlEmpty || hasErrors ? 'low' : 'high',
        status: hasErrors ? 'GRAPHQL_ERROR' : graphqlEmpty ? 'GRAPHQL_EMPTY_OR_DELAYED' : 'OK',
        rawMetadata: {
          graphqlEmpty,
          graphqlNeurons,
          day: utcDateString(now),
          dayStartUtc: utcDayStart(now),
          errors: json?.errors ?? null,
        },
      }),
    ];
  },
  parseResponseHeaders(headers, model, _status): ParsedLimitSignal[] {
    const limit = num(getHeader(headers, 'x-ratelimit-limit'));
    const remaining = num(getHeader(headers, 'x-ratelimit-remaining'));
    if (limit == null && remaining == null) return [];
    return [
      {
        bucketKind: 'REQUESTS',
        modelPattern: model || '*',
        windowKind: 'rolling_1m',
        limit: limit,
        remaining: remaining,
        used: limit != null && remaining != null ? Math.max(0, limit - remaining) : null,
        unit: 'requests',
      },
    ];
  },
  estimateNeurons(usage: UsageNumbers, model: string, account) {
    const rates = account.config?.neuronRates;
    return estimateNeurons(
      usage,
      model,
      rates && typeof rates === 'object' ? rates : undefined,
    );
  },
  classifyError(status, body, headers) {
    return classifyGeneric(status, body, headers, 'cloudflare');
  },
};

export default cloudflare;

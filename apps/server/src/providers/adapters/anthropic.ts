import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { getHeader, num } from '../parsers/headers';
import { parseResetTime } from '../parsers/duration';
import { fetchJson, preset, snapshot } from './common';

const anthropic: ProviderAdapter = {
  id: 'anthropic',
  displayName: 'Anthropic / Claude',
  category: 'api',
  description: 'Claude API with LIVE_HEADER limits (RPM, input TPM, output TPM), cache-read tracking, and optional Admin usage sync.',
  defaultBaseUrl: 'https://api.anthropic.com',
  authType: 'x_api_key',
  telemetryModes: ['LIVE_HEADER', 'LIVE_API', 'PROXY_METER'],
  needsKey: true,
  docsHint:
    'Proxy needs a standard API key (x-api-key). Optional Admin key (sk-ant-admin-...) can read the usage report. Rate limits are rounded to the nearest 1,000 by Anthropic.',
  credentialFields: [
    { key: 'apiKey', label: 'API key', type: 'password', placeholder: 'sk-ant-api03-...' },
    {
      key: 'adminKey',
      label: 'Admin API key (optional)',
      type: 'password',
      placeholder: 'sk-ant-admin01-...',
      help: 'Organization Admin key for the usage report.',
    },
  ],
  configFields: [],
  defaultLimitsPreset: [
    preset({
      label: 'Requests / min',
      modelPattern: '*',
      bucketKind: 'REQUESTS',
      windowKind: 'rolling_1m',
      telemetrySource: 'LIVE_HEADER',
      unit: 'requests',
      rawMetadata: { placeholder: true },
    }),
    preset({
      label: 'Input tokens / min',
      modelPattern: '*',
      bucketKind: 'TOKENS',
      windowKind: 'rolling_1m',
      telemetrySource: 'LIVE_HEADER',
      unit: 'input_tokens',
      rawMetadata: { placeholder: true },
    }),
    preset({
      label: 'Output tokens / min',
      modelPattern: '*',
      bucketKind: 'TOKENS',
      windowKind: 'rolling_1m',
      telemetrySource: 'LIVE_HEADER',
      unit: 'output_tokens',
      rawMetadata: { placeholder: true },
    }),
  ],
  async poll(account, secrets, opts = {}) {
    const adminKey = secrets.adminKey?.trim();
    if (!adminKey) return [];
    const now = opts.now ?? Date.now();
    const dayStart = Math.floor(now / 86_400_000) * 86_400_000;
    const monthStart = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1);
    async function pages(path: string, start: number, width: string) {
      const buckets: any[] = [];
      let page = '';
      for (let i = 0; i < 100; i++) {
        const url = 'https://api.anthropic.com/v1/organizations/' + path +
          '?starting_at=' + encodeURIComponent(new Date(start).toISOString()) +
          '&ending_at=' + encodeURIComponent(new Date(now).toISOString()) +
          '&bucket_width=' + width + '&limit=31' + (page ? '&page=' + encodeURIComponent(page) : '');
        const res = await fetchJson(url, { headers: { 'x-api-key': adminKey!, 'anthropic-version': '2023-06-01' } }, opts);
        if (!res.ok) throw new Error('Anthropic admin report HTTP ' + res.status);
        if (!Array.isArray(res.json?.data)) throw new Error('Anthropic malformed report');
        buckets.push(...res.json.data);
        if (!res.json.has_more) return buckets;
        if (!res.json.next_page || res.json.next_page === page) throw new Error('Anthropic invalid pagination');
        page = String(res.json.next_page);
      }
      throw new Error('Anthropic pagination limit exceeded');
    }
    const usageBuckets = await pages('usage_report/messages', dayStart, '1h');
    let inputTokens = 0;
    let outputTokens = 0;
    let cacheRead = 0;
    let cacheWrite = 0;
    for (const bucket of usageBuckets) {
      const bucketStart = Date.parse(bucket?.starting_at || '') || 0;
      for (const row of bucket?.results ?? []) {
        if (bucketStart && bucketStart < dayStart) continue;
        inputTokens += Number(row?.uncached_input_tokens || row?.input_tokens || 0);
        outputTokens += Number(row?.output_tokens || 0);
        cacheRead += Number(row?.cache_read_input_tokens || 0);
        cacheWrite += Number(row?.cache_creation_input_tokens || 0);
      }
    }
    const out: NormalizedSnapshot[] = [
      snapshot({
        modelPattern: '*',
        bucketKind: 'TOKENS',
        windowKind: 'fixed_daily_utc',
        limit: null,
        used: inputTokens + outputTokens + cacheRead + cacheWrite,
        unit: 'tokens',
        telemetrySource: 'LIVE_API',
        confidence: 'high',
        reports: usageBuckets.flatMap(bucket => {
          const startAt = Date.parse(bucket.starting_at);
          const endAt = Math.min(Date.parse(bucket.ending_at), now);
          if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) throw new Error('Anthropic invalid bucket interval');
          return [{ stream: 'anthropic.messages', metric: 'tokens' as const, unit: 'tokens', startAt, endAt,
            value: (bucket.results || []).reduce((n: number, r: any) => n + Number(r.uncached_input_tokens ?? r.input_tokens ?? 0) + Number(r.output_tokens || 0) + Number(r.cache_read_input_tokens || 0) + Number(r.cache_creation_input_tokens || 0), 0),
            observedAt: now, complete: false, revision: String(now) }];
        }),
        rawMetadata: {
          source: 'usage_report/messages',
          inputTokens,
          outputTokens,
          cachedTokens: cacheRead,
          cacheWriteTokens: cacheWrite,
        },
      }),
    ];
    // Independent cost stream: keep usage even if this credential cannot read costs.
    try {
      const costs = await pages('cost_report', monthStart, '1d');
      const reports = costs.map(bucket => {
        const startAt = Date.parse(bucket.starting_at);
        const endAt = Math.min(Date.parse(bucket.ending_at), now);
        if ((bucket.results || []).some((r: any) => String(r.currency || 'USD').toUpperCase() !== 'USD')) throw new Error('Unsupported cost currency');
        return { stream: 'anthropic.costs', metric: 'cost' as const, unit: 'USD', startAt, endAt,
          // Legacy cost_report amounts are decimal cents.
          value: (bucket.results || []).reduce((n: number, r: any) => n + Number(r.amount || 0) / 100, 0),
          observedAt: now, complete: false, revision: String(now) };
      });
      out.push(snapshot({ modelPattern: '*', bucketKind: 'SPEND', windowKind: 'fixed_daily_utc', unit: 'USD',
        used: reports.filter(r => r.startAt >= dayStart).reduce((n, r) => n + r.value, 0),
        telemetrySource: 'LIVE_API', reports, rawMetadata: { source: 'cost_report', reportingLag: true } }));
    } catch {
      out[0].rawMetadata = { ...out[0].rawMetadata, costStatus: 'unavailable' };
    }
    return out;
  },
  parseResponseHeaders(headers, _model, _status): ParsedLimitSignal[] {
    const signals: ParsedLimitSignal[] = [];
    const meta = { roundedTo: 1000, source: 'anthropic-ratelimit-*' };
    const reqLimit = num(getHeader(headers, 'anthropic-ratelimit-requests-limit'));
    const reqRemaining = num(getHeader(headers, 'anthropic-ratelimit-requests-remaining'));
    const reqReset = parseResetTime(getHeader(headers, 'anthropic-ratelimit-requests-reset'));
    if (reqLimit != null || reqRemaining != null) {
      signals.push({
        bucketKind: 'REQUESTS',
        modelPattern: '*',
        windowKind: 'rolling_1m',
        limit: reqLimit,
        remaining: reqRemaining,
        used: reqLimit != null && reqRemaining != null ? Math.max(0, reqLimit - reqRemaining) : null,
        resetAt: reqReset,
        unit: 'requests',
        meta,
      });
    }

    const inputLimit = num(getHeader(headers, 'anthropic-ratelimit-input-tokens-limit'));
    const inputRemaining = num(getHeader(headers, 'anthropic-ratelimit-input-tokens-remaining'));
    const inputReset = parseResetTime(getHeader(headers, 'anthropic-ratelimit-input-tokens-reset'));
    if (inputLimit != null || inputRemaining != null) {
      signals.push({
        bucketKind: 'TOKENS',
        modelPattern: '*',
        windowKind: 'rolling_1m',
        limit: inputLimit,
        remaining: inputRemaining,
        used: inputLimit != null && inputRemaining != null ? Math.max(0, inputLimit - inputRemaining) : null,
        resetAt: inputReset,
        unit: 'input_tokens',
        meta,
      });
    }

    const outputLimit = num(getHeader(headers, 'anthropic-ratelimit-output-tokens-limit'));
    const outputRemaining = num(getHeader(headers, 'anthropic-ratelimit-output-tokens-remaining'));
    const outputReset = parseResetTime(getHeader(headers, 'anthropic-ratelimit-output-tokens-reset'));
    if (outputLimit != null || outputRemaining != null) {
      signals.push({
        bucketKind: 'TOKENS',
        modelPattern: '*',
        windowKind: 'rolling_1m',
        limit: outputLimit,
        remaining: outputRemaining,
        used: outputLimit != null && outputRemaining != null ? Math.max(0, outputLimit - outputRemaining) : null,
        resetAt: outputReset,
        unit: 'output_tokens',
        meta,
      });
    }

    // Combined tokens header exists on some accounts. Keep it as a separate bucket only if no split headers exist.
    if (inputLimit == null && inputRemaining == null && outputLimit == null && outputRemaining == null) {
      const limit = num(getHeader(headers, 'anthropic-ratelimit-tokens-limit'));
      const remaining = num(getHeader(headers, 'anthropic-ratelimit-tokens-remaining'));
      const reset = parseResetTime(getHeader(headers, 'anthropic-ratelimit-tokens-reset'));
      if (limit != null || remaining != null) {
        signals.push({
          bucketKind: 'TOKENS',
          modelPattern: '*',
          windowKind: 'rolling_1m',
          limit,
          remaining,
          used: limit != null && remaining != null ? Math.max(0, limit - remaining) : null,
          resetAt: reset,
          unit: 'tokens',
          meta,
        });
      }
    }
    return signals;
  },
  classifyError(status, body, headers) {
    const generic = classifyGeneric(status, body, headers, 'anthropic');
    const text = JSON.stringify(body ?? '').toLowerCase();
    if (/enforced_spend_limit_reached/.test(text)) {
      return { ...generic, class: 'billing', retryable: false, accountActionRequired: true };
    }
    if (status === 429 && /acceleration/.test(text)) {
      return { ...generic, class: 'ramp_limit', retryable: true, accountActionRequired: false };
    }
    if (status === 529 || /overloaded_error/.test(text)) {
      return { ...generic, class: 'overload', retryable: true, accountActionRequired: false };
    }
    return generic;
  },
};

export default anthropic;

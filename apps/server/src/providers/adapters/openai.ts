import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { getHeader, num } from '../parsers/headers';
import { parseResetTime } from '../parsers/duration';
import { bearer, fetchJson, preset, snapshot, utcDayStart } from './common';

async function fetchAllPages(
  baseUrl: string,
  path: string,
  adminKey: string,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number },
  maxPages = 10,
): Promise<any[]> {
  const pages: any[] = [];
  let page: string | null = null;
  for (let i = 0; i < maxPages; i += 1) {
    const url = `${baseUrl}${path}${page ? `${path.includes('?') ? '&' : '?'}page=${encodeURIComponent(page)}` : ''}`;
    const res = await fetchJson(url, { headers: bearer(adminKey) }, opts);
    if (!res.ok) {
      throw new Error(`OpenAI admin API ${res.status}: ${res.text.slice(0, 300)}`);
    }
    pages.push(res.json);
    if (!res.json || !Array.isArray(res.json.data)) throw new Error('OpenAI admin API malformed report');
    if (!res.json.has_more) return pages;
    if (!res.json.next_page || res.json.next_page === page) throw new Error('OpenAI admin API invalid pagination');
    page = String(res.json.next_page);
  }
  throw new Error('OpenAI admin API pagination limit exceeded; report is incomplete');
}

const openai: ProviderAdapter = {
  id: 'openai',
  displayName: 'OpenAI',
  category: 'api',
  description: 'OpenAI API with LIVE_HEADER rate-limit capture, optional Admin usage + cost polling, and a manual ChatGPT Plus / Codex bucket.',
  defaultBaseUrl: 'https://api.openai.com/v1',
  authType: 'bearer',
  telemetryModes: ['LIVE_HEADER', 'LIVE_API', 'MANUAL'],
  needsKey: true,
  docsHint:
    'Proxy needs a standard API key (LIVE_HEADER). Admin usage/costs need an organization Admin key (read-only). ChatGPT Plus / Codex is a manual check-in bucket.',
  credentialFields: [
    { key: 'apiKey', label: 'API key', type: 'password', placeholder: 'sk-...', help: 'Used by the logging proxy.' },
    {
      key: 'adminKey',
      label: 'Admin API key (optional)',
      type: 'password',
      placeholder: 'sk-admin-...',
      help: 'Organization Admin key for /v1/organization/usage/completions and /costs.',
    },
  ],
  configFields: [
    { key: 'projectId', label: 'Project ID filter (optional)', type: 'text' },
    { key: 'chatgptPlus', label: 'Track ChatGPT Plus / Codex (manual 5h window)', type: 'boolean', default: false },
  ],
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
      label: 'Tokens / min',
      modelPattern: '*',
      bucketKind: 'TOKENS',
      windowKind: 'rolling_1m',
      telemetrySource: 'LIVE_HEADER',
      unit: 'tokens',
      rawMetadata: { placeholder: true },
    }),
  ],
  buildDefaultPresets(account) {
    const list = [...openai.defaultLimitsPreset];
    if (account.config?.chatgptPlus) {
      list.push(
        preset({
          label: 'ChatGPT Plus / Codex (5h window)',
          modelPattern: 'chatgpt-web',
          bucketKind: 'REQUESTS',
          windowKind: 'rolling_5h',
          limit: 100,
          unit: '%',
          telemetrySource: 'MANUAL',
          resetRule: { type: 'rolling_5h', fromFirstUse: true },
        }),
      );
    }
    return list;
  },
  async poll(account, secrets, opts = {}) {
    const adminKey = secrets.adminKey?.trim();
    if (!adminKey) return [];
    const now = opts.now ?? Date.now();
    const dayStart = utcDayStart(now);
    const startTime = Math.floor(dayStart / 1000);
    const base = 'https://api.openai.com/v1';
    const out: NormalizedSnapshot[] = [];
    const projectFilter = account.config.projectId ? '&project_ids=' + encodeURIComponent(String(account.config.projectId)) : '';
    const monthStart = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1);

    try {
    const usagePages = await fetchAllPages(
      base,
      // 24 hourly buckets from 00:00 UTC cover the whole UTC day, including the current partial hour.
      `/organization/usage/completions?bucket_width=1h&limit=24&start_time=${startTime}&end_time=${Math.floor(now / 1000)}${projectFilter}`,
      adminKey,
      opts,
    );
    let requests = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    for (const page of usagePages) {
      for (const bucket of page?.data ?? []) {
        const bucketStartMs = Number(bucket?.start_time || 0) * 1000;
        if (bucketStartMs < dayStart) continue;
        for (const row of bucket?.results ?? []) {
          requests += Number(row?.num_model_requests || 0);
          inputTokens += Number(row?.input_tokens || 0);
          outputTokens += Number(row?.output_tokens || 0);
        }
      }
    }
    out.push(
      snapshot({
        modelPattern: '*',
        bucketKind: 'REQUESTS',
        windowKind: 'fixed_daily_utc',
        limit: null,
        used: requests,
        unit: 'requests',
        telemetrySource: 'LIVE_API',
        confidence: 'high',
        rawMetadata: { source: 'organization/usage/completions', inputTokens, outputTokens, coverage: 'completions only' },
        reports: usagePages.flatMap(page => page.data).filter(bucket => Number(bucket.start_time) * 1000 >= dayStart).flatMap(bucket => {
          const startAt = Number(bucket.start_time) * 1000;
          const endAt = Math.min(Number(bucket.end_time) * 1000, now);
          if (endAt <= startAt) return [];
          const results = bucket.results || [];
          return [
            { stream: 'openai.completions', metric: 'requests' as const, unit: 'requests', value: results.reduce((n: number, r: any) => n + Number(r.num_model_requests || 0), 0) },
            { stream: 'openai.completions', metric: 'tokens' as const, unit: 'tokens', value: results.reduce((n: number, r: any) => n + Number(r.input_tokens || 0) + Number(r.output_tokens || 0), 0) },
          ].map(report => ({ ...report, startAt, endAt, observedAt: now, complete: false, revision: String(now) }));
        }),
      }),
    );

    } catch (error) {

      out.push(snapshot({ modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'fixed_daily_utc',
        telemetrySource: 'LIVE_API', status: 'POLL_ERROR', rawMetadata: { source: 'organization/usage/completions' } }));
    }
    try {
    const costPages = await fetchAllPages(
      base,
      `/organization/costs?bucket_width=1d&limit=7&start_time=${Math.floor(monthStart / 1000)}&end_time=${Math.floor(now / 1000)}${projectFilter}`,
      adminKey,
      opts,
    );
    let costUsd = 0;
    for (const page of costPages) {
      for (const bucket of page?.data ?? []) {
        const bucketStartMs = Number(bucket?.start_time || 0) * 1000;
        if (bucketStartMs < dayStart) continue;
        for (const row of bucket?.results ?? []) {
          costUsd += Number(row?.amount?.value || 0);
        }
      }
    }
    out.push(
      snapshot({
        modelPattern: '*',
        bucketKind: 'SPEND',
        windowKind: 'fixed_daily_utc',
        limit: null,
        used: Number(costUsd.toFixed(6)),
        unit: 'USD',
        telemetrySource: 'LIVE_API',
        confidence: 'high',
        rawMetadata: { source: 'organization/costs', reportingLag: true },
        reports: costPages.flatMap(page => page.data).filter(bucket => Number(bucket.start_time) * 1000 >= monthStart).flatMap(bucket => {
          const startAt = Number(bucket.start_time) * 1000;
          const endAt = Math.min(Number(bucket.end_time) * 1000, now);
          if (endAt <= startAt) return [];
          if ((bucket.results || []).some((r: any) => String(r.amount?.currency || 'usd').toLowerCase() !== 'usd')) throw new Error('OpenAI cost currency is not USD');
          return [{ stream: 'openai.costs', metric: 'cost' as const, unit: 'USD', startAt, endAt,
            value: (bucket.results || []).reduce((n: number, r: any) => n + Number(r.amount?.value || 0), 0),
            observedAt: now, complete: false, revision: String(now) }];
        }),
      }),
    );
    } catch (error) {

      out.push(snapshot({ modelPattern: '*', bucketKind: 'SPEND', windowKind: 'fixed_daily_utc',
        telemetrySource: 'LIVE_API', status: 'POLL_ERROR', rawMetadata: { source: 'organization/costs' } }));
    }
    if (out.every(s => s.status === 'POLL_ERROR')) throw new Error('OpenAI admin API report streams failed');
    return out;
  },
  parseResponseHeaders(headers, _model, _status) {
    const signals: ParsedLimitSignal[] = [];
    const limitReq = num(getHeader(headers, 'x-ratelimit-limit-requests'));
    const remainingReq = num(getHeader(headers, 'x-ratelimit-remaining-requests'));
    const resetReq = parseResetTime(getHeader(headers, 'x-ratelimit-reset-requests'));
    if (limitReq != null || remainingReq != null) {
      signals.push({
        bucketKind: 'REQUESTS',
        modelPattern: '*',
        windowKind: 'rolling_1m',
        limit: limitReq,
        remaining: remainingReq,
        used: limitReq != null && remainingReq != null ? Math.max(0, limitReq - remainingReq) : null,
        resetAt: resetReq,
        unit: 'requests',
        meta: { source: 'x-ratelimit-*' },
      });
    }
    const limitTok = num(getHeader(headers, 'x-ratelimit-limit-tokens'));
    const remainingTok = num(getHeader(headers, 'x-ratelimit-remaining-tokens'));
    const resetTok = parseResetTime(getHeader(headers, 'x-ratelimit-reset-tokens'));
    if (limitTok != null || remainingTok != null) {
      signals.push({
        bucketKind: 'TOKENS',
        modelPattern: '*',
        windowKind: 'rolling_1m',
        limit: limitTok,
        remaining: remainingTok,
        used: limitTok != null && remainingTok != null ? Math.max(0, limitTok - remainingTok) : null,
        resetAt: resetTok,
        unit: 'tokens',
      });
    }
    // Project-scoped token limits (separate bucket).
    const limitProject = num(
      getHeader(headers, 'x-ratelimit-limit-project-tokens') ?? getHeader(headers, 'x-ratelimit-project-limit-tokens'),
    );
    const remainingProject = num(
      getHeader(headers, 'x-ratelimit-remaining-project-tokens') ??
        getHeader(headers, 'x-ratelimit-project-remaining-tokens'),
    );
    const resetProject = parseResetTime(
      getHeader(headers, 'x-ratelimit-reset-project-tokens') ?? getHeader(headers, 'x-ratelimit-project-reset-tokens'),
    );
    if (limitProject != null || remainingProject != null) {
      signals.push({
        bucketKind: 'TOKENS',
        modelPattern: '@project',
        windowKind: 'rolling_1m',
        limit: limitProject,
        remaining: remainingProject,
        used:
          limitProject != null && remainingProject != null ? Math.max(0, limitProject - remainingProject) : null,
        resetAt: resetProject,
        unit: 'tokens',
        meta: { projectScoped: true },
      });
    }
    return signals;
  },
  classifyError(status, body, headers) {
    const generic = classifyGeneric(status, body, headers, 'openai');
    const text = JSON.stringify(body ?? '').toLowerCase();
    if (status === 429 && /slow_down/.test(text)) {
      return { ...generic, class: 'ramp_limit', retryable: true, accountActionRequired: false };
    }
    if (status === 503 && /server_is_overloaded/.test(text)) {
      return { ...generic, class: 'overload' };
    }
    return generic;
  },
};

export default openai;

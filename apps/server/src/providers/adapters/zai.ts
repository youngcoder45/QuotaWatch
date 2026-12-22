import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter, TelemetryMode } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { getHeader, num } from '../parsers/headers';
import { parseResetTime } from '../parsers/duration';
import { fetchJson, firstNumber, preset, snapshot } from './common';

type ZaiKeyType = 'coding' | 'standard' | 'compatible';

const BASE_URLS: Record<ZaiKeyType, string> = {
  coding: 'https://api.z.ai/api/coding/paas/v4',
  standard: 'https://api.z.ai/api/paas/v4',
  compatible: 'https://api.z.ai/api/paas/v4',
};

const TIER_POOLS: Record<string, { fiveHour: number; weekly: number }> = {
  lite: { fiveHour: 2000, weekly: 10000 },
  pro: { fiveHour: 12000, weekly: 60000 },
  max: { fiveHour: 28000, weekly: 140000 },
  team: { fiveHour: 28000, weekly: 140000 },
};

function keyTypeOf(account: { key_type?: string | null; config?: Record<string, any> }): ZaiKeyType {
  const raw = String(account.key_type || account.config?.keyType || 'coding').toLowerCase();
  if (raw === 'standard' || raw === 'compatible') return raw;
  return 'coding';
}

function tierOf(account: { tier_preset?: string | null; config?: Record<string, any> }): string {
  const raw = String(account.tier_preset || account.config?.tierPreset || 'lite').toLowerCase();
  return TIER_POOLS[raw] ? raw : 'lite';
}

const zai: ProviderAdapter = {
  id: 'zai',
  displayName: 'Z.ai / GLM',
  category: 'coding_plan',
  description: 'Z.ai Coding Plan vs Standard API with separate base URLs, raw Authorization keys and a best-effort (unofficial) quota poller.',
  defaultBaseUrl: 'https://api.z.ai/api/coding/paas/v4',
  authType: 'raw_header',
  telemetryModes: ['LIVE_API', 'LIVE_HEADER', 'PROXY_METER'],
  needsKey: true,
  docsHint:
    'Choose the key type carefully: Coding Plan keys use api.z.ai/api/coding/paas/v4; Standard keys use /api/paas/v4. Z.ai expects "Authorization: <key>" with NO "Bearer " prefix. The quota monitor endpoint is UNOFFICIAL/BEST-EFFORT and fails closed if its schema changes.',
  credentialFields: [
    {
      key: 'config.keyType',
      label: 'Key type',
      type: 'select',
      options: [
        { value: 'coding', label: 'Coding Plan — /api/coding/paas/v4' },
        { value: 'standard', label: 'Standard API — /api/paas/v4' },
        { value: 'compatible', label: 'Compatible (legacy) — /api/paas/v4' },
      ],
      help: 'A Standard key will not work with Coding Plan tracking. The base URL follows this choice.',
    },
    {
      key: 'config.tierPreset',
      label: 'Plan tier',
      type: 'select',
      options: [
        { value: 'lite', label: 'Lite — 2K/5h · 10K/7d' },
        { value: 'pro', label: 'Pro — 12K/5h · 60K/7d' },
        { value: 'max', label: 'Max — 28K/5h · 140K/7d' },
        { value: 'team', label: 'Team — 28K/5h · 140K/7d (shared)' },
      ],
    },
    { key: 'apiKey', label: 'API key', type: 'password', help: 'Sent as raw Authorization header (no Bearer prefix).' },
  ],
  configFields: [
    { key: 'unofficialMonitor', label: 'Use first-party usage poller (UNOFFICIAL/BEST-EFFORT)', type: 'boolean', default: true },
    { key: 'offPeakMultiplier', label: 'Off-peak multiplier note (e.g. 0.67)', type: 'number', default: 0.67 },
  ],
  defaultLimitsPreset: [],
  buildDefaultPresets(account) {
    const tier = TIER_POOLS[tierOf(account)];
    return [
      preset({
        label: 'Coding Plan credits — 5h window',
        modelPattern: '*',
        bucketKind: 'CREDITS',
        windowKind: 'rolling_5h',
        limit: tier.fiveHour,
        unit: 'credits',
        telemetrySource: 'LIVE_API',
        rawMetadata: { tier: tierOf(account), offPeakMultiplier: account.config?.offPeakMultiplier ?? 0.67, unofficialNote: 'Preset pool; edit if your plan differs. Plan credits come from the live poller, not proxy USD cost.' },
      }),
      preset({
        label: 'Coding Plan credits — 7d window',
        modelPattern: '*',
        bucketKind: 'CREDITS',
        windowKind: 'weekly_monday_utc',
        limit: tier.weekly,
        unit: 'credits',
        telemetrySource: 'LIVE_API',
        rawMetadata: { tier: tierOf(account), offPeakMultiplier: account.config?.offPeakMultiplier ?? 0.67 },
      }),
      preset({
        label: 'In-flight concurrency',
        modelPattern: '*',
        bucketKind: 'CONCURRENCY',
        windowKind: 'rolling_1m',
        limit: 5,
        unit: 'requests',
        telemetrySource: 'PROXY_METER',
      }),
    ];
  },
  resolveBaseUrl(account) {
    return BASE_URLS[keyTypeOf(account)];
  },
  async poll(account, secrets, opts = {}) {
    const key = secrets.apiKey?.trim();
    if (!key) return [];
    if (account.config?.unofficialMonitor === false) return [];
    const origin = new URL(zai.resolveBaseUrl!(account)).origin;
    const headers = { Authorization: key, 'User-Agent': 'quotawatch/1.0' };
    const now = opts.now ?? Date.now();

    // Best-effort endpoints. Any schema drift fails closed (returns no snapshots).
    const limitRes = await fetchJson(`${origin}/api/monitor/usage/quota/limit`, { headers }, { ...opts, timeoutMs: opts.timeoutMs ?? 8000 });
    if (limitRes.status === 401 || limitRes.status === 403) {
      throw new Error(`Z.ai monitor auth ${limitRes.status}: ${limitRes.text.slice(0, 200)}`);
    }
    if (!limitRes.ok) return [];
    const json = limitRes.json;
    // The monitor endpoint answers HTTP 200 even for a rejected key. The envelope decides success.
    const codeText = json?.code != null ? String(json.code) : '';
    const envelopeOk = json != null && json.success !== false && (codeText === '' || codeText === '200' || codeText === '0');
    if (!envelopeOk) {
      const msg = String(json?.msg || json?.message || 'request failed');
      throw new Error(`Z.ai monitor error ${codeText || 'unknown'}: ${msg}`);
    }
    const rawLimits: any[] | undefined = Array.isArray(json?.data?.limits)
      ? json.data.limits
      : Array.isArray(json?.limits)
        ? json.limits
        : undefined;
    if (!rawLimits) return []; // schema drift: fail closed safely

    // Enrich metadata from other unofficial endpoints when available. Ignore failures.
    let modelUsageCount: number | null = null;
    let toolUsageCount: number | null = null;
    try {
      const mres = await fetchJson(`${origin}/api/monitor/usage/model-usage`, { headers }, { ...opts, timeoutMs: 5000 });
      const list = mres.json?.data?.list ?? mres.json?.data?.usageDetails ?? mres.json?.data;
      if (Array.isArray(list)) modelUsageCount = list.length;
    } catch {
      /* ignore */
    }
    try {
      const tres = await fetchJson(`${origin}/api/monitor/usage/tool-usage`, { headers }, { ...opts, timeoutMs: 5000 });
      const list = tres.json?.data?.list ?? tres.json?.data;
      if (Array.isArray(list)) toolUsageCount = list.length;
    } catch {
      /* ignore */
    }

    const out: NormalizedSnapshot[] = [];
    for (const entry of rawLimits) {
      if (!entry || typeof entry !== 'object') continue;
      // Real responses use rawType (TOKENS_LIMIT, CREDIT_LIMIT, TIME_LIMIT); type may be a human label.
      const type = String(entry.rawType ?? entry.type ?? entry.limitType ?? entry.name ?? '').toUpperCase();
      const percentage = firstNumber(entry.percentage, entry.usedPercentage, entry.percent);
      const currentValue = firstNumber(entry.currentValue, entry.used, entry.value);
      // In real responses, `usage` is the total quota and `currentValue` is the amount used.
      const limitValue = firstNumber(entry.limit, entry.total, entry.maxValue, entry.quota, entry.usage);
      const serverRemaining = firstNumber(entry.remaining);
      const resetAt = parseResetTime(
        entry.resetTime ?? entry.resetsAt ?? entry.reset_at ?? entry.nextResetTime ?? entry.resetTimestamp,
        now,
      );
      const bucketKind = type.includes('CREDIT') ? 'CREDITS' : type.includes('TIME') ? 'REQUESTS' : 'TOKENS';
      // unit 3 = 5-hour window, 6 = weekly window, 5 = monthly window. Fall back to reset time.
      const unitCode = firstNumber(entry.unit);
      const windowKind =
        unitCode === 3
          ? 'rolling_5h'
          : unitCode === 6
            ? 'weekly_monday_utc'
            : unitCode === 5 || type.includes('TIME')
              ? 'monthly_cycle_day'
              : resetAt != null && resetAt - now > 36 * 3600_000
                ? 'weekly_monday_utc'
                : 'rolling_5h';

      let limit: number | null = limitValue;
      let used: number | null = currentValue;
      let unit = bucketKind === 'REQUESTS' ? 'requests' : bucketKind === 'CREDITS' ? 'credits' : 'tokens';
      if (limit == null && percentage != null) {
        limit = 100;
        used = percentage;
        unit = '%';
      } else if (used == null && limit != null && percentage != null) {
        used = (percentage / 100) * limit;
      }
      let remaining = limit != null && used != null ? Math.max(0, limit - used) : null;
      if (remaining != null && serverRemaining != null && unit !== '%') remaining = serverRemaining;
      if (limit == null && used == null && percentage == null) continue;

      out.push(
        snapshot({
          modelPattern: '*',
          bucketKind,
          windowKind,
          limit,
          used,
          remaining,
          resetAt,
          unit,
          telemetrySource: 'LIVE_API' as TelemetryMode,
          confidence: 'low',
          rawMetadata: {
            source: 'UNOFFICIAL/BEST-EFFORT /api/monitor/usage/quota/limit',
            type: type || 'UNKNOWN',
            rawType: entry.rawType ?? null,
            percentage,
            currentValue,
            usage: entry.usage ?? null,
            remaining: serverRemaining,
            usageDetails: entry.usageDetails ?? null,
            modelUsageCount,
            toolUsageCount,
          },
        }),
      );
    }
    return out;
  },
  parseResponseHeaders(headers, model, _status): ParsedLimitSignal[] {
    const limit = num(getHeader(headers, 'x-ratelimit-limit'));
    const remaining = num(getHeader(headers, 'x-ratelimit-remaining'));
    const resetAt = parseResetTime(getHeader(headers, 'x-ratelimit-reset'));
    if (limit == null && remaining == null) return [];
    return [
      {
        bucketKind: 'REQUESTS',
        modelPattern: model || '*',
        windowKind: 'rolling_1m',
        limit,
        remaining,
        used: limit != null && remaining != null ? Math.max(0, limit - remaining) : null,
        resetAt,
        unit: 'requests',
      },
    ];
  },
  classifyError(status, body, headers) {
    const generic = classifyGeneric(status, body, headers, 'zai');
    let code = '';
    try {
      const obj: any = typeof body === 'string' ? JSON.parse(body) : body;
      code = String(obj?.error?.code ?? obj?.code ?? '');
    } catch {
      /* ignore */
    }
    if (code === '1302') return { ...generic, class: 'concurrency_limit', retryable: true, accountActionRequired: false };
    if (code === '1305') return { ...generic, class: 'overload', retryable: true, accountActionRequired: false };
    if (code === '1113') return { ...generic, class: 'billing', retryable: false, accountActionRequired: true };
    if (['1000', '1001', '1003', '1005', '1220'].includes(code)) {
      return { ...generic, class: 'auth', retryable: false, accountActionRequired: true };
    }
    return generic;
  },
};

export default zai;

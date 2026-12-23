import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { getHeader, num } from '../parsers/headers';
import { parseResetTime } from '../parsers/duration';
import { bearer, fetchJson, firstNumber, preset, snapshot, utcDayStart } from './common';

type OpenCodeMode = 'free' | 'go' | 'go_plus' | 'go_teams' | 'payg';

function modeOf(account: { key_type?: string | null; config?: Record<string, any> }): OpenCodeMode {
  const raw = String(account.key_type || account.config?.mode || account.config?.keyType || 'free').toLowerCase();
  if (raw === 'go' || raw === 'go_plus' || raw === 'go_teams' || raw === 'payg') return raw;
  return 'free';
}

const opencode: ProviderAdapter = {
  id: 'opencode',
  displayName: 'OpenCode',
  category: 'coding_plan',
  description: 'OpenCode Free models, OpenCode Go / Go Plus / Go Teams and Pay-as-you-go console with optional usage endpoint polling.',
  defaultBaseUrl: 'https://opencode.ai/zen/v1',
  authType: 'bearer',
  telemetryModes: ['LIVE_API', 'PROXY_METER', 'MANUAL'],
  needsKey: false,
  docsHint:
    'Free models: proxy-counted daily cap (the real cap is unpublished; edit it or use "Mark Exhausted"). Go / Go Plus / Go Teams: optionally set a usage endpoint to poll rolling (5h from first use, 20%), weekly (Monday 00:00 UTC, 50%) and monthly (billing cycle, 100%) percentages. The proxy sends its own User-Agent and forwards x-opencode-session untouched.',
  credentialFields: [
    {
      key: 'config.mode',
      label: 'OpenCode mode',
      type: 'select',
      options: [
        { value: 'free', label: 'Free Models — daily request cap tracker' },
        { value: 'go', label: 'OpenCode Go' },
        { value: 'go_plus', label: 'OpenCode Go Plus' },
        { value: 'go_teams', label: 'OpenCode Go Teams' },
        { value: 'payg', label: 'Pay-as-you-go Console (oc_sk_...)' },
      ],
    },
    { key: 'apiKey', label: 'API key (Go / PAYG)', type: 'password', placeholder: 'oc_sk_...' },
    {
      key: 'config.usageEndpoint',
      label: 'Usage endpoint (optional)',
      type: 'text',
      placeholder: 'https://opencode.ai/.../usage',
      help: 'When available, returns { usage: { rolling, weekly, monthly } }.',
    },
    {
      key: 'config.exportUrl',
      label: 'Usage export URL (optional)',
      type: 'text',
      help: 'Optional /console/api/v2/usage/export ingestion (JSON).',
    },
  ],
  configFields: [],
  defaultLimitsPreset: [],
  buildDefaultPresets(account) {
    const mode = modeOf(account);
    if (mode === 'free') {
      return [
        preset({
          label: 'Free models — requests / day (unpublished cap, editable)',
          modelPattern: '*',
          bucketKind: 'REQUESTS',
          windowKind: 'fixed_daily_utc',
          limit: 100,
          unit: 'requests',
          telemetrySource: 'PROXY_METER',
          rawMetadata: { unpublishedCap: true, canMarkExhausted: true },
        }),
      ];
    }
    if (mode === 'payg') {
      return [
        preset({
          label: 'Pay-as-you-go balance',
          modelPattern: '*',
          bucketKind: 'USD_BALANCE',
          windowKind: 'monthly_cycle_day',
          limit: account.config?.monthlyBudget ?? null,
          unit: 'USD',
          telemetrySource: 'PROXY_METER',
        }),
      ];
    }
    return [
      preset({
        label: 'Go — rolling 5h from first use (20% of plan)',
        modelPattern: '*',
        bucketKind: 'REQUESTS',
        windowKind: 'rolling_5h',
        limit: 100,
        unit: '%',
        telemetrySource: 'LIVE_API',
        resetRule: { type: 'rolling_5h', fromFirstUse: true },
        rawMetadata: { windowShare: '20%', sourceNote: 'Set usageEndpoint to poll live percentages' },
      }),
      preset({
        label: 'Go — weekly (Monday 00:00 UTC, 50%)',
        modelPattern: '*',
        bucketKind: 'REQUESTS',
        windowKind: 'weekly_monday_utc',
        limit: 100,
        unit: '%',
        telemetrySource: 'LIVE_API',
        rawMetadata: { windowShare: '50%' },
      }),
      preset({
        label: 'Go — monthly billing cycle (100%)',
        modelPattern: '*',
        bucketKind: 'REQUESTS',
        windowKind: 'monthly_cycle_day',
        limit: 100,
        unit: '%',
        telemetrySource: 'LIVE_API',
        resetRule: { type: 'monthly_cycle_day', resetDayOfMonth: Number(account.config?.resetDayOfMonth || 1) },
        rawMetadata: { windowShare: '100%' },
      }),
    ];
  },
  resolveBaseUrl(account) {
    if (account.base_url) return account.base_url.replace(/\/+$/, '');
    const mode = modeOf(account);
    if (mode === 'go' || mode === 'go_plus' || mode === 'go_teams') return 'https://opencode.ai/zen/go/v1';
    return 'https://opencode.ai/zen/v1';
  },
  async poll(account, secrets, opts = {}) {
    const key = secrets.apiKey?.trim();
    const now = opts.now ?? Date.now();
    const out: NormalizedSnapshot[] = [];

    // Older accounts saved these URLs as secrets before the fields moved to config.
    const usageEndpoint = String(account.config?.usageEndpoint || secrets.usageEndpoint || '').trim();
    const exportUrl = String(account.config?.exportUrl || secrets.exportUrl || '').trim();

    if (usageEndpoint) {
      const headers: Record<string, string> = { 'User-Agent': 'quotawatch/1.0' };
      if (key) headers.Authorization = `Bearer ${key}`;
      const res = await fetchJson(usageEndpoint, { headers }, opts);
      if (res.status === 401 || res.status === 403) {
        throw new Error(`OpenCode usage auth ${res.status}: ${res.text.slice(0, 200)}`);
      }
      if (res.ok && res.json?.usage && typeof res.json.usage === 'object') {
        const usage = res.json.usage;
        const map: Array<{ key: 'rolling' | 'weekly' | 'monthly'; windowKind: 'rolling_5h' | 'weekly_monday_utc' | 'monthly_cycle_day' }> = [
          { key: 'rolling', windowKind: 'rolling_5h' },
          { key: 'weekly', windowKind: 'weekly_monday_utc' },
          { key: 'monthly', windowKind: 'monthly_cycle_day' },
        ];
        for (const item of map) {
          const entry = usage[item.key];
          if (!entry || typeof entry !== 'object') continue;
          const percent = firstNumber(entry.percent, entry.percentage, entry.usedPercent);
          if (percent == null) continue;
          out.push(
            snapshot({
              modelPattern: '*',
              bucketKind: 'REQUESTS',
              windowKind: item.windowKind,
              limit: 100,
              used: percent,
              remaining: Math.max(0, 100 - percent),
              resetAt: parseResetTime(entry.resetsAt ?? entry.resetAt ?? entry.resets_at, now),
              unit: '%',
              telemetrySource: 'LIVE_API',
              confidence: 'medium',
              status: entry.status ? String(entry.status) : undefined,
              rawMetadata: { status: entry.status ?? null, source: 'usage endpoint' },
            }),
          );
        }
      }
    }

    if (exportUrl && key) {
      const res = await fetchJson(
        exportUrl,
        { headers: bearer(key) },
        opts,
      );
      if (res.ok) {
        const rows: any[] = Array.isArray(res.json) ? res.json : Array.isArray(res.json?.data) ? res.json.data : [];
        const dayStart = utcDayStart(now);
        let cost = 0;
        const dailyCosts = new Map<number, number>();
        for (const row of rows) {
          const rawTs = row?.timestamp ?? row?.created_at ?? row?.time;
          const numTs = firstNumber(rawTs);
          const tsMs =
            numTs != null
              ? numTs > 1e11
                ? numTs
                : numTs * 1000
              : typeof rawTs === 'string'
                ? parseResetTime(rawTs, now)
                : null;
          const value = firstNumber(row?.cost, row?.cost_usd, row?.spend);
          if (tsMs == null || tsMs > now || value == null) continue;
          const day = utcDayStart(tsMs);
          dailyCosts.set(day, (dailyCosts.get(day) || 0) + value);
          if (tsMs >= dayStart) cost += value;
        }
        if (rows.length > 0) {
          out.push(
            snapshot({
              modelPattern: '*',
              bucketKind: 'SPEND',
              windowKind: 'fixed_daily_utc',
              limit: null,
              used: Number(cost.toFixed(6)),
              unit: 'USD',
              telemetrySource: 'LIVE_API',
              confidence: 'medium',
              rawMetadata: { source: 'usage export', rows: rows.length },
              reports: [...dailyCosts].map(([startAt, value]) => ({
                stream: 'opencode.export', metric: 'cost' as const, unit: 'USD', startAt, endAt: Math.min(startAt + 86_400_000, now),
                value, observedAt: now, complete: false, revision: String(now),
              })).filter(r => r.endAt > r.startAt),
            }),
          );
        }
      }
    }
    return out;
  },
  parseResponseHeaders(headers, model, _status): ParsedLimitSignal[] {
    const limit = num(getHeader(headers, 'x-ratelimit-limit-requests'));
    const remaining = num(getHeader(headers, 'x-ratelimit-remaining-requests'));
    const resetAt = parseResetTime(getHeader(headers, 'x-ratelimit-reset-requests'));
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
    return classifyGeneric(status, body, headers, 'opencode');
  },
};

export default opencode;

import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { getHeader, num } from '../parsers/headers';
import { parseResetTime } from '../parsers/duration';
import { bearer, fetchJson, firstNumber, preset, snapshot } from './common';

const openrouter: ProviderAdapter = {
  id: 'openrouter',
  displayName: 'OpenRouter',
  category: 'gateway',
  description: 'OpenRouter key limits and usage polling, management credits, plus a free-model RPM/RPD bucket.',
  defaultBaseUrl: 'https://openrouter.ai/api/v1',
  authType: 'bearer',
  telemetryModes: ['LIVE_API', 'LIVE_HEADER', 'PROXY_METER'],
  needsKey: true,
  docsHint:
    'Standard key polls /api/v1/key. Optional Management key polls /api/v1/credits. Free models: 20 RPM and 50 requests/day (1,000/day after a $10 credit purchase). Failed requests also count.',
  credentialFields: [
    { key: 'apiKey', label: 'API key', type: 'password', placeholder: 'sk-or-v1-...' },
    { key: 'managementKey', label: 'Management key (optional)', type: 'password', placeholder: 'sk-or-v1-...' },
  ],
  configFields: [
    {
      key: 'freeDailyLimit',
      label: 'Free-model requests / day',
      type: 'select',
      options: [
        { value: '50', label: '50 RPD (no $10 credit purchase)' },
        { value: '1000', label: '1,000 RPD (≥ $10 credits bought)' },
      ],
      default: '50',
    },
    { key: 'resetDayOfMonth', label: 'Monthly reset day', type: 'number', default: 1 },
  ],
  defaultLimitsPreset: [],
  buildDefaultPresets(account) {
    const daily = Number(account.config?.freeDailyLimit || 50) === 1000 ? 1000 : 50;
    const resetDay = Number(account.config?.resetDayOfMonth || 1);
    return [
      preset({
        label: 'Key budget / credits',
        modelPattern: '*',
        bucketKind: 'USD_BALANCE',
        windowKind: 'monthly_cycle_day',
        limit: null,
        unit: 'USD',
        telemetrySource: 'LIVE_API',
        resetRule: { type: 'monthly_cycle_day', resetDayOfMonth: resetDay },
      }),
      preset({
        label: 'Free models — requests / min',
        modelPattern: ':free',
        bucketKind: 'REQUESTS',
        windowKind: 'rolling_1m',
        limit: 20,
        unit: 'requests',
        telemetrySource: 'PROXY_METER',
      }),
      preset({
        label: 'Free models — requests / day',
        modelPattern: ':free',
        bucketKind: 'REQUESTS',
        windowKind: 'fixed_daily_utc',
        limit: daily,
        unit: 'requests',
        telemetrySource: 'PROXY_METER',
      }),
    ];
  },
  async poll(account, secrets, opts = {}) {
    const key = secrets.apiKey?.trim();
    if (!key && !secrets.managementKey?.trim()) return [];
    const out: NormalizedSnapshot[] = [];
    const base = (((account as any).base_url as string | null) || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
    if (key) {
    const res = await fetchJson(`${base}/key`, { headers: bearer(key) }, opts);
    if (!res.ok) throw new Error(`OpenRouter key ${res.status}: ${res.text.slice(0, 300)}`);
    const data = res.json?.data ?? res.json ?? {};
    const usage = firstNumber(data.usage);
    const usageMonthly = firstNumber(data.usage_monthly);
    const usageDaily = firstNumber(data.usage_daily);
    const usageWeekly = firstNumber(data.usage_weekly);
    const limit = firstNumber(data.limit);
    const limitRemaining = firstNumber(data.limit_remaining);
    const effectiveBudget = firstNumber(data.effective_budget);
    const budgetLimit = limit ?? effectiveBudget ?? account.config?.monthlyBudget ?? null;
    let remaining = limitRemaining;
    if (remaining == null && budgetLimit != null && usageMonthly != null) {
      remaining = usage != null ? Math.max(0, budgetLimit - usage) : null;
    }
    const resetAt = parseResetTime(data.limit_reset);
    if (budgetLimit != null || usageMonthly != null || remaining != null) {
      out.push(
        snapshot({
          modelPattern: '*',
          bucketKind: 'USD_BALANCE',
          windowKind: 'manual',
          limit: budgetLimit,
          used: usage ?? usageMonthly,
          remaining,
          resetAt,
          unit: 'USD',
          telemetrySource: 'LIVE_API',
          confidence: 'high',
          rawMetadata: {
            label: data.label,
            usage,
            usageDaily,
            usageWeekly,
            usageMonthly,
            limit,
            limitRemaining,
            limitReset: data.limit_reset ?? null,
            effectiveBudget,
            isFreeTier: data.is_free_tier ?? null,
          },
        }),
      );
    }

    if (usageMonthly != null) {
      const now = opts.now ?? Date.now();
      const monthStart = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1);
      out.push(snapshot({ modelPattern: '*', bucketKind: 'SPEND', windowKind: 'monthly_cycle_day', unit: 'USD',
        used: usageMonthly, telemetrySource: 'LIVE_API',
        reports: now > monthStart ? [{ stream: 'openrouter.monthly', metric: 'cost', unit: 'USD', startAt: monthStart, endAt: now,
          value: usageMonthly, observedAt: now, complete: false, revision: String(now) }] : [],
        rawMetadata: { source: 'key.usage_monthly' } }));
    }
    }

    const managementKey = secrets.managementKey?.trim();
    if (managementKey) {
      const cres = await fetchJson(`${base}/credits`, { headers: bearer(managementKey) }, opts);
      if (cres.ok) {
        const c = cres.json?.data ?? cres.json ?? {};
        const totalCredits = firstNumber(c.total_credits);
        const totalUsage = firstNumber(c.total_usage);
        if (totalCredits != null) {
          out.push(
            snapshot({
              modelPattern: '@management',
              bucketKind: 'USD_BALANCE',
              windowKind: 'manual',
              limit: totalCredits,
              used: totalUsage,
              remaining: totalUsage != null ? Math.max(0, totalCredits - totalUsage) : null,
              unit: 'USD',
              telemetrySource: 'LIVE_API',
              confidence: 'high',
              rawMetadata: { totalCredits, totalUsage, source: 'management credits' },
            }),
          );
        }
      } else {
        if (!out.length) throw new Error('OpenRouter credits HTTP ' + cres.status);
        out[0].rawMetadata = { ...out[0].rawMetadata, managementStatus: 'unavailable' };
      }
    }
    return out;
  },
  parseResponseHeaders(headers, _model, _status): ParsedLimitSignal[] {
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
    return signals;
  },
  classifyError(status, body, headers) {
    const generic = classifyGeneric(status, body, headers, 'openrouter');
    const text = JSON.stringify(body ?? '').toLowerCase();
    if (status === 429 && /openrouter_free_tier_per_minute/.test(text)) {
      return { ...generic, class: 'rate_limit', retryable: true, accountActionRequired: false };
    }
    if (status === 429 && /upstream_provider_shared_pool/.test(text)) {
      return { ...generic, class: 'upstream', retryable: true, accountActionRequired: false };
    }
    if (
      status === 402 ||
      /openrouter_in_flight_budget|openrouter_key_limit|openrouter_credits/.test(text)
    ) {
      return { ...generic, class: 'billing', retryable: false, accountActionRequired: true };
    }
    return generic;
  },
};

export default openrouter;

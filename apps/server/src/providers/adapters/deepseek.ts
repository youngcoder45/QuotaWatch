import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { getHeader, num } from '../parsers/headers';
import { parseResetTime } from '../parsers/duration';
import { bearer, fetchJson, firstNumber, preset, snapshot } from './common';

/**
 * DeepSeek peak pricing window (UTC): 01:00-04:00 and 06:00-10:00 on weekdays.
 * Weekends are off-peak all day.
 */
export function isDeepSeekPeak(now: number): boolean {
  const d = new Date(now);
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  const hour = d.getUTCHours();
  return (hour >= 1 && hour < 4) || (hour >= 6 && hour < 10);
}

const deepseek: ProviderAdapter = {
  id: 'deepseek',
  displayName: 'DeepSeek API',
  category: 'api',
  description: 'DeepSeek prepaid balance polling, account-level concurrency tracking and peak/off-peak pricing indicator.',
  defaultBaseUrl: 'https://api.deepseek.com',
  authType: 'bearer',
  telemetryModes: ['LIVE_API', 'LIVE_HEADER', 'PROXY_METER'],
  needsKey: true,
  docsHint:
    'Balance polling needs a standard DeepSeek API key. All keys on the account share one concurrency pool (2,500 for deepseek-flash, 500 for deepseek-v4-pro).',
  credentialFields: [{ key: 'apiKey', label: 'API key', type: 'password', placeholder: 'sk-...' }],
  configFields: [
    { key: 'monthlyBudget', label: 'Budget target (optional, balance unit)', type: 'number', help: 'Optional limit used to draw a percentage bar for the prepaid balance.' },
  ],
  defaultLimitsPreset: [
    preset({
      label: 'Prepaid balance',
      modelPattern: '*',
      bucketKind: 'USD_BALANCE',
      windowKind: 'manual',
      telemetrySource: 'LIVE_API',
      unit: 'USD',
    }),
    preset({
      label: 'Concurrency — deepseek-flash',
      modelPattern: 'deepseek-flash',
      bucketKind: 'CONCURRENCY',
      windowKind: 'rolling_1m',
      limit: 2500,
      unit: 'requests',
      telemetrySource: 'PROXY_METER',
    }),
    preset({
      label: 'Concurrency — deepseek-v4-pro',
      modelPattern: 'deepseek-v4-pro',
      bucketKind: 'CONCURRENCY',
      windowKind: 'rolling_1m',
      limit: 500,
      unit: 'requests',
      telemetrySource: 'PROXY_METER',
    }),
  ],
  async poll(account, secrets, opts = {}) {
    const key = secrets.apiKey?.trim();
    if (!key) return [];
    const res = await fetchJson('https://api.deepseek.com/user/balance', { headers: bearer(key) }, opts);
    if (!res.ok) throw new Error(`DeepSeek balance ${res.status}: ${res.text.slice(0, 300)}`);
    const infos: any[] = Array.isArray(res.json?.balance_infos) ? res.json.balance_infos : [];
    const preferred =
      infos.find((info) => String(info?.currency || '').toUpperCase() === String(account.currency || '').toUpperCase()) ||
      infos[0];
    const currency = preferred?.currency || account.currency || 'USD';
    const total = firstNumber(preferred?.total_balance);
    const granted = firstNumber(preferred?.granted_balance);
    const toppedUp = firstNumber(preferred?.topped_up_balance);
    const isAvailable = res.json?.is_available !== false;
    const out: NormalizedSnapshot[] = [
      snapshot({
        modelPattern: '*',
        bucketKind: 'USD_BALANCE',
        windowKind: 'manual',
        limit: account.config?.monthlyBudget ?? null,
        remaining: total,
        used: null,
        unit: currency,
        telemetrySource: 'LIVE_API',
        confidence: 'high',
        status: !isAvailable || (total != null && total <= 0) ? 'DEPLETED' : undefined,
        rawMetadata: {
          isAvailable,
          currency,
          totalBalance: total,
          grantedBalance: granted,
          toppedUpBalance: toppedUp,
          peakNow: isDeepSeekPeak(opts.now ?? Date.now()),
        },
      }),
    ];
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
    const generic = classifyGeneric(status, body, headers, 'deepseek');
    const text = JSON.stringify(body ?? '').toLowerCase();
    if (status === 429 && /concurren|too many requests/.test(text) && /concurren/.test(text)) {
      return { ...generic, class: 'concurrency_limit' };
    }
    return generic;
  },
};

export default deepseek;

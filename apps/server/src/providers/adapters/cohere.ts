import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { preset } from './common';

const cohere: ProviderAdapter = {
  id: 'cohere',
  displayName: 'Cohere',
  category: 'api',
  description: 'Proxy-metered Cohere usage per endpoint (chat, embed, rerank, tokenize) with the Trial key 1,000 calls/month ceiling.',
  defaultBaseUrl: 'https://api.cohere.com/v2',
  authType: 'bearer',
  telemetryModes: ['PROXY_METER', 'LIVE_HEADER'],
  needsKey: true,
  docsHint:
    'Proxy-metered. Trial keys have a hard ceiling of 1,000 total calls per month. Endpoint names are matched as the model key: chat, embed_text, embed_images, rerank, tokenize.',
  credentialFields: [{ key: 'apiKey', label: 'Cohere API key', type: 'password' }],
  configFields: [
    { key: 'trialKey', label: 'Trial key (1,000 calls/month hard ceiling)', type: 'boolean', default: true },
    { key: 'monthlyCalls', label: 'Monthly call limit override (production keys)', type: 'number' },
    { key: 'resetDayOfMonth', label: 'Monthly reset day', type: 'number', default: 1 },
  ],
  defaultLimitsPreset: [],
  buildDefaultPresets(account) {
    const trial = account.config?.trialKey !== false;
    const monthlyLimit = trial ? 1000 : account.config?.monthlyCalls ?? null;
    const resetDay = Number(account.config?.resetDayOfMonth || 1);
    return [
      preset({
        label: trial ? 'Trial calls / month (hard ceiling)' : 'Calls / month',
        modelPattern: '*',
        bucketKind: 'MONTHLY_CALLS',
        windowKind: 'monthly_cycle_day',
        limit: monthlyLimit,
        unit: 'calls',
        telemetrySource: 'PROXY_METER',
        resetRule: { type: 'monthly_cycle_day', resetDayOfMonth: resetDay },
        rawMetadata: { trialKey: trial },
      }),
      preset({
        label: 'Chat requests / min',
        modelPattern: 'chat',
        bucketKind: 'REQUESTS',
        windowKind: 'rolling_1m',
        limit: 20,
        unit: 'requests',
        telemetrySource: 'PROXY_METER',
        rawMetadata: { endpoint: 'chat' },
      }),
    ];
  },
  async poll(): Promise<NormalizedSnapshot[]> {
    return [];
  },
  parseResponseHeaders(headers, model, _status): ParsedLimitSignal[] {
    const get = (name: string): string | undefined => {
      if (headers && typeof (headers as any).get === 'function') return (headers as Headers).get(name) ?? undefined;
      const record = headers as Record<string, string | undefined>;
      const key = Object.keys(record).find((k) => k.toLowerCase() === name);
      return key ? record[key] : undefined;
    };
    const limit = Number(get('x-ratelimit-limit'));
    const remaining = Number(get('x-ratelimit-remaining'));
    if (!Number.isFinite(limit) && !Number.isFinite(remaining)) return [];
    return [
      {
        bucketKind: 'REQUESTS',
        modelPattern: model || '*',
        windowKind: 'rolling_1m',
        limit: Number.isFinite(limit) ? limit : null,
        remaining: Number.isFinite(remaining) ? remaining : null,
        used: Number.isFinite(limit) && Number.isFinite(remaining) ? Math.max(0, limit - remaining) : null,
        unit: 'requests',
      },
    ];
  },
  classifyError(status, body, headers) {
    const generic = classifyGeneric(status, body, headers, 'cohere');
    if (status === 429 && /trial|trial key/.test(JSON.stringify(body ?? '').toLowerCase())) {
      return { ...generic, class: 'billing', retryable: false, accountActionRequired: true };
    }
    return generic;
  },
};

export default cohere;

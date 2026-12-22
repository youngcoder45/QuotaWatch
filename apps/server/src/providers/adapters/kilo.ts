import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { parseOpenAiStyleHeaders, preset } from './common';

const kilo: ProviderAdapter = {
  id: 'kilo',
  displayName: 'Kilo Code AI Gateway',
  category: 'gateway',
  description: 'Kilo AI Gateway with microdollar costs, cache tokens, TTFT, BYOK flags and the 200 req/hr :free window.',
  defaultBaseUrl: 'https://kilocode.ai/api/gateway/v1',
  authType: 'bearer',
  telemetryModes: ['LIVE_HEADER', 'PROXY_METER'],
  needsKey: true,
  docsHint:
    'Point Kilo Code BYOK base URL to http://127.0.0.1:4100/proxy/kilo/v1. Kilo returns cost_microdollars, cache_write_tokens, cache_hit_tokens, time_to_first_token and is_byok in usage data. :free models share 200 requests/hour per IP.',
  credentialFields: [{ key: 'apiKey', label: 'Kilo API key', type: 'password' }],
  configFields: [
    { key: 'creditBudget', label: 'Credit budget (optional, USD)', type: 'number' },
    { key: 'resetDayOfMonth', label: 'Org daily/monthly reset day', type: 'number', default: 1 },
  ],
  defaultLimitsPreset: [],
  buildDefaultPresets(account) {
    return [
      preset({
        label: ':free models — requests / hour (per IP)',
        modelPattern: ':free',
        bucketKind: 'REQUESTS',
        windowKind: 'rolling_1h',
        limit: 200,
        unit: 'requests',
        telemetrySource: 'PROXY_METER',
      }),
      preset({
        label: 'Credit balance / spend',
        modelPattern: '*',
        bucketKind: 'USD_BALANCE',
        windowKind: 'monthly_cycle_day',
        limit: account.config?.creditBudget ?? null,
        unit: 'USD',
        telemetrySource: 'PROXY_METER',
        resetRule: { type: 'monthly_cycle_day', resetDayOfMonth: Number(account.config?.resetDayOfMonth || 1) },
      }),
    ];
  },
  async poll(): Promise<NormalizedSnapshot[]> {
    // Kilo has no public balance endpoint. Costs and limits come from proxy responses.
    return [];
  },
  parseResponseHeaders(headers, model, _status): ParsedLimitSignal[] {
    return parseOpenAiStyleHeaders(headers, model || '*');
  },
  classifyError(status, body, headers) {
    const generic = classifyGeneric(status, body, headers, 'kilo');
    if (status === 402) {
      return { ...generic, class: 'billing', retryable: false, accountActionRequired: true };
    }
    return generic;
  },
};

export default kilo;

import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric, extractErrorInfo } from '../parsers/errors';
import { preset } from './common';

const mistral: ProviderAdapter = {
  id: 'mistral',
  displayName: 'Mistral',
  category: 'api',
  description: 'Proxy-metered Mistral RPM/TPM and monthly token allowance, with 402 code 2314 detection.',
  defaultBaseUrl: 'https://api.mistral.ai/v1',
  authType: 'bearer',
  telemetryModes: ['PROXY_METER', 'LIVE_HEADER'],
  needsKey: true,
  docsHint:
    'Proxy-metered. Pin explicit model IDs instead of "-latest" aliases to avoid silent model drift. HTTP 402 with code 2314 means Free mode ("Experiment") has no API access or credits are exhausted.',
  credentialFields: [{ key: 'apiKey', label: 'Mistral API key', type: 'password' }],
  configFields: [
    { key: 'monthlyTokenAllowance', label: 'Monthly token allowance (optional)', type: 'number' },
    { key: 'resetDayOfMonth', label: 'Monthly reset day', type: 'number', default: 1 },
  ],
  defaultLimitsPreset: [],
  buildDefaultPresets(account) {
    const resetDay = Number(account.config?.resetDayOfMonth || 1);
    return [
      preset({
        label: 'Requests / min',
        modelPattern: '*',
        bucketKind: 'REQUESTS',
        windowKind: 'rolling_1m',
        limit: 60,
        unit: 'requests',
        telemetrySource: 'PROXY_METER',
      }),
      preset({
        label: 'Tokens / month',
        modelPattern: '*',
        bucketKind: 'TOKENS',
        windowKind: 'monthly_cycle_day',
        limit: account.config?.monthlyTokenAllowance ?? null,
        unit: 'tokens',
        telemetrySource: 'PROXY_METER',
        resetRule: { type: 'monthly_cycle_day', resetDayOfMonth: resetDay },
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
    const generic = classifyGeneric(status, body, headers, 'mistral');
    const info = extractErrorInfo(body);
    let code = info.code;
    try {
      const obj: any = typeof body === 'string' ? JSON.parse(body) : body;
      code = String(obj?.error?.code ?? obj?.code ?? code);
    } catch {
      /* ignore */
    }
    if (status === 402 || code === '2314') {
      return {
        ...generic,
        class: 'billing',
        retryable: false,
        accountActionRequired: true,
        message: info.message || 'Mistral payment required (code 2314: Free mode has no API access)',
        code: code || undefined,
      };
    }
    return generic;
  },
};

export default mistral;

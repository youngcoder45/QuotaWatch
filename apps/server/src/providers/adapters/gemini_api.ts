import type { BucketPreset, NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { preset } from './common';

interface GeminiModelConfig {
  model: string;
  rpm: number | null;
  tpm: number | null;
  rpd: number | null;
}

const DEFAULT_MODELS: GeminiModelConfig[] = [
  { model: 'gemini-2.5-flash', rpm: 10, tpm: 250000, rpd: 250 },
  { model: 'gemini-2.5-pro', rpm: 5, tpm: 250000, rpd: 100 },
];

function modelsOf(account: { config?: Record<string, any> }): GeminiModelConfig[] {
  const custom = account.config?.models;
  if (Array.isArray(custom) && custom.length > 0) {
    return custom
      .filter((m: any) => m && typeof m.model === 'string')
      .map((m: any) => ({
        model: m.model,
        rpm: m.rpm == null ? null : Number(m.rpm),
        tpm: m.tpm == null ? null : Number(m.tpm),
        rpd: m.rpd == null ? null : Number(m.rpd),
      }));
  }
  return DEFAULT_MODELS;
}

const geminiApi: ProviderAdapter = {
  id: 'gemini_api',
  displayName: 'Google AI Studio / Gemini API',
  category: 'api',
  description: 'Proxy-metered Gemini API limits per model, per project (keys in one project share one budget), with Pacific-midnight RPD resets.',
  defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  authType: 'x_api_key',
  telemetryModes: ['PROXY_METER'],
  needsKey: true,
  docsHint:
    'Proxy-metered. Group keys under the same Project ID so they share one budget. RPD resets at midnight America/Los_Angeles (DST-aware). The 10-minute spend cap defaults to $10 (Tier 1) or $200 (Tier 2/3).',
  credentialFields: [
    { key: 'apiKey', label: 'Gemini API key', type: 'password', placeholder: 'AIza...' },
    {
      key: 'config.projectId',
      label: 'Project ID (shared budget group)',
      type: 'text',
      help: 'Keys with the same Project ID share one set of meters.',
    },
  ],
  configFields: [
    {
      key: 'tier',
      label: 'Billing tier (10-min spend cap)',
      type: 'select',
      options: [
        { value: 'tier1', label: 'Tier 1 — $10 / 10 min' },
        { value: 'tier2_3', label: 'Tier 2/3 — $200 / 10 min' },
        { value: 'free', label: 'Free tier — no spend bar' },
      ],
      default: 'tier1',
    },
    {
      key: 'models',
      label: 'Per-model limits JSON (optional)',
      type: 'json',
      help: '[{"model":"gemini-2.5-flash","rpm":10,"tpm":250000,"rpd":250}]',
    },
  ],
  defaultLimitsPreset: [],
  buildDefaultPresets(account) {
    const models = modelsOf(account);
    const list: BucketPreset[] = [];
    for (const m of models) {
      list.push(
        preset({
          label: `${m.model} — RPM`,
          modelPattern: m.model,
          bucketKind: 'REQUESTS',
          windowKind: 'rolling_1m',
          limit: m.rpm,
          unit: 'requests',
          telemetrySource: 'PROXY_METER',
        }),
        preset({
          label: `${m.model} — TPM`,
          modelPattern: m.model,
          bucketKind: 'TOKENS',
          windowKind: 'rolling_1m',
          limit: m.tpm,
          unit: 'tokens',
          telemetrySource: 'PROXY_METER',
        }),
        preset({
          label: `${m.model} — RPD (resets midnight PT)`,
          modelPattern: m.model,
          bucketKind: 'REQUESTS',
          windowKind: 'fixed_daily_pt',
          limit: m.rpd,
          unit: 'requests',
          telemetrySource: 'PROXY_METER',
        }),
      );
    }
    const tier = String(account.config?.tier || 'tier1');
    const spendCap = tier === 'tier2_3' ? 200 : tier === 'tier1' ? 10 : null;
    if (spendCap != null) {
      list.push(
        preset({
          label: 'Spend cap — 10 minute rolling window',
          modelPattern: '*',
          bucketKind: 'SPEND',
          windowKind: 'rolling_10m',
          limit: spendCap,
          unit: 'USD',
          telemetrySource: 'PROXY_METER',
          rawMetadata: { tier },
        }),
      );
    }
    return list;
  },
  injectAuthHeaders(headers, secrets) {
    const key = secrets.apiKey?.trim();
    if (key) headers['x-goog-api-key'] = key;
  },
  async poll(): Promise<NormalizedSnapshot[]> {
    return [];
  },
  parseResponseHeaders(): ParsedLimitSignal[] {
    return [];
  },
  classifyError(status, body, headers) {
    const generic = classifyGeneric(status, body, headers, 'gemini_api');
    const text = JSON.stringify(body ?? '').toLowerCase();
    if (status === 429) {
      if (/billing|payment|prepay/.test(text)) {
        return { ...generic, class: 'billing', retryable: false, accountActionRequired: true };
      }
      if (/concurrency|too many concurrent/.test(text)) {
        return { ...generic, class: 'concurrency_limit' };
      }
      return { ...generic, class: 'rate_limit', retryable: true, accountActionRequired: false };
    }
    if (status === 402) {
      return { ...generic, class: 'billing', retryable: false, accountActionRequired: true };
    }
    return generic;
  },
};

export default geminiApi;

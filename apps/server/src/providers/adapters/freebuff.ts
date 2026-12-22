import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { preset } from './common';

/**
 * Freebuff is ad-funded / unlimited for its free models. This is an informational
 * card only: no fake quota bar, no percentage. Optional daily usage notes and a
 * session timer are shown as plain text.
 */
const freebuff: ProviderAdapter = {
  id: 'freebuff',
  displayName: 'Freebuff',
  category: 'manual',
  description: 'Informational status card: AD_FUNDED / UNLIMITED (DeepSeek V4.1 Flash, Solar Pro 4, Solar Mini 4.5).',
  defaultBaseUrl: '',
  authType: 'none',
  telemetryModes: ['MANUAL'],
  needsKey: false,
  docsHint:
    'No API key needed. Freebuff is ad-funded and has no published quota. The card shows AD_FUNDED / UNLIMITED with optional notes and a session timer. It does not draw a fake quota bar.',
  credentialFields: [],
  configFields: [
    { key: 'dailyUsageNote', label: 'Daily usage note (optional)', type: 'text', placeholder: 'e.g. 120 requests today' },
    { key: 'plan', label: 'Plan label', type: 'text', default: 'AD_FUNDED / UNLIMITED' },
    { key: 'sessionStartedAt', label: 'Session timer start (epoch ms, optional)', type: 'number' },
  ],
  defaultLimitsPreset: [],
  buildDefaultPresets() {
    return [
      preset({
        label: 'Ad-funded · unlimited (informational)',
        modelPattern: 'freebuff',
        bucketKind: 'REQUESTS',
        windowKind: 'rolling_24h',
        limit: null,
        unit: 'requests',
        telemetrySource: 'MANUAL',
        rawMetadata: {
          informational: true,
          adFunded: true,
          unlimited: true,
          models: ['DeepSeek V4.1 Flash', 'Solar Pro 4', 'Solar Mini 4.5'],
        },
      }),
    ];
  },
  async poll(): Promise<NormalizedSnapshot[]> {
    return [];
  },
  parseResponseHeaders(): ParsedLimitSignal[] {
    return [];
  },
  classifyError(status, body, headers) {
    return classifyGeneric(status, body, headers, 'freebuff');
  },
};

export default freebuff;

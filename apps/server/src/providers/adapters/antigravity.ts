import type { BucketPreset, NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { preset } from './common';

const PLANS: Record<string, { label: string; fiveHour: boolean; overage: boolean }> = {
  free: { label: 'Free / Google AI Plus (weekly refresh)', fiveHour: false, overage: false },
  ai_plus: { label: 'Google AI Plus (weekly refresh)', fiveHour: false, overage: false },
  ai_pro: { label: 'Google AI Pro (5h refresh + weekly cap)', fiveHour: true, overage: false },
  ultra_5x: { label: 'Google AI Ultra 5x (5h + weekly cap)', fiveHour: true, overage: true },
  ultra_20x: { label: 'Google AI Ultra 20x (5h + weekly cap)', fiveHour: true, overage: true },
};

/**
 * Google Antigravity has no public REST quota API. Two honest modes only:
 *  1. Opt-in LOCAL_DAEMON connector: scripts/antigravity-sync.mjs reads local session DB
 *     metadata on 127.0.0.1 and POSTs aggregated percentages to /api/ingest/antigravity.
 *  2. MANUAL tracker: you edit percentages yourself in the bucket panel.
 */
const antigravity: ProviderAdapter = {
  id: 'antigravity',
  displayName: 'Google Antigravity',
  category: 'coding_plan',
  description: 'Antigravity plan tracker (Free / AI Plus / AI Pro / Ultra 5x / Ultra 20x) with manual percentages or an opt-in read-only local connector.',
  defaultBaseUrl: '',
  authType: 'local_only',
  telemetryModes: ['LOCAL_DAEMON', 'MANUAL'],
  needsKey: false,
  docsHint:
    'No fake REST polling. Use the manual tracker, or enable the read-only local connector: run scripts/antigravity-sync.mjs on the same machine (reads ~/.gemini/antigravity-cli session metadata on 127.0.0.1 and never uploads OAuth tokens). Disable it any time.',
  credentialFields: [
    {
      key: 'config.plan',
      label: 'Plan',
      type: 'select',
      options: Object.entries(PLANS).map(([value, info]) => ({ value, label: info.label })),
    },
    {
      key: 'config.localConnectorEnabled',
      label: 'Enable opt-in local connector (127.0.0.1 only)',
      type: 'boolean',
      default: false,
    },
    { key: 'localConnectorToken', label: 'Local connector token (optional)', type: 'password', help: 'Shared secret sent by scripts/antigravity-sync.mjs. Stored encrypted, never returned to the browser.' },
    { key: 'config.aiCreditsOverage', label: 'Track AI credits overage', type: 'boolean', default: false },
  ],
  configFields: [],
  defaultLimitsPreset: [],
  buildDefaultPresets(account) {
    const planKey = PLANS[String(account.config?.plan || 'free')] ? String(account.config.plan) : 'free';
    const plan = PLANS[planKey];
    const list: BucketPreset[] = [
      preset({
        label: 'Shared Gemini model pool — weekly',
        modelPattern: 'gemini/*',
        bucketKind: 'REQUESTS',
        windowKind: 'weekly_monday_utc',
        limit: 100,
        unit: '%',
        telemetrySource: 'MANUAL',
        rawMetadata: { plan: planKey, pool: 'shared-gemini' },
      }),
    ];
    if (plan.fiveHour) {
      list.unshift(
        preset({
          label: 'Shared Gemini model pool — 5h window',
          modelPattern: 'gemini/*',
          bucketKind: 'REQUESTS',
          windowKind: 'rolling_5h',
          limit: 100,
          unit: '%',
          telemetrySource: 'MANUAL',
          resetRule: { type: 'rolling_5h', fromFirstUse: true },
          rawMetadata: { plan: planKey, pool: 'shared-gemini' },
        }),
      );
    }
    list.push(
      preset({
        label: 'Separate 3rd-party partner model pool — weekly',
        modelPattern: 'partner/*',
        bucketKind: 'REQUESTS',
        windowKind: 'weekly_monday_utc',
        limit: 100,
        unit: '%',
        telemetrySource: 'MANUAL',
        rawMetadata: { plan: planKey, pool: 'partner' },
      }),
    );
    if (account.config?.aiCreditsOverage) {
      list.push(
        preset({
          label: 'AI credits overage log',
          modelPattern: '*',
          bucketKind: 'USD_BALANCE',
          windowKind: 'monthly_cycle_day',
          limit: null,
          unit: 'USD',
          telemetrySource: 'MANUAL',
          rawMetadata: { plan: planKey, overage: true },
        }),
      );
    }
    return list;
  },
  async poll(): Promise<NormalizedSnapshot[]> {
    // Percentages arrive through POST /api/ingest/antigravity from the local connector.
    return [];
  },
  parseResponseHeaders(): ParsedLimitSignal[] {
    return [];
  },
  classifyError(status, body, headers) {
    return classifyGeneric(status, body, headers, 'antigravity');
  },
};

export default antigravity;

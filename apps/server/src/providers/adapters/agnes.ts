import type { BucketPreset, NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { preset } from './common';

const agnes: ProviderAdapter = {
  id: 'agnes',
  displayName: 'Agnes AI',
  category: 'coding_plan',
  description: 'Agnes AI multi-modal buckets: text requests (5h + weekly + RPM), image generation, video seconds, or monthly Agent Plan credits.',
  defaultBaseUrl: 'https://api.agnes.ai/v1',
  authType: 'bearer',
  telemetryModes: ['MANUAL', 'PROXY_METER'],
  needsKey: false,
  docsHint:
    'Choose the bucket set you use. Text RPM is proxy-metered; the 5h/weekly caps, image/video daily caps and Agent Plan credits are manual check-ins (edit the used value on the provider card).',
  credentialFields: [
    {
      key: 'config.mode',
      label: 'Bucket set',
      type: 'select',
      options: [
        { value: 'text', label: 'Text requests (5h + weekly + RPM)' },
        { value: 'image', label: 'Image generation (daily cap)' },
        { value: 'video', label: 'Video seconds (daily cap)' },
        { value: 'agent_plan', label: 'Monthly Agent Plan credits' },
      ],
    },
    { key: 'apiKey', label: 'API key (optional)', type: 'password' },
    { key: 'config.weeklyLimit', label: 'Weekly text requests (manual cap)', type: 'number', default: 100 },
    { key: 'config.fiveHourLimit', label: '5h text requests (manual cap)', type: 'number', default: 50 },
    { key: 'config.imageDailyLimit', label: 'Image generations / day', type: 'number', default: 20 },
    { key: 'config.videoDailySeconds', label: 'Video seconds / day', type: 'number', default: 60 },
    { key: 'config.agentPlanCredits', label: 'Agent Plan monthly credits', type: 'number', default: 1000 },
  ],
  defaultLimitsPreset: [],
  buildDefaultPresets(account) {
    const mode = String(account.config?.mode || 'text');
    const list: BucketPreset[] = [];
    if (mode === 'text' || mode === 'agent_plan') {
      list.push(
        preset({ label: 'Text requests — 5h window', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'rolling_5h', limit: Number(account.config?.fiveHourLimit || 50), unit: 'requests', telemetrySource: 'MANUAL', resetRule: { type: 'rolling_5h', fromFirstUse: true } }),
        preset({ label: 'Text requests — weekly', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'weekly_monday_utc', limit: Number(account.config?.weeklyLimit || 100), unit: 'requests', telemetrySource: 'MANUAL' }),
        preset({ label: 'Text requests / min', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'rolling_1m', limit: 60, unit: 'requests', telemetrySource: 'PROXY_METER' }),
      );
    }
    if (mode === 'image') {
      list.push(
        preset({ label: 'Image generations / day', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'fixed_daily_utc', limit: Number(account.config?.imageDailyLimit || 20), unit: 'images', telemetrySource: 'PROXY_METER' }),
      );
    }
    if (mode === 'video') {
      list.push(
        preset({ label: 'Video seconds / day', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'fixed_daily_utc', limit: Number(account.config?.videoDailySeconds || 60), unit: 'seconds', telemetrySource: 'MANUAL', rawMetadata: { manualSeconds: true } }),
      );
    }
    if (mode === 'agent_plan') {
      list.push(
        preset({ label: 'Agent Plan credits / month', modelPattern: '*', bucketKind: 'CREDITS', windowKind: 'monthly_cycle_day', limit: Number(account.config?.agentPlanCredits || 1000), unit: 'credits', telemetrySource: 'MANUAL' }),
      );
    }
    return list;
  },
  async poll(): Promise<NormalizedSnapshot[]> {
    return [];
  },
  parseResponseHeaders(): ParsedLimitSignal[] {
    return [];
  },
  classifyError(status, body, headers) {
    return classifyGeneric(status, body, headers, 'agnes');
  },
};

export default agnes;

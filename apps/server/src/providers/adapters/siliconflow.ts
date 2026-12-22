import type { BucketPreset, NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { preset } from './common';

const TIERS: Record<string, { rpm: number; tpm: number; rph: number; rpd: number; tpd: number }> = {
  L0: { rpm: 100, tpm: 20_000, rph: 1_000, rpd: 1_000, tpd: 100_000 },
  L1: { rpm: 200, tpm: 50_000, rph: 2_000, rpd: 2_000, tpd: 200_000 },
  L2: { rpm: 500, tpm: 100_000, rph: 5_000, rpd: 5_000, tpd: 500_000 },
  L3: { rpm: 1_000, tpm: 200_000, rph: 10_000, rpd: 10_000, tpd: 1_000_000 },
  L4: { rpm: 2_000, tpm: 500_000, rph: 20_000, rpd: 20_000, tpd: 2_000_000 },
  L5: { rpm: 5_000, tpm: 1_000_000, rph: 50_000, rpd: 50_000, tpd: 5_000_000 },
};

const siliconflow: ProviderAdapter = {
  id: 'siliconflow',
  displayName: 'SiliconFlow',
  category: 'gateway',
  description: 'Proxy-metered account-level presets (RPM/TPM/RPH/RPD/TPD) per tier L0-L5 plus the unverified DeepSeek R1/V3 preset.',
  defaultBaseUrl: 'https://api.siliconflow.cn/v1',
  authType: 'bearer',
  telemetryModes: ['PROXY_METER'],
  needsKey: true,
  docsHint:
    'Proxy-metered. Tier presets are editable; they are starting values, not live vendor counters. The DeepSeek-R1/V3 30 RPH / 100 RPD preset is UNVERIFIED. IPM/IPD limits mirror RPM/RPD per IP.',
  credentialFields: [{ key: 'apiKey', label: 'SiliconFlow API key', type: 'password', placeholder: 'sk-...' }],
  configFields: [
    {
      key: 'tier',
      label: 'Account tier preset',
      type: 'select',
      options: [
        { value: 'L0', label: 'L0' },
        { value: 'L1', label: 'L1' },
        { value: 'L2', label: 'L2' },
        { value: 'L3', label: 'L3' },
        { value: 'L4', label: 'L4' },
        { value: 'L5', label: 'L5' },
      ],
      default: 'L0',
    },
  ],
  defaultLimitsPreset: [],
  buildDefaultPresets(account) {
    const tierKey = TIERS[String(account.config?.tier || 'L0')] ? String(account.config.tier) : 'L0';
    const t = TIERS[tierKey];
    const list: BucketPreset[] = [
      preset({ label: `Account RPM (${tierKey})`, modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'rolling_1m', limit: t.rpm, unit: 'requests', telemetrySource: 'PROXY_METER', rawMetadata: { tier: tierKey, preset: true } }),
      preset({ label: `Account TPM (${tierKey})`, modelPattern: '*', bucketKind: 'TOKENS', windowKind: 'rolling_1m', limit: t.tpm, unit: 'tokens', telemetrySource: 'PROXY_METER', rawMetadata: { tier: tierKey, preset: true } }),
      preset({ label: `Account RPH (${tierKey})`, modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'rolling_1h', limit: t.rph, unit: 'requests', telemetrySource: 'PROXY_METER', rawMetadata: { tier: tierKey, preset: true } }),
      preset({ label: `Account RPD (${tierKey})`, modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'fixed_daily_utc', limit: t.rpd, unit: 'requests', telemetrySource: 'PROXY_METER', rawMetadata: { tier: tierKey, preset: true } }),
      preset({ label: `Account TPD (${tierKey})`, modelPattern: '*', bucketKind: 'TOKENS', windowKind: 'fixed_daily_utc', limit: t.tpd, unit: 'tokens', telemetrySource: 'PROXY_METER', rawMetadata: { tier: tierKey, preset: true } }),
    ];
    // Unverified DeepSeek R1/V3 model-level preset.
    for (const model of ['deepseek-ai/DeepSeek-R1', 'deepseek-ai/DeepSeek-V3']) {
      list.push(
        preset({
          label: `${model} — RPH (unverified preset)`,
          modelPattern: model,
          bucketKind: 'REQUESTS',
          windowKind: 'rolling_1h',
          limit: 30,
          unit: 'requests',
          telemetrySource: 'PROXY_METER',
          rawMetadata: { tier: tierKey, unverified: true, preset: true },
        }),
        preset({
          label: `${model} — RPD (unverified preset)`,
          modelPattern: model,
          bucketKind: 'REQUESTS',
          windowKind: 'fixed_daily_utc',
          limit: 100,
          unit: 'requests',
          telemetrySource: 'PROXY_METER',
          rawMetadata: { tier: tierKey, unverified: true, preset: true },
        }),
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
    return classifyGeneric(status, body, headers, 'siliconflow');
  },
};

export default siliconflow;

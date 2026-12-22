import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { getHeader, num } from '../parsers/headers';
import { parseResetTime } from '../parsers/duration';
import { preset } from './common';

/**
 * SambaNova exposes separate RPM and RPD headers:
 *   x-ratelimit-limit-requests / remaining / reset           -> RPM
 *   x-ratelimit-limit-requests-day / remaining-day / reset-day -> RPD
 * plus token headers and optional token-day headers.
 */
const sambanova: ProviderAdapter = {
  id: 'sambanova',
  displayName: 'SambaNova',
  category: 'api',
  description: 'SambaNova Cloud with LIVE_HEADER RPM + RPD headers and per-model TPM/TPD tracking.',
  defaultBaseUrl: 'https://api.sambanova.ai/v1',
  authType: 'bearer',
  telemetryModes: ['LIVE_HEADER', 'PROXY_METER'],
  needsKey: true,
  docsHint: 'Proxy with a SambaNova API key. Free tier is roughly 20 RPM / 20 RPD / 200K TPD; Developer tier has a 20M TPD pool.',
  credentialFields: [{ key: 'apiKey', label: 'API key', type: 'password' }],
  configFields: [
    {
      key: 'tier',
      label: 'Tier',
      type: 'select',
      options: [
        { value: 'free', label: 'Free (20 RPM / 20 RPD / 200K TPD)' },
        { value: 'developer', label: 'Developer (20M TPD pool)' },
      ],
      default: 'free',
    },
  ],
  defaultLimitsPreset: [
    preset({
      label: 'Requests / min (RPM)',
      modelPattern: '*',
      bucketKind: 'REQUESTS',
      windowKind: 'rolling_1m',
      telemetrySource: 'LIVE_HEADER',
      unit: 'requests',
      rawMetadata: { placeholder: true },
    }),
    preset({
      label: 'Requests / day (RPD)',
      modelPattern: '*',
      bucketKind: 'REQUESTS',
      windowKind: 'fixed_daily_utc',
      telemetrySource: 'LIVE_HEADER',
      unit: 'requests',
      rawMetadata: { placeholder: true },
    }),
    preset({
      label: 'Tokens / day (TPD)',
      modelPattern: '*',
      bucketKind: 'TOKENS',
      windowKind: 'fixed_daily_utc',
      telemetrySource: 'LIVE_HEADER',
      unit: 'tokens',
      rawMetadata: { placeholder: true },
    }),
  ],
  async poll(): Promise<NormalizedSnapshot[]> {
    return [];
  },
  parseResponseHeaders(headers, model, _status): ParsedLimitSignal[] {
    const pattern = model || '*';
    const signals: ParsedLimitSignal[] = [];

    // RPM
    const rpmLimit = num(getHeader(headers, 'x-ratelimit-limit-requests'));
    const rpmRemaining = num(getHeader(headers, 'x-ratelimit-remaining-requests'));
    const rpmReset = parseResetTime(getHeader(headers, 'x-ratelimit-reset-requests'));
    if (rpmLimit != null || rpmRemaining != null) {
      signals.push({
        bucketKind: 'REQUESTS',
        modelPattern: pattern,
        windowKind: 'rolling_1m',
        limit: rpmLimit,
        remaining: rpmRemaining,
        used: rpmLimit != null && rpmRemaining != null ? Math.max(0, rpmLimit - rpmRemaining) : null,
        resetAt: rpmReset,
        unit: 'requests',
        meta: { source: 'x-ratelimit-*-requests (RPM)' },
      });
    }

    // RPD (separate day headers)
    const rpdLimit = num(getHeader(headers, 'x-ratelimit-limit-requests-day'));
    const rpdRemaining = num(getHeader(headers, 'x-ratelimit-remaining-requests-day'));
    const rpdReset = parseResetTime(getHeader(headers, 'x-ratelimit-reset-requests-day'));
    if (rpdLimit != null || rpdRemaining != null || rpdReset != null) {
      signals.push({
        bucketKind: 'REQUESTS',
        modelPattern: pattern,
        windowKind: 'fixed_daily_utc',
        limit: rpdLimit,
        remaining: rpdRemaining,
        used: rpdLimit != null && rpdRemaining != null ? Math.max(0, rpdLimit - rpdRemaining) : null,
        resetAt: rpdReset,
        unit: 'requests',
        meta: { source: 'x-ratelimit-*-requests-day (RPD)' },
      });
    }

    // TPM
    const tpmLimit = num(getHeader(headers, 'x-ratelimit-limit-tokens'));
    const tpmRemaining = num(getHeader(headers, 'x-ratelimit-remaining-tokens'));
    const tpmReset = parseResetTime(getHeader(headers, 'x-ratelimit-reset-tokens'));
    if (tpmLimit != null || tpmRemaining != null) {
      signals.push({
        bucketKind: 'TOKENS',
        modelPattern: pattern,
        windowKind: 'rolling_1m',
        limit: tpmLimit,
        remaining: tpmRemaining,
        used: tpmLimit != null && tpmRemaining != null ? Math.max(0, tpmLimit - tpmRemaining) : null,
        resetAt: tpmReset,
        unit: 'tokens',
      });
    }

    // TPD (day token headers)
    const tpdLimit = num(getHeader(headers, 'x-ratelimit-limit-tokens-day'));
    const tpdRemaining = num(getHeader(headers, 'x-ratelimit-remaining-tokens-day'));
    const tpdReset = parseResetTime(getHeader(headers, 'x-ratelimit-reset-tokens-day'));
    if (tpdLimit != null || tpdRemaining != null || tpdReset != null) {
      signals.push({
        bucketKind: 'TOKENS',
        modelPattern: pattern,
        windowKind: 'fixed_daily_utc',
        limit: tpdLimit,
        remaining: tpdRemaining,
        used: tpdLimit != null && tpdRemaining != null ? Math.max(0, tpdLimit - tpdRemaining) : null,
        resetAt: tpdReset,
        unit: 'tokens',
      });
    }
    return signals;
  },
  classifyError(status, body, headers) {
    return classifyGeneric(status, body, headers, 'sambanova');
  },
};

export default sambanova;

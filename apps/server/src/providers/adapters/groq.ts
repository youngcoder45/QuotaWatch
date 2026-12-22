import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { getHeader, num } from '../parsers/headers';
import { parseResetTime } from '../parsers/duration';
import { preset } from './common';

/**
 * Groq quirks:
 *  - x-ratelimit-*-requests is REQUESTS PER DAY (RPD), NOT RPM.
 *  - x-ratelimit-*-tokens is TOKENS PER MINUTE (TPM), NOT TPD.
 *  - Reset values are Go durations like "2m59.56s" or "7.66s".
 *  - Cached tokens do not count toward the token bucket.
 *  - Audio models have separate audio-seconds limits.
 */
const groq: ProviderAdapter = {
  id: 'groq',
  displayName: 'Groq',
  category: 'api',
  description: 'Groq Cloud with LIVE_HEADER per-model RPD and TPM capture (inverted header names handled).',
  defaultBaseUrl: 'https://api.groq.com/openai/v1',
  authType: 'bearer',
  telemetryModes: ['LIVE_HEADER', 'PROXY_METER'],
  needsKey: true,
  docsHint:
    'Proxy with a Groq API key. Groq reports per-model RPD (requests header) and TPM (tokens header). Cached tokens are excluded from token math.',
  credentialFields: [{ key: 'apiKey', label: 'API key', type: 'password', placeholder: 'gsk_...' }],
  configFields: [],
  defaultLimitsPreset: [
    preset({
      label: 'Requests / day (RPD)',
      modelPattern: '*',
      bucketKind: 'REQUESTS',
      windowKind: 'fixed_daily_utc',
      telemetrySource: 'LIVE_HEADER',
      unit: 'requests',
      rawMetadata: { placeholder: true, note: 'Groq requests header = RPD' },
    }),
    preset({
      label: 'Tokens / min (TPM)',
      modelPattern: '*',
      bucketKind: 'TOKENS',
      windowKind: 'rolling_1m',
      telemetrySource: 'LIVE_HEADER',
      unit: 'tokens',
      rawMetadata: { placeholder: true, note: 'Groq tokens header = TPM' },
    }),
  ],
  async poll(): Promise<NormalizedSnapshot[]> {
    // Groq has no public usage endpoint. Limits are captured from live response headers.
    return [];
  },
  parseResponseHeaders(headers, model, _status): ParsedLimitSignal[] {
    const pattern = model || '*';
    const signals: ParsedLimitSignal[] = [];
    const meta = { providerQuirk: 'requests=RPD, tokens=TPM; cached tokens excluded' };

    const reqLimit = num(getHeader(headers, 'x-ratelimit-limit-requests'));
    const reqRemaining = num(getHeader(headers, 'x-ratelimit-remaining-requests'));
    const reqReset = parseResetTime(getHeader(headers, 'x-ratelimit-reset-requests'));
    if (reqLimit != null || reqRemaining != null) {
      signals.push({
        bucketKind: 'REQUESTS',
        modelPattern: pattern,
        windowKind: 'fixed_daily_utc',
        limit: reqLimit,
        remaining: reqRemaining,
        used: reqLimit != null && reqRemaining != null ? Math.max(0, reqLimit - reqRemaining) : null,
        resetAt: reqReset,
        unit: 'requests',
        meta,
      });
    }

    const tokLimit = num(getHeader(headers, 'x-ratelimit-limit-tokens'));
    const tokRemaining = num(getHeader(headers, 'x-ratelimit-remaining-tokens'));
    const tokReset = parseResetTime(getHeader(headers, 'x-ratelimit-reset-tokens'));
    if (tokLimit != null || tokRemaining != null) {
      signals.push({
        bucketKind: 'TOKENS',
        modelPattern: pattern,
        windowKind: 'rolling_1m',
        limit: tokLimit,
        remaining: tokRemaining,
        used: tokLimit != null && tokRemaining != null ? Math.max(0, tokLimit - tokRemaining) : null,
        resetAt: tokReset,
        unit: 'tokens',
        meta,
      });
    }

    const audioLimit = num(getHeader(headers, 'x-ratelimit-limit-audio-seconds'));
    const audioRemaining = num(getHeader(headers, 'x-ratelimit-remaining-audio-seconds'));
    const audioReset = parseResetTime(getHeader(headers, 'x-ratelimit-reset-audio-seconds'));
    if (audioLimit != null || audioRemaining != null) {
      signals.push({
        bucketKind: 'AUDIO_SECONDS',
        modelPattern: pattern,
        windowKind: 'fixed_daily_utc',
        limit: audioLimit,
        remaining: audioRemaining,
        used: audioLimit != null && audioRemaining != null ? Math.max(0, audioLimit - audioRemaining) : null,
        resetAt: audioReset,
        unit: 'seconds',
      });
    }
    return signals;
  },
  classifyError(status, body, headers) {
    return classifyGeneric(status, body, headers, 'groq');
  },
};

export default groq;

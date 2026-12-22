import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import openai from '../src/providers/adapters/openai';
import groq from '../src/providers/adapters/groq';
import sambanova from '../src/providers/adapters/sambanova';
import anthropic from '../src/providers/adapters/anthropic';
import kimi from '../src/providers/adapters/kimi';

const now = Date.UTC(2026, 11, 22, 10, 0, 0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

function headers(record: Record<string, string>): Headers {
  const h = new Headers();
  for (const [k, v] of Object.entries(record)) h.set(k, v);
  return h;
}

describe('OpenAI header parsing', () => {
  it('parses Go-style reset durations and account-level buckets', () => {
    const h = headers({
      'x-ratelimit-limit-requests': '500',
      'x-ratelimit-remaining-requests': '480',
      'x-ratelimit-reset-requests': '6m0s',
      'x-ratelimit-limit-tokens': '30000',
      'x-ratelimit-remaining-tokens': '12000',
      'x-ratelimit-reset-tokens': '2m59.56s',
    });
    const signals = openai.parseResponseHeaders(h, 'gpt-5', 200);
    const req = signals.find((s) => s.bucketKind === 'REQUESTS' && s.modelPattern === '*');
    const tok = signals.find((s) => s.bucketKind === 'TOKENS' && s.modelPattern === '*');
    expect(req).toMatchObject({ limit: 500, remaining: 480, used: 20, windowKind: 'rolling_1m' });
    expect(req?.resetAt).toBe(now + 360_000);
    expect(tok).toMatchObject({ limit: 30000, remaining: 12000, used: 18000 });
    expect(tok?.resetAt).toBe(now + 179_560);
  });

  it('keeps project-scoped token headers in a separate bucket', () => {
    const h = headers({
      'x-ratelimit-limit-tokens': '50000',
      'x-ratelimit-remaining-tokens': '40000',
      'x-ratelimit-limit-project-tokens': '90000',
      'x-ratelimit-remaining-project-tokens': '70000',
      'x-ratelimit-reset-project-tokens': '250ms',
    });
    const signals = openai.parseResponseHeaders(h, 'gpt-5', 200);
    const project = signals.find((s) => s.modelPattern === '@project');
    expect(project).toMatchObject({ bucketKind: 'TOKENS', limit: 90000, remaining: 70000, used: 20000 });
    expect(project?.resetAt).toBe(now + 250);
  });
});

describe('Groq inverted header names', () => {
  it('maps requests headers to RPD and tokens headers to TPM', () => {
    const h = headers({
      'x-ratelimit-limit-requests': '14400',
      'x-ratelimit-remaining-requests': '14390',
      'x-ratelimit-reset-requests': '2m59.56s',
      'x-ratelimit-limit-tokens': '30000',
      'x-ratelimit-remaining-tokens': '28000',
      'x-ratelimit-reset-tokens': '7.66s',
    });
    const signals = groq.parseResponseHeaders(h, 'openai/gpt-oss-120b', 200);
    const req = signals.find((s) => s.bucketKind === 'REQUESTS');
    const tok = signals.find((s) => s.bucketKind === 'TOKENS');
    expect(req).toBeDefined();
    expect(req?.windowKind).toBe('fixed_daily_utc'); // RPD, NOT RPM
    expect(req?.limit).toBe(14400);
    expect(req?.modelPattern).toBe('openai/gpt-oss-120b');
    expect(req?.resetAt).toBe(now + 179_560);
    expect(tok).toBeDefined();
    expect(tok?.windowKind).toBe('rolling_1m'); // TPM, NOT TPD
    expect(tok?.limit).toBe(30000);
    expect(tok?.resetAt).toBe(now + 7660);
  });

  it('keeps the audio-seconds bucket separate', () => {
    const h = headers({
      'x-ratelimit-limit-audio-seconds': '7200',
      'x-ratelimit-remaining-audio-seconds': '7000',
      'x-ratelimit-reset-audio-seconds': '1h',
    });
    const signals = groq.parseResponseHeaders(h, 'whisper-large-v3', 200);
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ bucketKind: 'AUDIO_SECONDS', limit: 7200, remaining: 7000, unit: 'seconds' });
  });
});

describe('SambaNova separate RPM and RPD headers', () => {
  it('produces distinct RPM and RPD buckets', () => {
    const h = headers({
      'x-ratelimit-limit-requests': '20',
      'x-ratelimit-remaining-requests': '18',
      'x-ratelimit-reset-requests': '30s',
      'x-ratelimit-limit-requests-day': '20',
      'x-ratelimit-remaining-requests-day': '5',
      'x-ratelimit-reset-requests-day': '3h',
      'x-ratelimit-limit-tokens': '50000',
      'x-ratelimit-remaining-tokens': '42000',
      'x-ratelimit-limit-tokens-day': '200000',
      'x-ratelimit-remaining-tokens-day': '150000',
    });
    const signals = sambanova.parseResponseHeaders(h, 'Meta-Llama-3.3-70B-Instruct', 200);
    const reqSignals = signals.filter((s) => s.bucketKind === 'REQUESTS');
    expect(reqSignals).toHaveLength(2);
    const rpm = reqSignals.find((s) => s.windowKind === 'rolling_1m');
    const rpd = reqSignals.find((s) => s.windowKind === 'fixed_daily_utc');
    expect(rpm).toMatchObject({ limit: 20, remaining: 18, used: 2 });
    expect(rpm?.resetAt).toBe(now + 30_000);
    expect(rpd).toMatchObject({ limit: 20, remaining: 5, used: 15 });
    expect(rpd?.resetAt).toBe(now + 3 * 3600_000);
    const tpd = signals.find((s) => s.bucketKind === 'TOKENS' && s.windowKind === 'fixed_daily_utc');
    expect(tpd).toMatchObject({ limit: 200000, remaining: 150000 });
  });
});

describe('Anthropic header parsing', () => {
  it('parses RFC 3339 resets and rounded limit values', () => {
    const reset = '2026-12-22T10:01:00Z';
    const h = headers({
      'anthropic-ratelimit-requests-limit': '1000',
      'anthropic-ratelimit-requests-remaining': '980',
      'anthropic-ratelimit-requests-reset': reset,
      'anthropic-ratelimit-input-tokens-limit': '200000',
      'anthropic-ratelimit-input-tokens-remaining': '180000',
      'anthropic-ratelimit-input-tokens-reset': reset,
      'anthropic-ratelimit-output-tokens-limit': '80000',
      'anthropic-ratelimit-output-tokens-remaining': '76000',
      'anthropic-ratelimit-output-tokens-reset': reset,
    });
    const signals = anthropic.parseResponseHeaders(h, 'claude-sonnet-4-5', 200);
    expect(signals).toHaveLength(3);
    const req = signals.find((s) => s.bucketKind === 'REQUESTS');
    const input = signals.find((s) => s.unit === 'input_tokens');
    const output = signals.find((s) => s.unit === 'output_tokens');
    expect(req).toMatchObject({ limit: 1000, remaining: 980, used: 20, resetAt: Date.parse(reset), modelPattern: '*' });
    expect(input).toMatchObject({ bucketKind: 'TOKENS', limit: 200000, remaining: 180000, used: 20000 });
    expect(output).toMatchObject({ bucketKind: 'TOKENS', limit: 80000, remaining: 76000, used: 4000 });
    expect(input?.meta?.roundedTo).toBe(1000);
  });

  it('falls back to the combined tokens header when split headers are absent', () => {
    const h = headers({
      'anthropic-ratelimit-tokens-limit': '40000',
      'anthropic-ratelimit-tokens-remaining': '30000',
      'anthropic-ratelimit-tokens-reset': '2026-12-22T10:01:00Z',
    });
    const signals = anthropic.parseResponseHeaders(h, 'claude-sonnet-4-5', 200);
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ bucketKind: 'TOKENS', unit: 'tokens', limit: 40000, remaining: 30000 });
  });
});

describe('Kimi X-RateLimit-Reset formats', () => {
  it('accepts unix seconds', () => {
    const h = headers({ 'X-RateLimit-Limit': '60', 'X-RateLimit-Remaining': '55', 'X-RateLimit-Reset': '1799999999' });
    const signals = kimi.parseResponseHeaders(h, 'kimi-k2.5', 200);
    expect(signals[0].resetAt).toBe(1_799_999_999_000);
    expect(signals[0]).toMatchObject({ limit: 60, remaining: 55, used: 5 });
  });

  it('accepts ISO timestamps', () => {
    const iso = '2026-12-22T10:05:00Z';
    const h = headers({ 'X-RateLimit-Limit': '60', 'X-RateLimit-Remaining': '30', 'X-RateLimit-Reset': iso });
    const signals = kimi.parseResponseHeaders(h, 'kimi-k2.5', 200);
    expect(signals[0].resetAt).toBe(Date.parse(iso));
  });

  it('binds saved keys strictly to their region host', () => {
    const base = {
      id: 'a', slug: 'k', adapter_id: 'kimi', label: 'Kimi', base_url: 'https://evil.example',
      key_type: null, project_group_id: null, config: {},
    };
    expect(kimi.resolveBaseUrl!({ ...base, region: 'intl', currency: null, tier_preset: null } as any)).toBe('https://api.moonshot.ai');
    expect(kimi.resolveBaseUrl!({ ...base, region: 'cn', currency: null, tier_preset: null } as any)).toBe('https://api.moonshot.cn');
  });
});

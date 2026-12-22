import { describe, expect, it } from 'vitest';
import { classifyGeneric } from '../src/providers/parsers/errors';
import openai from '../src/providers/adapters/openai';
import anthropic from '../src/providers/adapters/anthropic';
import zai from '../src/providers/adapters/zai';
import openrouter from '../src/providers/adapters/openrouter';
import mistral from '../src/providers/adapters/mistral';

describe('Generic error classification', () => {
  it('classifies a temporary 429 as retryable rate limit', () => {
    const result = classifyGeneric(429, { error: { type: 'rate_limit_exceeded', message: 'Rate limit reached for RPM' } }, { 'retry-after': '12' });
    expect(result.class).toBe('rate_limit');
    expect(result.retryable).toBe(true);
    expect(result.accountActionRequired).toBe(false);
    expect(result.retryAfterSec).toBe(12);
  });

  it('classifies 402 as account action required, never temporary', () => {
    const result = classifyGeneric(402, { error: { message: 'Payment required' } });
    expect(result.class).toBe('billing');
    expect(result.retryable).toBe(false);
    expect(result.accountActionRequired).toBe(true);
  });

  it('classifies 529 as upstream overload, not the user quota', () => {
    const result = classifyGeneric(529, { error: { type: 'overloaded_error', message: 'Overloaded' } });
    expect(result.class).toBe('overload');
    expect(result.retryable).toBe(true);
    expect(result.accountActionRequired).toBe(false);
  });

  it('classifies 401/403 as auth errors', () => {
    expect(classifyGeneric(401, { error: { message: 'bad key' } }).class).toBe('auth');
    expect(classifyGeneric(403, { error: { message: 'forbidden' } }).accountActionRequired).toBe(true);
  });
});

describe('Provider-specific error classification', () => {
  it('OpenAI slow_down becomes a ramp limit', () => {
    const result = openai.classifyError(429, { error: { code: 'slow_down', message: 'Slow down' } });
    expect(result.class).toBe('ramp_limit');
    expect(result.retryable).toBe(true);
    expect(result.accountActionRequired).toBe(false);
  });

  it('OpenAI billing codes are account action required', () => {
    for (const code of ['credit_balance_exhausted', 'organization_spend_limit_exceeded', 'insufficient_quota']) {
      const result = openai.classifyError(429, { error: { code, message: 'no credit' } });
      expect(result.class).toBe('billing');
      expect(result.retryable).toBe(false);
      expect(result.accountActionRequired).toBe(true);
    }
  });

  it('OpenAI 503 server_is_overloaded is overload', () => {
    expect(openai.classifyError(503, { error: { code: 'server_is_overloaded' } }).class).toBe('overload');
  });

  it('Anthropic 529 overloaded_error and enforced_spend_limit_reached', () => {
    expect(anthropic.classifyError(529, { error: { type: 'overloaded_error' } }).class).toBe('overload');
    const spend = anthropic.classifyError(400, { error: { type: 'enforced_spend_limit_reached', message: 'Spend limit reached' } });
    expect(spend.class).toBe('billing');
    expect(spend.accountActionRequired).toBe(true);
    expect(spend.retryable).toBe(false);
  });

  it('Z.ai codes: 1302 concurrency, 1305 overload, 1113 billing, auth codes, 1220 permission', () => {
    expect(zai.classifyError(429, { error: { code: 1302, message: 'too many concurrent' } }).class).toBe('concurrency_limit');
    expect(zai.classifyError(429, { error: { code: '1302' } }).class).toBe('concurrency_limit');
    expect(zai.classifyError(503, { error: { code: 1305 } }).class).toBe('overload');
    const billing = zai.classifyError(429, { error: { code: 1113 } });
    expect(billing.class).toBe('billing');
    expect(billing.accountActionRequired).toBe(true);
    for (const code of ['1000', '1001', '1003', '1005', '1220']) {
      const res = zai.classifyError(401, { error: { code } });
      expect(res.class).toBe('auth');
      expect(res.accountActionRequired).toBe(true);
    }
  });

  it('OpenRouter 402 codes are account action required', () => {
    for (const code of ['openrouter_credits', 'openrouter_key_limit', 'openrouter_in_flight_budget']) {
      const result = openrouter.classifyError(402, { error: { code, message: code } });
      expect(result.class).toBe('billing');
      expect(result.retryable).toBe(false);
      expect(result.accountActionRequired).toBe(true);
    }
    expect(openrouter.classifyError(429, { error: { code: 'openrouter_free_tier_per_minute' } }).class).toBe('rate_limit');
    expect(openrouter.classifyError(429, { error: { code: 'upstream_provider_shared_pool' } }).class).toBe('upstream');
  });

  it('Mistral 402 code 2314 is billing (Free mode has no API access)', () => {
    const result = mistral.classifyError(402, { error: { code: 2314, message: 'Experiment mode' } });
    expect(result.class).toBe('billing');
    expect(result.accountActionRequired).toBe(true);
    expect(result.retryable).toBe(false);
    expect(result.code).toBe('2314');
  });
});

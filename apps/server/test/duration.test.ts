import { describe, expect, it } from 'vitest';
import { parseGoDuration, parseResetTime, parseRetryAfter } from '../src/providers/parsers/duration';

describe('Go-style duration parsing', () => {
  it('parses single units and milliseconds', () => {
    expect(parseGoDuration('1s')).toBe(1000);
    expect(parseGoDuration('250ms')).toBe(250);
    expect(parseGoDuration('7.66s')).toBe(7660);
  });

  it('parses compound durations used by OpenAI and Groq', () => {
    expect(parseGoDuration('6m0s')).toBe(360_000);
    expect(parseGoDuration('1h2m3s')).toBe(3_723_000);
    expect(parseGoDuration('2m59.56s')).toBe(179_560);
    expect(parseGoDuration('1d2h')).toBe(93_600_000);
  });

  it('rejects garbage instead of returning NaN', () => {
    expect(parseGoDuration('')).toBeNull();
    expect(parseGoDuration('soon')).toBeNull();
    expect(parseGoDuration('10 minutes')).toBeNull();
    expect(parseGoDuration(null)).toBeNull();
  });
});

describe('reset time parsing', () => {
  const now = Date.UTC(2026, 11, 22, 10, 0, 0);

  it('treats Go durations as relative to now', () => {
    expect(parseResetTime('6m0s', now)).toBe(now + 360_000);
  });

  it('distinguishes unix seconds and unix milliseconds', () => {
    expect(parseResetTime('1799999999', now)).toBe(1_799_999_999_000);
    expect(parseResetTime(1_799_999_999_000, now)).toBe(1_799_999_999_000);
  });

  it('parses RFC 3339 / ISO timestamps', () => {
    expect(parseResetTime('2026-12-22T12:00:00Z', now)).toBe(Date.parse('2026-12-22T12:00:00Z'));
    expect(parseResetTime('2026-12-22T12:00:00.500Z', now)).toBe(Date.parse('2026-12-22T12:00:00.500Z'));
  });

  it('returns null for empty or invalid values', () => {
    expect(parseResetTime(null, now)).toBeNull();
    expect(parseResetTime('', now)).toBeNull();
    expect(parseResetTime('not-a-date', now)).toBeNull();
  });
});

describe('Retry-After parsing', () => {
  const now = Date.UTC(2026, 11, 22, 10, 0, 0);
  it('parses seconds and HTTP dates', () => {
    expect(parseRetryAfter('12', now)).toBe(12);
    expect(parseRetryAfter('Tue, 22 Dec 2026 10:00:30 GMT', now)).toBe(30);
    expect(parseRetryAfter(null, now)).toBeNull();
  });
});

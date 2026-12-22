import { describe, expect, it } from 'vitest';
import {
  currentMonthlyCycleStart,
  nextMidnightInZone,
  nextMondayUtc,
  nextMonthlyCycleReset,
  nextResetAt,
  nextUtcMidnight,
  zonedTimeToUtc,
} from '../src/engine/windows';

describe('America/Los_Angeles midnight reset (Gemini RPD)', () => {
  it('uses PST (UTC-8) before the spring-forward transition', () => {
    const midnight = zonedTimeToUtc(2026, 3, 8, 0, 0, 0, 'America/Los_Angeles');
    expect(new Date(midnight).toISOString()).toBe('2026-03-08T08:00:00.000Z');
  });

  it('uses PDT (UTC-7) after the spring-forward transition', () => {
    const midnight = zonedTimeToUtc(2026, 3, 9, 0, 0, 0, 'America/Los_Angeles');
    expect(new Date(midnight).toISOString()).toBe('2026-03-09T07:00:00.000Z');
  });

  it('computes the next PT midnight across the spring-forward day', () => {
    // 2026-03-08 12:00 UTC = 04:00 PST (DST starts at 02:00 local, clocks jump to 03:00).
    const next = nextMidnightInZone(Date.parse('2026-03-08T12:00:00Z'), 'America/Los_Angeles');
    expect(new Date(next).toISOString()).toBe('2026-03-09T07:00:00.000Z');
  });

  it('computes the next PT midnight across the fall-back transition', () => {
    // 2026-11-01 is fall-back. Noon UTC is 04:00 PST after the 02:00 -> 01:00 fall back.
    const next = nextMidnightInZone(Date.parse('2026-11-01T12:00:00Z'), 'America/Los_Angeles');
    expect(new Date(next).toISOString()).toBe('2026-11-02T08:00:00.000Z');
  });

  it('a noon-PST instant before DST ends resets at the next PST midnight', () => {
    // 2026-10-31 19:00 UTC = 12:00 PDT. Next midnight is Nov 1 00:00 PDT = 07:00Z.
    const next = nextMidnightInZone(Date.parse('2026-10-31T19:00:00Z'), 'America/Los_Angeles');
    expect(new Date(next).toISOString()).toBe('2026-11-01T07:00:00.000Z');
  });

  it('nextResetAt fixed_daily_pt matches the DST-safe helper', () => {
    const now = Date.parse('2026-03-08T12:00:00Z');
    expect(nextResetAt('fixed_daily_pt', { type: 'fixed_daily_pt' }, now)).toBe(nextMidnightInZone(now, 'America/Los_Angeles'));
  });
});

describe('UTC windows', () => {
  it('next Monday 00:00 UTC (OpenCode Go weekly)', () => {
    const wed = Date.parse('2026-12-23T15:30:00Z');
    expect(new Date(nextMondayUtc(wed)).toISOString()).toBe('2026-12-28T00:00:00.000Z');
  });

  it('Monday exactly at 00:00 UTC points to the following Monday', () => {
    const monday = Date.parse('2026-12-28T00:00:00Z');
    expect(new Date(nextMondayUtc(monday)).toISOString()).toBe('2027-01-04T00:00:00.000Z');
  });

  it('next UTC midnight is strictly after now', () => {
    const now = Date.parse('2026-12-22T23:59:59Z');
    expect(new Date(nextUtcMidnight(now)).toISOString()).toBe('2026-12-23T00:00:00.000Z');
  });

  it('monthly cycle start and reset are consistent', () => {
    const now = Date.parse('2026-12-22T10:00:00Z');
    const start = currentMonthlyCycleStart(now, 5);
    const reset = nextMonthlyCycleReset(now, 5);
    expect(new Date(start).toISOString()).toBe('2026-12-05T00:00:00.000Z');
    expect(new Date(reset).toISOString()).toBe('2027-01-05T00:00:00.000Z');
    // Boundary: right after reset, the cycle start is the reset instant.
    const justAfter = reset + 60_000;
    expect(currentMonthlyCycleStart(justAfter, 5)).toBe(reset);
  });
});

describe('Rolling 5-hour from first use (OpenCode Go)', () => {
  it('ends 5h after the first request in the session', () => {
    const now = Date.parse('2026-12-22T10:00:00Z');
    const firstUseAt = now - 60 * 60_000; // 1h ago
    const reset = nextResetAt('rolling_5h', { type: 'rolling_5h', fromFirstUse: true }, now, { firstUseAt });
    expect(reset).toBe(firstUseAt + 5 * 3600_000);
  });

  it('starts a fresh window when the previous session expired', () => {
    const now = Date.parse('2026-12-22T10:00:00Z');
    const firstUseAt = now - 6 * 3600_000; // expired 1h ago
    const reset = nextResetAt('rolling_5h', { type: 'rolling_5h', fromFirstUse: true }, now, { firstUseAt });
    expect(reset).toBe(now + 5 * 3600_000);
  });

  it('uses oldest activity for normal rolling windows', () => {
    const now = Date.parse('2026-12-22T10:00:00Z');
    const oldest = now - 20_000; // 20s into a 1-minute window
    expect(nextResetAt('rolling_1m', { type: 'rolling_1m' }, now, { oldestActivityAt: oldest })).toBe(oldest + 60_000);
    // Activity older than the window is ignored and the countdown starts from now.
    const stale = now - 120_000;
    expect(nextResetAt('rolling_1m', { type: 'rolling_1m' }, now, { oldestActivityAt: stale })).toBe(now + 60_000);
  });

  it('manual windows never reset automatically', () => {
    const now = Date.parse('2026-12-22T10:00:00Z');
    expect(nextResetAt('manual', { type: 'manual' }, now)).toBeNull();
  });
});

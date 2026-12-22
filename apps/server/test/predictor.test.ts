import { describe, expect, it } from 'vitest';
import { computeBucketMetrics, exhaustionSortKey } from '../src/engine/predictor';
import { canFire, cooldownKey, inQuietHours, is429Spike, shouldAutoResolve } from '../src/engine/evaluator';

const now = Date.UTC(2026, 11, 22, 10, 0, 0);

describe('Burn-rate predictor', () => {
  it('computes percent used, ETA and willExhaustBeforeReset', () => {
    const m = computeBucketMetrics({
      limit: 1000,
      used: 800,
      remaining: 200,
      resetAt: now + 3600_000,
      now,
      burnRatePerMin: 10,
    });
    expect(m.percentUsed).toBe(80);
    expect(m.etaSecondsToExhaustion).toBe(1200); // 200 / 10 * 60
    expect(m.timeUntilResetSeconds).toBe(3600);
    expect(m.willExhaustBeforeReset).toBe(true);
    expect(m.riskLevel).toBe('WARNING');
    expect(exhaustionSortKey(m)).toBe(1200);
  });

  it('does not predict exhaustion when burn rate is zero', () => {
    const m = computeBucketMetrics({ limit: 1000, used: 100, remaining: 900, resetAt: now + 3600_000, now, burnRatePerMin: 0 });
    expect(m.etaSecondsToExhaustion).toBeNull();
    expect(m.willExhaustBeforeReset).toBe(false);
    expect(m.riskLevel).toBe('OK');
    expect(exhaustionSortKey(m)).toBe(Number.POSITIVE_INFINITY);
  });

  it('treats negative burn rate as zero (no negative ETA)', () => {
    const m = computeBucketMetrics({ limit: null, used: null, remaining: 50, resetAt: null, now, burnRatePerMin: -5 });
    expect(m.burnRatePerMin).toBe(0);
    expect(m.etaSecondsToExhaustion).toBeNull();
    expect(m.percentUsed).toBeNull();
  });

  it('maps thresholds to risk levels', () => {
    expect(computeBucketMetrics({ limit: 100, used: 60, remaining: 40, resetAt: now + 1000_000, now }).riskLevel).toBe('OK');
    expect(computeBucketMetrics({ limit: 100, used: 70, remaining: 30, resetAt: null, now }).riskLevel).toBe('WATCH');
    expect(computeBucketMetrics({ limit: 100, used: 86, remaining: 14, resetAt: null, now }).riskLevel).toBe('WARNING');
    expect(computeBucketMetrics({ limit: 100, used: 96, remaining: 4, resetAt: null, now }).riskLevel).toBe('CRITICAL');
    expect(computeBucketMetrics({ limit: 100, used: 100, remaining: 0, resetAt: null, now }).riskLevel).toBe('EXHAUSTED');
  });

  it('marks an active 429 spike critical even at low usage', () => {
    const m = computeBucketMetrics({ limit: 100, used: 10, remaining: 90, resetAt: null, now, active429Spike: true });
    expect(m.riskLevel).toBe('CRITICAL');
  });

  it('computes ETA for a balance bucket with no percentage', () => {
    const m = computeBucketMetrics({ limit: null, used: null, remaining: 50, resetAt: null, now, burnRatePerMin: 5 });
    expect(m.percentUsed).toBeNull();
    expect(m.etaSecondsToExhaustion).toBe(600);
    expect(m.willExhaustBeforeReset).toBe(false); // no reset window for manual balance
  });

  it('does not flag exhaustion when the reset happens first', () => {
    const m = computeBucketMetrics({ limit: 1000, used: 700, remaining: 300, resetAt: now + 60_000, now, burnRatePerMin: 2 });
    expect(m.etaSecondsToExhaustion).toBe(9000);
    expect(m.timeUntilResetSeconds).toBe(60);
    expect(m.willExhaustBeforeReset).toBe(false);
  });
});

describe('Alert dedup, cooldown and auto-resolve', () => {
  const cooldown = 30 * 60_000;

  it('allows the first alert and respects the cooldown afterwards', () => {
    expect(canFire(null, now, cooldown)).toBe(true);
    expect(canFire(now - 10 * 60_000, now, cooldown)).toBe(false);
    expect(canFire(now - 30 * 60_000, now, cooldown)).toBe(true);
    expect(canFire(now - 31 * 60_000, now, cooldown)).toBe(true);
  });

  it('builds stable per-account/bucket/rule/severity keys', () => {
    expect(cooldownKey('acct', 'bkt', 'threshold:90', 'WARNING')).toBe('acct:bkt:threshold:90:WARNING');
    expect(cooldownKey('acct', null, 'rate_limit_spike', 'WARNING')).toBe('acct:*:rate_limit_spike:WARNING');
  });

  it('auto-resolves only after dropping 10 points below the threshold (hysteresis)', () => {
    expect(shouldAutoResolve(90, 90)).toBe(false);
    expect(shouldAutoResolve(90, 81)).toBe(false);
    expect(shouldAutoResolve(90, 80)).toBe(true);
    expect(shouldAutoResolve(90, 75)).toBe(true);
    expect(shouldAutoResolve(null, 50)).toBe(false);
    expect(shouldAutoResolve(90, null)).toBe(false);
  });

  it('detects a 429 spike by count or share', () => {
    expect(is429Spike({ total: 100, errors429: 3, sinceMs: 300_000 })).toBe(true);
    expect(is429Spike({ total: 10, errors429: 2, sinceMs: 300_000 })).toBe(true); // 20% > 10%
    expect(is429Spike({ total: 100, errors429: 2, sinceMs: 300_000 })).toBe(false);
    expect(is429Spike({ total: 3, errors429: 1, sinceMs: 300_000 })).toBe(false);
  });
});

describe('Quiet hours (IST default)', () => {
  const quiet = { enabled: true, start: '22:00', end: '07:00', timezone: 'Asia/Kolkata' };

  it('queues alerts between 22:00 and 07:00 IST, including across midnight', () => {
    expect(inQuietHours(Date.parse('2026-12-22T18:00:00Z'), quiet)).toBe(true); // 23:30 IST
    expect(inQuietHours(Date.parse('2026-12-22T01:00:00Z'), quiet)).toBe(true); // 06:30 IST
    expect(inQuietHours(Date.parse('2026-12-22T02:00:00Z'), quiet)).toBe(false); // 07:30 IST
    expect(inQuietHours(Date.parse('2026-12-22T10:00:00Z'), quiet)).toBe(false); // 15:30 IST
  });

  it('handles daytime quiet windows and disabled mode', () => {
    const day = { enabled: true, start: '09:00', end: '17:00', timezone: 'Asia/Kolkata' };
    expect(inQuietHours(Date.parse('2026-12-22T06:00:00Z'), day)).toBe(true); // 11:30 IST
    expect(inQuietHours(Date.parse('2026-12-22T18:00:00Z'), day)).toBe(false); // 23:30 IST
    expect(inQuietHours(Date.parse('2026-12-22T18:00:00Z'), { ...quiet, enabled: false })).toBe(false);
    expect(inQuietHours(Date.parse('2026-12-22T18:00:00Z'), null)).toBe(false);
  });
});

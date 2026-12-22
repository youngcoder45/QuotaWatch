export type RiskLevel = 'OK' | 'WATCH' | 'WARNING' | 'CRITICAL' | 'EXHAUSTED';

export interface BucketMetricsInput {
  limit: number | null;
  used: number | null;
  remaining: number | null;
  resetAt: number | null;
  now: number;
  /** Net consumption per minute (positive = consuming). */
  burnRatePerMin?: number | null;
  /** True when a 429 spike was observed for this bucket in the last few minutes. */
  active429Spike?: boolean;
  /** True when the provider reported billing/credit exhaustion. */
  depleted?: boolean;
}

export interface BucketMetrics {
  limit: number | null;
  used: number | null;
  remaining: number | null;
  percentUsed: number | null;
  burnRatePerMin: number | null;
  burnRatePerHour: number | null;
  etaSecondsToExhaustion: number | null;
  timeUntilResetSeconds: number | null;
  willExhaustBeforeReset: boolean;
  riskLevel: RiskLevel;
}

/**
 * Pure burn-rate and exhaustion predictor.
 *
 * - percentUsed = (limit - remaining) / limit * 100 (or used / limit when remaining is unknown)
 * - etaSecondsToExhaustion = remaining / burnRate (null when burnRate <= 0)
 * - willExhaustBeforeReset = eta < timeUntilReset
 * - zero burn rate never predicts exhaustion (guards divide-by-zero)
 */
export function computeBucketMetrics(input: BucketMetricsInput): BucketMetrics {
  const limit = isFiniteNumber(input.limit) ? input.limit : null;
  const usedRaw = isFiniteNumber(input.used) ? input.used : null;
  let remaining = isFiniteNumber(input.remaining) ? input.remaining : null;
  let used = usedRaw;

  if (remaining == null && limit != null && used != null) remaining = limit - used;
  if (used == null && limit != null && remaining != null) used = limit - remaining;

  let percentUsed: number | null = null;
  if (limit != null && limit > 0) {
    percentUsed = ((used ?? limit - (remaining ?? limit)) / limit) * 100;
    if (!Number.isFinite(percentUsed)) percentUsed = null;
  }

  const rawBurn = isFiniteNumber(input.burnRatePerMin) ? (input.burnRatePerMin as number) : 0;
  const burnRatePerMin = rawBurn > 0 ? rawBurn : 0;

  let etaSecondsToExhaustion: number | null = null;
  if (remaining != null) {
    if (remaining <= 0) etaSecondsToExhaustion = 0;
    else if (burnRatePerMin > 0) etaSecondsToExhaustion = (remaining / burnRatePerMin) * 60;
  }

  const timeUntilResetSeconds =
    input.resetAt != null ? Math.max(0, (input.resetAt - input.now) / 1000) : null;

  const willExhaustBeforeReset =
    etaSecondsToExhaustion != null &&
    remaining != null &&
    remaining > 0 &&
    timeUntilResetSeconds != null &&
    timeUntilResetSeconds > 0 &&
    etaSecondsToExhaustion < timeUntilResetSeconds;

  let riskLevel: RiskLevel = 'OK';
  if (input.depleted || (remaining != null && remaining <= 0) || (percentUsed != null && percentUsed >= 100)) {
    riskLevel = 'EXHAUSTED';
  } else if ((percentUsed != null && percentUsed >= 95) || input.active429Spike || input.depleted) {
    riskLevel = 'CRITICAL';
  } else if ((percentUsed != null && percentUsed >= 85) || willExhaustBeforeReset) {
    riskLevel = 'WARNING';
  } else if ((percentUsed != null && percentUsed >= 70) || willExhaustBeforeReset) {
    riskLevel = 'WATCH';
  }

  return {
    limit,
    used,
    remaining,
    percentUsed,
    burnRatePerMin,
    burnRatePerHour: burnRatePerMin * 60,
    etaSecondsToExhaustion,
    timeUntilResetSeconds,
    willExhaustBeforeReset,
    riskLevel,
  };
}

function isFiniteNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Sort key for the "Will Hit Limit Soon" strip. */
export function exhaustionSortKey(metrics: BucketMetrics): number {
  if (!metrics.willExhaustBeforeReset || metrics.etaSecondsToExhaustion == null) return Number.POSITIVE_INFINITY;
  return metrics.etaSecondsToExhaustion;
}

export const RISK_ORDER: Record<RiskLevel, number> = {
  EXHAUSTED: 0,
  CRITICAL: 1,
  WARNING: 2,
  WATCH: 3,
  OK: 4,
};

import type { ResetRule, WindowKind } from '../providers/types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function windowMs(kind: WindowKind): number | null {
  switch (kind) {
    case 'rolling_1m':
      return MINUTE;
    case 'rolling_5m':
      return 5 * MINUTE;
    case 'rolling_10m':
      return 10 * MINUTE;
    case 'rolling_1h':
      return HOUR;
    case 'rolling_5h':
      return 5 * HOUR;
    case 'rolling_24h':
      return DAY;
    case 'rolling_7d':
      return 7 * DAY;
    default:
      return null;
  }
}

/** Offset in ms of the given timezone at a UTC instant (positive east of UTC). */
export function tzOffsetMs(utcMs: number, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = dtf.formatToParts(new Date(utcMs));
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  const asUtc = Date.UTC(map.year, map.month - 1, map.day, hour, map.minute, map.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

export function zonedDateParts(utcMs: number, timeZone: string): { year: number; month: number; day: number } {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = dtf.formatToParts(new Date(utcMs));
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  return { year: map.year, month: map.month, day: map.day };
}

/**
 * Convert a local wall-clock time in a timezone into a UTC epoch ms value.
 * Handles DST transitions by resolving the offset in two passes.
 */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string,
): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  let offset = tzOffsetMs(guess, timeZone);
  let utc = guess - offset;
  offset = tzOffsetMs(utc, timeZone);
  utc = guess - offset;
  return utc;
}

/** Next midnight in a given IANA timezone (DST-safe). */
export function nextMidnightInZone(now: number, timeZone: string): number {
  const { year, month, day } = zonedDateParts(now, timeZone);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, 0, timeZone);
}

/** Next midnight UTC strictly after now. */
export function nextUtcMidnight(now: number): number {
  return Math.floor(now / DAY) * DAY + DAY;
}

/** Next Monday 00:00 UTC strictly after now. */
export function nextMondayUtc(now: number): number {
  const dayStart = Math.floor(now / DAY) * DAY;
  const dow = new Date(dayStart).getUTCDay(); // 0 = Sunday, 1 = Monday
  let daysAhead = (8 - dow) % 7;
  let reset = dayStart + daysAhead * DAY;
  if (reset <= now) reset += 7 * DAY;
  return reset;
}

/** Next monthly cycle reset at 00:00 UTC on the chosen day of month. */
export function nextMonthlyCycleReset(now: number, dayOfMonth: number): number {
  const day = Math.max(1, Math.min(28, Math.floor(dayOfMonth || 1)));
  const d = new Date(now);
  let year = d.getUTCFullYear();
  let month = d.getUTCMonth();
  const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, daysInMonth(year, month));
  let candidate = Date.UTC(year, month, clampedDay, 0, 0, 0);
  if (candidate <= now) {
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
    candidate = Date.UTC(year, month, Math.min(day, daysInMonth(year, month)), 0, 0, 0);
  }
  return candidate;
}

/** Start of the current monthly cycle (most recent cycle boundary at or before now). */
export function currentMonthlyCycleStart(now: number, dayOfMonth: number): number {
  const day = Math.max(1, Math.min(28, Math.floor(dayOfMonth || 1)));
  const d = new Date(now);
  let year = d.getUTCFullYear();
  let month = d.getUTCMonth();
  const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  let candidate = Date.UTC(year, month, Math.min(day, daysInMonth(year, month)), 0, 0, 0);
  if (candidate > now) {
    month -= 1;
    if (month < 0) {
      month = 11;
      year -= 1;
    }
    candidate = Date.UTC(year, month, Math.min(day, daysInMonth(year, month)), 0, 0, 0);
  }
  return candidate;
}

export interface ResetContext {
  /** Start of the current rolling session (rolling_5h from first use). */
  firstUseAt?: number | null;
  /** Oldest request still inside the rolling window. */
  oldestActivityAt?: number | null;
  resetDayOfMonth?: number;
}

/**
 * Compute the next reset time for a window.
 * Rolling windows use the oldest activity (when known) so the countdown reflects
 * when the next slot frees up. Fixed windows align to calendar boundaries.
 */
export function nextResetAt(
  kind: WindowKind,
  rule: Partial<ResetRule> | undefined,
  now: number,
  ctx: ResetContext = {},
): number | null {
  const ms = windowMs(kind);
  if (ms != null) {
    if (kind === 'rolling_5h' && ctx.firstUseAt != null) {
      const sessionStart = ctx.firstUseAt;
      // A session lasts 5h from first use; a new session starts with the next request.
      let start = sessionStart;
      if (start + ms <= now) {
        // Session already expired. Count from the most recent activity when known.
        const recent = ctx.oldestActivityAt != null && ctx.oldestActivityAt + ms > now ? ctx.oldestActivityAt : now;
        start = recent;
      }
      return start + ms;
    }
    if (ctx.oldestActivityAt != null && ctx.oldestActivityAt + ms > now) {
      return ctx.oldestActivityAt + ms;
    }
    return now + ms;
  }
  switch (kind) {
    case 'fixed_daily_utc':
      return nextUtcMidnight(now);
    case 'fixed_daily_pt':
      return nextMidnightInZone(now, 'America/Los_Angeles');
    case 'weekly_monday_utc':
      return nextMondayUtc(now);
    case 'monthly_cycle_day':
      return nextMonthlyCycleReset(now, rule?.resetDayOfMonth ?? ctx.resetDayOfMonth ?? 1);
    case 'manual':
    default:
      return null;
  }
}

/** Check whether a stored reset time has passed. */
export function isExpired(resetAt: number | null | undefined, now: number): boolean {
  return resetAt != null && resetAt <= now;
}

/** Format seconds as a compact human countdown, e.g. "2h 14m" or "45s". */
export function formatDuration(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null || !Number.isFinite(totalSeconds)) return '—';
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s < 60) return `${s}s`;
  const minutes = Math.floor(s / 60);
  if (minutes < 60) return `${minutes}m ${s % 60}s`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

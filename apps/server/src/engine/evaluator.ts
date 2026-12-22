export interface QuietHoursConfig {
  enabled: boolean;
  /** Local time in the configured timezone, "HH:MM". */
  start: string;
  end: string;
  timezone: string;
}

/** Parse "HH:MM" into minutes since midnight. Returns null when invalid. */
export function parseHHMM(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/** Local minutes-since-midnight for an instant in an IANA timezone. */
export function localMinutes(now: number, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  });
  const parts = dtf.formatToParts(new Date(now));
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  return hour * 60 + (map.minute || 0);
}

/** True when `now` falls inside the quiet-hours window (supports wrap-around midnight). */
export function inQuietHours(now: number, quiet: QuietHoursConfig | null | undefined): boolean {
  if (!quiet || !quiet.enabled) return false;
  const start = parseHHMM(quiet.start);
  const end = parseHHMM(quiet.end);
  if (start == null || end == null || start === end) return false;
  const current = localMinutes(now, quiet.timezone || 'Asia/Kolkata');
  if (start < end) return current >= start && current < end;
  // Wraps past midnight, e.g. 22:00 -> 07:00
  return current >= start || current < end;
}

/** Epoch ms when the current quiet-hours window ends (next occurrence of quiet.end). */
export function quietHoursEnd(now: number, quiet: QuietHoursConfig | null | undefined): number {
  if (!quiet || !quiet.enabled) return now;
  const end = parseHHMM(quiet.end);
  if (end == null) return now;
  const current = localMinutes(now, quiet.timezone || 'Asia/Kolkata');
  let delta = (end - current + 1440) % 1440;
  if (delta === 0) delta = 1440;
  return now + delta * 60_000;
}

export function cooldownKey(accountId: string, bucketId: string | null, ruleType: string, severity: string): string {
  return `${accountId}:${bucketId ?? '*'}:${ruleType}:${severity}`;
}

/** Cooldown / dedup check. Returns true when the alert may fire. */
export function canFire(lastFiredAt: number | null | undefined, now: number, cooldownMs: number): boolean {
  if (lastFiredAt == null) return true;
  return now - lastFiredAt >= cooldownMs;
}

/**
 * Auto-resolve hysteresis: a threshold alert resolves only once usage drops
 * at least 10 percentage points below its threshold (or the bucket resets).
 */
export function shouldAutoResolve(
  threshold: number | null | undefined,
  currentPercent: number | null | undefined,
  hysteresis = 10,
): boolean {
  if (threshold == null || currentPercent == null) return false;
  return currentPercent <= threshold - hysteresis;
}

export interface SpikeWindowStats {
  total: number;
  errors429: number;
  sinceMs: number;
}

/** True when 429s exceed a count threshold or the 429 share of requests exceeds 10%. */
export function is429Spike(stats: SpikeWindowStats, minCount = 3, minShare = 0.1, minRequests = 5): boolean {
  if (stats.errors429 <= 0) return false;
  if (stats.errors429 >= minCount) return true;
  return stats.total >= minRequests && stats.errors429 / stats.total > minShare;
}

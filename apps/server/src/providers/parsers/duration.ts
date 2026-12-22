/**
 * Parsers for duration and reset-time formats used by AI providers.
 * Covers Go-style durations ("6m0s", "2m59.56s", "250ms"), unix seconds,
 * unix milliseconds and RFC 3339 / ISO timestamps.
 */

const GO_UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

const GO_DURATION_RE = /(\d+(?:\.\d+)?)(ms|s|m|h|d)/gy;

/** Parse a Go-style duration string into milliseconds. Returns null when invalid. */
export function parseGoDuration(value: string | null | undefined): number | null {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;
  GO_DURATION_RE.lastIndex = 0;
  let total = 0;
  let consumed = 0;
  let match: RegExpExecArray | null;
  while ((match = GO_DURATION_RE.exec(text)) !== null) {
    const amount = Number(match[1]);
    const unit = GO_UNIT_MS[match[2]];
    if (!Number.isFinite(amount) || unit == null) return null;
    total += amount * unit;
    consumed = GO_DURATION_RE.lastIndex;
  }
  if (consumed === 0) return null;
  // Anything left over that is not whitespace means the string is not a pure duration.
  if (text.slice(consumed).trim() !== '') return null;
  return Math.round(total);
}

/** True when the string is a valid Go-style duration. */
export function isGoDuration(value: string): boolean {
  return parseGoDuration(value) !== null;
}

/**
 * Parse a reset header value that may be a Go duration, unix seconds,
 * unix milliseconds or an RFC 3339 / ISO timestamp. Returns epoch ms.
 */
export function parseResetTime(value: string | number | null | undefined, now = Date.now()): number | null {
  if (value == null) return null;
  if (typeof value === 'number') return fromEpochNumber(value);
  const text = String(value).trim();
  if (!text) return null;

  // Numeric string: epoch seconds or milliseconds.
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    return fromEpochNumber(Number(text));
  }

  // RFC 3339 / ISO 8601 timestamp (also accepts a trailing Z or offset).
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(text)) {
    const parsed = Date.parse(text.replace(' ', 'T'));
    if (Number.isFinite(parsed)) return parsed;
  }

  // Unix timestamp with an @ prefix (some rate-limit headers use it).
  if (/^@\d+$/.test(text)) return fromEpochNumber(Number(text.slice(1)));

  // Go-style duration relative to now.
  const duration = parseGoDuration(text);
  if (duration !== null) return now + duration;

  return null;
}

function fromEpochNumber(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  // >= 1e11 is treated as milliseconds (year 5138 in seconds, so safe).
  if (value >= 1e11) return Math.round(value);
  // Unix seconds.
  return Math.round(value * 1000);
}

/** Parse a Retry-After header (seconds or HTTP date) into seconds. */
export function parseRetryAfter(value: string | number | null | undefined, now = Date.now()): number | null {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? Math.max(0, value) : null;
  const text = String(value).trim();
  if (!text) return null;
  if (/^\d+(?:\.\d+)?$/.test(text)) return Math.max(0, Number(text));
  const ms = Date.parse(text);
  if (Number.isFinite(ms)) return Math.max(0, Math.ceil((ms - now) / 1000));
  const duration = parseGoDuration(text);
  return duration !== null ? Math.ceil(duration / 1000) : null;
}

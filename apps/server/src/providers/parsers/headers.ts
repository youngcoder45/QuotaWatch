import type { HeadersLike } from '../types';

/** Read a header by name from either a Fetch Headers object or a plain record. */
export function getHeader(headers: HeadersLike | undefined | null, name: string): string | undefined {
  if (!headers) return undefined;
  if (typeof (headers as Headers).get === 'function') {
    const value = (headers as Headers).get(name);
    return value == null ? undefined : value;
  }
  const record = headers as Record<string, string | string[] | undefined>;
  const wanted = name.toLowerCase();
  for (const key of Object.keys(record)) {
    if (key.toLowerCase() === wanted) {
      const value = record[key];
      if (Array.isArray(value)) return value[0];
      return value;
    }
  }
  return undefined;
}

/** Collect all headers into a lowercase plain object. */
export function normalizeHeaders(headers: HeadersLike | undefined | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (typeof (headers as Headers).forEach === 'function') {
    (headers as Headers).forEach((value, key) => {
      out[key.toLowerCase()] = value;
    });
    return out;
  }
  for (const [key, value] of Object.entries(headers as Record<string, string | string[] | undefined>)) {
    if (value == null) continue;
    out[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
  }
  return out;
}

/** Parse a header value as a finite number. Returns null for empty/invalid values. */
export function num(value: string | number | null | undefined): number | null {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).trim().replace(/,/g, '');
  if (!text) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Extract a sanitized header subset that only contains rate-limit / request-id data. */
export function pickRateLimitHeaders(headers: HeadersLike | undefined | null): Record<string, string> {
  const all = normalizeHeaders(headers);
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(all)) {
    if (
      key.startsWith('x-ratelimit') ||
      key.startsWith('ratelimit') ||
      key.startsWith('anthropic-ratelimit') ||
      key === 'retry-after' ||
      key === 'request-id' ||
      key === 'x-request-id' ||
      key === 'x-envoy-upstream-service-time' ||
      key === 'x-opencode-session' ||
      key === 'x-quotawatch-id'
    ) {
      out[key] = value;
    }
  }
  return out;
}

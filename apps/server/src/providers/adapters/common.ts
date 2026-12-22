import type {
  AccountLike,
  BucketKind,
  BucketPreset,
  ClassifiedError,
  HeadersLike,
  NormalizedSnapshot,
  ParsedLimitSignal,
  ResetRule,
  TelemetryMode,
  WindowKind,
} from '../types';
import { classifyGeneric } from '../parsers/errors';
import { getHeader, num } from '../parsers/headers';
import { parseResetTime } from '../parsers/duration';
import { assertSafeOutboundUrl } from '../../lib/outbound';

export interface FetchJsonResult {
  ok: boolean;
  status: number;
  headers: Headers;
  json: any;
  text: string;
}

/** Small fetch helper with a timeout. Network errors return status 0. */
export async function fetchJson(
  url: string,
  init: RequestInit = {},
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<FetchJsonResult> {
  const fetchImpl = opts.fetchImpl || fetch;
  if (!opts.fetchImpl) {
    // Production fetches: block loopback/private/metadata destinations (SSRF guard).
    await assertSafeOutboundUrl(url);
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15_000);
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, headers: res.headers, json, text };
  } catch (error: any) {
    return {
      ok: false,
      status: 0,
      headers: new Headers(),
      json: null,
      text: String(error?.message || error),
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function resolveAccountBase(account: AccountLike, fallback: string): string {
  return (account.base_url || fallback || '').replace(/\/+$/, '');
}

/** Default bearer auth header for admin-style pollers. */
export function bearer(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

export function snapshot(partial: Partial<NormalizedSnapshot> & {
  modelPattern: string;
  bucketKind: BucketKind;
  windowKind: WindowKind;
  telemetrySource: TelemetryMode;
}): NormalizedSnapshot {
  return {
    limit: null,
    used: null,
    remaining: null,
    resetAt: null,
    unit: 'requests',
    confidence: 'high',
    ...partial,
  };
}

export function preset(partial: Partial<BucketPreset> & {
  modelPattern: string;
  bucketKind: BucketKind;
  windowKind: WindowKind;
  telemetrySource: TelemetryMode;
}): BucketPreset {
  return {
    limit: null,
    unit: 'requests',
    ...partial,
  };
}

export function resetRuleFor(windowKind: WindowKind, extra: Partial<ResetRule> = {}): ResetRule {
  return { type: windowKind, ...extra };
}

/** Generic OpenAI-style header parsing used by several adapters. */
export function parseOpenAiStyleHeaders(
  headers: HeadersLike,
  model: string,
  opts: { modelPattern?: string } = {},
): ParsedLimitSignal[] {
  const pattern = opts.modelPattern ?? (model || '*');
  const signals: ParsedLimitSignal[] = [];
  const limitReq = num(getHeader(headers, 'x-ratelimit-limit-requests'));
  const remainingReq = num(getHeader(headers, 'x-ratelimit-remaining-requests'));
  const resetReq = parseResetTime(getHeader(headers, 'x-ratelimit-reset-requests'));
  if (limitReq != null || remainingReq != null) {
    signals.push({
      bucketKind: 'REQUESTS',
      modelPattern: pattern,
      windowKind: 'rolling_1m',
      limit: limitReq,
      remaining: remainingReq,
      used: limitReq != null && remainingReq != null ? Math.max(0, limitReq - remainingReq) : null,
      resetAt: resetReq,
      unit: 'requests',
    });
  }
  const limitTok = num(getHeader(headers, 'x-ratelimit-limit-tokens'));
  const remainingTok = num(getHeader(headers, 'x-ratelimit-remaining-tokens'));
  const resetTok = parseResetTime(getHeader(headers, 'x-ratelimit-reset-tokens'));
  if (limitTok != null || remainingTok != null) {
    signals.push({
      bucketKind: 'TOKENS',
      modelPattern: pattern,
      windowKind: 'rolling_1m',
      limit: limitTok,
      remaining: remainingTok,
      used: limitTok != null && remainingTok != null ? Math.max(0, limitTok - remainingTok) : null,
      resetAt: resetTok,
      unit: 'tokens',
    });
  }
  return signals;
}

export function genericClassify(status: number, body: unknown, headers?: HeadersLike): ClassifiedError {
  return classifyGeneric(status, body, headers);
}

export function isObj(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function firstNumber(...values: unknown[]): number | null {
  for (const value of values) {
    if (value == null || value === '') continue;
    const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** UTC date parts helper. */
export function utcDateString(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function utcDayStart(now: number): number {
  return Math.floor(now / 86_400_000) * 86_400_000;
}

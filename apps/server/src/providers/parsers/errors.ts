import type { ClassifiedError, HeadersLike } from '../types';
import { getHeader } from './headers';
import { parseRetryAfter } from './duration';

/** Pull a message / code out of a provider error body (object or string). */
export function extractErrorInfo(body: unknown): { message: string; code: string; type: string; rawText: string } {
  let rawText = '';
  let parsed: any = body;
  if (typeof body === 'string') {
    rawText = body;
    try {
      parsed = JSON.parse(body);
    } catch {
      parsed = null;
    }
  } else if (body && typeof body === 'object') {
    rawText = JSON.stringify(body);
  }
  const err = parsed && typeof parsed === 'object' ? (parsed as any).error ?? parsed : null;
  const message =
    (err && typeof err === 'object'
      ? err.message ?? err.detail ?? err.msg ?? err.error?.message
      : typeof err === 'string'
        ? err
        : null) ??
    (parsed && typeof parsed === 'object' ? (parsed as any).message ?? (parsed as any).detail : null) ??
    rawText ??
    '';
  const codeLike =
    (err && typeof err === 'object' ? err.code ?? err.type ?? err.status : null) ??
    (parsed && typeof parsed === 'object' ? (parsed as any).code ?? (parsed as any).error_code : null) ??
    '';
  return {
    message: String(message ?? '').slice(0, 2000),
    code: String(codeLike ?? ''),
    type: String(err && typeof err === 'object' ? err.type ?? err.code ?? '' : ''),
    rawText: rawText.slice(0, 4000),
  };
}

export function retryAfterFromHeaders(headers?: HeadersLike): number | null {
  return parseRetryAfter(getHeader(headers, 'retry-after'));
}

const BILLING_CODES = new Set([
  'insufficient_quota',
  'credit_balance_exhausted',
  'organization_spend_limit_exceeded',
  'enforced_spend_limit_reached',
  'billing_hard_limit_reached',
  'openrouter_credits',
  'openrouter_key_limit',
  'openrouter_in_flight_budget',
  'insufficient_balance',
  'payment_required',
  'balance_exhausted',
  'quota_exceeded',
]);

/**
 * Generic classifier. Adapters specialise this with their own codes.
 * Billing / credit exhaustion is always ACCOUNT_ACTION_REQUIRED and never retryable.
 */
export function classifyGeneric(
  status: number,
  body: unknown,
  headers?: HeadersLike,
  providerId = 'generic',
): ClassifiedError {
  const info = extractErrorInfo(body);
  const haystack = `${info.code} ${info.type} ${info.message} ${info.rawText}`.toLowerCase();
  const retryAfterSec = retryAfterFromHeaders(headers);
  const base = { message: info.message || `HTTP ${status}`, code: info.code || undefined, retryAfterSec };

  if (status === 0) {
    return { ...base, class: 'server_error', retryable: true, accountActionRequired: false };
  }

  // Explicit billing / spend-cap conditions, even when reported as 429.
  if (
    BILLING_CODES.has(info.code) ||
    /credit_balance_exhausted|organization_spend_limit_exceeded|enforced_spend_limit_reached|insufficient_quota|insufficient balance|billing hard limit|out of credits|payment required/.test(
      haystack,
    )
  ) {
    return { ...base, class: 'billing', retryable: false, accountActionRequired: true };
  }

  if (status === 402) {
    return { ...base, class: 'billing', retryable: false, accountActionRequired: true };
  }

  if (status === 401 || status === 403) {
    return { ...base, class: 'auth', retryable: false, accountActionRequired: true };
  }

  // Upstream overload is not the user's quota.
  if (status === 529 || /overloaded_error|server_is_overloaded|service overloaded|overloaded/.test(haystack)) {
    return { ...base, class: 'overload', retryable: true, accountActionRequired: false };
  }
  if (status === 503) {
    return { ...base, class: 'overload', retryable: true, accountActionRequired: false };
  }

  if (status === 429) {
    if (/concurrency|1302|too many concurrent|parallel/.test(haystack)) {
      return { ...base, class: 'concurrency_limit', retryable: true, accountActionRequired: false };
    }
    if (/slow_down|acceleration|ramp/.test(haystack)) {
      return { ...base, class: 'ramp_limit', retryable: true, accountActionRequired: false };
    }
    if (/shared_pool|upstream_provider|provider.*capacity/.test(haystack)) {
      return { ...base, class: 'upstream', retryable: true, accountActionRequired: false };
    }
    return { ...base, class: 'rate_limit', retryable: true, accountActionRequired: false };
  }

  if (status === 400 || status === 404 || status === 422) {
    return { ...base, class: 'bad_request', retryable: false, accountActionRequired: false };
  }
  if (status >= 500) {
    return { ...base, class: 'server_error', retryable: true, accountActionRequired: false };
  }
  return { ...base, class: status >= 400 ? 'upstream' : 'none', retryable: status >= 400, accountActionRequired: false };
}

/** Build a "none" classification for successful responses. */
export function noError(): ClassifiedError {
  return { class: 'none', retryable: false, accountActionRequired: false, message: '' };
}

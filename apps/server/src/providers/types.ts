import type { ProviderReport } from '../telemetry/types';
export type TelemetryMode = 'LIVE_API' | 'LIVE_HEADER' | 'PROXY_METER' | 'LOCAL_DAEMON' | 'MANUAL';

export type ProviderCategory = 'api' | 'gateway' | 'coding_plan' | 'cloud_subscription' | 'manual';

export type AuthType =
  | 'bearer'
  | 'raw_header'
  | 'x_api_key'
  | 'admin_bearer'
  | 'cloudflare_token'
  | 'local_only'
  | 'none';

export type BucketKind =
  | 'RPM'
  | 'RPD'
  | 'RPH'
  | 'TPM'
  | 'TPD'
  | 'REQUESTS'
  | 'CONCURRENCY'
  | 'CREDITS'
  | 'NEURONS'
  | 'USD_BALANCE'
  | 'MONTHLY_CALLS'
  | 'AUDIO_SECONDS'
  | 'TOKENS'
  | 'SPEND'
  | 'CUSTOM';

export type WindowKind =
  | 'rolling_1m'
  | 'rolling_5m'
  | 'rolling_10m'
  | 'rolling_1h'
  | 'rolling_5h'
  | 'rolling_24h'
  | 'rolling_7d'
  | 'fixed_daily_utc'
  | 'fixed_daily_pt'
  | 'weekly_monday_utc'
  | 'monthly_cycle_day'
  | 'manual';

export interface ResetRule {
  type: WindowKind;
  resetDayOfMonth?: number;
  timezone?: string;
  windowSeconds?: number;
  /** For rolling_5h that starts from the first request in a session. */
  fromFirstUse?: boolean;
}

export type HeadersLike = Headers | Record<string, string | string[] | undefined>;

export interface ParsedLimitSignal {
  bucketKind: BucketKind;
  modelPattern?: string;
  limit?: number | null;
  remaining?: number | null;
  used?: number | null;
  resetAt?: number | null;
  windowKind?: WindowKind;
  unit?: string;
  meta?: Record<string, unknown>;
}

export interface NormalizedSnapshot {
  reports?: ProviderReport[];
  bucketId?: string;
  modelPattern: string;
  bucketKind: BucketKind;
  windowKind: WindowKind;
  limit: number | null;
  used: number | null;
  remaining: number | null;
  resetAt: number | null;
  resetRule?: ResetRule;
  unit: string;
  telemetrySource: TelemetryMode;
  confidence: 'high' | 'medium' | 'low';
  status?: string;
  rawMetadata?: Record<string, unknown>;
}

export interface ClassifiedError {
  class:
    | 'none'
    | 'rate_limit'
    | 'ramp_limit'
    | 'concurrency_limit'
    | 'billing'
    | 'overload'
    | 'auth'
    | 'bad_request'
    | 'server_error'
    | 'upstream';
  retryable: boolean;
  accountActionRequired: boolean;
  retryAfterSec?: number | null;
  message: string;
  code?: string;
}

export interface CredentialField {
  key: string;
  label: string;
  type: 'text' | 'password' | 'select' | 'number' | 'boolean';
  required?: boolean;
  options?: { value: string; label: string }[];
  placeholder?: string;
  help?: string;
  default?: unknown;
}

export interface ConfigField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'boolean' | 'json' | 'textarea';
  options?: { value: string; label: string }[];
  default?: unknown;
  help?: string;
  placeholder?: string;
}

export interface BucketPreset {
  label?: string;
  modelPattern: string;
  bucketKind: BucketKind;
  windowKind: WindowKind;
  limit: number | null;
  unit: string;
  telemetrySource: TelemetryMode;
  resetRule?: ResetRule;
  rawMetadata?: Record<string, unknown>;
}

export interface AccountLike {
  id: string;
  slug: string;
  adapter_id: string;
  label: string;
  base_url: string | null;
  region: string | null;
  currency: string | null;
  tier_preset: string | null;
  key_type: string | null;
  project_group_id: string | null;
  poll_interval_sec?: number;
  config: Record<string, any>;
  demo?: number;
}

export interface PollOptions {
  now?: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface UsageNumbers {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
  reasoningTokens?: number;
}

export interface ProviderAdapter {
  id: string;
  displayName: string;
  category: ProviderCategory;
  description: string;
  defaultBaseUrl: string;
  authType: AuthType;
  telemetryModes: TelemetryMode[];
  needsKey: boolean;
  docsHint: string;
  credentialFields: CredentialField[];
  configFields?: ConfigField[];
  defaultPollIntervalSec?: number;
  /** Static preset. Used when buildDefaultPresets is not provided. */
  defaultLimitsPreset: BucketPreset[];
  /** Optional account-aware preset builder (tier, region, plan and custom buckets). */
  buildDefaultPresets?: (account: AccountLike) => BucketPreset[];
  /** Resolve the upstream base URL for proxy requests for this account. */
  resolveBaseUrl?: (account: AccountLike) => string;
  /** Inject provider-specific auth headers on proxied requests. */
  injectAuthHeaders?: (headers: Record<string, string>, secrets: Record<string, string>) => void;
  /** Optional custom cost estimate (USD). Return null to use the generic price table. */
  estimateCostUsd?: (usage: UsageNumbers, model: string, account: AccountLike, now: number) => number | null;
  /** Optional neurons estimate for Cloudflare Workers AI. */
  estimateNeurons?: (usage: UsageNumbers, model: string, account: AccountLike) => number | null;
  poll: (account: AccountLike, secrets: Record<string, string>, opts?: PollOptions) => Promise<NormalizedSnapshot[]>;
  parseResponseHeaders: (
    headers: HeadersLike,
    model: string,
    status: number,
    body?: unknown,
    account?: AccountLike,
  ) => ParsedLimitSignal[];
  classifyError: (status: number, body: unknown, headers?: HeadersLike) => ClassifiedError;
}

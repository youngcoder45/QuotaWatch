export interface ReconciledMetric {
  reported: number | null;
  provisional: number | null;
  total: number | null;
  coverage: 'reported' | 'partial' | 'local_only' | 'unknown';
  unknownEvents: number;
}
export interface Accounting {
  scopeId: string; from: number; to: number;
  cost: ReconciledMetric; tokens: ReconciledMetric; requests: ReconciledMetric;
}
export type TelemetryMode = 'LIVE_API' | 'LIVE_HEADER' | 'PROXY_METER' | 'LOCAL_DAEMON' | 'MANUAL';
export type RiskLevel = 'OK' | 'WATCH' | 'WARNING' | 'CRITICAL' | 'EXHAUSTED';

export interface ResetRule {
  type?: string;
  resetDayOfMonth?: number;
  timezone?: string;
  fromFirstUse?: boolean;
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
  burnRate5m?: number;
  burnRate30m?: number;
  active429Spike?: boolean;
}

export interface BucketTelemetry {
  id: string;
  accountId: string;
  label: string;
  modelPattern: string;
  bucketKind: string;
  windowKind: string;
  limit: number | null;
  used: number | null;
  remaining: number | null;
  resetAt: number | null;
  resetRule: ResetRule;
  unit: string;
  telemetrySource: TelemetryMode;
  confidence: string;
  manualOverride: boolean;
  rawMetadata: Record<string, any>;
  updatedAt: number;
  metrics: BucketMetrics;
  sparkline: number[];
  isPlaceholder: boolean;
  isStale: boolean;
}

export interface PollerInfo {
  lastPollAt: number | null;
  nextPollAt: number | null;
  lastError: string | null;
  failures: number;
  stale: boolean;
  lastSuccessAt: number | null;
}

export interface AccountTelemetry {
  id: string;
  slug: string;
  adapterId: string;
  adapterName: string;
  category: string;
  description: string;
  label: string;
  baseUrl: string | null;
  region: string | null;
  currency: string | null;
  tierPreset: string | null;
  keyType: string | null;
  projectGroupId: string | null;
  pollIntervalSec: number;
  isEnabled: boolean;
  demo: boolean;
  config: Record<string, any>;
  maskedSecrets: Record<string, string>;
  telemetryModes: TelemetryMode[];
  needsKey: boolean;
  docsHint: string;
  poller: PollerInfo;
  buckets: BucketTelemetry[];
  tightestBucket: BucketTelemetry | null;
  riskLevel: RiskLevel;
  telemetrySources: TelemetryMode[];
  spend24h: number;
  accounting: Accounting | null;
  accounting24h: Accounting | null;
  sourceHealth: { status: string; observedAt: number } | null;
}

export interface PriorityItem {
  accountId: string;
  accountLabel: string;
  bucketId: string;
  bucketLabel: string;
  bucketKind: string;
  unit: string;
  remaining: number | null;
  limit: number | null;
  percentUsed: number | null;
  etaSecondsToExhaustion: number;
  timeUntilResetSeconds: number | null;
  riskLevel: RiskLevel;
  telemetrySource: string;
  demo: boolean;
}

export interface AlertEvent {
  id: string;
  dedupKey?: string;
  ruleId?: string | null;
  accountId: string | null;
  bucketId: string | null;
  severity: string;
  state: string;
  ruleType?: string;
  title: string;
  body: string;
  channelsSent?: Record<string, any>;
  channelsSentJson?: string;
  ackedAt: number | null;
  silencedUntil: number | null;
  createdAt: number;
  resolvedAt: number | null;
  acked?: boolean;
  silenced?: boolean;
}

export interface TelemetrySnapshot {
  serverTime: number;
  timezone: string;
  accounts: AccountTelemetry[];
  summary: {
    activeProviders: number;
    totalProviders: number;
    tightest: {
      accountId: string;
      accountLabel: string;
      bucketId: string;
      bucketLabel: string;
      unit: string;
      telemetrySource: string;
      remaining: number | null;
      limit: number | null;
      percentUsed: number | null;
      etaSecondsToExhaustion: number | null;
      timeUntilResetSeconds: number | null;
      riskLevel: RiskLevel;
    } | null;
    alertsFiring: number;
    requests24h: number;
    tokens24h: number;
    spend24h: number;
    inFlight: number;
    peakDeepSeek: boolean;
    ollamaOffPeak: boolean;
    utcNow: string;
    demoAccounts: number;
    accounting: { reportedUsd: number | null; provisionalUsd: number | null; unknownScopes: number; scopeCount: number; unverifiedScopes: number; requestsReported: number | null; requestsLocal: number | null; tokensReported: number | null; tokensLocal: number | null };
  };
  priority: PriorityItem[];
  activeAlerts: AlertEvent[];
  sseClients: number;
}

export interface RequestEvent {
  accountId: string;
  id?: number;
  model: string | null;
  endpoint: string;
  isStream: boolean;
  statusCode: number;
  errorClass: string;
  latencyMs: number;
  ttftMs: number | null;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  costUsd: number;
  isEstimated: boolean;
  isRetry: boolean;
  createdAt: number;
}

export interface LogRow extends Omit<RequestEvent, 'id'> {
  id: number;
  clientRequestId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  retryAfterSec: number | null;
  isAborted: number | boolean;
  cacheWriteTokens: number;
  reasoningTokens: number;
  costMicrodollars: number;
  neuronsEst: number;
  upstreamRequestId: string | null;
  rawHeaders: Record<string, string>;
  isByok: number | boolean;
  demo: number | boolean;
  createdAt: number;
}

export interface AuthStatus {
  authenticated: boolean;
  via: 'cookie' | 'bypass' | null;
  username: string | null;
  hasUser: boolean;
  bypassEnabled: boolean;
  isLocal: boolean;
}

export interface AdapterCatalogEntry {
  id: string;
  displayName: string;
  category: string;
  description: string;
  defaultBaseUrl: string;
  authType: string;
  telemetryModes: TelemetryMode[];
  needsKey: boolean;
  docsHint: string;
  credentialFields: Array<{
    key: string;
    label: string;
    type: 'text' | 'password' | 'select' | 'number' | 'boolean';
    required?: boolean;
    options?: { value: string; label: string }[];
    placeholder?: string;
    help?: string;
    default?: unknown;
  }>;
  configFields: Array<{
    key: string;
    label: string;
    type: 'text' | 'number' | 'select' | 'boolean' | 'json' | 'textarea';
    options?: { value: string; label: string }[];
    default?: unknown;
    help?: string;
    placeholder?: string;
  }>;
  prebuilt: boolean;
  defaultPollIntervalSec: number;
}

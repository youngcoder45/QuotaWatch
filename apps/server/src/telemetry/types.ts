/** Values are additive only within identical scopes, units and disjoint coverage. */
export type Metric = 'requests' | 'tokens' | 'cost';
export interface UsageObservation {
  eventId: string;
  source: 'proxy' | 'sdk' | 'cli' | 'legacy';
  occurredAt: number;
  /** Provider ID identifies an attempt, not a logical operation with retries. */
  upstreamRequestId?: string;
  attemptId?: string;
  model?: string;
  requests?: number | null;
  tokens?: number | null;
  costUsd?: number | null;
  estimated?: boolean;
}
export interface ProviderReport {
  stream: string;
  metric: Metric;
  unit: string;
  startAt: number;
  endAt: number;
  value: number;
  observedAt: number;
  complete: boolean;
  revision: string;
}
export interface ReconciledMetric {
  reported: number | null;
  provisional: number | null;
  /** No combined total is asserted for partial/overlapping coverage. */
  total: number | null;
  coverage: 'reported' | 'partial' | 'local_only' | 'unknown';
  unknownEvents: number;
}

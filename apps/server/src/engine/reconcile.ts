import { modelMatches } from '../lib/models';
import type Database from 'better-sqlite3';
import type { Metric, ReconciledMetric } from '../telemetry/types';

interface Observation {
  account_id: string; model: string | null; attempt_key: string; correlation_key: string | null; source: string; occurred_at: number; received_at: number;
  requests: number | null; tokens: number | null; cost_usd: number | null; estimated: number;
}
interface Report {
  id: number; stream: string; start_at: number; end_at: number; value: number; complete: number; observed_at: number;
}
const preference: Record<string, number> = { proxy: 0, sdk: 1, cli: 2, legacy: 3 };
/** Aggregate reports cover events; they are never added to the events they cover. */
export function reconcileMetric(sqlite: Database.Database, scopeId: string, metric: Metric, from: number, to: number, options: { localOnly?: boolean; accountIds?: string[]; modelPattern?: string } = {}): ReconciledMetric {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to <= from) throw new Error('Invalid reconciliation interval.');
  const field = metric === 'cost' ? 'cost_usd' : metric;
  const rows = sqlite.prepare('SELECT * FROM telemetry_observations WHERE scope_id = ? ORDER BY occurred_at, received_at, id').all(scopeId) as Observation[];
  // Union explicit attempt aliases with provider request IDs, including late arrival.
  const parents = new Map<string, string>();
  function root(key: string): string {
    const parent = parents.get(key);
    if (!parent || parent === key) return key;
    const resolved = root(parent);
    parents.set(key, resolved);
    return resolved;
  }
  for (const row of rows) if (row.correlation_key) parents.set(root(row.correlation_key), root(row.attempt_key));
  const attempts = new Map<string, Observation[]>();
  for (const row of rows) {
    if (options.accountIds && !options.accountIds.includes(row.account_id)) continue;
    const key = root(row.attempt_key);
    const list = attempts.get(key) || [];
    list.push(row);
    attempts.set(key, list);
  }
  const reports = options.localOnly ? [] : sqlite.prepare(`SELECT * FROM provider_reports
    WHERE scope_id = ? AND metric = ? AND start_at < ? AND end_at > ?
    ORDER BY observed_at DESC, id DESC`).all(scopeId, metric, to, from) as Report[];
  const latest = new Map<string, Report>();
  for (const report of reports) {
    const key = JSON.stringify([report.stream, report.start_at]);
    if (!latest.has(key)) latest.set(key, report);
  }
  const selected = [...latest.values()].sort((a, b) => a.start_at - b.start_at || a.end_at - b.end_at);
  const ambiguous = selected.some((r, i) => r.start_at < from || r.end_at > to || !r.complete || (i > 0 && r.start_at < selected[i - 1].end_at));
  const contained = selected.filter(r => r.start_at >= from && r.end_at <= to);
  const reported = contained.length && !contained.some((r, i) => i > 0 && r.start_at < contained[i - 1].end_at)
    ? contained.reduce((sum, r) => sum + r.value, 0) : null;
  let provisional = 0;
  let localCount = 0;
  let unknownEvents = 0;
  for (const observations of attempts.values()) {
    if (options.modelPattern && !modelMatches(options.modelPattern, observations.find(o => o.model)?.model || '')) continue;
    // Earliest observation fixes attempt time; provider IDs must identify attempts, not retries.
    const occurredAt = observations[0].occurred_at;
    if (occurredAt < from || occurredAt >= to) continue;
    if (selected.some(r => r.complete && r.start_at <= occurredAt && r.end_at > occurredAt)) continue;
    observations.sort((a, b) => a.estimated - b.estimated || preference[a.source] - preference[b.source] || a.received_at - b.received_at);
    const known = observations.find(r => r[field] != null);
    localCount++;
    if (known) provisional += known[field]!;
    else unknownEvents++;
  }
  const hasLocal = localCount > 0;
  const coverage = selected.length ? (ambiguous ? 'partial' : 'reported') : hasLocal ? 'local_only' : 'unknown';
  return {
    reported, provisional: hasLocal ? provisional : null,
    total: ambiguous || unknownEvents || (!selected.length && !hasLocal) ? null : (reported || 0) + provisional,
    coverage, unknownEvents,
  };
}
export function reconcileScope(sqlite: Database.Database, scopeId: string, from: number, to: number) {
  return {
    scopeId, from, to,
    cost: reconcileMetric(sqlite, scopeId, 'cost', from, to),
    requests: reconcileMetric(sqlite, scopeId, 'requests', from, to),
    tokens: reconcileMetric(sqlite, scopeId, 'tokens', from, to),
  };
}

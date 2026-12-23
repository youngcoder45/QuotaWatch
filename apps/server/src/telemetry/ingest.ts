import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { ProviderAccountRow } from '../db/schema';
import type { ProviderReport, UsageObservation } from './types';
import { HttpError } from '../lib/http';

function identifier(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 256) throw new HttpError(400, 'invalid_event', field + ' must be a nonempty string of at most 256 characters.');
  return value;
}
function amount(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) throw new HttpError(400, 'invalid_event', 'Invalid usage amount.');
  return value;
}
/** Explicit billing identities join credentials; absent identity remains isolated. */
export function ensureScope(sqlite: Database.Database, account: ProviderAccountRow): string {
  const existing = sqlite.prepare('SELECT scope_id FROM account_scopes WHERE account_id = ?').get(account.id) as { scope_id: string } | undefined;
  if (existing) return existing.scope_id;
  const config = JSON.parse(account.configJson || '{}');
  const external = typeof config.billingScope === 'string' && config.billingScope.trim() ? config.billingScope.trim() : 'account:' + account.id;
  const id = createHash('sha256').update(JSON.stringify([account.adapterId, external])).digest('hex');
  sqlite.prepare('INSERT OR IGNORE INTO billing_scopes VALUES (?, ?, ?, ?)').run(id, account.adapterId, external, Date.now());
  sqlite.prepare('INSERT INTO account_scopes VALUES (?, ?)').run(account.id, id);
  return id;
}
export function ingestObservation(sqlite: Database.Database, account: ProviderAccountRow, raw: UsageObservation, now = Date.now()): boolean {
  if (!raw || typeof raw !== 'object') throw new HttpError(400, 'invalid_event', 'Event must be an object.');
  const eventId = identifier(raw.eventId, 'eventId');
  if (!['proxy', 'sdk', 'cli', 'legacy'].includes(raw.source)) throw new HttpError(400, 'invalid_event', 'Unknown source.');
  if (!Number.isSafeInteger(raw.occurredAt) || raw.occurredAt < 0 || raw.occurredAt > now + 300_000) throw new HttpError(400, 'invalid_event', 'Invalid event timestamp.');
  if (raw.estimated != null && typeof raw.estimated !== 'boolean') throw new HttpError(400, 'invalid_event', 'estimated must be boolean.');
  const upstream = raw.upstreamRequestId == null ? null : identifier(raw.upstreamRequestId, 'upstreamRequestId');
  const attempt = raw.attemptId == null ? null : identifier(raw.attemptId, 'attemptId');
  const key = upstream ? 'provider:' + upstream : attempt ? 'attempt:' + attempt : raw.source + ':' + account.id + ':' + eventId;
  const model = raw.model == null ? null : identifier(raw.model, 'model');
  const values = [key, raw.occurredAt, model, amount(raw.requests), amount(raw.tokens), amount(raw.costUsd), raw.estimated === false ? 0 : 1, attempt ? 'attempt:' + attempt : null];
  const existing = sqlite.prepare('SELECT attempt_key, occurred_at, model, requests, tokens, cost_usd, estimated, correlation_key FROM telemetry_observations WHERE account_id = ? AND source = ? AND event_id = ?')
    .get(account.id, raw.source, eventId) as Record<string, unknown> | undefined;
  if (existing) {
    if (JSON.stringify(Object.values(existing)) !== JSON.stringify(values)) throw new HttpError(409, 'event_conflict', 'Event ID was already used with different content.');
    return false;
  }
  const scope = ensureScope(sqlite, account);
  sqlite.prepare(`INSERT INTO telemetry_observations
    (scope_id, account_id, source, event_id, attempt_key, occurred_at, received_at, model, requests, tokens, cost_usd, estimated, correlation_key)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(scope, account.id, raw.source, eventId, key, raw.occurredAt, now, model, ...values.slice(3));
  return true;
}
export function ingestReport(sqlite: Database.Database, account: ProviderAccountRow, report: ProviderReport): void {
  identifier(report.stream, 'stream');
  identifier(report.revision, 'revision');
  const units = { requests: 'requests', tokens: 'tokens', cost: 'USD' };
  if (!(report.metric in units) || report.unit !== units[report.metric]) throw new Error('Unsupported report metric/unit.');
  if (![report.startAt, report.endAt, report.observedAt].every(Number.isSafeInteger) || report.startAt < 0 || report.endAt <= report.startAt || report.observedAt < report.startAt) throw new Error('Invalid report interval.');
  if (!Number.isFinite(report.value) || Math.abs(report.value) > Number.MAX_SAFE_INTEGER || (report.metric !== 'cost' && report.value < 0) || typeof report.complete !== 'boolean') throw new Error('Invalid report value/completeness.');
  sqlite.prepare(`INSERT OR IGNORE INTO provider_reports
    (scope_id, stream, metric, unit, start_at, end_at, value, observed_at, complete, revision)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(ensureScope(sqlite, account), report.stream, report.metric, report.unit,
      report.startAt, report.endAt, report.value, report.observedAt, report.complete ? 1 : 0, report.revision);
}
export function mintCollectorToken(sqlite: Database.Database, accountId: string, expiresAt: number): { id: string; token: string } {
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now() || expiresAt > Date.now() + 366 * 86_400_000) throw new HttpError(400, 'invalid_expiry', 'Token expiry must be within one year.');
  const token = randomUUID() + randomUUID();
  const id = randomUUID();
  sqlite.prepare('INSERT INTO collector_tokens VALUES (?, ?, ?, ?, NULL, ?)').run(id, accountId, tokenHash(token), expiresAt, Date.now());
  return { id, token };
}
export function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

import type Database from 'better-sqlite3';
import type { ProviderAccountRow } from '../db/schema';
import { ingestObservation } from './ingest';

/** Idempotent upgrade: existing proxy logs remain visible after raw-log pruning. */
export function backfillProxyLogs(sqlite: Database.Database): number {
  const accounts = sqlite.prepare('SELECT * FROM provider_accounts WHERE demo = 0').all() as Record<string, any>[];
  let count = 0;
  sqlite.transaction(() => {
    for (const row of accounts) {
      const account = { id: row.id, adapterId: row.adapter_id, configJson: row.config_json } as ProviderAccountRow;
      const logs = sqlite.prepare(`SELECT * FROM request_logs l WHERE account_id = ? AND demo = 0
        AND NOT EXISTS (SELECT 1 FROM telemetry_observations o WHERE o.account_id = l.account_id
          AND o.source = 'proxy' AND o.event_id = CAST(l.id AS TEXT))`).all(account.id) as Record<string, any>[];
      for (const log of logs) {
        ingestObservation(sqlite, account, { source: 'proxy', eventId: String(log.id), occurredAt: log.created_at,
          upstreamRequestId: log.upstream_request_id || undefined, model: log.model || undefined,
          requests: 1, tokens: log.input_tokens + log.output_tokens, costUsd: log.cost_usd, estimated: true });
        count++;
      }
    }
  })();
  return count;
}

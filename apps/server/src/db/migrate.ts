import type Database from 'better-sqlite3';

/** Schema creation SQL. Mirrors apps/server/src/db/schema.ts. Safe to run on every boot. */
export const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_accounts (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  adapter_id TEXT NOT NULL,
  label TEXT NOT NULL,
  base_url TEXT,
  region TEXT,
  currency TEXT,
  tier_preset TEXT,
  key_type TEXT,
  project_group_id TEXT,
  poll_interval_sec INTEGER NOT NULL DEFAULT 300,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  auth_mode TEXT,
  encrypted_secrets_json TEXT,
  config_json TEXT NOT NULL DEFAULT '{}',
  demo INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS quota_buckets (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  model_pattern TEXT NOT NULL DEFAULT '*',
  bucket_kind TEXT NOT NULL,
  window_kind TEXT NOT NULL,
  limit_value REAL,
  used_value REAL,
  remaining_value REAL,
  reset_at INTEGER,
  reset_rule_json TEXT NOT NULL DEFAULT '{}',
  unit TEXT NOT NULL DEFAULT 'requests',
  telemetry_source TEXT NOT NULL,
  confidence TEXT NOT NULL DEFAULT 'high',
  manual_override INTEGER NOT NULL DEFAULT 0,
  raw_metadata_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_quota_buckets_account ON quota_buckets (account_id);

CREATE TABLE IF NOT EXISTS request_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL,
  client_request_id TEXT,
  model TEXT,
  endpoint TEXT NOT NULL,
  is_stream INTEGER NOT NULL DEFAULT 0,
  status_code INTEGER NOT NULL,
  error_class TEXT NOT NULL DEFAULT 'none',
  error_code TEXT,
  error_message TEXT,
  retry_after_sec REAL,
  is_retry INTEGER NOT NULL DEFAULT 0,
  is_estimated INTEGER NOT NULL DEFAULT 0,
  is_aborted INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cached_tokens INTEGER NOT NULL DEFAULT 0,
  cache_write_tokens INTEGER NOT NULL DEFAULT 0,
  reasoning_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  cost_microdollars REAL NOT NULL DEFAULT 0,
  neurons_est REAL NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  ttft_ms INTEGER,
  upstream_request_id TEXT,
  raw_headers_json TEXT NOT NULL DEFAULT '{}',
  is_byok INTEGER NOT NULL DEFAULT 0,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_request_logs_account_created ON request_logs (account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_request_logs_model_created ON request_logs (model, created_at);

CREATE TABLE IF NOT EXISTS usage_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL,
  bucket_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  used REAL,
  remaining REAL,
  limit_value REAL
);
CREATE INDEX IF NOT EXISTS idx_usage_snapshots_bucket_ts ON usage_snapshots (bucket_id, ts);

CREATE TABLE IF NOT EXISTS alert_rules (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL DEFAULT 'global',
  account_id TEXT,
  bucket_id TEXT,
  rule_type TEXT NOT NULL,
  threshold REAL,
  severity TEXT NOT NULL DEFAULT 'WARNING',
  enabled INTEGER NOT NULL DEFAULT 1,
  config_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_events (
  id TEXT PRIMARY KEY,
  dedup_key TEXT NOT NULL,
  rule_id TEXT,
  account_id TEXT,
  bucket_id TEXT,
  severity TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'FIRING',
  rule_type TEXT NOT NULL DEFAULT 'threshold',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  channels_sent_json TEXT NOT NULL DEFAULT '{}',
  acked_at INTEGER,
  silenced_until INTEGER,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_alert_events_state ON alert_events (state);
CREATE INDEX IF NOT EXISTS idx_alert_events_created ON alert_events (created_at);
`;

export function migrate(sqlite: Database.Database): void {
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.exec(MIGRATION_SQL);
}

// Allow `tsx src/db/migrate.ts` to run migrations directly.
if (import.meta.url === `file://${process.argv[1]}`) {
  const { initDb } = await import('./index');
  initDb();
  // eslint-disable-next-line no-console
  console.log('[migrate] database ready');
}

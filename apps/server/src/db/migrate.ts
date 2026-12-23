import type Database from 'better-sqlite3';
import { TELEMETRY_SQL } from './telemetrySchema';
import { createBackup } from '../lib/backups';
import { decryptJson, encryptJson } from '../crypto/vault';

/** Schema creation SQL. Mirrors apps/server/src/db/schema.ts. Safe to run on every boot. */
export const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  session_epoch INTEGER NOT NULL DEFAULT 0,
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
  deliver_after INTEGER,
  resolved_by TEXT,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_alert_events_state ON alert_events (state);
CREATE INDEX IF NOT EXISTS idx_alert_events_created ON alert_events (created_at);
`;

const BASE_TABLES = [
  'users',
  'settings',
  'provider_accounts',
  'quota_buckets',
  'request_logs',
  'usage_snapshots',
  'alert_rules',
  'alert_events',
];

function hasTable(sqlite: Database.Database, name: string): boolean {
  return !!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

function hasColumn(sqlite: Database.Database, table: string, column: string): boolean {
  if (!hasTable(sqlite, table)) return false;
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return cols.some((c) => c.name === column);
}

function addColumnIfMissing(sqlite: Database.Database, table: string, column: string, definition: string): void {
  if (!hasColumn(sqlite, table, column)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

/** Baseline: all 1.0.0 tables and indexes. */
function migrateV1(sqlite: Database.Database): void {
  sqlite.exec(MIGRATION_SQL);
}

/** v2: session epoch, alert resolve/delivery fields, hot-path indexes. */
function migrateV2(sqlite: Database.Database): void {
  addColumnIfMissing(sqlite, 'users', 'session_epoch', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(sqlite, 'alert_events', 'resolved_by', 'TEXT');
  addColumnIfMissing(sqlite, 'alert_events', 'deliver_after', 'INTEGER');
  sqlite.exec(`
    CREATE INDEX IF NOT EXISTS idx_alert_events_dedup ON alert_events (dedup_key, state);
    CREATE INDEX IF NOT EXISTS idx_alert_events_account_created ON alert_events (account_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_usage_snapshots_account_ts ON usage_snapshots (account_id, ts);
    CREATE INDEX IF NOT EXISTS idx_request_logs_created ON request_logs (created_at);
  `);
  // Move the Antigravity local connector token out of plain config into encrypted secrets.
  try {
    const rows = sqlite
      .prepare("SELECT id, encrypted_secrets_json, config_json FROM provider_accounts WHERE adapter_id = 'antigravity'")
      .all() as Array<{ id: string; encrypted_secrets_json: string | null; config_json: string }>;
    for (const row of rows) {
      let config: Record<string, any>;
      try {
        config = JSON.parse(row.config_json || '{}');
      } catch {
        continue;
      }
      const token = typeof config.localConnectorToken === 'string' ? config.localConnectorToken.trim() : '';
      if (!token) continue;
      const secrets = decryptJson<Record<string, string>>(row.encrypted_secrets_json);
      if (!secrets.localConnectorToken) secrets.localConnectorToken = token;
      delete config.localConnectorToken;
      sqlite
        .prepare('UPDATE provider_accounts SET encrypted_secrets_json = ?, config_json = ? WHERE id = ?')
        .run(encryptJson(secrets), JSON.stringify(config), row.id);
    }
  } catch {
    /* never block a migration on token cleanup */
  }
}

export const LATEST_SCHEMA_VERSION = 4;

export function schemaVersion(sqlite: Database.Database): number {
  const row = sqlite.pragma('user_version', { simple: true }) as number;
  return Number(row) || 0;
}

export interface MigrateResult {
  from: number;
  to: number;
  backupPath: string | null;
}

export function migrate(sqlite: Database.Database): MigrateResult {
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  const from = schemaVersion(sqlite);
  const hasDataTables = BASE_TABLES.some((name) => hasTable(sqlite, name));
  if (from >= LATEST_SCHEMA_VERSION) {
    return { from, to: from, backupPath: null };
  }

  // Upgrade path only: take a backup before changing an existing database.
  let backupPath: string | null = null;
  if (from > 0 || hasDataTables) {
    try {
      backupPath = createBackup(sqlite, `migrate-v${from}-to-v${LATEST_SCHEMA_VERSION}`);
    } catch (error) {
      // Never block the app on a backup failure, but report it.
      // eslint-disable-next-line no-console
      console.error('[migrate] pre-migration backup failed:', String((error as any)?.message || error));
    }
  }

  const run = sqlite.transaction(() => {
    if (from < 1) migrateV1(sqlite);
    if (from < 2) migrateV2(sqlite);
    if (from < 3) sqlite.exec(TELEMETRY_SQL);
    if (from < 4) {
      addColumnIfMissing(sqlite, 'telemetry_observations', 'correlation_key', 'TEXT');
      sqlite.exec('CREATE INDEX IF NOT EXISTS idx_observations_correlation ON telemetry_observations(scope_id, correlation_key)');
    }
    sqlite.pragma(`user_version = ${LATEST_SCHEMA_VERSION}`);
  });
  run();
  return { from, to: LATEST_SCHEMA_VERSION, backupPath };
}

// Allow `tsx src/db/migrate.ts` to run migrations directly.
if (import.meta.url === `file://${process.argv[1]}`) {
  const { initDb } = await import('./index');
  initDb();
  // eslint-disable-next-line no-console
  console.log('[migrate] database ready');
}

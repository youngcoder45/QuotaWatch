import { describe, expect, it, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate, LATEST_SCHEMA_VERSION, schemaVersion } from '../src/db/migrate';

const V1_SQL = (() => {
  // Build a 1.0.0-shaped database: v2 columns are added by the migration, not present here.
  return `
  CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE provider_accounts (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, adapter_id TEXT NOT NULL, label TEXT NOT NULL, base_url TEXT, region TEXT, currency TEXT, tier_preset TEXT, key_type TEXT, project_group_id TEXT, poll_interval_sec INTEGER NOT NULL DEFAULT 300, is_enabled INTEGER NOT NULL DEFAULT 1, auth_mode TEXT, encrypted_secrets_json TEXT, config_json TEXT NOT NULL DEFAULT '{}', demo INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE quota_buckets (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, model_pattern TEXT NOT NULL DEFAULT '*', bucket_kind TEXT NOT NULL, window_kind TEXT NOT NULL, limit_value REAL, used_value REAL, remaining_value REAL, reset_at INTEGER, reset_rule_json TEXT NOT NULL DEFAULT '{}', unit TEXT NOT NULL DEFAULT 'requests', telemetry_source TEXT NOT NULL, confidence TEXT NOT NULL DEFAULT 'high', manual_override INTEGER NOT NULL DEFAULT 0, raw_metadata_json TEXT NOT NULL DEFAULT '{}', updated_at INTEGER NOT NULL);
  CREATE TABLE request_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, client_request_id TEXT, model TEXT, endpoint TEXT NOT NULL, is_stream INTEGER NOT NULL DEFAULT 0, status_code INTEGER NOT NULL, error_class TEXT NOT NULL DEFAULT 'none', error_code TEXT, error_message TEXT, retry_after_sec REAL, is_retry INTEGER NOT NULL DEFAULT 0, is_estimated INTEGER NOT NULL DEFAULT 0, is_aborted INTEGER NOT NULL DEFAULT 0, input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0, cached_tokens INTEGER NOT NULL DEFAULT 0, cache_write_tokens INTEGER NOT NULL DEFAULT 0, reasoning_tokens INTEGER NOT NULL DEFAULT 0, cost_usd REAL NOT NULL DEFAULT 0, cost_microdollars REAL NOT NULL DEFAULT 0, neurons_est REAL NOT NULL DEFAULT 0, latency_ms INTEGER NOT NULL DEFAULT 0, ttft_ms INTEGER, upstream_request_id TEXT, raw_headers_json TEXT NOT NULL DEFAULT '{}', is_byok INTEGER NOT NULL DEFAULT 0, demo INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
  CREATE TABLE usage_snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, bucket_id TEXT NOT NULL, ts INTEGER NOT NULL, used REAL, remaining REAL, limit_value REAL);
  CREATE TABLE alert_rules (id TEXT PRIMARY KEY, scope TEXT NOT NULL DEFAULT 'global', account_id TEXT, bucket_id TEXT, rule_type TEXT NOT NULL, threshold REAL, severity TEXT NOT NULL DEFAULT 'WARNING', enabled INTEGER NOT NULL DEFAULT 1, config_json TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE alert_events (id TEXT PRIMARY KEY, dedup_key TEXT NOT NULL, rule_id TEXT, account_id TEXT, bucket_id TEXT, severity TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'FIRING', rule_type TEXT NOT NULL DEFAULT 'threshold', title TEXT NOT NULL, body TEXT NOT NULL, channels_sent_json TEXT NOT NULL DEFAULT '{}', acked_at INTEGER, silenced_until INTEGER, created_at INTEGER NOT NULL, resolved_at INTEGER);
  INSERT INTO users VALUES ('u1', 'admin', 'scrypt$x$y', 1);
  `;
})();

const tempDirs: string[] = [];
function tempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'qw-migrate-'));
  tempDirs.push(dir);
  return join(dir, 'test.db');
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

describe('database migrations', () => {
  it('creates the latest schema from an empty database and is idempotent', () => {
    const sqlite = new Database(':memory:');
    const first = migrate(sqlite);
    expect(first.from).toBe(0);
    expect(first.to).toBe(LATEST_SCHEMA_VERSION);
    expect(schemaVersion(sqlite)).toBe(LATEST_SCHEMA_VERSION);
    const again = migrate(sqlite);
    expect(again.backupPath).toBeNull();
    const cols = (sqlite.prepare('PRAGMA table_info(alert_events)').all() as Array<{ name: string }>).map((c) => c.name);
    expect(cols).toContain('resolved_by');
    expect(cols).toContain('deliver_after');
    const userCols = (sqlite.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map((c) => c.name);
    expect(userCols).toContain('session_epoch');
    sqlite.close();
  });

  it('upgrades a 1.0.0 database, keeps rows and writes a backup first', () => {
    const path = tempDbPath();
    const sqlite = new Database(path);
    sqlite.exec(V1_SQL);
    sqlite.pragma('user_version = 1');
    const result = migrate(sqlite);
    expect(result.from).toBe(1);
    expect(result.to).toBe(LATEST_SCHEMA_VERSION);
    expect(result.backupPath).toBeTruthy();
    expect(existsSync(result.backupPath!)).toBe(true);
    const backups = readdirSync(join(path, '..', 'backups'));
    expect(backups.some((f) => f.endsWith('.db'))).toBe(true);
    const user = sqlite.prepare('SELECT * FROM users WHERE id = ?').get('u1') as any;
    expect(user.username).toBe('admin');
    expect(user.session_epoch).toBe(0);
    sqlite.close();
  });

  it('backs up and upgrades a legacy database with user_version 0', () => {
    const path = tempDbPath();
    const sqlite = new Database(path);
    sqlite.exec(V1_SQL);
    const result = migrate(sqlite);
    expect(result.from).toBe(0);
    expect(result.to).toBe(LATEST_SCHEMA_VERSION);
    expect(result.backupPath).toBeTruthy();
    const cols = (sqlite.prepare('PRAGMA table_info(alert_events)').all() as Array<{ name: string }>).map((c) => c.name);
    expect(cols).toContain('resolved_by');
    sqlite.close();
  });
});

it('enforces telemetry identity and preserves accounting evidence outside log retention', () => {
  const sqlite = new Database(':memory:');
  migrate(sqlite);
  sqlite.prepare('INSERT INTO billing_scopes VALUES (?, ?, ?, ?)').run('s', 'openai', 'org', 1);
  expect(() => sqlite.prepare('INSERT INTO billing_scopes VALUES (?, ?, ?, ?)').run('t', 'openai', 'org', 1)).toThrow();
  expect(() => sqlite.prepare('INSERT INTO account_scopes VALUES (?, ?)').run('missing', 's')).toThrow();
  for (const table of ['telemetry_observations', 'provider_reports', 'collector_tokens', 'telemetry_sync']) {
    expect(sqlite.prepare("SELECT name FROM sqlite_master WHERE name = ?").get(table)).toBeTruthy();
  }
  migrate(sqlite);
  expect(sqlite.prepare('SELECT COUNT(*) as n FROM billing_scopes').get()).toEqual({ n: 1 });
  sqlite.close();
});

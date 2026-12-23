/** Durable accounting evidence is independent of request-log retention. */
export const TELEMETRY_SQL = `
CREATE TABLE billing_scopes (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  external_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(provider, external_id)
);
CREATE TABLE account_scopes (
  account_id TEXT PRIMARY KEY REFERENCES provider_accounts(id) ON DELETE CASCADE,
  scope_id TEXT NOT NULL REFERENCES billing_scopes(id)
);
CREATE TABLE telemetry_observations (
  id INTEGER PRIMARY KEY,
  scope_id TEXT NOT NULL REFERENCES billing_scopes(id),
  account_id TEXT NOT NULL REFERENCES provider_accounts(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  event_id TEXT NOT NULL,
  attempt_key TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  received_at INTEGER NOT NULL,
  model TEXT,
  requests REAL,
  tokens REAL,
  cost_usd REAL,
  estimated INTEGER NOT NULL,
  UNIQUE(account_id, source, event_id)
);
CREATE INDEX idx_observations_scope_time ON telemetry_observations(scope_id, occurred_at);
CREATE INDEX idx_observations_attempt ON telemetry_observations(scope_id, attempt_key);
CREATE TABLE provider_reports (
  id INTEGER PRIMARY KEY,
  scope_id TEXT NOT NULL REFERENCES billing_scopes(id),
  stream TEXT NOT NULL,
  metric TEXT NOT NULL,
  unit TEXT NOT NULL,
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  value REAL NOT NULL,
  observed_at INTEGER NOT NULL,
  complete INTEGER NOT NULL DEFAULT 0,
  revision TEXT NOT NULL,
  UNIQUE(scope_id, stream, metric, unit, start_at, end_at, revision)
);
CREATE INDEX idx_reports_scope_time ON provider_reports(scope_id, start_at, end_at);
CREATE TABLE collector_tokens (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES provider_accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE telemetry_sync (
  account_id TEXT NOT NULL REFERENCES provider_accounts(id) ON DELETE CASCADE,
  stream TEXT NOT NULL,
  cursor TEXT,
  status TEXT NOT NULL,
  observed_at INTEGER NOT NULL,
  PRIMARY KEY(account_id, stream)
);
`;

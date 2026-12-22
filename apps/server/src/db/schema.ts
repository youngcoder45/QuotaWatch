import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** All timestamps are epoch milliseconds (integer). JSON columns are stored as text. */

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  sessionEpoch: integer('session_epoch').notNull().default(0),
  createdAt: integer('created_at').notNull(),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const providerAccounts = sqliteTable('provider_accounts', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  adapterId: text('adapter_id').notNull(),
  label: text('label').notNull(),
  baseUrl: text('base_url'),
  region: text('region'),
  currency: text('currency'),
  tierPreset: text('tier_preset'),
  keyType: text('key_type'),
  projectGroupId: text('project_group_id'),
  pollIntervalSec: integer('poll_interval_sec').notNull().default(300),
  isEnabled: integer('is_enabled').notNull().default(1),
  authMode: text('auth_mode'),
  encryptedSecretsJson: text('encrypted_secrets_json'),
  configJson: text('config_json').notNull().default('{}'),
  demo: integer('demo').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const quotaBuckets = sqliteTable(
  'quota_buckets',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    modelPattern: text('model_pattern').notNull().default('*'),
    bucketKind: text('bucket_kind').notNull(),
    windowKind: text('window_kind').notNull(),
    limitValue: real('limit_value'),
    usedValue: real('used_value'),
    remainingValue: real('remaining_value'),
    resetAt: integer('reset_at'),
    resetRuleJson: text('reset_rule_json').notNull().default('{}'),
    unit: text('unit').notNull().default('requests'),
    telemetrySource: text('telemetry_source').notNull(),
    confidence: text('confidence').notNull().default('high'),
    manualOverride: integer('manual_override').notNull().default(0),
    rawMetadataJson: text('raw_metadata_json').notNull().default('{}'),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [index('idx_quota_buckets_account').on(table.accountId)],
);

export const requestLogs = sqliteTable(
  'request_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: text('account_id').notNull(),
    clientRequestId: text('client_request_id'),
    model: text('model'),
    endpoint: text('endpoint').notNull(),
    isStream: integer('is_stream').notNull().default(0),
    statusCode: integer('status_code').notNull(),
    errorClass: text('error_class').notNull().default('none'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    retryAfterSec: real('retry_after_sec'),
    isRetry: integer('is_retry').notNull().default(0),
    isEstimated: integer('is_estimated').notNull().default(0),
    isAborted: integer('is_aborted').notNull().default(0),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    cachedTokens: integer('cached_tokens').notNull().default(0),
    cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
    reasoningTokens: integer('reasoning_tokens').notNull().default(0),
    costUsd: real('cost_usd').notNull().default(0),
    costMicrodollars: real('cost_microdollars').notNull().default(0),
    neuronsEst: real('neurons_est').notNull().default(0),
    latencyMs: integer('latency_ms').notNull().default(0),
    ttftMs: integer('ttft_ms'),
    upstreamRequestId: text('upstream_request_id'),
    rawHeadersJson: text('raw_headers_json').notNull().default('{}'),
    isByok: integer('is_byok').notNull().default(0),
    demo: integer('demo').notNull().default(0),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('idx_request_logs_account_created').on(table.accountId, table.createdAt),
    index('idx_request_logs_model_created').on(table.model, table.createdAt),
    index('idx_request_logs_created').on(table.createdAt),
  ],
);

export const usageSnapshots = sqliteTable(
  'usage_snapshots',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: text('account_id').notNull(),
    bucketId: text('bucket_id').notNull(),
    ts: integer('ts').notNull(),
    used: real('used'),
    remaining: real('remaining'),
    limitValue: real('limit_value'),
  },
  (table) => [
    index('idx_usage_snapshots_bucket_ts').on(table.bucketId, table.ts),
    index('idx_usage_snapshots_account_ts').on(table.accountId, table.ts),
  ],
);

export const alertRules = sqliteTable('alert_rules', {
  id: text('id').primaryKey(),
  scope: text('scope').notNull().default('global'),
  accountId: text('account_id'),
  bucketId: text('bucket_id'),
  ruleType: text('rule_type').notNull(),
  threshold: real('threshold'),
  severity: text('severity').notNull().default('WARNING'),
  enabled: integer('enabled').notNull().default(1),
  configJson: text('config_json').notNull().default('{}'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const alertEvents = sqliteTable(
  'alert_events',
  {
    id: text('id').primaryKey(),
    dedupKey: text('dedup_key').notNull(),
    ruleId: text('rule_id'),
    accountId: text('account_id'),
    bucketId: text('bucket_id'),
    severity: text('severity').notNull(),
    state: text('state').notNull().default('FIRING'),
    ruleType: text('rule_type').notNull().default('threshold'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    channelsSentJson: text('channels_sent_json').notNull().default('{}'),
    ackedAt: integer('acked_at'),
    silencedUntil: integer('silenced_until'),
    deliverAfter: integer('deliver_after'),
    resolvedBy: text('resolved_by'),
    createdAt: integer('created_at').notNull(),
    resolvedAt: integer('resolved_at'),
  },
  (table) => [
    index('idx_alert_events_state').on(table.state),
    index('idx_alert_events_created').on(table.createdAt),
    index('idx_alert_events_dedup').on(table.dedupKey, table.state),
    index('idx_alert_events_account_created').on(table.accountId, table.createdAt),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type SettingsRow = typeof settings.$inferSelect;
export type ProviderAccountRow = typeof providerAccounts.$inferSelect;
export type QuotaBucketRow = typeof quotaBuckets.$inferSelect;
export type RequestLogRow = typeof requestLogs.$inferSelect;
export type UsageSnapshotRow = typeof usageSnapshots.$inferSelect;
export type AlertRuleRow = typeof alertRules.$inferSelect;
export type AlertEventRow = typeof alertEvents.$inferSelect;

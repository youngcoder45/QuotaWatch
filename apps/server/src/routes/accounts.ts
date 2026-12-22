import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { getSqlite, schema } from '../db';
import type { ProviderAccountRow, QuotaBucketRow } from '../db/schema';
import { adapterCatalog, getAdapter } from '../providers/registry';
import { decryptJson, encryptJson, maskSecrets, safeEqual } from '../crypto/vault';
import {
  accountRowToLike,
  bucketResetRule,
  notifyTelemetryDirty,
  parseJson,
  refreshProxyBuckets,
  seedAccountBuckets,
} from '../engine/monitor';
import { nextResetAt } from '../engine/windows';
import { forgetAccount, pollAccount, rescheduleAccount } from '../poller';
import { pollingControl } from '../lib/runtimeState';
import { bodyJson, isLoopbackIp, slugify, asBool, asNumber } from '../lib/http';
import { extractJsonPath } from '../lib/pricing';
import { requireAuth } from './auth';

function publicAccount(row: ProviderAccountRow) {
  const secrets = decryptJson<Record<string, string>>(row.encryptedSecretsJson);
  return {
    id: row.id,
    slug: row.slug,
    adapterId: row.adapterId,
    label: row.label,
    baseUrl: row.baseUrl,
    region: row.region,
    currency: row.currency,
    tierPreset: row.tierPreset,
    keyType: row.keyType,
    projectGroupId: row.projectGroupId,
    pollIntervalSec: row.pollIntervalSec,
    isEnabled: row.isEnabled === 1,
    config: parseJson<Record<string, any>>(row.configJson, {}),
    maskedSecrets: maskSecrets(secrets),
    demo: row.demo === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function withConfigDefaults(adapter: ReturnType<typeof getAdapter>, raw: unknown): Record<string, any> {
  const config: Record<string, any> = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, any>) } : {};
  if (!adapter) return config;
  for (const field of adapter.configFields || []) {
    if (field.default !== undefined && config[field.key] === undefined) {
      config[field.key] = field.default;
    }
  }
  return config;
}

function applyConfigToColumns(
  adapterId: string,
  config: Record<string, any>,
  current: Partial<Pick<ProviderAccountRow, 'keyType' | 'tierPreset' | 'region' | 'projectGroupId' | 'currency'>>,
): Pick<ProviderAccountRow, 'keyType' | 'tierPreset' | 'region' | 'projectGroupId' | 'currency'> {
  const keyType =
    (config.keyType != null ? String(config.keyType) : null) ??
    (adapterId === 'opencode' && config.mode != null ? String(config.mode) : null) ??
    current.keyType ??
    null;
  const tierPreset = (config.tierPreset != null ? String(config.tierPreset) : null) ?? current.tierPreset ?? null;
  const region = (config.region != null ? String(config.region) : null) ?? current.region ?? null;
  const projectGroupId = (config.projectId != null ? String(config.projectId) : null) ?? current.projectGroupId ?? null;
  let currency = (config.balanceCurrency != null ? String(config.balanceCurrency) : null) ?? current.currency ?? null;
  if (adapterId === 'kimi' && !currency) currency = region === 'cn' ? 'CNY' : 'USD';
  return { keyType, tierPreset, region, projectGroupId, currency };
}

function uniqueSlug(db: Db, base: string): string {
  const root = slugify(base) || 'provider';
  let candidate = root;
  let i = 2;
  while (db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.slug, candidate)).get()) {
    candidate = `${root}-${i}`;
    i += 1;
  }
  return candidate;
}

function splitSecretsAndConfig(adapter: ReturnType<typeof getAdapter>, inputSecrets: Record<string, unknown>, config: Record<string, any>) {
  const secrets: Record<string, string> = {};
  const nextConfig = { ...config };
  for (const [key, value] of Object.entries(inputSecrets || {})) {
    if (typeof value !== 'string') continue;
    if (key.startsWith('config.')) {
      nextConfig[key.slice('config.'.length)] = value;
    } else if (value.trim() !== '') {
      secrets[key] = value.trim();
    }
  }
  void adapter;
  return { secrets, config: nextConfig };
}

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function registerAccountRoutes(app: FastifyInstance, db: Db): void {
  const auth = { preHandler: requireAuth(db) };

  // Adapter catalog for the Add Provider wizard.
  app.get('/api/adapters', auth, async () => ({ adapters: adapterCatalog() }));

  // Ad-hoc credential verification before saving a new account.
  app.post('/api/adapters/test', auth, async (req, reply) => {
    const body = bodyJson(req);
    const adapterId = String(body.adapterId || '');
    const adapter = getAdapter(adapterId);
    if (!adapter) return reply.code(400).send({ ok: false, error: `Unknown adapter "${adapterId}"` });
    const { secrets, config: mergedConfig } = splitSecretsAndConfig(
      adapter,
      body.secrets && typeof body.secrets === 'object' ? body.secrets : {},
      body.config && typeof body.config === 'object' ? { ...body.config } : {},
    );
    const config = withConfigDefaults(adapter, mergedConfig);
    const cols = applyConfigToColumns(adapterId, config, {
      keyType: body.keyType != null ? String(body.keyType) : null,
      tierPreset: body.tierPreset != null ? String(body.tierPreset) : null,
      region: body.region != null ? String(body.region) : null,
      projectGroupId: body.projectGroupId != null ? String(body.projectGroupId) : null,
      currency: body.currency != null ? String(body.currency) : null,
    });
    const tempAccount = {
      id: 'test',
      slug: 'test',
      adapter_id: adapterId,
      label: String(body.label || adapter.displayName),
      base_url: body.baseUrl ? String(body.baseUrl) : null,
      region: cols.region,
      currency: cols.currency,
      tier_preset: cols.tierPreset,
      key_type: cols.keyType,
      project_group_id: cols.projectGroupId,
      config,
    };
    const startedAt = Date.now();
    try {
      const snapshots = await adapter.poll(tempAccount, secrets, { now: Date.now() });
      return {
        ok: true,
        adapter: adapterId,
        durationMs: Date.now() - startedAt,
        snapshotCount: snapshots.length,
        snapshots,
        message:
          snapshots.length === 0
            ? adapter.needsKey
              ? 'Poll returned no snapshots. Check that the key has the right scope, or this adapter may be proxy/header/manual only.'
              : 'Poll returned no snapshots. This adapter is proxy/header/manual only or has no data yet.'
            : undefined,
      };
    } catch (error: any) {
      return {
        ok: false,
        adapter: adapterId,
        durationMs: Date.now() - startedAt,
        error: String(error?.message || error),
        snapshots: [],
      };
    }
  });

  // Poll every enabled non-demo account now.
  app.post('/api/poll-all', auth, async () => {
    const rows = db.select().from(schema.providerAccounts).all().filter((a) => a.isEnabled === 1 && a.demo !== 1);
    const results = await Promise.allSettled(rows.map((a) => pollAccount(a.id, { manual: true, db })));
    const failed = results.filter((r) => r.status === 'rejected' || (r.status === 'fulfilled' && !r.value.ok)).length;
    return { ok: true, count: rows.length, failed };
  });

  app.get('/api/polling', auth, async () => ({ paused: pollingControl.paused }));

  app.post('/api/polling', auth, async (req) => {
    const body = bodyJson(req);
    pollingControl.paused = !!body.paused;
    return { paused: pollingControl.paused };
  });

  // ---- Accounts -----------------------------------------------------------
  app.get('/api/accounts', auth, async () => {
    const rows = db.select().from(schema.providerAccounts).all();
    return { accounts: rows.map(publicAccount) };
  });

  app.get('/api/accounts/:id', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, id)).get();
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Provider not found.' });
    return { account: publicAccount(row) };
  });

  app.post('/api/accounts', auth, async (req, reply) => {
    const body = bodyJson(req);
    const adapterId = String(body.adapterId || '').trim();
    const adapter = getAdapter(adapterId);
    if (!adapter) {
      return reply.code(400).send({ error: 'unknown_adapter', message: `Unknown adapter "${adapterId}".` });
    }
    const label = String(body.label || adapter.displayName).trim() || adapter.displayName;
    const { secrets, config: mergedConfig } = splitSecretsAndConfig(
      adapter,
      body.secrets && typeof body.secrets === 'object' ? body.secrets : {},
      body.config && typeof body.config === 'object' ? { ...body.config } : {},
    );
    const config = withConfigDefaults(adapter, mergedConfig);

    // Required credentials check.
    for (const field of adapter.credentialFields) {
      if (field.key.startsWith('config.')) continue;
      if (field.required && !secrets[field.key]?.trim()) {
        return reply.code(400).send({ error: 'missing_credential', message: `${field.label} is required.` });
      }
    }
    if (adapter.needsKey && Object.values(secrets).every((v) => !v.trim())) {
      return reply.code(400).send({ error: 'missing_credential', message: `${adapter.displayName} needs an API key (or admin key).` });
    }

    const now = Date.now();
    const id = randomUUID();
    const slug = body.slug ? uniqueSlug(db, String(body.slug)) : uniqueSlug(db, label);
    const cols = applyConfigToColumns(adapterId, config, {
      keyType: body.keyType != null ? String(body.keyType) : null,
      tierPreset: body.tierPreset != null ? String(body.tierPreset) : null,
      region: body.region != null ? String(body.region) : null,
      projectGroupId: body.projectGroupId != null ? String(body.projectGroupId) : null,
      currency: body.currency != null ? String(body.currency) : null,
    });

    db.insert(schema.providerAccounts)
      .values({
        id,
        slug,
        adapterId,
        label,
        baseUrl: body.baseUrl ? String(body.baseUrl).trim().replace(/\/+$/, '') : null,
        region: cols.region,
        currency: cols.currency,
        tierPreset: cols.tierPreset,
        keyType: cols.keyType,
        projectGroupId: cols.projectGroupId,
        pollIntervalSec: Math.max(30, Math.round(asNumber(body.pollIntervalSec, adapter.defaultPollIntervalSec ?? 300))),
        isEnabled: body.isEnabled === false ? 0 : 1,
        authMode: adapter.authType,
        encryptedSecretsJson: Object.keys(secrets).length > 0 ? encryptJson(secrets) : null,
        configJson: JSON.stringify(config),
        demo: 0,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const row = db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, id)).get()!;
    const bucketCount = seedAccountBuckets(db, row);
    rescheduleAccount(id);
    notifyTelemetryDirty();
    return reply.code(201).send({ account: publicAccount(row), bucketsSeeded: bucketCount });
  });

  app.patch('/api/accounts/:id', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, id)).get();
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Provider not found.' });
    const adapter = getAdapter(row.adapterId);
    const body = bodyJson(req);
    const existingConfig = parseJson<Record<string, any>>(row.configJson, {});
    let nextConfig = existingConfig;
    if (body.config && typeof body.config === 'object') {
      nextConfig = withConfigDefaults(adapter, body.config);
    }
    let nextSecrets = decryptJson<Record<string, string>>(row.encryptedSecretsJson);
    let secretsChanged = false;
    if (body.secrets && typeof body.secrets === 'object') {
      const split = splitSecretsAndConfig(adapter, body.secrets, nextConfig);
      nextConfig = split.config;
      for (const [key, value] of Object.entries(body.secrets as Record<string, unknown>)) {
        if (key.startsWith('config.')) continue;
        if (value === null) {
          delete nextSecrets[key];
          secretsChanged = true;
        } else if (typeof value === 'string' && value.trim() !== '' && !value.startsWith('••••')) {
          nextSecrets[key] = value.trim();
          secretsChanged = true;
        }
      }
    }
    const cols = applyConfigToColumns(row.adapterId, nextConfig, {
      keyType: body.keyType != null ? String(body.keyType) : row.keyType,
      tierPreset: body.tierPreset != null ? String(body.tierPreset) : row.tierPreset,
      region: body.region != null ? String(body.region) : row.region,
      projectGroupId: body.projectGroupId != null ? String(body.projectGroupId) : row.projectGroupId,
      currency: body.currency != null ? String(body.currency) : row.currency,
    });
    const now = Date.now();
    db.update(schema.providerAccounts)
      .set({
        label: body.label != null ? String(body.label).trim() || row.label : row.label,
        baseUrl: body.baseUrl !== undefined ? (body.baseUrl ? String(body.baseUrl).trim().replace(/\/+$/, '') : null) : row.baseUrl,
        region: cols.region,
        currency: cols.currency,
        tierPreset: cols.tierPreset,
        keyType: cols.keyType,
        projectGroupId: cols.projectGroupId,
        pollIntervalSec:
          body.pollIntervalSec != null ? Math.max(30, Math.round(asNumber(body.pollIntervalSec, row.pollIntervalSec))) : row.pollIntervalSec,
        isEnabled: body.isEnabled !== undefined ? (asBool(body.isEnabled, row.isEnabled === 1) ? 1 : 0) : row.isEnabled,
        encryptedSecretsJson: secretsChanged || row.encryptedSecretsJson ? encryptJson(nextSecrets) : row.encryptedSecretsJson,
        configJson: JSON.stringify(nextConfig),
        updatedAt: now,
      })
      .where(eq(schema.providerAccounts.id, id))
      .run();
    rescheduleAccount(id);
    notifyTelemetryDirty();
    const updated = db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, id)).get()!;
    return { account: publicAccount(updated) };
  });

  app.delete('/api/accounts/:id', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, id)).get();
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Provider not found.' });
    const sqlite = getSqlite();
    sqlite.prepare('DELETE FROM usage_snapshots WHERE account_id = ?').run(id);
    sqlite.prepare('DELETE FROM request_logs WHERE account_id = ?').run(id);
    sqlite.prepare('DELETE FROM alert_events WHERE account_id = ?').run(id);
    sqlite.prepare('DELETE FROM alert_rules WHERE account_id = ?').run(id);
    sqlite.prepare('DELETE FROM quota_buckets WHERE account_id = ?').run(id);
    sqlite.prepare('DELETE FROM provider_accounts WHERE id = ?').run(id);
    forgetAccount(id);
    notifyTelemetryDirty();
    return { ok: true };
  });

  // Manual poll (writes results).
  app.post('/api/accounts/:id/poll', auth, async (req) => {
    const { id } = req.params as { id: string };
    const result = await pollAccount(id, { manual: true, db });
    return result;
  });

  // Test connection / poll now without writing to the database.
  app.post('/api/accounts/:id/test', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, id)).get();
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Provider not found.' });
    const adapter = getAdapter(row.adapterId);
    if (!adapter) return reply.code(400).send({ error: 'unknown_adapter', message: 'No adapter registered.' });
    const secrets = decryptJson<Record<string, string>>(row.encryptedSecretsJson);
    const startedAt = Date.now();
    try {
      const snapshots = await adapter.poll(accountRowToLike(row), secrets, { now: Date.now() });
      return {
        ok: true,
        adapter: adapter.id,
        durationMs: Date.now() - startedAt,
        snapshotCount: snapshots.length,
        snapshots,
        message:
          snapshots.length === 0
            ? 'Poll returned no snapshots. This adapter may be proxy/header/manual only, or the endpoint returned no data.'
            : undefined,
      };
    } catch (error: any) {
      return {
        ok: false,
        adapter: adapter.id,
        durationMs: Date.now() - startedAt,
        error: String(error?.message || error),
        snapshots: [],
      };
    }
  });

  // Recreate buckets from adapter presets.
  app.post('/api/accounts/:id/reset-presets', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, id)).get();
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Provider not found.' });
    getSqlite().prepare('DELETE FROM quota_buckets WHERE account_id = ?').run(id);
    const count = seedAccountBuckets(db, row);
    notifyTelemetryDirty();
    return { ok: true, bucketsSeeded: count };
  });

  // ---- Buckets ------------------------------------------------------------
  app.patch('/api/buckets/:id', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const bucket = db.select().from(schema.quotaBuckets).where(eq(schema.quotaBuckets.id, id)).get();
    if (!bucket) return reply.code(404).send({ error: 'not_found', message: 'Bucket not found.' });
    const body = bodyJson(req);
    const now = Date.now();
    let limit = bucket.limitValue;
    let used = bucket.usedValue;
    let remaining = bucket.remainingValue;
    let resetAt = bucket.resetAt;
    const meta = parseJson<Record<string, any>>(bucket.rawMetadataJson, {});
    let rule = bucketResetRule(bucket);
    let manualTouched = false;

    if (body.limitValue !== undefined) {
      limit = body.limitValue === null || body.limitValue === '' ? null : asNumber(body.limitValue, 0);
      manualTouched = true;
    }
    if (body.usedValue !== undefined) {
      used = body.usedValue === null || body.usedValue === '' ? null : asNumber(body.usedValue, 0);
      manualTouched = true;
    }
    if (body.remainingValue !== undefined) {
      remaining = body.remainingValue === null || body.remainingValue === '' ? null : asNumber(body.remainingValue, 0);
      manualTouched = true;
    }
    if (body.resetAt !== undefined) {
      resetAt = body.resetAt === null || body.resetAt === '' ? null : asNumber(body.resetAt, 0);
      manualTouched = true;
    }
    if (body.resetRule && typeof body.resetRule === 'object') {
      rule = { ...rule, ...body.resetRule, type: body.resetRule.type || bucket.windowKind };
      manualTouched = true;
    }
    if (body.label != null) meta.label = String(body.label);
    if (body.unit != null) {
      // unit is updated below
    }
    // Keep used / remaining / limit consistent.
    if (limit != null && used != null && body.remainingValue === undefined) {
      remaining = Math.max(0, limit - used);
    } else if (limit != null && remaining != null && body.usedValue === undefined) {
      used = Math.max(0, limit - remaining);
    }
    if (resetAt == null && body.resetAt === undefined && rule.type !== 'manual') {
      resetAt = nextResetAt(rule.type, rule, now);
    }
    let manualOverride = bucket.manualOverride;
    if (body.manualOverride !== undefined) manualOverride = asBool(body.manualOverride) ? 1 : 0;
    else if (manualTouched) manualOverride = 1;
    if (body.clearManualOverride) manualOverride = 0;
    if (body.label == null && body.resetRule) {
      // keep
    }

    db.update(schema.quotaBuckets)
      .set({
        limitValue: limit,
        usedValue: used,
        remainingValue: remaining,
        resetAt,
        resetRuleJson: JSON.stringify(rule),
        unit: body.unit != null ? String(body.unit) : bucket.unit,
        telemetrySource: body.telemetrySource != null ? String(body.telemetrySource) : bucket.telemetrySource,
        manualOverride,
        rawMetadataJson: JSON.stringify(meta),
        updatedAt: now,
      })
      .where(eq(schema.quotaBuckets.id, id))
      .run();
    notifyTelemetryDirty();
    const updated = db.select().from(schema.quotaBuckets).where(eq(schema.quotaBuckets.id, id)).get();
    return { ok: true, bucket: updated };
  });

  app.post('/api/buckets/:id/reset', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const bucket = db.select().from(schema.quotaBuckets).where(eq(schema.quotaBuckets.id, id)).get();
    if (!bucket) return reply.code(404).send({ error: 'not_found', message: 'Bucket not found.' });
    const now = Date.now();
    const rule = bucketResetRule(bucket);
    const resetAt = rule.type === 'manual' ? null : nextResetAt(rule.type, rule, now);
    const meta = parseJson<Record<string, any>>(bucket.rawMetadataJson, {});
    delete meta.markedExhausted;
    delete meta.markedExhaustedAt;
    const limit = bucket.limitValue;
    db.update(schema.quotaBuckets)
      .set({
        usedValue: 0,
        remainingValue: limit,
        resetAt,
        manualOverride: 0,
        rawMetadataJson: JSON.stringify(meta),
        updatedAt: now,
      })
      .where(eq(schema.quotaBuckets.id, id))
      .run();
    refreshProxyBuckets(db, [bucket.accountId], now);
    notifyTelemetryDirty();
    return { ok: true };
  });

  app.post('/api/buckets/:id/mark-exhausted', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const bucket = db.select().from(schema.quotaBuckets).where(eq(schema.quotaBuckets.id, id)).get();
    if (!bucket) return reply.code(404).send({ error: 'not_found', message: 'Bucket not found.' });
    const now = Date.now();
    const limit = bucket.limitValue ?? (bucket.usedValue != null ? bucket.usedValue : 1);
    const meta = parseJson<Record<string, any>>(bucket.rawMetadataJson, {});
    meta.markedExhausted = true;
    meta.markedExhaustedAt = now;
    db.update(schema.quotaBuckets)
      .set({
        limitValue: limit,
        usedValue: limit,
        remainingValue: 0,
        manualOverride: 1,
        rawMetadataJson: JSON.stringify(meta),
        updatedAt: now,
      })
      .where(eq(schema.quotaBuckets.id, id))
      .run();
    notifyTelemetryDirty();
    return { ok: true };
  });

  // ---- Usage stats for the provider detail page ---------------------------
  app.get('/api/accounts/:id/stats', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, id)).get();
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Provider not found.' });
    const query = req.query as Record<string, string | undefined>;
    const hours = Math.min(168, Math.max(1, asNumber(query.hours, 24)));
    const now = Date.now();
    const from = now - hours * 3600_000;
    const sqlite = getSqlite();
    const logs = sqlite
      .prepare(
        `SELECT status_code as statusCode, error_class as errorClass, input_tokens as inputTokens, output_tokens as outputTokens,
                cached_tokens as cachedTokens, cost_usd as costUsd, latency_ms as latencyMs, ttft_ms as ttftMs, created_at as createdAt
         FROM request_logs WHERE account_id = ? AND created_at >= ? ORDER BY created_at ASC`,
      )
      .all(id, from) as any[];

    let tokens = 0;
    let cached = 0;
    let input = 0;
    let cost = 0;
    let errors = 0;
    let cacheDenom = 0;
    const statusBreakdown: Record<string, number> = {};
    const errorBreakdown: Record<string, number> = {};
    const latencies: number[] = [];
    const ttfts: number[] = [];
    const seriesMap = new Map<number, { ts: number; requests: number; tokens: number; costUsd: number; errors: number; cached: number; input: number }>();

    for (const log of logs) {
      const t = (log.inputTokens || 0) + (log.outputTokens || 0);
      tokens += t;
      cached += log.cachedTokens || 0;
      input += log.inputTokens || 0;
      cacheDenom += (log.inputTokens || 0) + (log.cachedTokens || 0);
      cost += log.costUsd || 0;
      statusBreakdown[String(log.statusCode)] = (statusBreakdown[String(log.statusCode)] || 0) + 1;
      if (log.statusCode >= 400) {
        errors += 1;
        errorBreakdown[log.errorClass || 'unknown'] = (errorBreakdown[log.errorClass || 'unknown'] || 0) + 1;
      }
      if (log.latencyMs != null) latencies.push(log.latencyMs);
      if (log.ttftMs != null) ttfts.push(log.ttftMs);
      const bucketTs = Math.floor(log.createdAt / 300_000) * 300_000;
      let s = seriesMap.get(bucketTs);
      if (!s) {
        s = { ts: bucketTs, requests: 0, tokens: 0, costUsd: 0, errors: 0, cached: 0, input: 0 };
        seriesMap.set(bucketTs, s);
      }
      s.requests += 1;
      s.tokens += t;
      s.costUsd += log.costUsd || 0;
      s.cached += log.cachedTokens || 0;
      s.input += log.inputTokens || 0;
      if (log.statusCode >= 400) s.errors += 1;
    }

    const series = [...seriesMap.values()].sort((a, b) => a.ts - b.ts).map((s) => ({
      ts: s.ts,
      requests: s.requests,
      tokens: s.tokens,
      costUsd: Number(s.costUsd.toFixed(6)),
      errors: s.errors,
      cacheHitRate: s.input + s.cached > 0 ? s.cached / (s.input + s.cached) : null,
    }));

    return {
      hours,
      totals: {
        requests: logs.length,
        errors,
        tokens,
        costUsd: Number(cost.toFixed(6)),
        cacheHitRate: cacheDenom > 0 ? cached / cacheDenom : null,
      },
      statusBreakdown,
      errorBreakdown,
      latencyMs: { p50: percentile(latencies, 50), p95: percentile(latencies, 95) },
      ttftMs: { p50: percentile(ttfts, 50), p95: percentile(ttfts, 95) },
      series,
    };
  });

  // ---- Custom provider helpers --------------------------------------------
  app.post('/api/custom/test-extract', auth, async (req, reply) => {
    const body = bodyJson(req);
    const url = String(body.url || '').trim();
    if (!/^https?:\/\//i.test(url)) {
      return reply.code(400).send({ ok: false, error: 'URL must start with http:// or https://' });
    }
    const authType = String(body.authType || 'bearer');
    const apiKey = String(body.apiKey || '').trim();
    const headers: Record<string, string> = { 'User-Agent': 'quotawatch/1.0' };
    if (apiKey) {
      if (authType === 'x_api_key') headers['x-api-key'] = apiKey;
      else if (authType === 'raw_header') headers.Authorization = apiKey;
      else headers.Authorization = `Bearer ${apiKey}`;
    }
    if (body.headers && typeof body.headers === 'object') {
      for (const [k, v] of Object.entries(body.headers as Record<string, unknown>)) {
        if (typeof v === 'string' && !/authorization|api[-_]?key/i.test(k)) headers[k] = v;
      }
    }
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10_000);
      const res = await fetch(url, { headers, signal: controller.signal });
      clearTimeout(timeout);
      const text = await res.text();
      let json: any = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      const jsonPath = String(body.jsonPath || '$');
      const extracted = json != null ? extractJsonPath(json, jsonPath) : undefined;
      const found = extracted !== undefined && extracted !== null && extracted !== '';
      return {
        ok: res.ok,
        status: res.status,
        found,
        extracted: found && (typeof extracted === 'number' || typeof extracted === 'string' || typeof extracted === 'boolean') ? extracted : found ? extracted : null,
        jsonPath,
        sample: text.slice(0, 800),
        error: res.ok ? undefined : `HTTP ${res.status}`,
      };
    } catch (error: any) {
      return { ok: false, status: 0, found: false, extracted: null, sample: '', error: String(error?.message || error) };
    }
  });

  // ---- Antigravity opt-in local connector ingestion -----------------------
  app.post('/api/ingest/antigravity', async (req, reply) => {
    const body = bodyJson(req);
    const accounts = db.select().from(schema.providerAccounts).all().filter((a) => a.adapterId === 'antigravity');
    let account: ProviderAccountRow | undefined;
    if (body.slug) account = accounts.find((a) => a.slug === String(body.slug));
    else account = accounts.find((a) => a.isEnabled === 1 && parseJson<Record<string, any>>(a.configJson, {}).localConnectorEnabled === true);
    if (!account) {
      return reply.code(404).send({ error: 'no_account', message: 'No Antigravity account with an enabled local connector.' });
    }
    const config = parseJson<Record<string, any>>(account.configJson, {});
    if (config.localConnectorEnabled !== true) {
      return reply.code(403).send({ error: 'connector_disabled', message: 'Local connector is disabled for this account.' });
    }
    const expectedToken = String(config.localConnectorToken || '');
    const providedToken = String(body.token || req.headers['x-quotawatch-token'] || '');
    if (expectedToken) {
      if (!providedToken || !safeEqual(expectedToken, providedToken)) {
        return reply.code(401).send({ error: 'bad_token', message: 'Invalid local connector token.' });
      }
    } else if (!isLoopbackIp(req.ip)) {
      return reply.code(403).send({ error: 'local_only', message: 'Local connector requests must come from 127.0.0.1 or set a connector token.' });
    }

    const now = Date.now();
    const shared = body.shared && typeof body.shared === 'object' ? body.shared : {};
    const partner = body.partner && typeof body.partner === 'object' ? body.partner : {};
    const buckets = db.select().from(schema.quotaBuckets).where(eq(schema.quotaBuckets.accountId, account.id)).all();
    let updated = 0;

    function applyPercent(bucket: QuotaBucketRow, rawValue: unknown): boolean {
      const value = asNumber(rawValue, NaN);
      if (!Number.isFinite(value)) return false;
      const clamped = Math.max(0, Math.min(100, value));
      const meta = parseJson<Record<string, any>>(bucket.rawMetadataJson, {});
      meta.ingestedAt = now;
      meta.source = 'scripts/antigravity-sync.mjs (read-only local connector)';
      db.update(schema.quotaBuckets)
        .set({
          limitValue: 100,
          usedValue: clamped,
          remainingValue: Math.max(0, 100 - clamped),
          unit: '%',
          telemetrySource: 'LOCAL_DAEMON',
          confidence: 'medium',
          manualOverride: 0,
          resetAt: bucket.resetAt ?? nextResetAt(bucket.windowKind as any, bucketResetRule(bucket), now),
          rawMetadataJson: JSON.stringify(meta),
          updatedAt: now,
        })
        .where(eq(schema.quotaBuckets.id, bucket.id))
        .run();
      updated += 1;
      return true;
    }

    for (const bucket of buckets) {
      const pattern = bucket.modelPattern;
      if (pattern.startsWith('gemini/')) {
        if (bucket.windowKind === 'rolling_5h') applyPercent(bucket, shared.fiveHourPercent);
        else if (bucket.windowKind === 'weekly_monday_utc') applyPercent(bucket, shared.weeklyPercent);
      } else if (pattern.startsWith('partner/') && bucket.windowKind === 'weekly_monday_utc') {
        applyPercent(bucket, partner.weeklyPercent);
      } else if (bucket.bucketKind === 'USD_BALANCE' && body.overageUsd != null) {
        const value = asNumber(body.overageUsd, NaN);
        if (Number.isFinite(value)) {
          db.update(schema.quotaBuckets)
            .set({ usedValue: Math.max(0, value), updatedAt: now })
            .where(eq(schema.quotaBuckets.id, bucket.id))
            .run();
          updated += 1;
        }
      }
    }
    notifyTelemetryDirty();
    return { ok: true, accountId: account.id, updated };
  });
}

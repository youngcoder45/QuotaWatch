import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { getSqlite, schema } from '../db';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  maskedSecrets,
  publicSettings,
  saveSecrets,
  saveSettings,
  type AppSettings,
} from '../lib/settings';
import { decryptJson, encryptJson, decryptString, verifyPassword } from '../crypto/vault';
import { DEFAULT_PRICE_TABLE, DEFAULT_NEURON_RATES } from '../lib/pricing';
import { notifyTelemetryDirty, parseJson, seedAccountBuckets } from '../engine/monitor';
import { clearDemo, seedDemo } from '../db/demo';
import { requireAuth, readAuth } from './auth';
import { bodyJson } from '../lib/http';

function cleanSettingsPatch(raw: any): Partial<AppSettings> {
  const patch: Partial<AppSettings> = {};
  if (!raw || typeof raw !== 'object') return patch;
  if (typeof raw.timezone === 'string') {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: raw.timezone });
      patch.timezone = raw.timezone;
    } catch {
      /* ignore invalid timezone */
    }
  }
  if (raw.cooldownMinutes != null) patch.cooldownMinutes = Math.min(1440, Math.max(1, Number(raw.cooldownMinutes) || 30));
  if (raw.retentionDays != null) patch.retentionDays = Math.min(3650, Math.max(1, Number(raw.retentionDays) || 30));
  if (raw.devBypass != null) patch.devBypass = !!raw.devBypass;
  if (raw.quietHours && typeof raw.quietHours === 'object') {
    const qh = { ...DEFAULT_SETTINGS.quietHours, ...(raw.quietHours as any) };
    qh.enabled = !!qh.enabled;
    patch.quietHours = qh;
  }
  if (raw.digest && typeof raw.digest === 'object') {
    const dg = { ...DEFAULT_SETTINGS.digest, ...(raw.digest as any) };
    dg.enabled = !!dg.enabled;
    dg.hour = Math.min(23, Math.max(0, Number(dg.hour) || 0));
    patch.digest = dg;
  }
  if (raw.email && typeof raw.email === 'object') {
    const em = { ...DEFAULT_SETTINGS.email, ...(raw.email as any) };
    em.driver = em.driver === 'resend' ? 'resend' : 'smtp';
    em.port = Math.min(65535, Math.max(1, Number(em.port) || 587));
    em.secure = !!em.secure;
    patch.email = em;
  }
  if (raw.webhook && typeof raw.webhook === 'object') {
    const wh = { ...DEFAULT_SETTINGS.webhook, ...(raw.webhook as any) };
    wh.enabled = !!wh.enabled;
    wh.type = ['generic', 'slack', 'discord'].includes(wh.type) ? wh.type : 'generic';
    patch.webhook = wh;
  }
  if (raw.priceTable && typeof raw.priceTable === 'object' && !Array.isArray(raw.priceTable)) {
    patch.priceTable = raw.priceTable;
  }
  return patch;
}

function cleanSecretsPatch(raw: any): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const key of ['smtpPass', 'resendApiKey', 'webhookSecret']) {
    if (typeof raw[key] === 'string' && raw[key].trim() !== '' && !raw[key].startsWith('••••')) {
      out[key] = raw[key].trim();
    }
  }
  return out;
}

function buildRedactedExport(db: Db) {
  const { settings } = loadSettings(db);
  const rules = db.select().from(schema.alertRules).all();
  const accounts = db.select().from(schema.providerAccounts).all();
  const buckets = db.select().from(schema.quotaBuckets).all();
  return {
    app: 'quotawatch',
    version: 1,
    exportedAt: new Date().toISOString(),
    mode: 'redacted',
    settings: { ...settings },
    alertRules: rules.map((r) => ({ ...r, config: parseJson(r.configJson, {}) })),
    accounts: accounts
      .filter((a) => a.demo !== 1)
      .map((a) => {
        const secrets = decryptJson<Record<string, string>>(a.encryptedSecretsJson);
        return {
          slug: a.slug,
          adapterId: a.adapterId,
          label: a.label,
          baseUrl: a.baseUrl,
          region: a.region,
          currency: a.currency,
          tierPreset: a.tierPreset,
          keyType: a.keyType,
          projectGroupId: a.projectGroupId,
          pollIntervalSec: a.pollIntervalSec,
          isEnabled: a.isEnabled === 1,
          config: parseJson(a.configJson, {}),
          secrets: Object.fromEntries(Object.entries(secrets).map(([k, v]) => [k, v ? `••••${v.slice(-4)}` : ''])),
          buckets: buckets
            .filter((b) => b.accountId === a.id)
            .map((b) => {
              const meta = parseJson<Record<string, any>>(b.rawMetadataJson, {});
              return {
                label: meta.label || undefined,
                modelPattern: b.modelPattern,
                bucketKind: b.bucketKind,
                windowKind: b.windowKind,
                limit: b.limitValue,
                unit: b.unit,
                telemetrySource: b.telemetrySource,
                resetRule: parseJson(b.resetRuleJson, {}),
              };
            }),
        };
      }),
  };
}

function buildFullExport(db: Db) {
  const { settings, secrets } = loadSettings(db);
  const rules = db.select().from(schema.alertRules).all();
  const accounts = db.select().from(schema.providerAccounts).all();
  const buckets = db.select().from(schema.quotaBuckets).all();
  return {
    app: 'quotawatch',
    version: 1,
    exportedAt: new Date().toISOString(),
    mode: 'encrypted',
    settings: { ...settings },
    appSecrets: { ...secrets },
    alertRules: rules.map((r) => ({ ...r, config: parseJson(r.configJson, {}) })),
    accounts: accounts
      .filter((a) => a.demo !== 1)
      .map((a) => ({
        slug: a.slug,
        adapterId: a.adapterId,
        label: a.label,
        baseUrl: a.baseUrl,
        region: a.region,
        currency: a.currency,
        tierPreset: a.tierPreset,
        keyType: a.keyType,
        projectGroupId: a.projectGroupId,
        pollIntervalSec: a.pollIntervalSec,
        isEnabled: a.isEnabled === 1,
        config: parseJson(a.configJson, {}),
        secrets: decryptJson<Record<string, string>>(a.encryptedSecretsJson),
        buckets: buckets
          .filter((b) => b.accountId === a.id)
          .map((b) => {
            const meta = parseJson<Record<string, any>>(b.rawMetadataJson, {});
            return {
              label: meta.label || undefined,
              modelPattern: b.modelPattern,
              bucketKind: b.bucketKind,
              windowKind: b.windowKind,
              limit: b.limitValue,
              unit: b.unit,
              telemetrySource: b.telemetrySource,
              resetRule: parseJson(b.resetRuleJson, {}),
            };
          }),
      })),
  };
}

function importConfig(db: Db, data: any): { accounts: number; rules: number } {
  if (!data || typeof data !== 'object') throw new Error('Import data is not valid JSON.');
  const sqlite = getSqlite();
  const now = Date.now();
  sqlite.prepare('DELETE FROM usage_snapshots').run();
  sqlite.prepare('DELETE FROM request_logs').run();
  sqlite.prepare('DELETE FROM alert_events').run();
  sqlite.prepare('DELETE FROM alert_rules').run();
  sqlite.prepare('DELETE FROM quota_buckets').run();
  sqlite.prepare('DELETE FROM provider_accounts').run();

  let accounts = 0;
  for (const acc of Array.isArray(data.accounts) ? data.accounts : []) {
    if (!acc || typeof acc.adapterId !== 'string') continue;
    const id = randomUUID();
    let slug = String(acc.slug || acc.label || acc.adapterId).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || acc.adapterId;
    let suffix = 2;
    while (db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.slug, slug)).get()) {
      slug = `${slug}-${suffix++}`;
    }
    const secrets: Record<string, string> = {};
    const incomingSecrets = acc.secrets && typeof acc.secrets === 'object' ? acc.secrets : {};
    for (const [k, v] of Object.entries(incomingSecrets)) {
      if (typeof v === 'string' && v && !v.startsWith('••••')) secrets[k] = v;
    }
    db.insert(schema.providerAccounts)
      .values({
        id,
        slug,
        adapterId: String(acc.adapterId),
        label: String(acc.label || acc.adapterId),
        baseUrl: acc.baseUrl ? String(acc.baseUrl) : null,
        region: acc.region ? String(acc.region) : null,
        currency: acc.currency ? String(acc.currency) : null,
        tierPreset: acc.tierPreset ? String(acc.tierPreset) : null,
        keyType: acc.keyType ? String(acc.keyType) : null,
        projectGroupId: acc.projectGroupId ? String(acc.projectGroupId) : null,
        pollIntervalSec: Math.max(30, Number(acc.pollIntervalSec) || 300),
        isEnabled: acc.isEnabled === false ? 0 : 1,
        authMode: null,
        encryptedSecretsJson: Object.keys(secrets).length > 0 ? encryptJson(secrets) : null,
        configJson: JSON.stringify(acc.config && typeof acc.config === 'object' ? acc.config : {}),
        demo: 0,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const row = db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, id)).get()!;
    if (Array.isArray(acc.buckets) && acc.buckets.length > 0) {
      for (const b of acc.buckets) {
        if (!b || !b.bucketKind || !b.windowKind) continue;
        db.insert(schema.quotaBuckets)
          .values({
            id: randomUUID(),
            accountId: id,
            modelPattern: String(b.modelPattern || '*'),
            bucketKind: String(b.bucketKind),
            windowKind: String(b.windowKind),
            limitValue: b.limit == null ? null : Number(b.limit),
            usedValue: null,
            remainingValue: null,
            resetAt: null,
            resetRuleJson: JSON.stringify(b.resetRule && typeof b.resetRule === 'object' ? b.resetRule : { type: b.windowKind }),
            unit: String(b.unit || 'requests'),
            telemetrySource: String(b.telemetrySource || 'PROXY_METER'),
            confidence: 'medium',
            manualOverride: 0,
            rawMetadataJson: JSON.stringify({ label: b.label, preset: true }),
            updatedAt: now,
          })
          .run();
      }
    } else {
      seedAccountBuckets(db, row);
    }
    accounts += 1;
  }

  let rules = 0;
  for (const rule of Array.isArray(data.alertRules) ? data.alertRules : []) {
    if (!rule || typeof rule.ruleType !== 'string') continue;
    db.insert(schema.alertRules)
      .values({
        id: randomUUID(),
        scope: ['global', 'account', 'bucket'].includes(rule.scope) ? rule.scope : 'global',
        accountId: rule.scope === 'global' ? null : null,
        bucketId: null,
        ruleType: rule.ruleType,
        threshold: rule.threshold == null ? null : Number(rule.threshold),
        severity: ['WATCH', 'WARNING', 'CRITICAL'].includes(rule.severity) ? rule.severity : 'WARNING',
        enabled: rule.enabled === false ? 0 : 1,
        configJson: JSON.stringify(rule.config && typeof rule.config === 'object' ? rule.config : {}),
        createdAt: now,
        updatedAt: now,
      })
      .run();
    rules += 1;
  }

  if (data.settings && typeof data.settings === 'object') {
    saveSettings(db, cleanSettingsPatch(data.settings));
  }
  if (data.appSecrets && typeof data.appSecrets === 'object') {
    saveSecrets(db, cleanSecretsPatch(data.appSecrets));
  }
  return { accounts, rules };
}

export function registerSettingsRoutes(app: FastifyInstance, db: Db): void {
  const auth = { preHandler: requireAuth(db) };

  app.get('/api/settings', auth, async () => {
    return {
      settings: publicSettings(db),
      secretsMasked: maskedSecrets(db),
      defaultPriceTable: DEFAULT_PRICE_TABLE,
      defaultNeuronRates: DEFAULT_NEURON_RATES,
    };
  });

  app.patch('/api/settings', auth, async (req, reply) => {
    const body = bodyJson(req);
    try {
      if (body.settings && typeof body.settings === 'object') {
        const patch = cleanSettingsPatch(body.settings);
        if (patch.quietHours) {
          const ok = (v: string) => /^\d{2}:\d{2}$/.test(v);
          if (!ok(patch.quietHours.start) || !ok(patch.quietHours.end)) {
            return reply.code(400).send({ error: 'bad_quiet_hours', message: 'Quiet hours must use HH:MM.' });
          }
        }
        saveSettings(db, patch);
      }
      if (body.secrets && typeof body.secrets === 'object') {
        saveSecrets(db, cleanSecretsPatch(body.secrets));
      }
    } catch (error: any) {
      return reply.code(400).send({ error: 'bad_settings', message: String(error?.message || error) });
    }
    notifyTelemetryDirty();
    return { settings: publicSettings(db), secretsMasked: maskedSecrets(db) };
  });

  // Seed / clear DEMO data from the UI.
  app.post('/api/settings/demo', auth, async (req) => {
    const body = bodyJson(req);
    if (body.action === 'clear') {
      const result = clearDemo(db);
      notifyTelemetryDirty();
      return { ok: true, ...result };
    }
    const result = await seedDemo(db);
    notifyTelemetryDirty();
    return { ok: true, ...result };
  });

  // ---- Export / Import ----------------------------------------------------
  app.get('/api/config/export', auth, async (req) => {
    const query = req.query as Record<string, string | undefined>;
    if (query.mode === 'encrypted') {
      return { error: 'reauth_required', message: 'Use POST /api/config/export with your password for an encrypted export.' };
    }
    return buildRedactedExport(db);
  });

  app.post('/api/config/export', auth, async (req, reply) => {
    const body = bodyJson(req);
    const mode = body.mode === 'encrypted' ? 'encrypted' : 'redacted';
    if (mode === 'redacted') return buildRedactedExport(db);
    const users = db.select().from(schema.users).all();
    if (users.length === 0) {
      return reply.code(400).send({ error: 'no_user', message: 'Create an owner password first before exporting encrypted secrets.' });
    }
    const ctx = readAuth(req, db);
    const target = ctx.userId ? users.find((u) => u.id === ctx.userId) : users[0];
    if (!target || !verifyPassword(String(body.password || ''), target.passwordHash)) {
      return reply.code(403).send({ error: 'reauth_failed', message: 'Re-enter your account password to export an encrypted config.' });
    }
    const full = buildFullExport(db);
    return { mode: 'encrypted', encrypted: true, envelope: encryptJson(full), exportedAt: full.exportedAt };
  });

  app.post('/api/config/import', auth, async (req, reply) => {
    const body = bodyJson(req);
    try {
      let payload: any = body.payload;
      if (payload && typeof payload === 'object' && typeof payload.envelope === 'string') payload = payload.envelope;
      let data: any;
      if (typeof payload === 'string') {
        const trimmed = payload.trim();
        if (trimmed.startsWith('v1.')) {
          const decrypted = decryptString(trimmed);
          data = JSON.parse(decrypted);
        } else {
          data = JSON.parse(trimmed);
        }
      } else if (payload && typeof payload === 'object') {
        data = payload;
      } else {
        return reply.code(400).send({ error: 'bad_import', message: 'Missing import payload.' });
      }
      if (!data || typeof data !== 'object' || !Array.isArray(data.accounts)) {
        return reply.code(400).send({ error: 'bad_import', message: 'Import payload must contain an accounts array.' });
      }
      const result = importConfig(db, data);
      notifyTelemetryDirty();
      return { ok: true, ...result };
    } catch (error: any) {
      return reply.code(400).send({ error: 'import_failed', message: String(error?.message || error) });
    }
  });
}

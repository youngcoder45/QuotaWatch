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
  redactedSettings,
  redactConfigForClient,
  sanitizePriceTable,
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
import { createBackup } from '../lib/backups';
import { clearThrottle, isThrottled, recordFailure } from '../lib/throttle';

function cleanSettingsPatch(raw: any, opts: { stripDangerous?: boolean } = {}): Partial<AppSettings> {
  const patch: Partial<AppSettings> = {};
  if (!raw || typeof raw !== 'object') return patch;
  const str = (value: unknown, max = 200): string | undefined =>
    typeof value === 'string' ? value.slice(0, max) : undefined;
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
  if (raw.devBypass != null && !opts.stripDangerous) patch.devBypass = !!raw.devBypass;
  if (raw.quietHours && typeof raw.quietHours === 'object') {
    const qh = { ...DEFAULT_SETTINGS.quietHours, ...(raw.quietHours as any) };
    qh.enabled = !!qh.enabled;
    qh.timezone = str(qh.timezone, 80) ?? DEFAULT_SETTINGS.quietHours.timezone;
    const ok = (v: unknown) => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v);
    if (!ok(qh.start) || !ok(qh.end)) throw new Error('Quiet hours must use HH:MM.');
    patch.quietHours = qh;
  }
  if (raw.digest && typeof raw.digest === 'object') {
    const dg = { ...DEFAULT_SETTINGS.digest, ...(raw.digest as any) };
    dg.enabled = !!dg.enabled;
    dg.hour = Math.min(23, Math.max(0, Number(dg.hour) || 0));
    dg.timezone = str(dg.timezone, 80) ?? DEFAULT_SETTINGS.digest.timezone;
    dg.to = str(dg.to, 400) ?? '';
    patch.digest = dg;
  }
  if (raw.email && typeof raw.email === 'object') {
    const em = { ...DEFAULT_SETTINGS.email, ...(raw.email as any) };
    em.driver = em.driver === 'resend' ? 'resend' : 'smtp';
    em.host = str(em.host, 255) ?? '';
    em.user = str(em.user, 255) ?? '';
    em.from = str(em.from, 400) ?? '';
    em.to = str(em.to, 400) ?? '';
    em.resendFrom = str(em.resendFrom, 400) ?? '';
    em.port = Math.min(65535, Math.max(1, Number(em.port) || 587));
    em.secure = !!em.secure;
    patch.email = em;
  }
  if (raw.webhook && typeof raw.webhook === 'object') {
    const wh = { ...DEFAULT_SETTINGS.webhook, ...(raw.webhook as any) };
    wh.enabled = !!wh.enabled;
    wh.type = ['generic', 'slack', 'discord'].includes(wh.type) ? wh.type : 'generic';
    wh.url = str(wh.url, 2000) ?? '';
    if (wh.url && !/^https?:\/\//i.test(wh.url)) {
      throw new Error('Webhook URL must start with http:// or https://.');
    }
    patch.webhook = wh;
  }
  if (raw.priceTable !== undefined) {
    patch.priceTable = sanitizePriceTable(raw.priceTable);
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
    settings: redactedSettings(settings),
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
          config: redactConfigForClient(parseJson(a.configJson, {})),
          secrets: Object.fromEntries(Object.entries(secrets).map(([k, v]) => [k, v ? `••••${v.slice(-2)}` : ''])),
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

interface ImportOptions {
  allowConnectorFlags?: boolean;
}

function importConfig(
  db: Db,
  data: any,
  opts: ImportOptions = {},
): { accounts: number; rules: number; warnings: string[]; backupPath: string | null } {
  if (!data || typeof data !== 'object') throw new Error('Import data is not valid JSON.');
  if (!Array.isArray(data.accounts)) throw new Error('Import payload must contain an accounts array.');
  const rawAccounts: any[] = data.accounts;
  const rawRules: any[] = Array.isArray(data.alertRules) ? data.alertRules : [];
  const warnings: string[] = [];

  // ---- Validate the whole payload before deleting anything -----------------
  interface PlannedAccount {
    oldId: string | null;
    slug: string;
    adapterId: string;
    label: string;
    baseUrl: string | null;
    region: string | null;
    currency: string | null;
    tierPreset: string | null;
    keyType: string | null;
    projectGroupId: string | null;
    pollIntervalSec: number;
    isEnabled: boolean;
    secrets: Record<string, string>;
    config: Record<string, any>;
    buckets: Array<Record<string, any>>;
  }
  const plannedAccounts: PlannedAccount[] = [];
  rawAccounts.forEach((acc, index) => {
    if (!acc || typeof acc !== 'object' || typeof acc.adapterId !== 'string' || !acc.adapterId.trim()) {
      throw new Error(`Account #${index + 1} has no adapterId.`);
    }
    const incomingSecrets = acc.secrets && typeof acc.secrets === 'object' ? acc.secrets : {};
    const secrets: Record<string, string> = {};
    for (const [k, v] of Object.entries(incomingSecrets)) {
      if (typeof v === 'string' && v && !v.startsWith('••••')) secrets[k] = v;
    }
    const config: Record<string, any> =
      acc.config && typeof acc.config === 'object' && !Array.isArray(acc.config) ? { ...acc.config } : {};
    // Older exports kept the connector token in plain config. Move it into secrets.
    if (typeof config.localConnectorToken === 'string' && config.localConnectorToken.trim()) {
      if (!secrets.localConnectorToken) secrets.localConnectorToken = config.localConnectorToken.trim();
      delete config.localConnectorToken;
    }
    if (acc.adapterId === 'antigravity' && !opts.allowConnectorFlags && config.localConnectorEnabled !== undefined) {
      config.localConnectorEnabled = false;
      warnings.push(`Account \"${acc.label || acc.adapterId}\": local connector disabled on import. Re-enable it after review.`);
    }
    const buckets = Array.isArray(acc.buckets)
      ? acc.buckets.filter((b: any) => b && typeof b === 'object' && b.bucketKind && b.windowKind)
      : [];
    plannedAccounts.push({
      oldId: typeof acc.id === 'string' ? acc.id : null,
      slug: String(acc.slug || acc.label || acc.adapterId)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || acc.adapterId,
      adapterId: acc.adapterId.trim(),
      label: String(acc.label || acc.adapterId).slice(0, 200),
      baseUrl: acc.baseUrl ? String(acc.baseUrl).slice(0, 500) : null,
      region: acc.region ? String(acc.region).slice(0, 60) : null,
      currency: acc.currency ? String(acc.currency).slice(0, 20) : null,
      tierPreset: acc.tierPreset ? String(acc.tierPreset).slice(0, 60) : null,
      keyType: acc.keyType ? String(acc.keyType).slice(0, 60) : null,
      projectGroupId: acc.projectGroupId ? String(acc.projectGroupId).slice(0, 120) : null,
      pollIntervalSec: Math.max(30, Number(acc.pollIntervalSec) || 300),
      isEnabled: acc.isEnabled !== false,
      secrets,
      config,
      buckets,
    });
  });
  for (const rule of rawRules) {
    if (!rule || typeof rule !== 'object' || typeof rule.ruleType !== 'string') {
      throw new Error('Import payload has an alert rule without ruleType.');
    }
  }
  let settingsPatch: Partial<AppSettings> = {};
  if (data.settings && typeof data.settings === 'object') {
    settingsPatch = cleanSettingsPatch(data.settings, { stripDangerous: true });
    settingsPatch.devBypass = false;
  }

  const sqlite = getSqlite();
  // Backup first; abort when the backup fails so data can never be lost silently.
  let backupPath: string | null = null;
  try {
    backupPath = createBackup(sqlite, 'pre-import');
  } catch (error: any) {
    throw new Error(`Could not create a backup before import: ${String(error?.message || error)}`);
  }

  const now = Date.now();
  const accountIdMap = new Map<string, string>();
  const bucketIdMap = new Map<string, { bucketId: string; accountId: string }>();
  let accountCount = 0;
  let ruleCount = 0;

  const runImport = sqlite.transaction(() => {
    sqlite.prepare('DELETE FROM usage_snapshots').run();
    sqlite.prepare('DELETE FROM request_logs').run();
    sqlite.prepare('DELETE FROM alert_events').run();
    sqlite.prepare('DELETE FROM alert_rules').run();
    sqlite.prepare('DELETE FROM quota_buckets').run();
    sqlite.prepare('DELETE FROM provider_accounts').run();
    sqlite.prepare('DELETE FROM provider_reports').run();
    sqlite.prepare('DELETE FROM billing_scopes').run();

    for (const acc of plannedAccounts) {
      const id = randomUUID();
      let slug = acc.slug || acc.adapterId;
      let suffix = 2;
      while (db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.slug, slug)).get()) {
        slug = `${acc.slug}-${suffix++}`;
      }
      db.insert(schema.providerAccounts)
        .values({
          id,
          slug,
          adapterId: acc.adapterId,
          label: acc.label,
          baseUrl: acc.baseUrl,
          region: acc.region,
          currency: acc.currency,
          tierPreset: acc.tierPreset,
          keyType: acc.keyType,
          projectGroupId: acc.projectGroupId,
          pollIntervalSec: acc.pollIntervalSec,
          isEnabled: acc.isEnabled ? 1 : 0,
          authMode: null,
          encryptedSecretsJson: Object.keys(acc.secrets).length > 0 ? encryptJson(acc.secrets) : null,
          configJson: JSON.stringify(acc.config),
          demo: 0,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      if (acc.oldId) accountIdMap.set(acc.oldId, id);
      const row = db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, id)).get()!;
      if (acc.buckets.length > 0) {
        for (const b of acc.buckets) {
          const bucketId = randomUUID();
          db.insert(schema.quotaBuckets)
            .values({
              id: bucketId,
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
          if (typeof b.id === 'string') bucketIdMap.set(b.id, { bucketId, accountId: id });
        }
      } else {
        seedAccountBuckets(db, row);
      }
      accountCount += 1;
    }

    for (const rule of rawRules) {
      let scope = ['global', 'account', 'bucket'].includes(rule.scope) ? rule.scope : 'global';
      let accountId: string | null = null;
      let bucketId: string | null = null;
      if (scope === 'account') {
        accountId = typeof rule.accountId === 'string' ? accountIdMap.get(rule.accountId) ?? null : null;
        if (!accountId) {
          warnings.push(`Rule \"${rule.ruleType}\" skipped: its account target is not in this import.`);
          continue;
        }
      } else if (scope === 'bucket') {
        const mapped = typeof rule.bucketId === 'string' ? bucketIdMap.get(rule.bucketId) : undefined;
        if (!mapped) {
          warnings.push(`Rule \"${rule.ruleType}\" skipped: its bucket target is not in this import.`);
          continue;
        }
        bucketId = mapped.bucketId;
        accountId = mapped.accountId;
      } else {
        scope = 'global';
      }
      db.insert(schema.alertRules)
        .values({
          id: randomUUID(),
          scope,
          accountId,
          bucketId,
          ruleType: rule.ruleType,
          threshold: rule.threshold == null ? null : Number(rule.threshold),
          severity: ['WATCH', 'WARNING', 'CRITICAL'].includes(rule.severity) ? rule.severity : 'WARNING',
          enabled: rule.enabled === false ? 0 : 1,
          configJson: JSON.stringify(rule.config && typeof rule.config === 'object' ? rule.config : {}),
          createdAt: now,
          updatedAt: now,
        })
        .run();
      ruleCount += 1;
    }

    if (Object.keys(settingsPatch).length > 0) {
      saveSettings(db, settingsPatch);
    }
    if (data.appSecrets && typeof data.appSecrets === 'object') {
      saveSecrets(db, cleanSecretsPatch(data.appSecrets));
    }
  });
  runImport.immediate();
  return { accounts: accountCount, rules: ruleCount, warnings, backupPath };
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
    if (!target) {
      return reply.code(403).send({ error: 'reauth_failed', message: 'Re-enter your account password to export an encrypted config.' });
    }
    const now = Date.now();
    const throttleKey = `export-reauth:${target.id}`;
    if (isThrottled(throttleKey, now)) {
      return reply.code(429).send({ error: 'too_many_attempts', message: 'Too many failed attempts. Try again in 5 minutes.' });
    }
    if (!verifyPassword(String(body.password || ''), target.passwordHash)) {
      recordFailure(throttleKey, now);
      return reply.code(403).send({ error: 'reauth_failed', message: 'Re-enter your account password to export an encrypted config.' });
    }
    clearThrottle(throttleKey);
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
      const result = importConfig(db, data, { allowConnectorFlags: body.confirmDangerous === true });
      notifyTelemetryDirty();
      return { ok: true, ...result };
    } catch (error: any) {
      return reply.code(400).send({ error: 'import_failed', message: String(error?.message || error) });
    }
  });
}

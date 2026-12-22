import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { getSqlite, schema } from '../db';
import type { AlertEventRow } from '../db/schema';
import { notifyTelemetryDirty, parseJson } from '../engine/monitor';
import { loadSettings } from '../lib/settings';
import { dispatchAlert, sendEmail, sendWebhook, isEmailConfigured } from '../alerts/dispatcher';
import { requireAuth } from './auth';
import { asBool, asNumber, bodyJson } from '../lib/http';
import { assertSafeHost, OutboundUrlError } from '../lib/outbound';

function publicEvent(row: AlertEventRow) {
  return {
    ...row,
    channelsSent: parseJson<Record<string, any>>(row.channelsSentJson, {}),
    acked: row.ackedAt != null,
    silenced: row.silencedUntil != null && row.silencedUntil > Date.now(),
  };
}

function publicRule(row: typeof schema.alertRules.$inferSelect) {
  return {
    ...row,
    config: parseJson<Record<string, any>>(row.configJson, {}),
    enabled: row.enabled === 1,
  };
}

const VALID_RULE_TYPES = new Set([
  'threshold',
  'projected_exhaustion',
  'rate_limit_spike',
  'account_action_required',
  'stale_poller',
  'auth_error',
  'cache_hit_drop',
]);
const VALID_SCOPES = new Set(['global', 'account', 'bucket']);
const VALID_SEVERITIES = new Set(['WATCH', 'WARNING', 'CRITICAL']);
const WINDOW_TYPES = new Set([
  'rolling_1m',
  'rolling_5m',
  'rolling_10m',
  'rolling_1h',
  'rolling_5h',
  'rolling_24h',
  'rolling_7d',
  'fixed_daily_utc',
  'fixed_daily_pt',
  'weekly_monday_utc',
  'monthly_cycle_day',
  'manual',
]);

function validateTargets(
  db: Db,
  scope: string,
  accountId: string | null,
  bucketId: string | null,
): { error: string; message: string } | null {
  if (scope === 'global') return null;
  if (!accountId) return { error: 'missing_account', message: 'accountId is required for account/bucket scoped rules.' };
  const account = db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, accountId)).get();
  if (!account) return { error: 'unknown_account', message: 'accountId does not match an existing provider.' };
  if (scope === 'bucket') {
    if (!bucketId) return { error: 'missing_bucket', message: 'bucketId is required for bucket scoped rules.' };
    const bucket = db.select().from(schema.quotaBuckets).where(eq(schema.quotaBuckets.id, bucketId)).get();
    if (!bucket) return { error: 'unknown_bucket', message: 'bucketId does not match an existing bucket.' };
    if (bucket.accountId !== accountId) {
      return { error: 'bucket_account_mismatch', message: 'The bucket does not belong to that provider.' };
    }
  }
  return null;
}

export function registerAlertRoutes(app: FastifyInstance, db: Db): void {
  const auth = { preHandler: requireAuth(db) };

  app.get('/api/alerts/events', auth, async (req) => {
    const query = req.query as Record<string, string | undefined>;
    const limit = Math.min(500, Math.max(1, asNumber(query.limit, 200)));
    const offset = Math.max(0, asNumber(query.offset, 0));
    const clauses: string[] = ['1=1'];
    const params: any[] = [];
    if (query.state && query.state !== 'all') {
      clauses.push('state = ?');
      params.push(query.state.toUpperCase());
    }
    if (query.severity) {
      clauses.push('severity = ?');
      params.push(query.severity.toUpperCase());
    }
    if (query.accountId) {
      clauses.push('account_id = ?');
      params.push(query.accountId);
    }
    const where = clauses.join(' AND ');
    const sqlite = getSqlite();
    const totalRow = sqlite.prepare(`SELECT COUNT(*) as c FROM alert_events WHERE ${where}`).get(...params) as { c: number };
    const rows = sqlite
      .prepare(`SELECT * FROM alert_events WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as AlertEventRow[];
    return { events: rows.map(publicEvent), total: totalRow?.c ?? 0, limit, offset };
  });

  app.post('/api/alerts/events/:id/ack', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const event = db.select().from(schema.alertEvents).where(eq(schema.alertEvents.id, id)).get();
    if (!event) return reply.code(404).send({ error: 'not_found', message: 'Alert not found.' });
    db.update(schema.alertEvents).set({ ackedAt: Date.now() }).where(eq(schema.alertEvents.id, id)).run();
    notifyTelemetryDirty();
    return { ok: true };
  });

  app.post('/api/alerts/events/:id/silence', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const event = db.select().from(schema.alertEvents).where(eq(schema.alertEvents.id, id)).get();
    if (!event) return reply.code(404).send({ error: 'not_found', message: 'Alert not found.' });
    const body = bodyJson(req);
    const minutes = Math.min(7 * 24 * 60, Math.max(1, asNumber(body.minutes, 60)));
    const until = Date.now() + minutes * 60_000;
    // Snooze only: never change createdAt (event history must stay stable).
    db.update(schema.alertEvents)
      .set({ silencedUntil: until })
      .where(eq(schema.alertEvents.id, id))
      .run();
    notifyTelemetryDirty();
    return { ok: true, silencedUntil: until };
  });

  app.post('/api/alerts/events/:id/resolve', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const event = db.select().from(schema.alertEvents).where(eq(schema.alertEvents.id, id)).get();
    if (!event) return reply.code(404).send({ error: 'not_found', message: 'Alert not found.' });
    db.update(schema.alertEvents)
      .set({ state: 'RESOLVED', resolvedAt: Date.now(), resolvedBy: 'manual' })
      .where(eq(schema.alertEvents.id, id))
      .run();
    notifyTelemetryDirty();
    return { ok: true };
  });

  // ---- Rules --------------------------------------------------------------
  app.get('/api/alerts/rules', auth, async () => {
    const rules = db.select().from(schema.alertRules).all();
    rules.sort((a, b) => a.scope.localeCompare(b.scope) || a.ruleType.localeCompare(b.ruleType) || (a.threshold ?? 0) - (b.threshold ?? 0));
    return { rules: rules.map(publicRule) };
  });

  app.post('/api/alerts/rules', auth, async (req, reply) => {
    const body = bodyJson(req);
    const ruleType = String(body.ruleType || '');
    const scope = String(body.scope || 'global');
    const severity = String(body.severity || 'WARNING').toUpperCase();
    if (!VALID_RULE_TYPES.has(ruleType)) {
      return reply.code(400).send({ error: 'bad_rule_type', message: `ruleType must be one of: ${[...VALID_RULE_TYPES].join(', ')}` });
    }
    if (!VALID_SCOPES.has(scope)) return reply.code(400).send({ error: 'bad_scope', message: 'scope must be global, account or bucket.' });
    if (!VALID_SEVERITIES.has(severity)) return reply.code(400).send({ error: 'bad_severity', message: 'severity must be WATCH, WARNING or CRITICAL.' });
    const accountId = scope !== 'global' && body.accountId ? String(body.accountId) : null;
    const bucketId = scope === 'bucket' && body.bucketId ? String(body.bucketId) : null;
    const targetError = validateTargets(db, scope, accountId, bucketId);
    if (targetError) return reply.code(400).send(targetError);
    const threshold = ruleType === 'threshold' ? asNumber(body.threshold, 90) : null;
    if (ruleType === 'threshold' && (threshold == null || threshold <= 0 || threshold > 100)) {
      return reply.code(400).send({ error: 'bad_threshold', message: 'threshold must be between 1 and 100.' });
    }
    if (body.config !== undefined && (typeof body.config !== 'object' || body.config === null || Array.isArray(body.config))) {
      return reply.code(400).send({ error: 'bad_config', message: 'config must be an object.' });
    }
    const id = randomUUID();
    const now = Date.now();
    db.insert(schema.alertRules)
      .values({
        id,
        scope,
        accountId,
        bucketId,
        ruleType,
        threshold,
        severity,
        enabled: body.enabled === false ? 0 : 1,
        configJson: JSON.stringify(body.config && typeof body.config === 'object' ? body.config : {}),
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const row = db.select().from(schema.alertRules).where(eq(schema.alertRules.id, id)).get()!;
    return reply.code(201).send({ rule: publicRule(row) });
  });

  app.patch('/api/alerts/rules/:id', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = db.select().from(schema.alertRules).where(eq(schema.alertRules.id, id)).get();
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Rule not found.' });
    const body = bodyJson(req);
    if (body.scope !== undefined || body.accountId !== undefined || body.bucketId !== undefined || body.ruleType !== undefined) {
      return reply.code(400).send({ error: 'immutable_field', message: 'scope, target and ruleType cannot be changed. Delete and create a new rule instead.' });
    }
    let severity = row.severity;
    if (body.severity !== undefined) {
      severity = String(body.severity).toUpperCase();
      if (!VALID_SEVERITIES.has(severity)) {
        return reply.code(400).send({ error: 'bad_severity', message: 'severity must be WATCH, WARNING or CRITICAL.' });
      }
    }
    let threshold = row.threshold;
    if (row.ruleType === 'threshold') {
      if (body.threshold !== undefined) {
        if (body.threshold === null || body.threshold === '') {
          return reply.code(400).send({ error: 'bad_threshold', message: 'threshold must be between 1 and 100.' });
        }
        const value = Number(body.threshold);
        if (!Number.isFinite(value) || value <= 0 || value > 100) {
          return reply.code(400).send({ error: 'bad_threshold', message: 'threshold must be between 1 and 100.' });
        }
        threshold = value;
      }
    } else if (body.threshold !== undefined && body.threshold !== null) {
      return reply.code(400).send({ error: 'bad_threshold', message: 'threshold is only used by threshold rules.' });
    }
    let configJson = row.configJson;
    if (body.config !== undefined) {
      if (typeof body.config !== 'object' || body.config === null || Array.isArray(body.config)) {
        return reply.code(400).send({ error: 'bad_config', message: 'config must be an object.' });
      }
      configJson = JSON.stringify(body.config);
    }
    const enabled =
      body.enabled !== undefined ? (asBool(body.enabled, row.enabled === 1) ? 1 : 0) : row.enabled;
    db.update(schema.alertRules)
      .set({
        threshold,
        severity,
        enabled,
        configJson,
        updatedAt: Date.now(),
      })
      .where(eq(schema.alertRules.id, id))
      .run();
    const updated = db.select().from(schema.alertRules).where(eq(schema.alertRules.id, id)).get()!;
    return { rule: publicRule(updated) };
  });

  app.delete('/api/alerts/rules/:id', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = db.select().from(schema.alertRules).where(eq(schema.alertRules.id, id)).get();
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Rule not found.' });
    db.delete(schema.alertRules).where(eq(schema.alertRules.id, id)).run();
    return { ok: true };
  });

  // ---- Test channels ------------------------------------------------------
  app.post('/api/alerts/test', auth, async (req, reply) => {
    const body = bodyJson(req);
    const channel = String(body.channel || 'email');
    const { settings, secrets } = loadSettings(db);
    const to = body.to ? String(body.to) : undefined;

    // Ad-hoc overrides from the settings form are allowed, but stored secrets never follow
    // an overridden destination. A different host/URL gets no stored password/secret.
    const emailSettings =
      body.email && typeof body.email === 'object' ? { ...settings.email, ...body.email } : settings.email;
    const webhookSettings =
      body.webhook && typeof body.webhook === 'object' ? { ...settings.webhook, ...body.webhook } : settings.webhook;

    if (channel === 'email') {
      const hostChanged = emailSettings.host.trim() !== settings.email.host.trim();
      const driverChanged = emailSettings.driver !== settings.email.driver;
      const emailSecrets = { ...secrets };
      if (hostChanged || (driverChanged && emailSettings.driver === 'smtp')) {
        emailSecrets.smtpPass = '';
      }
      if (hostChanged && emailSettings.host.trim()) {
        try {
          await assertSafeHost(emailSettings.host.trim());
        } catch (error: any) {
          const message =
            error instanceof OutboundUrlError ? `SMTP host blocked: ${error.message}` : `SMTP host blocked: ${String(error?.message || error)}`;
          return reply.code(400).send({ ok: false, error: message });
        }
      }
      if (!isEmailConfigured({ ...settings, email: emailSettings }, emailSecrets)) {
        return reply.code(400).send({
          ok: false,
          error:
            hostChanged && settings.email.driver === 'smtp'
              ? 'Email is not configured for this test override. Save SMTP settings first (stored passwords are never sent to a new host).'
              : 'Email is not configured. Save SMTP/Resend settings first (host + from, or Resend key + from).',
        });
      }
      const result = await sendEmail(
        { ...settings, email: emailSettings },
        emailSecrets,
        'QuotaWatch test email',
        'This is a test alert from QuotaWatch.\n\nIf you can read this, email alerts are configured correctly.',
        to,
      );
      return { ok: result.ok, channel: 'email', error: result.error };
    }
    if (channel === 'webhook') {
      if (!webhookSettings.enabled || !webhookSettings.url) {
        return reply.code(400).send({ ok: false, error: 'Webhook is disabled or has no URL. Save webhook settings first.' });
      }
      const sameUrl = String(webhookSettings.url).trim() === String(settings.webhook.url).trim();
      const webhookSecrets = sameUrl ? secrets : { ...secrets, webhookSecret: '' };
      const result = await sendWebhook(
        { ...settings, webhook: webhookSettings },
        webhookSecrets,
        {
          title: 'QuotaWatch test alert',
          body: 'Webhook delivery works. This is a test notification from QuotaWatch.',
          severity: 'WARNING',
          ruleType: 'test',
          createdAt: Date.now(),
        },
      );
      return { ok: result.ok, channel: 'webhook', error: result.error };
    }
    if (channel === 'dispatch') {
      const result = await dispatchAlert(settings, secrets, {
        title: 'QuotaWatch test dispatch',
        body: 'This test goes to every configured channel (email + webhook + browser SSE).',
        severity: 'CRITICAL',
        ruleType: 'test',
        createdAt: Date.now(),
      });
      return { ok: !!(result.email?.ok || result.webhook?.ok), result };
    }
    return reply.code(400).send({ ok: false, error: 'channel must be email, webhook or dispatch' });
  });
}

export { WINDOW_TYPES };

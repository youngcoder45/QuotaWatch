import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { schema } from '../db';
import type { AlertEventRow } from '../db/schema';
import { notifyTelemetryDirty, parseJson } from '../engine/monitor';
import { loadSettings, saveSecrets, saveSettings } from '../lib/settings';
import { dispatchAlert, sendEmail, sendWebhook, isEmailConfigured } from '../alerts/dispatcher';
import { requireAuth } from './auth';
import { asBool, asNumber, bodyJson } from '../lib/http';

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

export function registerAlertRoutes(app: FastifyInstance, db: Db): void {
  const auth = { preHandler: requireAuth(db) };

  app.get('/api/alerts/events', auth, async (req) => {
    const query = req.query as Record<string, string | undefined>;
    const limit = Math.min(500, Math.max(1, asNumber(query.limit, 200)));
    const state = query.state && query.state !== 'all' ? query.state.toUpperCase() : null;
    const rows = db.select().from(schema.alertEvents).all();
    const filtered = rows
      .filter((e) => (state ? e.state === state : true))
      .filter((e) => (query.severity ? e.severity === query.severity.toUpperCase() : true))
      .filter((e) => (query.accountId ? e.accountId === query.accountId : true))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);
    return { events: filtered.map(publicEvent), total: rows.length };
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
    db.update(schema.alertEvents)
      .set({ silencedUntil: until })
      .where(eq(schema.alertEvents.id, id))
      .run();
    // Also push the next possible fire time for this dedup key into the cooldown map by updating the event time.
    db.update(schema.alertEvents)
      .set({ createdAt: Date.now() })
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
      .set({ state: 'RESOLVED', resolvedAt: Date.now() })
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
    if (scope !== 'global' && !accountId) {
      return reply.code(400).send({ error: 'missing_account', message: 'accountId is required for account/bucket scoped rules.' });
    }
    if (scope === 'bucket' && !bucketId) {
      return reply.code(400).send({ error: 'missing_bucket', message: 'bucketId is required for bucket scoped rules.' });
    }
    const threshold = ruleType === 'threshold' ? asNumber(body.threshold, 90) : null;
    if (ruleType === 'threshold' && (threshold == null || threshold <= 0 || threshold > 100)) {
      return reply.code(400).send({ error: 'bad_threshold', message: 'threshold must be between 1 and 100.' });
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
    const threshold = body.threshold !== undefined ? (body.threshold === null ? null : asNumber(body.threshold, row.threshold ?? 0)) : row.threshold;
    db.update(schema.alertRules)
      .set({
        threshold,
        severity: body.severity ? String(body.severity).toUpperCase() : row.severity,
        enabled: body.enabled !== undefined ? (asBool(body.enabled, row.enabled === 1) ? 1 : 0) : row.enabled,
        configJson: body.config && typeof body.config === 'object' ? JSON.stringify(body.config) : row.configJson,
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

    // Allow ad-hoc overrides from the settings form before saving.
    const emailSettings = body.email && typeof body.email === 'object' ? { ...settings.email, ...body.email } : settings.email;
    const webhookSettings = body.webhook && typeof body.webhook === 'object' ? { ...settings.webhook, ...body.webhook } : settings.webhook;

    if (channel === 'email') {
      if (!isEmailConfigured({ ...settings, email: emailSettings }, secrets)) {
        return reply.code(400).send({
          ok: false,
          error: 'Email is not configured. Save SMTP/Resend settings first (host + from, or Resend key + from).',
        });
      }
      const result = await sendEmail(
        { ...settings, email: emailSettings },
        secrets,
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
      const result = await sendWebhook(
        { ...settings, webhook: webhookSettings },
        secrets,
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
        severity: channel === 'dispatch' ? 'CRITICAL' : 'WARNING',
        ruleType: 'test',
        createdAt: Date.now(),
      });
      return { ok: !!(result.email?.ok || result.webhook?.ok), result };
    }
    return reply.code(400).send({ ok: false, error: 'channel must be email, webhook or dispatch' });
  });
}

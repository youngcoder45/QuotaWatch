import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { getSqlite, schema, type Db } from '../db';
import { requireAuth } from './auth';
import { bodyJson, HttpError } from '../lib/http';
import { ensureScope, ingestObservation, mintCollectorToken, tokenHash } from '../telemetry/ingest';
import { reconcileScope } from '../engine/reconcile';
import { notifyTelemetryDirty, applySnapshot, signalToSnapshot, accountRowToLike } from '../engine/monitor';
import { getAdapter } from '../providers/registry';
import { pickRateLimitHeaders } from '../providers/parsers/headers';
import type { UsageObservation } from '../telemetry/types';

export function registerIngestRoutes(app: FastifyInstance, db: Db): void {
  const auth = { preHandler: requireAuth(db) };
  app.post('/api/accounts/:id/collector-tokens', auth, async req => {
    const id = (req.params as { id: string }).id;
    if (!db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, id)).get()) throw new HttpError(404, 'not_found', 'Account not found.');
    const body = bodyJson(req);
    return mintCollectorToken(getSqlite(), id, body.expiresAt ?? Date.now() + 30 * 86_400_000);
  });
  app.delete('/api/accounts/:id/collector-tokens/:tokenId', auth, async req => {
    const { id, tokenId } = req.params as { id: string; tokenId: string };
    getSqlite().prepare('UPDATE collector_tokens SET revoked_at = ? WHERE id = ? AND account_id = ?').run(Date.now(), tokenId, id);
    return { ok: true };
  });
  app.get('/api/accounts/:id/accounting', auth, async req => {
    const account = db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, (req.params as { id: string }).id)).get();
    if (!account) throw new HttpError(404, 'not_found', 'Account not found.');
    const query = req.query as Record<string, string>;
    const to = query.to == null ? Date.now() : Number(query.to);
    const from = query.from == null ? Math.floor(to / 86_400_000) * 86_400_000 : Number(query.from);
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to <= from || to - from > 366 * 86_400_000) throw new HttpError(400, 'bad_interval', 'Invalid accounting interval.');
    return reconcileScope(getSqlite(), ensureScope(getSqlite(), account), from, to);
  });
  app.post('/api/ingest/events', { bodyLimit: 512 * 1024 }, async req => {
    const authorization = String(req.headers.authorization || '');
    const hash = tokenHash(authorization.startsWith('Bearer ') ? authorization.slice(7) : '');
    const token = getSqlite().prepare('SELECT account_id FROM collector_tokens WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?')
      .get(hash, Date.now()) as { account_id: string } | undefined;
    if (!token) throw new HttpError(401, 'unauthorized', 'Invalid collector credential.');
    const account = db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, token.account_id)).get();
    if (!account || !account.isEnabled || account.demo) throw new HttpError(403, 'disabled', 'Collector account is disabled.');
    const body = bodyJson(req);
    if (body.version !== 1 || !Array.isArray(body.events) || body.events.length < 1 || body.events.length > 100) throw new HttpError(400, 'invalid_batch', 'Expected version 1 and 1–100 events.');
    const accepted: string[] = [];
    const duplicates: string[] = [];
    getSqlite().transaction(() => {
      for (const event of body.events) {
        if (!event || !['sdk', 'cli'].includes(event.source)) throw new HttpError(400, 'invalid_source', 'Collectors may submit sdk or cli events.');
        const inserted = ingestObservation(getSqlite(), account, event as UsageObservation);
        (inserted ? accepted : duplicates).push(event.eventId);
        if (inserted && event.headers != null) {
          if (typeof event.headers !== 'object' || Array.isArray(event.headers) || Object.values(event.headers).some(v => typeof v !== 'string')) throw new HttpError(400, 'invalid_headers', 'Headers must contain string values.');
          const headers = pickRateLimitHeaders(event.headers);
          const adapter = getAdapter(account.adapterId);
          for (const signal of adapter?.parseResponseHeaders(headers, event.model || '*', 200, undefined, accountRowToLike(account)) || []) {
            const snap = signalToSnapshot(signal);
            snap.rawMetadata = { ...snap.rawMetadata, observedAt: event.occurredAt, collector: true };
            applySnapshot(db, account, snap, event.occurredAt);
          }
        }
      }
    })();
    notifyTelemetryDirty();
    return { accepted, duplicates };
  });
}

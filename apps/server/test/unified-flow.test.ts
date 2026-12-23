import { expect, it } from 'vitest';
import { createServer } from 'node:http';
import { createTestContext } from './helpers';
import { getSqlite, schema } from '../src/db';
import { createProxyHandler } from '../src/proxy/handler';
import { handleProxyCompletion } from '../src/engine/monitor';
import { registerIngestRoutes } from '../src/routes/ingest';
import { encryptJson } from '../src/crypto/vault';
import { mintCollectorToken, ensureScope } from '../src/telemetry/ingest';
import { reconcileMetric } from '../src/engine/reconcile';

it('unifies real proxy forwarding with collector observations and blocks non-inference paths', async () => {
  const previous = process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND;
  process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND = 'true';
  const received: Record<string, any>[] = [];
  const server = createServer((req, res) => {
    received.push(req.headers);
    req.resume();
    if (req.url?.includes('/messages')) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Invalid key provider-secret' } }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json', 'x-request-id': 'upstream-one' });
    res.end(JSON.stringify({ model: 'gpt-4o', choices: [], usage: { prompt_tokens: 10, completion_tokens: 4 } }));
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = (server.address() as { port: number }).port;
  let account: any;
  const ctx = await createTestContext((app, db) => {
    registerIngestRoutes(app, db);
    const handler = createProxyHandler({ getAccountBySlug: () => account, getPriceTable: () => ({}), handleRequestComplete: payload => handleProxyCompletion(db, payload) });
    app.all('/proxy/:slug/*', handler);
  });
  try {
    account = ctx.db.insert(schema.providerAccounts).values({ id: 'a', slug: 'a', adapterId: 'openai', label: 'A',
      baseUrl: 'http://127.0.0.1:' + port + '/v1', createdAt: 1, updatedAt: 1,
      encryptedSecretsJson: encryptJson({ apiKey: 'provider-secret', proxyAccessToken: 'proxy-secret' }),
    }).returning().get();
    const headers = { 'x-quotawatch-proxy-key': 'proxy-secret', 'x-quotawatch-attempt-id': 'attempt-one' };
    const result = await ctx.app.inject({ method: 'POST', url: '/proxy/a/v1/chat/completions', headers, payload: { model: 'gpt-4o', messages: [] } });
    expect(result.statusCode).toBe(200);
    expect(received).toHaveLength(1);
    expect(received[0].authorization).toBe('Bearer provider-secret');
    expect(received[0]['x-quotawatch-proxy-key']).toBeUndefined();
    const { token } = mintCollectorToken(getSqlite(), account.id, Date.now() + 60_000);
    const ingest = await ctx.app.inject({ method: 'POST', url: '/api/ingest/events', headers: { authorization: 'Bearer ' + token },
      payload: { version: 1, events: [{ source: 'sdk', eventId: 'sdk-one', attemptId: 'attempt-one', occurredAt: Date.now() - 100,
        upstreamRequestId: 'upstream-one', requests: 1, tokens: 14 }] } });
    expect(ingest.statusCode).toBe(200);
    const scope = ensureScope(getSqlite(), account);
    expect(reconcileMetric(getSqlite(), scope, 'requests', 0, Date.now() + 1).total).toBe(1);
    expect(reconcileMetric(getSqlite(), scope, 'tokens', 0, Date.now() + 1).total).toBe(14);
    const blocked = await ctx.app.inject({ method: 'POST', url: '/proxy/a/v1/organization/admin_api_keys', headers, payload: {} });
    expect(blocked.statusCode).toBe(403);
    expect(received).toHaveLength(1);
    await ctx.app.inject({ method: 'POST', url: '/proxy/a/v1/messages', headers, payload: {} });
    const errors = getSqlite().prepare('SELECT error_message FROM request_logs WHERE status_code = 401').all();
    expect(JSON.stringify(errors)).not.toContain('provider-secret');
    expect(JSON.stringify(errors)).toContain('[redacted]');
  } finally {
    await ctx.close();
    await new Promise<void>(resolve => server.close(() => resolve()));
    if (previous == null) delete process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND;
    else process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND = previous;
  }
});

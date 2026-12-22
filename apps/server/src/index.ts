import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { loadEnv } from './lib/env';

loadEnv();

const { initDb, getDb, getSqlite, schema } = await import('./db');
const { ensureDefaults } = await import('./lib/defaults');
const { registerAuthRoutes } = await import('./routes/auth');
const { registerAccountRoutes } = await import('./routes/accounts');
const { registerAlertRoutes } = await import('./routes/alerts');
const { registerLogRoutes } = await import('./routes/logs');
const { registerSettingsRoutes } = await import('./routes/settings');
const { registerStreamRoutes } = await import('./routes/stream');
const { createProxyHandler } = await import('./proxy/handler');
const { handleProxyCompletion } = await import('./engine/monitor');
const { loadSettings } = await import('./lib/settings');
const { startBackground, stopBackground } = await import('./poller');
const { bus } = await import('./lib/events');

initDb();
const db = getDb();
ensureDefaults(db);

const app = Fastify({
  logger: false,
  bodyLimit: 50 * 1024 * 1024,
  trustProxy: false,
});

await app.register(cookie);
app.removeContentTypeParser('application/json');
app.removeContentTypeParser('text/plain');
app.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => {
  done(null, body);
});

app.setErrorHandler((error, _req, reply) => {
  const status = (error as any).statusCode && (error as any).statusCode >= 400 ? (error as any).statusCode : 500;
  if (status >= 500) {
    // Never log request headers or body (they can contain API keys).
    console.error('[server] request error:', String((error as any).message || error));
  }
  reply.code(status).send({ error: 'server_error', message: String((error as any).message || 'Request failed') });
});

// Health check (no auth) for Docker and CLI checks.
app.get('/api/health', async () => ({
  ok: true,
  name: 'quotawatch',
  time: Date.now(),
  sseClients: bus.count(),
}));

// Auth, CRUD, alerts, logs, settings, SSE.
registerAuthRoutes(app, db);
registerAccountRoutes(app, db);
registerAlertRoutes(app, db);
registerLogRoutes(app, db);
registerSettingsRoutes(app, db);
registerStreamRoutes(app, db);

// Universal logging proxy (no dashboard session required; CLIs call this with their own provider key or the stored key).
const proxyHandler = createProxyHandler({
  getAccountBySlug: (slug) =>
    db.select().from(schema.providerAccounts).where(eq(schema.providerAccounts.slug, slug)).get() || null,
  getPriceTable: () => loadSettings(getDb()).settings.priceTable,
  handleRequestComplete: (payload) => handleProxyCompletion(getDb(), payload),
});
app.all('/proxy/:slug', proxyHandler);
app.all('/proxy/:slug/*', proxyHandler);

// Static frontend (apps/web/dist) with SPA fallback.
const cwd = process.cwd();
const webDistCandidates = [
  process.env.QUOTAWATCH_WEB_DIST,
  resolve(cwd, 'apps/web/dist'),
  resolve(cwd, '../web/dist'),
  resolve(cwd, '../../apps/web/dist'),
  resolve(cwd, '../../apps/web/dist'),
].filter((p): p is string => !!p);
const webDist = webDistCandidates.find((p) => existsSync(resolve(p, 'index.html')));
if (webDist) {
  await app.register(fastifyStatic, { root: webDist, prefix: '/', wildcard: false });
}

app.setNotFoundHandler((req, reply) => {
  const url = req.raw.url || '';
  if (url.startsWith('/api') || url.startsWith('/proxy')) {
    return reply.code(404).send({ error: 'not_found', message: 'Route not found.' });
  }
  if (webDist && (req.method === 'GET' || req.method === 'HEAD')) {
    return reply.type('text/html; charset=utf-8').sendFile('index.html');
  }
  return reply
    .code(404)
    .type('text/plain; charset=utf-8')
    .send('QuotaWatch API is running. Build the web UI with "npm run build" and restart, or use "npm run dev".');
});

const port = Number(process.env.PORT || process.env.QUOTAWATCH_PORT || 4100);
const host = process.env.HOST || process.env.QUOTAWATCH_HOST || '127.0.0.1';

// Test DB connectivity before listening.
getSqlite().prepare('SELECT 1').get();

startBackground();

app.listen({ port, host }).then(() => {
  const { settings } = loadSettings(db);
  const bypass = settings.devBypass || process.env.QUOTAWATCH_DEV_BYPASS === 'true';
  console.log(`[quotawatch] server listening on http://${host}:${port}`);
  console.log(`[quotawatch] proxy base: http://${host}:${port}/proxy/<provider-slug>/...`);
  console.log(`[quotawatch] web UI: ${webDist ? 'served from ' + webDist : 'not built yet (npm run dev opens Vite on :5173)'}`);
  console.log(`[quotawatch] local bypass: ${bypass ? 'ENABLED for 127.0.0.1' : 'disabled (log in or run first-time setup)'}`);
}).catch((error) => {
  console.error('[quotawatch] failed to start:', error);
  process.exit(1);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`[quotawatch] ${signal} received, shutting down`);
  stopBackground();
  try {
    bus.closeAll();
    await app.close();
  } catch {
    /* ignore */
  }
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

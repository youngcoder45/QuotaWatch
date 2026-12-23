import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';

export class HttpError extends Error {
  statusCode: number;
  code: string;
  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Parse a request body that Fastify stored as a Buffer (raw parser) or object.
 * Malformed or non-object JSON throws a 400 HttpError instead of silently becoming {}.
 */
export function bodyJson<T = Record<string, any>>(req: FastifyRequest): T {
  const body = req.body as unknown;
  if (Buffer.isBuffer(body)) {
    const text = body.toString('utf8');
    if (!text.trim()) return {} as T;
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as T;
      throw new HttpError(400, 'bad_json', 'Request body must be a JSON object.');
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, 'bad_json', 'Request body is not valid JSON.');
    }
  }
  if (typeof body === 'string') {
    if (!body.trim()) return {} as T;
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as T;
      throw new HttpError(400, 'bad_json', 'Request body must be a JSON object.');
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, 'bad_json', 'Request body is not valid JSON.');
    }
  }
  if (body && typeof body === 'object' && !Array.isArray(body)) return body as T;
  return {} as T;
}

export function isLoopbackIp(ip: string | undefined | null): boolean {
  if (!ip) return false;
  const clean = ip.replace(/^::ffff:/, '');
  return clean === '127.0.0.1' || clean === '::1' || clean === 'localhost';
}

/** True when the request carries proxy forwarding headers (so req.ip may be a proxy, not the client). */
export function hasProxyHeaders(req: FastifyRequest): boolean {
  const headers = req.headers;
  return !!(headers['x-forwarded-for'] || headers['forwarded'] || headers['x-real-ip'] || headers['cf-connecting-ip']);
}

/** Loopback client on a direct connection. Never trusts forwarded requests. */
export function isLoopbackRequest(req: FastifyRequest): boolean {
  if (!isLoopbackIp(req.ip) || hasProxyHeaders(req)) return false;
  if (req.raw?.socket?.remoteAddress && !isLoopbackIp(req.raw.socket.remoteAddress)) return false;
  if (req.headers.host) {
    try {
      const host = new URL('http://' + req.headers.host).hostname.replace(/^\[|\]$/g, '');
      if (!isLoopbackIp(host)) return false;
    } catch { return false; }
  }
  return true;
}

/** Fastify parser setup: raw buffers; JSON is parsed strictly by bodyJson for /api routes. */
export function installBodyParsers(app: FastifyInstance): void {
  app.removeContentTypeParser('application/json');
  app.removeContentTypeParser('text/plain');
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => {
    done(null, body);
  });
}

/** Security headers plus an Origin / Sec-Fetch-Site check on state-changing API calls. */
export function installSecurityHooks(app: FastifyInstance): void {
  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Content-Security-Policy', "frame-ancestors 'none'");
    const url = req.raw.url || '';
    if (!url.startsWith('/api') || ['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) return;
    const origin = req.headers.origin;
    const host = req.headers.host;
    if (origin && host) {
      let originHost = '';
      try {
        originHost = new URL(origin).host;
      } catch {
        originHost = '';
      }
      if (!originHost || originHost !== host) {
        return reply.code(403).send({ error: 'bad_origin', message: 'Cross-origin request rejected.' });
      }
    }
    if (String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site') {
      return reply.code(403).send({ error: 'bad_origin', message: 'Cross-origin request rejected.' });
    }
  });
}

/** Error handler: never leak internal 5xx messages; return a generic error with a logged request id. */
export function installErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, _req, reply) => {
    const raw = error as any;
    const status = raw?.statusCode && raw.statusCode >= 400 && raw.statusCode < 600 ? raw.statusCode : 500;
    if (status >= 500) {
      const requestId = randomUUID();
      // Never log request headers or body (they can contain API keys).
      console.error(`[server] request error ${requestId}:`, String(raw?.message || error));
      return reply.code(status).send({ error: 'server_error', message: 'Internal server error.', requestId });
    }
    const code = typeof raw?.code === 'string' && raw.code ? raw.code : raw?.code ? String(raw.code) : 'bad_request';
    return reply.code(status).send({ error: code, message: String(raw?.message || 'Request failed') });
  });
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function asNumber(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function asBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === 1 || value === '1') return true;
  if (value === 'false' || value === 0 || value === '0') return false;
  return fallback;
}

export function truncate(text: string, max = 2000): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

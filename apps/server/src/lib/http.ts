import type { FastifyRequest } from 'fastify';

/** Parse a request body that Fastify stored as a Buffer (raw parser) or object. */
export function bodyJson<T = Record<string, any>>(req: FastifyRequest): T {
  const body = req.body as unknown;
  if (Buffer.isBuffer(body)) {
    const text = body.toString('utf8');
    if (!text.trim()) return {} as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      return {} as T;
    }
  }
  if (typeof body === 'string') {
    if (!body.trim()) return {} as T;
    try {
      return JSON.parse(body) as T;
    } catch {
      return {} as T;
    }
  }
  if (body && typeof body === 'object') return body as T;
  return {} as T;
}

export function isLoopbackIp(ip: string | undefined | null): boolean {
  if (!ip) return false;
  const clean = ip.replace(/^::ffff:/, '');
  return clean === '127.0.0.1' || clean === '::1' || clean === 'localhost';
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

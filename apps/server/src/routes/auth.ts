import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { getSqlite, schema } from '../db';
import {
  hashPassword,
  signSession,
  verifyPassword,
  verifySession,
  safeEqual,
} from '../crypto/vault';
import { loadSettings } from '../lib/settings';
import { bodyJson, isLoopbackRequest, HttpError } from '../lib/http';
import { clearThrottle, isThrottled, recordFailure } from '../lib/throttle';

export interface AuthContext {
  authenticated: boolean;
  userId: string | null;
  username: string | null;
  via: 'cookie' | 'bypass' | null;
}

export function bypassEnabled(db: Db): boolean {
  const { settings } = loadSettings(db);
  return !!settings.devBypass || process.env.QUOTAWATCH_DEV_BYPASS === 'true';
}

export function readAuth(req: FastifyRequest, db: Db): AuthContext {
  const token = (req as any).cookies?.qw_session as string | undefined;
  const payload = verifySession(token);
  if (payload) {
    const user = db.select().from(schema.users).where(eq(schema.users.id, payload.uid)).get();
    if (user && (payload.epoch ?? 0) === (user.sessionEpoch ?? 0)) {
      return { authenticated: true, userId: user.id, username: user.username, via: 'cookie' };
    }
  }
  // Bypass is for direct loopback requests only: never for forwarded/proxied traffic.
  if (bypassEnabled(db) && isLoopbackRequest(req)) {
    return { authenticated: true, userId: null, username: 'local-dev', via: 'bypass' };
  }
  return { authenticated: false, userId: null, username: null, via: null };
}

/** Fastify preHandler factory. */
export function requireAuth(db: Db) {
  return async function preHandler(req: FastifyRequest, reply: FastifyReply) {
    const ctx = readAuth(req, db);
    if (!ctx.authenticated) {
      return reply.code(401).send({ error: 'unauthorized', message: 'Log in to continue.' });
    }
  };
}

function setSessionCookie(reply: FastifyReply, userId: string, epoch: number): void {
  const token = signSession({ uid: userId, exp: Date.now() + 30 * 24 * 3600_000, epoch });
  reply.setCookie('qw_session', token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 30 * 24 * 3600,
    secure: process.env.QUOTAWATCH_COOKIE_SECURE === 'true',
  });
}

function setupAllowed(req: FastifyRequest, body: Record<string, any>): boolean {
  if (isLoopbackRequest(req)) return true;
  const expected = process.env.QUOTAWATCH_SETUP_TOKEN?.trim();
  if (!expected) return false;
  const provided = String(body.setupToken || req.headers['x-quotawatch-setup-token'] || '');
  return !!provided && safeEqual(expected, provided);
}

function userEpoch(user: { sessionEpoch?: number | null }): number {
  return Number(user.sessionEpoch ?? 0) || 0;
}

export function registerAuthRoutes(app: FastifyInstance, db: Db): void {
  app.get('/api/auth/status', async (req) => {
    const users = db.select().from(schema.users).all();
    const ctx = readAuth(req, db);
    return {
      authenticated: ctx.authenticated,
      via: ctx.via,
      username: ctx.username,
      hasUser: users.length > 0,
      bypassEnabled: bypassEnabled(db),
      isLocal: isLoopbackRequest(req),
      setupTokenRequired: users.length === 0 && !isLoopbackRequest(req) && !!process.env.QUOTAWATCH_SETUP_TOKEN,
    };
  });

  app.post('/api/auth/setup', async (req, reply) => {
    const body = bodyJson(req);
    const existing = db.select().from(schema.users).all();
    if (existing.length > 0) {
      return reply.code(409).send({ error: 'already_setup', message: 'An owner account already exists. Log in instead.' });
    }
    if (!setupAllowed(req, body)) {
      return reply.code(403).send({
        error: 'setup_local_only',
        message:
          'First-time setup is only allowed from localhost. For a remote setup, set QUOTAWATCH_SETUP_TOKEN and send it as setupToken.',
      });
    }
    const username = String(body.username || 'admin').trim() || 'admin';
    const password = String(body.password || '');
    if (password.length < 8) {
      return reply.code(400).send({ error: 'weak_password', message: 'Password must be at least 8 characters.' });
    }
    const id = randomUUID();
    const sqlite = getSqlite();
    const now = Date.now();
    const passwordHash = hashPassword(password);
    // IMMEDIATE transaction: two concurrent setup requests cannot both create an owner.
    const insertOwner = sqlite.transaction(() => {
      const count = (sqlite.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
      if (count > 0) return false;
      sqlite
        .prepare('INSERT INTO users (id, username, password_hash, session_epoch, created_at) VALUES (?, ?, ?, 0, ?)')
        .run(id, username, passwordHash, now);
      return true;
    });
    let created = false;
    try {
      created = insertOwner.immediate();
    } catch (error: any) {
      if (/UNIQUE/i.test(String(error?.message || error))) created = false;
      else throw error;
    }
    if (!created) {
      return reply.code(409).send({ error: 'already_setup', message: 'An owner account already exists. Log in instead.' });
    }
    setSessionCookie(reply, id, 0);
    return { ok: true, username };
  });

  app.post('/api/auth/login', async (req, reply) => {
    const now = Date.now();
    const ip = req.ip || 'unknown';
    const throttleKey = `login:${ip}`;
    if (isThrottled(throttleKey, now)) {
      return reply.code(429).send({ error: 'too_many_attempts', message: 'Too many failed attempts. Try again in 5 minutes.' });
    }
    const body = bodyJson(req);
    const username = String(body.username || 'admin').trim();
    const password = String(body.password || '');
    const user = db.select().from(schema.users).where(eq(schema.users.username, username)).get();
    if (!user || !verifyPassword(password, user.passwordHash)) {
      recordFailure(throttleKey, now);
      return reply.code(401).send({ error: 'invalid_credentials', message: 'Invalid username or password.' });
    }
    clearThrottle(throttleKey);
    setSessionCookie(reply, user.id, userEpoch(user));
    return { ok: true, username: user.username };
  });

  app.post('/api/auth/logout', async (_req, reply) => {
    reply.clearCookie('qw_session', { path: '/' });
    return { ok: true };
  });

  // Sign out everywhere: bump the user's session epoch and clear the current cookie.
  app.post('/api/auth/logout-all', { preHandler: requireAuth(db) }, async (req, reply) => {
    const ctx = readAuth(req, db);
    const users = db.select().from(schema.users).all();
    const target = ctx.userId ? users.find((u) => u.id === ctx.userId) : users[0];
    if (target) {
      db.update(schema.users)
        .set({ sessionEpoch: userEpoch(target) + 1 })
        .where(eq(schema.users.id, target.id))
        .run();
    }
    reply.clearCookie('qw_session', { path: '/' });
    return { ok: true };
  });

  app.post('/api/auth/password', { preHandler: requireAuth(db) }, async (req, reply) => {
    const now = Date.now();
    const ctx = readAuth(req, db);
    const throttleKey = `password:${ctx.userId || req.ip || 'unknown'}`;
    if (isThrottled(throttleKey, now)) {
      return reply.code(429).send({ error: 'too_many_attempts', message: 'Too many failed attempts. Try again in 5 minutes.' });
    }
    const body = bodyJson(req);
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');
    if (newPassword.length < 8) {
      return reply.code(400).send({ error: 'weak_password', message: 'New password must be at least 8 characters.' });
    }
    const users = db.select().from(schema.users).all();
    if (users.length === 0) {
      return reply.code(400).send({ error: 'no_user', message: 'Create an owner account first (setup).' });
    }
    // When logged in by cookie, change that user. In bypass mode, pick the first owner.
    const target = ctx.userId ? users.find((u) => u.id === ctx.userId) : users[0];
    if (!target) return reply.code(400).send({ error: 'no_user', message: 'No user to update.' });
    if (!verifyPassword(currentPassword, target.passwordHash)) {
      recordFailure(throttleKey, now);
      return reply.code(403).send({ error: 'invalid_password', message: 'Current password is incorrect.' });
    }
    clearThrottle(throttleKey);
    const nextEpoch = userEpoch(target) + 1;
    db.update(schema.users)
      .set({ passwordHash: hashPassword(newPassword), sessionEpoch: nextEpoch })
      .where(eq(schema.users.id, target.id))
      .run();
    // Old cookies are invalid now. Keep the current browser signed in with a fresh cookie.
    if (ctx.via === 'cookie' && ctx.userId) {
      setSessionCookie(reply, target.id, nextEpoch);
    }
    return { ok: true };
  });
}

export { HttpError };

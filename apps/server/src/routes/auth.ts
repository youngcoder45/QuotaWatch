import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { schema } from '../db';
import {
  hashPassword,
  signSession,
  verifyPassword,
  verifySession,
} from '../crypto/vault';
import { loadSettings } from '../lib/settings';
import { bodyJson, isLoopbackIp } from '../lib/http';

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
    if (user) {
      return { authenticated: true, userId: user.id, username: user.username, via: 'cookie' };
    }
  }
  if (bypassEnabled(db) && isLoopbackIp(req.ip)) {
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

function setSessionCookie(reply: FastifyReply, userId: string): void {
  const token = signSession({ uid: userId, exp: Date.now() + 30 * 24 * 3600_000 });
  reply.setCookie('qw_session', token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 30 * 24 * 3600,
    secure: process.env.QUOTAWATCH_COOKIE_SECURE === 'true',
  });
}

const loginAttempts = new Map<string, { count: number; firstAt: number }>();

function tooManyAttempts(ip: string, now: number): boolean {
  const entry = loginAttempts.get(ip);
  if (!entry) return false;
  if (now - entry.firstAt > 5 * 60_000) {
    loginAttempts.delete(ip);
    return false;
  }
  return entry.count >= 10;
}

function recordFailedAttempt(ip: string, now: number): void {
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.firstAt > 5 * 60_000) loginAttempts.set(ip, { count: 1, firstAt: now });
  else entry.count += 1;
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
      isLocal: isLoopbackIp(req.ip),
    };
  });

  app.post('/api/auth/setup', async (req, reply) => {
    const users = db.select().from(schema.users).all();
    if (users.length > 0) {
      return reply.code(409).send({ error: 'already_setup', message: 'An owner account already exists. Log in instead.' });
    }
    const body = bodyJson(req);
    const username = String(body.username || 'admin').trim() || 'admin';
    const password = String(body.password || '');
    if (password.length < 8) {
      return reply.code(400).send({ error: 'weak_password', message: 'Password must be at least 8 characters.' });
    }
    const id = randomUUID();
    db.insert(schema.users)
      .values({ id, username, passwordHash: hashPassword(password), createdAt: Date.now() })
      .run();
    setSessionCookie(reply, id);
    return { ok: true, username };
  });

  app.post('/api/auth/login', async (req, reply) => {
    const now = Date.now();
    const ip = req.ip || 'unknown';
    if (tooManyAttempts(ip, now)) {
      return reply.code(429).send({ error: 'too_many_attempts', message: 'Too many failed attempts. Try again in 5 minutes.' });
    }
    const body = bodyJson(req);
    const username = String(body.username || 'admin').trim();
    const password = String(body.password || '');
    const user = db.select().from(schema.users).where(eq(schema.users.username, username)).get();
    if (!user || !verifyPassword(password, user.passwordHash)) {
      recordFailedAttempt(ip, now);
      return reply.code(401).send({ error: 'invalid_credentials', message: 'Invalid username or password.' });
    }
    loginAttempts.delete(ip);
    setSessionCookie(reply, user.id);
    return { ok: true, username: user.username };
  });

  app.post('/api/auth/logout', async (_req, reply) => {
    reply.clearCookie('qw_session', { path: '/' });
    return { ok: true };
  });

  app.post('/api/auth/password', { preHandler: requireAuth(db) }, async (req, reply) => {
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
    const ctx = readAuth(req, db);
    const target = ctx.userId ? users.find((u) => u.id === ctx.userId) : users[0];
    if (!target) return reply.code(400).send({ error: 'no_user', message: 'No user to update.' });
    if (!verifyPassword(currentPassword, target.passwordHash)) {
      return reply.code(403).send({ error: 'invalid_password', message: 'Current password is incorrect.' });
    }
    db.update(schema.users)
      .set({ passwordHash: hashPassword(newPassword) })
      .where(eq(schema.users.id, target.id))
      .run();
    return { ok: true };
  });
}

import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { initDb, closeDb, getDb, schema, type Db } from '../src/db';
import { ensureDefaults } from '../src/lib/defaults';
import { installBodyParsers, installErrorHandler, installSecurityHooks } from '../src/lib/http';
import { hashPassword, signSession } from '../src/crypto/vault';

// Stable test master key so cookies and encryptions are deterministic per worker.
if (!process.env.QUOTAWATCH_MASTER_KEY) {
  process.env.QUOTAWATCH_MASTER_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
}

export interface TestContext {
  db: Db;
  app: FastifyInstance;
  close: () => Promise<void>;
}

/** Create an in-memory database, default settings/rules and a Fastify app with the real parser/hook setup. */
export async function createTestContext(
  register: (app: FastifyInstance, db: Db) => void,
): Promise<TestContext> {
  const { db } = initDb(':memory:');
  ensureDefaults(db);
  const app = Fastify({ logger: false, trustProxy: false });
  installBodyParsers(app);
  await app.register(cookie);
  installSecurityHooks(app);
  installErrorHandler(app);
  register(app, db);
  await app.ready();
  return {
    db,
    app,
    close: async () => {
      await app.close();
      closeDb();
    },
  };
}

/** Insert an owner user and return its id. */
export function createOwner(db: Db, username = 'admin', password = 'password123'): string {
  const id = 'owner-1';
  db.insert(schema.users)
    .values({ id, username, passwordHash: hashPassword(password), sessionEpoch: 0, createdAt: Date.now() })
    .run();
  return id;
}

export function sessionCookieFor(userId: string, epoch = 0): string {
  const token = signSession({ uid: userId, exp: Date.now() + 3600_000, epoch });
  return `qw_session=${token}`;
}

export function getDbForTests(): Db {
  return getDb();
}

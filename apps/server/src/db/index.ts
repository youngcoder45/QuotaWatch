import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import * as schema from './schema';
import { migrate } from './migrate';

export type Db = BetterSQLite3Database<typeof schema>;

let sqliteInstance: Database.Database | null = null;
let dbInstance: Db | null = null;

export function resolveDbPath(input?: string): string {
  const raw = input || process.env.QUOTAWATCH_DB_PATH || './data/quotawatch.db';
  if (raw === ':memory:') return raw;
  return resolve(raw);
}

/** Open (or reopen) the database. Tests pass ':memory:'. */
export function initDb(path?: string): { sqlite: Database.Database; db: Db } {
  if (sqliteInstance) {
    try {
      sqliteInstance.close();
    } catch {
      // ignore
    }
  }
  const dbPath = resolveDbPath(path);
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const sqlite = new Database(dbPath);
  sqlite.pragma('busy_timeout = 5000');
  migrate(sqlite);
  sqliteInstance = sqlite;
  dbInstance = drizzle(sqlite, { schema });
  return { sqlite, db: dbInstance };
}

export function getSqlite(): Database.Database {
  if (!sqliteInstance) initDb();
  return sqliteInstance as Database.Database;
}

export function getDb(): Db {
  if (!dbInstance) initDb();
  return dbInstance as Db;
}

export function closeDb(): void {
  if (sqliteInstance) {
    try {
      sqliteInstance.close();
    } catch {
      // ignore
    }
  }
  sqliteInstance = null;
  dbInstance = null;
}

export { schema };

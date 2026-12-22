import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type Database from 'better-sqlite3';

/** Directory used for database backups. Sits next to the DB file unless QUOTAWATCH_BACKUP_DIR is set. */
export function backupDir(sqlite: Database.Database): string | null {
  if (process.env.QUOTAWATCH_BACKUP_DIR) return resolve(process.env.QUOTAWATCH_BACKUP_DIR);
  const name = sqlite.name;
  if (!name || name === ':memory:') return null;
  const dbDir = dirname(resolve(name));
  return join(dbDir, 'backups');
}

function stamp(now: number): string {
  return new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

/**
 * Make a consistent copy of the database with VACUUM INTO.
 * Returns the backup path, or null for in-memory databases.
 */
export function createBackup(
  sqlite: Database.Database,
  reason = 'manual',
  now = Date.now(),
  keep = 10,
): string | null {
  const dir = backupDir(sqlite);
  if (!dir) return null;
  mkdirSync(dir, { recursive: true });
  const safeReason = reason.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 40) || 'manual';
  let dest = join(dir, `quotawatch-${stamp(now)}-${safeReason}.db`);
  let n = 1;
  while (existsSync(dest)) {
    dest = join(dir, `quotawatch-${stamp(now)}-${safeReason}-${n++}.db`);
  }
  sqlite.prepare('VACUUM INTO ?').run(dest);
  pruneBackups(dir, keep);
  return dest;
}

export function pruneBackups(dir: string, keep = 10): string[] {
  let files: string[];
  try {
    files = readdirSync(dir)
      .filter((f) => f.startsWith('quotawatch-') && f.endsWith('.db'))
      .map((f) => join(dir, f));
  } catch {
    return [];
  }
  const sorted = files
    .map((path) => {
      try {
        return { path, mtime: statSync(path).mtimeMs };
      } catch {
        return { path, mtime: 0 };
      }
    })
    .sort((a, b) => b.mtime - a.mtime);
  const removed: string[] = [];
  for (const old of sorted.slice(Math.max(1, keep))) {
    try {
      unlinkSync(old.path);
      removed.push(old.path);
    } catch {
      /* ignore */
    }
  }
  return removed;
}

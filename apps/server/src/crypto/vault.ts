import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * AES-256-GCM envelope encryption for API keys and admin tokens.
 * The master key comes from QUOTAWATCH_MASTER_KEY (64 hex chars = 32 bytes).
 * In development, if the variable is missing, a local key file is created once
 * (data/.master_key, mode 0600) so the app still runs. Production should always
 * set QUOTAWATCH_MASTER_KEY.
 */

const ALGORITHM = 'aes-256-gcm';
let cachedKey: Buffer | null = null;

export function generateMasterKeyHex(): string {
  return randomBytes(32).toString('hex');
}

function loadMasterKey(): Buffer {
  if (cachedKey) return cachedKey;
  const envKey = process.env.QUOTAWATCH_MASTER_KEY?.trim();
  if (envKey) {
    if (!/^[0-9a-fA-F]{64}$/.test(envKey)) {
      throw new Error(
        'QUOTAWATCH_MASTER_KEY must be 64 hex characters (32 bytes). Generate one with: openssl rand -hex 32',
      );
    }
    cachedKey = Buffer.from(envKey, 'hex');
    return cachedKey;
  }

  // Development fallback: persist a locally generated key.
  const keyPath =
    process.env.QUOTAWATCH_MASTER_KEY_FILE ||
    resolve(process.env.QUOTAWATCH_DATA_DIR || './data', '.master_key');
  if (existsSync(keyPath)) {
    const stored = readFileSync(keyPath, 'utf8').trim();
    if (/^[0-9a-fA-F]{64}$/.test(stored)) {
      cachedKey = Buffer.from(stored, 'hex');
      return cachedKey;
    }
  }
  const generated = randomBytes(32);
  mkdirSync(dirname(keyPath), { recursive: true });
  writeFileSync(keyPath, generated.toString('hex'), { mode: 0o600 });
  // eslint-disable-next-line no-console
  console.warn(
    `[vault] QUOTAWATCH_MASTER_KEY is not set. Generated a development key at ${keyPath}. Set the env var in production.`,
  );
  cachedKey = generated;
  return cachedKey;
}

/** Reset the cached key (used by tests). */
export function resetVaultKeyCache(): void {
  cachedKey = null;
}

/** Encrypt a UTF-8 string. Output format: v1.<iv>.<tag>.<ciphertext> (base64url). */
export function encryptString(plaintext: string): string {
  const key = loadMasterKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.');
}

/** Decrypt a string produced by encryptString. Throws when tampered or the key is wrong. */
export function decryptString(envelope: string): string {
  const parts = envelope.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted envelope');
  }
  const key = loadMasterKey();
  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  const ciphertext = Buffer.from(parts[3], 'base64url');
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function encryptJson(value: unknown): string {
  return encryptString(JSON.stringify(value));
}

export function decryptJson<T = Record<string, unknown>>(envelope: string | null | undefined): T {
  if (!envelope) return {} as T;
  try {
    return JSON.parse(decryptString(envelope)) as T;
  } catch {
    // A key rotation or a corrupt value should not crash the dashboard.
    return {} as T;
  }
}

/** Mask a secret for display. Never returns the full value. */
export function maskSecret(secret: string | null | undefined): string {
  if (!secret) return '';
  const text = String(secret);
  if (text.length <= 8) return `••••${text.slice(-2)}`;
  const prefix = text.startsWith('sk-') || text.startsWith('oc_') || text.startsWith('gsk_') ? text.slice(0, 3) : text.slice(0, 2);
  return `${prefix}...${text.slice(-4)}`;
}

/** Return a copy of a secrets object with every value masked. */
export function maskSecrets(secrets: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(secrets)) {
    if (value) out[key] = maskSecret(value);
  }
  return out;
}

/** Scrypt password hashing (Argon2id is not in Node core; scrypt is the allowed alternative). */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const salt = Buffer.from(parts[1], 'base64url');
    const expected = Buffer.from(parts[2], 'base64url');
    const actual = scryptSync(password, salt, expected.length);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

/** Sign a small session token with HMAC-SHA256 using the master key. */
export function signSession(payload: { uid: string; exp: number; epoch?: number }): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', loadMasterKey()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySession(
  token: string | undefined | null,
): { uid: string; exp: number; epoch?: number } | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  try {
    const expected = createHmac('sha256', loadMasterKey()).update(parts[0]).digest('base64url');
    const actual = parts[1];
    if (expected.length !== actual.length) return null;
    if (!timingSafeEqual(Buffer.from(expected), Buffer.from(actual))) return null;
    const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!payload || typeof payload.uid !== 'string' || typeof payload.exp !== 'number') return null;
    if (payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Constant-time compare for webhook / proxy tokens. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

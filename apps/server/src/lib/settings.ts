import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { schema } from '../db';
import { decryptJson, encryptJson, maskSecret } from '../crypto/vault';
import type { ModelPrice } from './pricing';

export interface AppSettings {
  timezone: string;
  cooldownMinutes: number;
  retentionDays: number;
  devBypass: boolean;
  quietHours: { enabled: boolean; start: string; end: string; timezone: string };
  digest: { enabled: boolean; hour: number; timezone: string; to: string };
  email: {
    driver: 'smtp' | 'resend';
    host: string;
    port: number;
    secure: boolean;
    user: string;
    from: string;
    to: string;
    resendFrom: string;
  };
  webhook: { enabled: boolean; url: string; type: 'generic' | 'slack' | 'discord' };
  priceTable: Record<string, ModelPrice>;
  demoSeeded: boolean;
}

export interface AppSecrets {
  smtpPass: string;
  resendApiKey: string;
  webhookSecret: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  timezone: 'Asia/Kolkata',
  cooldownMinutes: 30,
  retentionDays: 30,
  devBypass: false,
  quietHours: { enabled: false, start: '22:00', end: '07:00', timezone: 'Asia/Kolkata' },
  digest: { enabled: false, hour: 9, timezone: 'Asia/Kolkata', to: '' },
  email: {
    driver: 'smtp',
    host: '',
    port: 587,
    secure: false,
    user: '',
    from: '',
    to: '',
    resendFrom: '',
  },
  webhook: { enabled: false, url: '', type: 'generic' },
  priceTable: {},
  demoSeeded: false,
};

export const DEFAULT_SECRETS: AppSecrets = {
  smtpPass: '',
  resendApiKey: '',
  webhookSecret: '',
};

export function loadSettings(db: Db): { settings: AppSettings; secrets: AppSecrets } {
  const rows = db.select().from(schema.settings).all();
  const map = new Map(rows.map((r) => [r.key, r.value]));
  let settings: AppSettings = { ...DEFAULT_SETTINGS };
  const appRaw = map.get('app');
  if (appRaw) {
    try {
      const parsed = JSON.parse(appRaw);
      settings = {
        ...DEFAULT_SETTINGS,
        ...parsed,
        quietHours: { ...DEFAULT_SETTINGS.quietHours, ...(parsed.quietHours || {}) },
        digest: { ...DEFAULT_SETTINGS.digest, ...(parsed.digest || {}) },
        email: { ...DEFAULT_SETTINGS.email, ...(parsed.email || {}) },
        webhook: { ...DEFAULT_SETTINGS.webhook, ...(parsed.webhook || {}) },
        priceTable: { ...(parsed.priceTable || {}) },
      };
    } catch {
      /* keep defaults */
    }
  }
  const secretEnc = map.get('secrets');
  const secrets: AppSecrets = { ...DEFAULT_SECRETS, ...decryptJson<Partial<AppSecrets>>(secretEnc) };
  return { settings, secrets };
}

function upsert(db: Db, key: string, value: string, now: number): void {
  const existing = db.select().from(schema.settings).where(eq(schema.settings.key, key)).get();
  if (existing) {
    db.update(schema.settings).set({ value, updatedAt: now }).where(eq(schema.settings.key, key)).run();
  } else {
    db.insert(schema.settings).values({ key, value, updatedAt: now }).run();
  }
}

export function saveSettings(db: Db, patch: Partial<AppSettings>): AppSettings {
  const current = loadSettings(db);
  const next: AppSettings = {
    ...current.settings,
    ...patch,
    quietHours: { ...current.settings.quietHours, ...(patch.quietHours || {}) },
    digest: { ...current.settings.digest, ...(patch.digest || {}) },
    email: { ...current.settings.email, ...(patch.email || {}) },
    webhook: { ...current.settings.webhook, ...(patch.webhook || {}) },
    priceTable: patch.priceTable ? { ...patch.priceTable } : current.settings.priceTable,
  };
  upsert(db, 'app', JSON.stringify(next), Date.now());
  return next;
}

export function saveSecrets(db: Db, patch: Partial<AppSecrets>): AppSecrets {
  const current = loadSettings(db);
  const next: AppSecrets = { ...current.secrets };
  for (const key of Object.keys(DEFAULT_SECRETS) as (keyof AppSecrets)[]) {
    const value = patch[key];
    if (typeof value === 'string' && value.trim() !== '' && !value.startsWith('••••')) {
      next[key] = value.trim();
    }
  }
  upsert(db, 'secrets', encryptJson(next), Date.now());
  return next;
}

/** Settings safe to return to the frontend (secrets are represented by booleans only). */
export function publicSettings(db: Db) {
  const { settings, secrets } = loadSettings(db);
  return {
    ...settings,
    smtpPassSet: !!secrets.smtpPass,
    resendApiKeySet: !!secrets.resendApiKey,
    webhookSecretSet: !!secrets.webhookSecret,
  };
}

export function maskedSecrets(db: Db): Record<string, string> {
  const { secrets } = loadSettings(db);
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(secrets)) {
    if (value) out[key] = maskSecret(value);
  }
  return out;
}

/** Remove secrets from older request logs / snapshots. */
export function redactSensitive(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  const out: any = Array.isArray(value) ? [] : {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (/authorization|api[-_]?key|secret|password|token$/i.test(key) && typeof val === 'string') {
      out[key] = maskSecret(val);
    } else if (val && typeof val === 'object') {
      out[key] = redactSensitive(val);
    } else {
      out[key] = val;
    }
  }
  return out;
}

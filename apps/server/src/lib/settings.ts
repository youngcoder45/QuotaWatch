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

/** Keys in account config that may hold credentials. */
export const SENSITIVE_CONFIG_KEY = /authorization|api[-_]?key|secret|password|token|credential/i;

/** Return a deep copy of account config with token-like string values masked (safe for the browser and exports). */
export function redactConfigForClient(config: unknown): Record<string, any> {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return {};
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(config as Record<string, any>)) {
    if (SENSITIVE_CONFIG_KEY.test(key) && typeof value === 'string' && value.trim() !== '') {
      out[key] = maskSecret(value);
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = redactConfigForClient(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** Mask a URL to scheme + host so tokens in the path or query are never exported. */
export function redactUrl(url: string | null | undefined): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}/••••`;
  } catch {
    return '••••';
  }
}

/** Settings safe to include in a redacted export. */
export function redactedSettings(settings: AppSettings): AppSettings {
  return {
    ...settings,
    devBypass: false,
    quietHours: { ...settings.quietHours },
    digest: { ...settings.digest, to: '' },
    email: {
      ...settings.email,
      user: '',
      from: '',
      to: '',
      resendFrom: '',
    },
    webhook: { ...settings.webhook, url: redactUrl(settings.webhook.url) },
  };
}

/** Validate an editable price table. Throws on invalid entries. */
export function sanitizePriceTable(raw: unknown): Record<string, ModelPrice> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('priceTable must be an object keyed by model name.');
  }
  const out: Record<string, ModelPrice> = {};
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > 1000) throw new Error('priceTable has too many entries (max 1000).');
  for (const [key, value] of entries) {
    if (!key.trim() || key.length > 120) throw new Error('priceTable entries need a model name (max 120 characters).');
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`Invalid price table entry "${key}": expected an object.`);
    }
    const entry = value as Record<string, unknown>;
    const num = (field: string, required: boolean): number | undefined => {
      const v = entry[field];
      if (v === undefined || v === null) {
        if (required) throw new Error(`Invalid price table entry "${key}": ${field} is required.`);
        return undefined;
      }
      const n = typeof v === 'number' ? v : Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 1_000_000) {
        throw new Error(`Invalid price table entry "${key}": ${field} must be a number between 0 and 1,000,000.`);
      }
      return n;
    };
    const price: ModelPrice = {
      input: num('input', true)!,
      output: num('output', true)!,
    };
    const cachedInput = num('cachedInput', false);
    const cacheWrite = num('cacheWrite', false);
    if (cachedInput !== undefined) price.cachedInput = cachedInput;
    if (cacheWrite !== undefined) price.cacheWrite = cacheWrite;
    out[key.trim().toLowerCase()] = price;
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

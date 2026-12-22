import { beforeEach, describe, expect, it } from 'vitest';
import {
  decryptJson,
  decryptString,
  encryptJson,
  encryptString,
  hashPassword,
  maskSecret,
  maskSecrets,
  resetVaultKeyCache,
  signSession,
  verifyPassword,
  verifySession,
} from '../src/crypto/vault';

describe('AES-256-GCM vault', () => {
  beforeEach(() => {
    process.env.QUOTAWATCH_MASTER_KEY = 'a'.repeat(64);
    resetVaultKeyCache();
  });

  it('round-trips strings and JSON envelopes', () => {
    const envelope = encryptString('sk-secret-value');
    expect(envelope.startsWith('v1.')).toBe(true);
    expect(envelope).not.toContain('sk-secret-value');
    expect(decryptString(envelope)).toBe('sk-secret-value');

    const json = encryptJson({ apiKey: 'sk-123', adminKey: 'sk-admin' });
    expect(decryptJson<{ apiKey: string }>(json).apiKey).toBe('sk-123');
  });

  it('uses a fresh IV per encryption so ciphertexts differ', () => {
    expect(encryptString('same')).not.toBe(encryptString('same'));
  });

  it('rejects tampered ciphertext', () => {
    const envelope = encryptString('secret');
    const parts = envelope.split('.');
    parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith('AA') ? 'BB' : 'AA');
    expect(() => decryptString(parts.join('.'))).toThrow();
  });

  it('masks secrets without revealing the middle', () => {
    expect(maskSecret('sk-1234567890a9f2')).toBe('sk-...a9f2');
    expect(maskSecret('short')).toBe('••••rt');
    expect(maskSecrets({ apiKey: 'sk-1234567890a9f2', other: '' })).toEqual({ apiKey: 'sk-...a9f2' });
    expect(maskSecret('')).toBe('');
    expect(maskSecret(null)).toBe('');
  });
});

describe('Password hashing and session signing', () => {
  beforeEach(() => {
    process.env.QUOTAWATCH_MASTER_KEY = 'b'.repeat(64);
    resetVaultKeyCache();
  });

  it('verifies scrypt password hashes', () => {
    const stored = hashPassword('correct horse battery staple');
    expect(stored.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('correct horse battery staple', stored)).toBe(true);
    expect(verifyPassword('wrong password', stored)).toBe(false);
    expect(verifyPassword('anything', 'not-a-hash')).toBe(false);
  });

  it('signs and verifies session tokens and rejects tampering/expiry', () => {
    const good = signSession({ uid: 'u1', exp: Date.now() + 60_000 });
    expect(verifySession(good)?.uid).toBe('u1');
    expect(verifySession(`${good}x`)).toBeNull();
    expect(verifySession(undefined)).toBeNull();
    const expired = signSession({ uid: 'u1', exp: Date.now() - 1 });
    expect(verifySession(expired)).toBeNull();
  });
});

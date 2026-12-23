import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { assertSafeOutboundUrl, isPrivateAddress, OutboundUrlError } from '../src/lib/outbound';

describe('outbound URL guard', () => {
  const prev = process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND;
  beforeEach(() => {
    delete process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND;
  });
  afterEach(() => {
    if (prev == null) delete process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND;
    else process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND = prev;
  });

  it('classifies private and public addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a00:1', 'febf::1', '0:0:0:0:0:ffff:7f00:1']) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });

  it('rejects non-http schemes and local/private hosts without DNS', async () => {
    await expect(assertSafeOutboundUrl('file:///etc/passwd')).rejects.toBeInstanceOf(OutboundUrlError);
    await expect(assertSafeOutboundUrl('http://127.0.0.1:4100/api/health', { resolveDns: false })).rejects.toThrow(/private|loopback/);
    await expect(assertSafeOutboundUrl('http://localhost/x', { resolveDns: false })).rejects.toThrow(/local/);
    await expect(assertSafeOutboundUrl('http://169.254.169.254/latest/meta-data', { resolveDns: false })).rejects.toThrow(/private|loopback/);
    await expect(assertSafeOutboundUrl('not a url')).rejects.toBeInstanceOf(OutboundUrlError);
  });

  it('accepts public literal IPs and honors the opt-out flag', async () => {
    await expect(assertSafeOutboundUrl('https://8.8.8.8/hook', { resolveDns: false })).resolves.toBeInstanceOf(URL);
    process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND = 'true';
    await expect(assertSafeOutboundUrl('http://127.0.0.1:4100/hook', { resolveDns: false })).resolves.toBeInstanceOf(URL);
  });
});

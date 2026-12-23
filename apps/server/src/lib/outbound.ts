import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/**
 * Outbound URL guard (SSRF protection).
 * Blocks non-http(s) schemes and loopback / private / link-local / metadata addresses.
 * Set QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND=true to allow local webhooks or self-hosted gateways.
 */

export class OutboundUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OutboundUrlError';
  }
}

function privateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local + cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function privateIpv6(ip: string): boolean {
  let lower: string;
  try { lower = new URL('http://[' + ip + ']/').hostname.slice(1, -1).toLowerCase(); }
  catch { return true; }
  if (lower === '::' || lower === '::1') return true;
  if (/^fe[89abcdef]/.test(lower) || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('ff')) return true;
  // IPv4-mapped IPv6, e.g. ::ffff:127.0.0.1
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped) return privateIpv4(mapped[1]);
  const hexMapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (hexMapped) {
    const high = parseInt(hexMapped[1], 16), low = parseInt(hexMapped[2], 16);
    return privateIpv4([high >> 8, high & 255, low >> 8, low & 255].join('.'));
  }
  if (lower.startsWith('::')) return true; // deprecated compatible and reserved space
  return false;
}

export function isPrivateAddress(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '');
  const version = isIP(clean);
  if (version === 4) return privateIpv4(clean);
  if (version === 6) return privateIpv6(clean);
  return true;
}

export function allowPrivateOutbound(): boolean {
  return process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND === 'true';
}

/** Validate a bare hostname (no scheme) for outbound connections. */
export async function assertSafeHost(rawHost: string, opts: { resolveDns?: boolean } = {}): Promise<void> {
  if (allowPrivateOutbound()) return;
  const host = String(rawHost || '').trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) throw new OutboundUrlError('Host is missing.');
  if (host === 'localhost' || host.endsWith('.localhost') || host === 'metadata.google.internal') {
    throw new OutboundUrlError('Host must not be a local or metadata host.');
  }
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new OutboundUrlError('Host must not be a private or loopback address.');
    return;
  }
  if (opts.resolveDns !== false) {
    let addresses: Array<{ address: string }>;
    try {
      addresses = await lookup(host, { all: true });
    } catch {
      throw new OutboundUrlError('Host could not be resolved.');
    }
    if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
      throw new OutboundUrlError('Host resolves to a private or loopback address.');
    }
  }
}

/**
 * Validate an outbound URL. When resolveDns is true (default, production fetches), also
 * resolve the hostname and reject private addresses. Throws OutboundUrlError on failure.
 */
export async function assertSafeOutboundUrl(
  rawUrl: string,
  opts: { resolveDns?: boolean } = {},
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new OutboundUrlError('URL is invalid.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new OutboundUrlError('URL must use http or https.');
  }
  if (allowPrivateOutbound()) return url;
  await assertSafeHost(url.hostname, opts);
  return url;
}

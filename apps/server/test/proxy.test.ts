import { describe, expect, it } from 'vitest';
import { buildUpstreamHeaders } from '../src/proxy/handler';
import { getAdapter } from '../src/providers/registry';
import type { FastifyRequest } from 'fastify';
import type { ProviderAccountRow } from '../src/db/schema';

describe('proxy credential isolation', () => {
  it('never sends QuotaWatch control headers, cookies or client keys upstream', () => {
    const headers = buildUpstreamHeaders({ headers: {
      'x-quotawatch-proxy-key': 'private-proxy-token',
      'x-quotawatch-token': 'private-collector-token',
      'x-quotawatch-id': 'correlation',
      cookie: 'qw_session=private', authorization: 'Bearer client-key',
      'content-type': 'application/json',
    } } as unknown as FastifyRequest, {} as ProviderAccountRow, getAdapter('openai')!, { apiKey: 'provider-key' });
    expect(headers.Authorization).toBe('Bearer provider-key');
    expect(headers['content-type']).toBe('application/json');
    expect(Object.keys(headers).some(k => k.startsWith('x-quotawatch-'))).toBe(false);
    expect(JSON.stringify(headers)).not.toContain('private');
    expect(JSON.stringify(headers)).not.toContain('client-key');
  });
});

import { proxyAuthorized } from '../src/proxy/handler';
it('requires scoped proxy credentials even on loopback and rejects browser access', () => {
  const req = { ip: '127.0.0.1', headers: {} } as unknown as FastifyRequest;
  expect(proxyAuthorized(req, 'account-one').ok).toBe(false);
  req.headers['x-quotawatch-proxy-key'] = 'account-two';
  expect(proxyAuthorized(req, 'account-one').ok).toBe(false);
  req.headers['x-quotawatch-proxy-key'] = 'account-one';
  expect(proxyAuthorized(req, 'account-one').ok).toBe(true);
  req.headers.origin = 'https://example.test';
  expect(proxyAuthorized(req, 'account-one').ok).toBe(false);
});

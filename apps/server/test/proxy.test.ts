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

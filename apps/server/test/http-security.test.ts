import { expect, it } from 'vitest';
import type { FastifyRequest } from 'fastify';
import { isLoopbackRequest } from '../src/lib/http';
it('never grants loopback trust to rebinding hosts or forwarded traffic', () => {
  const req = { ip: '127.0.0.1', headers: { host: 'localhost:4100' } } as unknown as FastifyRequest;
  expect(isLoopbackRequest(req)).toBe(true);
  req.headers.host = 'attacker.example:4100';
  expect(isLoopbackRequest(req)).toBe(false);
  req.headers.host = '127.0.0.1:4100';
  req.headers['x-forwarded-for'] = '127.0.0.1';
  expect(isLoopbackRequest(req)).toBe(false);
});

import { afterEach, expect, it } from 'vitest';
import { createServer } from 'node:http';
import { safeFetch } from '../src/lib/safeFetch';

const previous = process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND;
afterEach(() => {
  if (previous == null) delete process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND;
  else process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND = previous;
});
it('blocks local destinations by default', async () => {
  delete process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND;
  await expect(safeFetch('http://127.0.0.1:1234')).rejects.toThrow(/private/);
});
it('streams responses but refuses redirects even with private outbound enabled', async () => {
  process.env.QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND = 'true';
  let hits = 0;
  const server = createServer((req, res) => {
    hits++;
    if (req.url === '/redirect') { res.writeHead(302, { location: '/secret' }); res.end(); }
    else { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end('data: hello\n\n'); }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  try {
    expect(await (await safeFetch(`http://127.0.0.1:${address.port}/events`)).text()).toBe('data: hello\n\n');
    await expect(safeFetch(`http://127.0.0.1:${address.port}/redirect`)).rejects.toThrow(/redirect/);
    expect(hits).toBe(2);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTelemetryClient, createObservedFetch } from './telemetry-client.mjs';
test('spools only telemetry, preserves failed deliveries and deletes acknowledged replays', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'qw-spool-'));
  let fail = true;
  const client = createTelemetryClient({ url: 'http://127.0.0.1:4100', token: 'collector-secret', directory,
    fetchImpl: async (_url, init) => {
      assert.equal(init.redirect, 'error');
      if (fail) return new Response('', { status: 503 });
      const body = JSON.parse(init.body);
      return Response.json({ accepted: [], duplicates: body.events.map(e => e.eventId) });
    } });
  try {
    await client.record({ eventId: 'a', tokens: 5, prompt: 'private-prompt', apiKey: 'private-key', headers: { authorization: 'private-key', 'x-ratelimit-remaining-tokens': '5' } });
    const files = await readdir(directory);
    const saved = await readFile(join(directory, files[0]), 'utf8');
    assert(!saved.includes('private'));
    assert(!saved.includes('collector-secret'));
    await assert.rejects(client.flush());
    assert.equal((await readdir(directory)).length, 1);
    fail = false;
    assert.equal(await client.flush(), 1);
    assert.equal((await readdir(directory)).length, 0);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
test('observes streamed usage while returning original content bytes', async () => {
  const events = [];
  const text = 'data: {"model":"m","choices":[{"delta":{"content":"hello"}}]}\n\ndata: {"usage":{"prompt_tokens":10,"completion_tokens":4}}\n\ndata: [DONE]\n\n';
  const observed = createObservedFetch({ record: async event => events.push(event) }, async () => new Response(text, { headers: { 'content-type': 'text/event-stream', 'x-request-id': 'req1' } }));
  const res = await observed('https://provider.example/v1');
  assert.equal(await res.text(), text);
  assert.equal(events[0].tokens, 14);
  assert.equal(events[0].upstreamRequestId, 'req1');
  assert(!JSON.stringify(events).includes('hello'));
});

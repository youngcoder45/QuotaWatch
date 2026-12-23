import { mkdir, writeFile, readdir, readFile, unlink, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const fields = ['eventId', 'source', 'occurredAt', 'upstreamRequestId', 'attemptId', 'model', 'requests', 'tokens', 'costUsd', 'estimated'];
const allowedHeader = /^(x-ratelimit-|ratelimit-|anthropic-ratelimit-|retry-after$|request-id$|x-request-id$)/i;
/** Node-only spool. Provider credentials, prompts and completion text are never persisted. */
export function createTelemetryClient({ url, token, directory, fetchImpl = fetch }) {
  const endpoint = new URL('/api/ingest/events', url);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname);
  if (endpoint.username || endpoint.password || (endpoint.protocol !== 'https:' && !(local && endpoint.protocol === 'http:'))) throw new Error('Telemetry requires HTTPS or loopback HTTP.');
  if (!token || !directory) throw new Error('Collector token and spool directory are required.');
  let flushing;
  async function record(input) {
    const event = Object.fromEntries(fields.filter(k => input[k] !== undefined).map(k => [k, input[k]]));
    event.eventId ||= randomUUID();
    event.source ||= 'sdk';
    event.occurredAt ??= Date.now();
    if (input.headers) event.headers = Object.fromEntries(new Headers(input.headers).entries().filter(([k]) => allowedHeader.test(k)));
    const data = JSON.stringify(event);
    if (Buffer.byteLength(data, 'utf8') > 64 * 1024) throw new Error('Telemetry event is too large.');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    // Unique filenames permit multiple processes; stable event IDs provide server idempotency.
    const path = join(directory, randomUUID() + '.json');
    await writeFile(path + '.tmp', data, { mode: 0o600, flag: 'wx' });
    await rename(path + '.tmp', path);
    return event.eventId;
  }
  async function flushQueue() {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const files = (await readdir(directory)).filter(f => /^[0-9a-f-]+\.json$/.test(f)).sort();
    let sent = 0;
    for (let offset = 0; offset < files.length; offset += 5) {
      const batchFiles = files.slice(offset, offset + 5);
      const events = await Promise.all(batchFiles.map(async file => JSON.parse(await readFile(join(directory, file), 'utf8'))));
      const res = await fetchImpl(endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify({ version: 1, events }),
      });
      if (!res.ok) throw new Error('Telemetry upload failed (HTTP ' + res.status + '); queued events retained.');
      const ack = await res.json();
      if (!Array.isArray(ack.accepted) || !Array.isArray(ack.duplicates)) throw new Error('Invalid collector acknowledgement.');
      const ids = new Set([...ack.accepted, ...ack.duplicates]);
      for (let i = 0; i < events.length; i++) if (ids.has(events[i].eventId)) {
        await unlink(join(directory, batchFiles[i])).catch(error => { if (error.code !== 'ENOENT') throw error; });
        sent++;
      }
    }
    return sent;
  }
  return { record, flush() {
    if (!flushing) flushing = flushQueue().finally(() => { flushing = undefined; });
    return flushing;
  } };
}

/** Wrap a Node SDK's fetch option. Observe response usage without storing response content. */
export function createObservedFetch(client, fetchImpl = fetch) {
  return async (input, init) => {
    const occurredAt = Date.now();
    const attemptId = randomUUID();
    let requestModel;
    try { requestModel = typeof init?.body === 'string' ? JSON.parse(init.body).model : undefined; } catch { /* no body inspection beyond model */ }
    await client.record({ eventId: attemptId + '.start', attemptId, occurredAt, model: requestModel, requests: 1, estimated: true }).catch(() => {});
    const requestUrl = typeof input === 'string' || input instanceof URL ? new URL(input) : new URL(input.url);
    if (requestUrl.pathname.startsWith('/proxy/')) {
      const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
      headers.set('x-quotawatch-attempt-id', attemptId);
      init = { ...init, headers };
    }
    const response = await fetchImpl(input, init);
    if (!response.body) {
      await client.record({ eventId: attemptId + '.finish', attemptId, occurredAt, requests: 1, headers: response.headers }).catch(() => {});
      return response;
    }
    const streaming = response.headers.get('content-type')?.includes('text/event-stream');
    let pending = '';
    let inputTokens;
    let outputTokens;
    let model = requestModel;
    let costUsd;
    const decoder = new TextDecoder();
    function consume(data) {
      const usage = data.usage || data.message?.usage;
      model = data.model || data.message?.model || model;
      if (!usage) return;
      const incoming = usage.prompt_tokens ?? usage.input_tokens;
      const outgoing = usage.completion_tokens ?? usage.output_tokens;
      if (Number.isFinite(incoming)) inputTokens = incoming + (usage.input_tokens != null ? Number(usage.cache_read_input_tokens || 0) + Number(usage.cache_creation_input_tokens || 0) : 0);
      if (Number.isFinite(outgoing)) outputTokens = outgoing;
      if (Number.isFinite(usage.cost)) costUsd = usage.cost;
      if (Number.isFinite(usage.cost_microdollars)) costUsd = usage.cost_microdollars / 1_000_000;
    }
    function line(value) {
      if (!value.startsWith('data:')) return;
      try { consume(JSON.parse(value.slice(5).trim())); } catch { /* keep-alive or [DONE] */ }
    }
    const body = response.body.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        controller.enqueue(chunk);
        pending += decoder.decode(chunk, { stream: true });
        if (streaming) {
          const lines = pending.split('\n');
          pending = lines.pop() || '';
          for (const value of lines) line(value);
        }
        if (pending.length > 1024 * 1024) pending = ''; // bounded inspection, never persist content
      },
      async flush() {
        pending += decoder.decode();
        if (streaming) line(pending);
        else { try { consume(JSON.parse(pending)); } catch { /* non-JSON or oversized response */ } }
        await client.record({ eventId: attemptId + '.finish', attemptId, occurredAt, model, requests: 1,
          tokens: inputTokens != null && outputTokens != null ? inputTokens + outputTokens : null,
          costUsd: costUsd ?? null, estimated: false,
          upstreamRequestId: response.headers.get('x-request-id') || response.headers.get('request-id') || undefined,
          headers: response.headers,
        }).catch(() => {}); // telemetry failures must not break inference responses
      },
    }));
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  };
}

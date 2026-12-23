#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createTelemetryClient } from './telemetry-client.mjs';
const client = createTelemetryClient({
  url: process.env.QUOTAWATCH_URL || 'http://127.0.0.1:4100',
  token: process.env.QUOTAWATCH_COLLECTOR_TOKEN,
  directory: process.env.QUOTAWATCH_SPOOL_DIR || resolve('.quotawatch-spool'),
});
if (process.argv[2]) {
  const text = await readFile(process.argv[2], 'utf8');
  for (const line of text.split('\n').filter(s => s.trim())) {
    const event = JSON.parse(line);
    if (!event.eventId) throw new Error('Imports require stable eventId values for replay.');
    await client.record({ ...event, source: 'cli' });
  }
}
console.log('Acknowledged telemetry events:', await client.flush());

#!/usr/bin/env node
/**
 * QuotaWatch — Google Antigravity opt-in local connector (read-only, localhost only).
 *
 * WHAT IT DOES
 *   Reads aggregated quota percentages from a local cached snapshot in
 *   ~/.gemini/antigravity-cli (or --dir <path>) and POSTs them to
 *   POST /api/ingest/antigravity on a loopback QuotaWatch server.
 *
 * WHAT IT NEVER DOES
 *   - Never reads or uploads OAuth tokens, credentials, cookies or session secrets.
 *   - Never opens the SQLite session DB for writing; it only reads JSON snapshot metadata.
 *   - Never sends data to a non-loopback host (use --url only with 127.0.0.1 / localhost / ::1).
 *
 * USAGE
 *   node scripts/antigravity-sync.mjs --slug antigravity --token <connector-token>
 *   node scripts/antigravity-sync.mjs --dry-run
 *   node scripts/antigravity-sync.mjs --dir ~/.gemini/antigravity-cli --once
 *
 * SNAPSHOT FILE (first match wins):
 *   <dir>/quota-snapshot.json
 *   <dir>/cache/quota-snapshot.json
 *   Shape:
 *   {
 *     "shared":  { "fiveHourPercent": 42, "weeklyPercent": 18 },
 *     "partner": { "weeklyPercent": 7 },
 *     "overageUsd": 0,
 *     "capturedAt": "2026-01-01T00:00:00Z"
 *   }
 *
 * OPTIONS
 *   --dir <path>     Antigravity CLI state directory (default ~/.gemini/antigravity-cli)
 *   --slug <slug>    QuotaWatch provider slug (optional if only one connector-enabled account)
 *   --token <token>  Local connector token (or env QUOTAWATCH_ANTIGRAVITY_TOKEN)
 *   --url <url>      QuotaWatch server URL (default http://127.0.0.1:4100)
 *   --interval <sec> Repeat every N seconds (default: once). Use 0 for once.
 *   --dry-run        Print what would be sent; do not POST.
 *   --help
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, join } from 'node:path';

function parseArgs(argv) {
  const out = {
    dir: process.env.QUOTAWATCH_ANTIGRAVITY_DIR || join(homedir(), '.gemini', 'antigravity-cli'),
    slug: process.env.QUOTAWATCH_ANTIGRAVITY_SLUG || '',
    token: process.env.QUOTAWATCH_ANTIGRAVITY_TOKEN || '',
    url: process.env.QUOTAWATCH_URL || 'http://127.0.0.1:4100',
    interval: Number(process.env.QUOTAWATCH_ANTIGRAVITY_INTERVAL || 0),
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') out.dryRun = true;
    else if (arg === '--help' || arg === '-h') out.help = true;
    else if (arg === '--dir') out.dir = argv[++i] || out.dir;
    else if (arg === '--slug') out.slug = argv[++i] || '';
    else if (arg === '--token') out.token = argv[++i] || '';
    else if (arg === '--url') out.url = argv[++i] || out.url;
    else if (arg === '--interval') out.interval = Number(argv[++i] || 0);
    else if (arg === '--once') out.interval = 0;
  }
  return out;
}

function usage() {
  console.log(`QuotaWatch Antigravity local connector (read-only, loopback only)

  node scripts/antigravity-sync.mjs [--slug <provider-slug>] [--token <token>]
                                    [--dir ~/.gemini/antigravity-cli]
                                    [--url http://127.0.0.1:4100]
                                    [--interval <seconds>] [--dry-run]

Enable "local connector" on the Antigravity provider in the QuotaWatch UI first.
Only the JSON files listed above are read. OAuth tokens are never read or uploaded.`);
}

function isLoopbackUrl(raw) {
  try {
    const url = new URL(raw);
    if (!/^https?:$/.test(url.protocol)) return false;
    const host = url.hostname;
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

function readSnapshot(dir) {
  const candidates = [join(dir, 'quota-snapshot.json'), join(dir, 'cache', 'quota-snapshot.json')];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object') return { file, data: parsed };
    } catch (error) {
      throw new Error(`Cannot parse ${file}: ${error.message}`);
    }
  }
  return null;
}

function numberOrUndefined(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : undefined;
}

function buildPayload(snapshot) {
  const data = snapshot.data || {};
  const shared = data.shared && typeof data.shared === 'object' ? data.shared : {};
  const partner = data.partner && typeof data.partner === 'object' ? data.partner : {};
  const payload = {
    shared: {
      fiveHourPercent: numberOrUndefined(shared.fiveHourPercent),
      weeklyPercent: numberOrUndefined(shared.weeklyPercent),
    },
    partner: {
      weeklyPercent: numberOrUndefined(partner.weeklyPercent),
    },
  };
  if (data.overageUsd != null && Number.isFinite(Number(data.overageUsd))) payload.overageUsd = Number(data.overageUsd);
  if (data.capturedAt) payload.capturedAt = String(data.capturedAt);
  return payload;
}

async function syncOnce(opts) {
  const snapshot = readSnapshot(resolve(opts.dir));
  if (!snapshot) {
    console.error(
      `[antigravity-sync] No cached quota snapshot found in ${resolve(opts.dir)}.\n` +
        '  Expected quota-snapshot.json (or cache/quota-snapshot.json) with aggregated percentages.\n' +
        '  You can create it from your Antigravity CLI session view, for example:\n' +
        '  {"shared":{"fiveHourPercent":42,"weeklyPercent":18},"partner":{"weeklyPercent":7}}',
    );
    return false;
  }
  const payload = buildPayload(snapshot);
  if (opts.slug) payload.slug = opts.slug;

  console.log(`[antigravity-sync] snapshot: ${snapshot.file}`);
  console.log(`[antigravity-sync] payload: ${JSON.stringify(payload)}`);
  if (opts.dryRun) {
    console.log('[antigravity-sync] dry run: nothing sent.');
    return true;
  }
  const endpoint = new URL('/api/ingest/antigravity', opts.url).toString();
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(opts.token ? { 'x-quotawatch-token': opts.token } : {}) },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    if (!res.ok) {
      console.error(`[antigravity-sync] POST ${endpoint} failed: HTTP ${res.status} ${text}`);
      return false;
    }
    console.log(`[antigravity-sync] POST ${endpoint} ok: ${text}`);
    return true;
  } catch (error) {
    console.error(`[antigravity-sync] POST ${endpoint} failed: ${error.message}`);
    return false;
  }
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help) {
  usage();
  process.exit(0);
}
if (!isLoopbackUrl(opts.url)) {
  console.error('[antigravity-sync] Refusing non-loopback target. Use http://127.0.0.1:4100 (or localhost / ::1).');
  process.exit(2);
}

const ok = await syncOnce(opts);
if (opts.interval > 0) {
  console.log(`[antigravity-sync] repeating every ${opts.interval}s (Ctrl+C to stop)`);
  setInterval(() => {
    void syncOnce(opts);
  }, opts.interval * 1000);
} else {
  process.exit(ok ? 0 : 1);
}

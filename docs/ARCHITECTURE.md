# Architecture

QuotaWatch is one Node.js process with a built web UI. The process runs the REST API, the logging proxy, the background poller and the alert engine. SQLite stores all state.

## Parts

```
Browser (React UI on :4100 or Vite :5173 in dev)
  │  REST /api/*, SSE /api/stream
  ▼
Fastify server (apps/server/src/index.ts)
  ├── Auth routes        /api/auth/*        owner session cookie, loopback bypass
  ├── Account routes     /api/accounts/*    CRUD, poll, test, stats, ingest
  ├── Alert routes       /api/alerts/*      events, rules, channel tests
  ├── Log routes         /api/logs/*        list, detail, CSV/JSON export
  ├── Settings routes    /api/settings/*    settings, demo data, export/import
  ├── Stream routes      /api/stream        SSE telemetry, alert and request events
  └── Proxy              /proxy/:slug/*     forwarding, SSE tee, cost and concurrency
        │
        ▼
Provider adapters (providers/adapters/*)  poll, parse headers, classify errors
Engine (engine/*)                         windows, burn rate, risk, alerts, snapshots
Poller (poller/index.ts)                  per-account schedule, backoff and jitter
Alerts (alerts/dispatcher.ts)             email, webhook, browser queue
SQLite (db/schema.ts)                     WAL mode, Drizzle ORM
```

## Durable accounting

The accounting ledger is independent of proxy-log retention. See
[UNIFIED_TRACKING.md](UNIFIED_TRACKING.md) for contracts and setup. SQL accounting tables
are defined in db/telemetrySchema.ts and upgraded by db/migrate.ts; existing application
tables also have Drizzle mappings in db/schema.ts.

Proxy, SDK and CLI observations join by physical-attempt/provider IDs within an explicit
billing scope. Provider reports retain time intervals and revisions. Reconciliation
replaces covered observations rather than adding them. Partial reports and local
estimates remain separately labeled. Source sync health survives process restarts.
Unverified billing identities are excluded from cross-account totals.

## Telemetry modes

Each bucket carries a `telemetrySource` value. The UI shows it as a badge.

| Mode | Meaning |
| --- | --- |
| `LIVE_API` | The server polls a balance, usage or quota endpoint. |
| `LIVE_HEADER` | The value comes from response headers seen by the proxy or a collector. |
| `PROXY_METER` | The proxy counts local requests or tokens and compares them with a ceiling. |
| `LOCAL_DAEMON` | A read-only local connector sent the value (Antigravity only). |
| `MANUAL` | The user entered the value, or the value is informational. |

Local Ollama is not tracked. Only Ollama Cloud is tracked.

## Request flow through the proxy

1. Client calls `http://127.0.0.1:4100/proxy/<slug>/v1/...`.
2. An account/server proxy token authorizes inference access. Browser requests and administrative paths are rejected. The handler matches the account by `slug`, injects the stored key if one exists, and forwards the request.
3. The upstream status and headers go to the client. Rate-limit headers are parsed by the adapter and applied to buckets as `LIVE_HEADER` values.
4. For `text/event-stream` responses, each chunk goes to the client at once. A side parser collects usage from OpenAI, Anthropic or Kilo SSE events.
5. If the client disconnects before final usage, the handler estimates tokens as `chars / 4` and sets `is_estimated`.
6. When the response ends, the handler records durable accounting evidence and writes a `request_logs` row, releases the in-flight counter, updates proxy buckets, runs alert evaluation and sends an SSE `request` event.

See [proxy handler](../apps/server/src/proxy/handler.ts) for the exact rules.

## Engine

- `engine/windows.ts` computes reset times: rolling windows, daily UTC, daily `America/Los_Angeles` (with DST), weekly Monday 00:00 UTC, monthly cycle day, manual.
- `engine/predictor.ts` computes percent used, burn rate (5m and 30m), ETA to exhaustion, time until reset, `willExhaustBeforeReset` and risk level.
- `engine/evaluator.ts` holds rule evaluation helpers.
- `engine/monitor.ts` applies snapshots, refreshes proxy buckets, raises and resolves alerts, records snapshots, prunes old logs, sends the daily digest and builds the telemetry snapshot for REST and SSE.

## Alerts

1. A rule matches a bucket or account (`threshold`, `projected_exhaustion`, `rate_limit_spike`, `account_action_required`, `stale_poller`, `auth_error`, `cache_hit_drop`).
2. A firing event blocks a duplicate with the same dedup key. A resolved event blocks a new event until the cooldown ends (default 30 minutes).
3. Dispatchers send the alert by email (SMTP or Resend) and by webhook (generic, Discord, Slack). Browser delivery uses SSE.
4. During quiet hours, non-CRITICAL alerts are queued and marked in `channels_sent_json`.
5. Hysteresis auto-resolves threshold alerts when usage falls to `threshold - 10`.

## Database tables

| Table | Role |
| --- | --- |
| billing_scopes / account_scopes | Provider billing identity and credential links. |
| telemetry_observations | Idempotent local usage, attempt aliases, nullable costs. |
| provider_reports | Provider totals, intervals, completeness and revisions. |
| collector_tokens | Account-bound hashed credentials, expiry and revocation. |
| telemetry_sync | Durable per-stream sync status and cursor. |
| `users` | Local owner account: username, scrypt hash. |
| `settings` | Key/value JSON for settings, including encrypted app secrets. |
| `provider_accounts` | Provider instance: adapter, slug, base URL, region, tier, key type, project group, poll interval, config JSON, encrypted secrets JSON, demo flag. |
| `quota_buckets` | One limit bucket: model pattern, kind, window, limit, used, remaining, reset time, reset rule, unit, source, confidence, manual override, metadata. |
| `request_logs` | One proxied request, with tokens, cost, latency, TTFT, error class, retry and estimate flags, sanitized headers. Indexed by `(account_id, created_at)` and `(model, created_at)`. |
| `usage_snapshots` | Periodic bucket values for sparklines and history. |
| `alert_rules` | Global, account-scoped or bucket-scoped rules. |
| `alert_events` | Fired and resolved events, with ack and silence fields. |

## API summary

Dashboard routes require owner authentication or explicit local dev bypass. Collector ingestion uses its own account-bound token.

All routes except `/api/health`, `/api/auth/*`, `/api/ingest/events` and `/api/ingest/antigravity` need a valid session or loopback bypass. `/proxy/*` does not use the dashboard session.

- Auth: `GET /api/auth/status`, `POST /api/auth/setup`, `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/password`.
- Telemetry: `GET /api/telemetry`, `GET /api/stream`, `POST /api/telemetry/refresh`.
- Providers: `GET /api/adapters`, `POST /api/adapters/test`, `GET/POST /api/accounts`, `GET/PATCH/DELETE /api/accounts/:id`, `POST /api/accounts/:id/poll`, `POST /api/accounts/:id/test`, `POST /api/accounts/:id/reset-presets`, `GET /api/accounts/:id/stats?hours=24`, `PATCH /api/buckets/:id`, `POST /api/buckets/:id/reset`, `POST /api/buckets/:id/mark-exhausted`, `GET/POST /api/polling`, `POST /api/poll-all`, `POST /api/ingest/antigravity`.
- Alerts: `GET /api/alerts/events`, `POST /api/alerts/events/:id/{ack,silence,resolve}`, `GET/POST /api/alerts/rules`, `PATCH/DELETE /api/alerts/rules/:id`, `POST /api/alerts/test`.
- Logs: `GET /api/logs`, `GET /api/logs/:id`, `GET /api/logs/export?format=csv|json`.
- Settings: `GET/PATCH /api/settings`, `POST /api/settings/demo`, `GET/POST /api/config/export`, `POST /api/config/import`.

- Accounting: GET /api/accounts/:id/accounting?from=<ms>&to=<ms>.
- Collectors: POST /api/accounts/:id/collector-tokens; DELETE /api/accounts/:id/collector-tokens/:tokenId; POST /api/ingest/events.
- Identity merge: POST /api/accounts/:id/billing-scope.

## Frontend

React 19 single-page app. `src/lib/store.tsx` holds auth state, telemetry from SSE, toasts and recent requests. Pages are in `src/pages/*`. Components are in `src/components/*`. The visual style uses flat colors from `src/index.css`.

## Design rules

- No fake live data. Demo records are tagged and badged.
- No secret goes to the browser. The UI only shows masked suffixes.
- No authorization header or raw key is written to logs.
- A preset, price or neuron rate is editable. It is not treated as an immutable vendor fact.

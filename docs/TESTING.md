# Testing

## Automated checks

```bash
npm run typecheck      # server tsc + web tsc
npm test               # Vitest (server workspace)
npm run build          # server tsup + web vite build
```

Last verified run: 2026-12-22.

- Server typecheck: exit 0.
- Web typecheck: exit 0.
- Vitest: 10 files, 95 tests passed.
- Build: exit 0.

## What the tests cover

| File | Area |
| --- | --- |
| `test/duration.test.ts` | Go-style durations (`1s`, `6m0s`, `1h2m3s`, `250ms`) and time strings. |
| `test/windows.test.ts` | Rolling windows, daily UTC, `America/Los_Angeles` midnight across DST, Monday 00:00 UTC, rolling 5-hour from first use, monthly cycle day. |
| `test/headers.test.ts` | OpenAI, Groq (requests = RPD, tokens = TPM), SambaNova (RPM + RPD), Anthropic RFC 3339 headers with rounding and cache read handling, Kimi reset formats. Fixed clock. |
| `test/sse.test.ts` | OpenAI Chat Completions final usage chunk, OpenAI Responses API completed event, Anthropic message_start and message_delta, Kilo fields, DeepSeek `: keep-alive` comments and blank lines, partial-abort `chars / 4` fallback. |
| `test/errors.test.ts` | 429 temporary, `slow_down`, Z.ai `1302` concurrency, `402` billing, `529` overload, model-specific errors. |
| `test/predictor.test.ts` | Percent used, burn rate, ETA, `willExhaustBeforeReset`, zero burn rate safety, risk levels, hysteresis auto-resolve. |
| `test/alerts.test.ts` | Cooldown dedup and alert rule behavior. |
| `test/adapters.test.ts` | Adapter registry, presets, Z.ai raw `Authorization` (no `Bearer` prefix), Cloudflare empty result guard, and related adapter rules. |
| `test/pollers.test.ts` | Fixture-based poll tests (`test/fixtures/`) for OpenRouter key/credits, OpenAI admin usage/cost pagination and UTC-day filter, Cloudflare GraphQL query and errors, OpenCode usage/export endpoints, and Z.ai `rawType`/`usage`/`remaining` quota entries and error envelope. |
| `test/crypto.test.ts` | AES-256-GCM encrypt/decrypt, tamper detection, scrypt hash and verify, session sign and verify. |

## What the tests do not cover

- HTTP route handlers end to end (Fastify `inject` tests).
- The proxy handler against a mock upstream server (streaming, 400 retry after `stream_options`, disconnect cleanup).
- The poller schedule and backoff.
- The database migration on an existing database.
- Email, Resend and webhook delivery.
- Antigravity connector script.
- Frontend components, pages and user flows.
- Docker build and container startup.
- Live provider endpoints (the poller tests use saved JSON fixtures, not real keys).

## Minimal smoke test used for 1.0.0

Run with a temporary database and a temporary key:

```bash
export QUOTAWATCH_DB_PATH=/tmp/qw-smoke.db QUOTAWATCH_MASTER_KEY=$(openssl rand -hex 32) QUOTAWATCH_DEV_BYPASS=true PORT=4199
npm run seed:demo
node apps/server/dist/index.js &
curl -s http://127.0.0.1:4199/api/health
curl -s http://127.0.0.1:4199/api/auth/status
curl -s http://127.0.0.1:4199/api/telemetry    # check summary and account count
curl -s "http://127.0.0.1:4199/api/logs?limit=2"
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:4199/proxy/nope/v1/models   # expect 404
kill %1
```

## Manual verification checklist (not yet done)

Use this list before you call a build release-ready:

- [ ] Open the UI in a browser. Log in. Check all 7 pages load without console errors.
- [ ] Seed demo data. Check that every demo account shows a `DEMO` badge. Check meters, sparklines and priority strip.
- [ ] Add a real provider. Run **Test Connection** and **Poll Now**.
- [ ] Send one proxied request (stream and non-stream). Confirm it appears in the live feed and Proxy Logs.
- [ ] Pause polling. Confirm the poller stops. Resume.
- [ ] Create, disable and delete an alert rule. Ack, silence and resolve an event.
- [ ] Send test email and test webhook. Enable browser notifications.
- [ ] Edit a bucket ceiling. Reset it. Mark it exhausted.
- [ ] Export redacted config. Export encrypted config. Import on a fresh database.
- [ ] Change the owner password. Confirm old sessions and new login.
- [ ] Build the Docker image. Start Compose. Check `/api/health` and data persistence after restart.
- [ ] Check the layout at 1280 px and 390 px width.

Add results to the release notes, not to this checklist.

# Changelog

All notable changes to QuotaWatch are recorded in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
This project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Unified tracking — 2026-12-24

- Added durable scoped usage observations, report revisions, late attempt-ID deduplication,
  collector token expiry/revocation, SDK response observation and replayable CLI import.
- Added month-to-date provider cost history and separate reported/provisional/unknown UI.
- Added billing-scope linking, shared-scope global deduplication, manual-only setup and
  SDK-aware local quota meters. Unverified identities are excluded from global sums.
- Hardened proxy authentication, inference paths, browser access and outbound destinations.
- Removed credential forwarding/logging and rejected stale connector snapshots.
- Added migration, accounting, collector, transport and forwarding integration coverage.


### Added

- Overview "All Providers" table: one row per provider with tightest limit, % used, ETA, reset time, 24h spend, data source and a "No live data" warning.
- Per-account 24h spend in telemetry, built from logged requests.
- Fixture-based poller tests for OpenRouter, OpenAI admin, Cloudflare, OpenCode and Z.ai, with sanitized samples in `apps/server/test/fixtures/`.
- `docs/PROVIDERS.md`, `SECURITY.md`, `CONTRIBUTING.md` and `docs/ALL_IN_ONE_PLAN.md`.
- GitHub issue forms (bug, feature, docs, provider adapter drift), pull request template, Dependabot config, CI workflow (secret scan, checks on Node 22/24, audit, Docker smoke test), CodeQL workflow and tag-driven release workflow (GHCR image + GitHub release).
- `npm run check:secrets` secret scan for tracked files, also run in CI.
- Graphify code graph and agent rules in `AGENTS.md`.

### Fixed

- OpenCode poller now reads the usage endpoint and export URL from account config, and still accepts the old secret location. Export rows with ISO timestamps now filter by day.
- OpenAI admin poller starts at 00:00 UTC with 24 hourly buckets, so it no longer misses the last hour of the UTC day.
- Z.ai poller reads real `rawType`, `usage` (limit), `remaining` and `unit` fields and throws on a rejected key returned in an HTTP 200 envelope.
- OpenRouter poller uses the account base URL and skips empty payloads. Cloudflare marks GraphQL errors as `GRAPHQL_ERROR` without wiping the local estimate.
- Removed two broken untracked debug scripts that failed server typecheck.

## [1.0.0] - 2026-12-22

First complete release. Built from the QuotaWatch build spec.

### Added

- **Monorepo:** `apps/server` (Fastify API, proxy, poller, engine, alerts), `apps/web` (React 19 + Vite + Tailwind CSS v4), shared npm workspaces.
- **Database:** Drizzle ORM + SQLite (`better-sqlite3`, WAL) with tables for users, settings, provider accounts, quota buckets, request logs, usage snapshots, alert rules and alert events.
- **Encryption vault:** AES-256-GCM envelope encryption for API keys, admin tokens, SMTP passwords and webhook secrets. scrypt password hashing, HMAC-signed session cookie, masked secret display, dev key file fallback.
- **Logging proxy `/proxy/:slug/*`:**
  - JSON and SSE streaming pass-through with stream teeing.
  - Usage parsers for OpenAI Chat Completions, OpenAI Responses API, Anthropic Messages and Kilo AI Gateway.
  - Automatic `stream_options.include_usage` injection with a 400 retry without it.
  - DeepSeek `: keep-alive` comment safe parsing.
  - Concurrency tracking, partial-abort `chars / 4` estimate (`is_estimated`), retry/double-count flag, client and upstream request IDs, latency and TTFT.
  - Error classifier for temporary limits, ramp limits, concurrency limits, billing/credit exhaustion (`ACCOUNT_ACTION_REQUIRED`) and upstream overload.
- **19 pre-built provider adapters plus custom wizard:**
  - `opencode`, `kilo`, `zai`, `openai`, `antigravity`, `kimi`, `cloudflare`, `ollama_cloud`, `openrouter`, `groq`, `sambanova`, `deepseek`, `anthropic`, `gemini_api`, `cohere`, `mistral`, `siliconflow`, `agnes`, `freebuff`.
  - Custom adapters: `custom_openai`, `custom_anthropic`, `manual_bucket`, with JSONPath balance extraction test, header mapping and arbitrary bucket presets.
- **Telemetry modes:** `LIVE_API`, `LIVE_HEADER`, `PROXY_METER`, `LOCAL_DAEMON`, `MANUAL`, shown as badges on every bucket and card.
- **Engine:** rolling window counters, 5m/30m burn rate, ETA to exhaustion, `willExhaustBeforeReset`, risk levels, editable manual overrides, manual reset and "Mark Exhausted".
- **Alerts:** default rules (threshold 75/90/98, projected exhaustion, 429 spike, account action required, stale poller, auth error, cache hit-rate drop), dedup, cooldown, hysteresis auto-resolve, quiet hours, daily digest.
- **Channels:** email (Nodemailer SMTP or Resend), webhook (generic, Discord, Slack), browser notifications and in-app toasts over SSE (`/api/stream`). Test buttons for each channel.
- **Dashboard pages:** Overview, Providers, Provider Detail, Alerts & Channels, Proxy Logs & Debugger, Cost Estimator, Settings & Backup, Login.
- **Auth:** first-run owner setup, login/logout, password change, loopback-only dev bypass, 10-attempt login throttle.
- **Backup:** redacted config export, password-confirmed encrypted export, config import, demo seed/clear.
- **Demo data:** `scripts/seed.ts` CLI with `--demo` and `--clear-demo`. All demo records are tagged `DEMO` and never polled.
- **Google Antigravity connector:** `scripts/antigravity-sync.mjs`, read-only and loopback-only, posts aggregated percentages to `/api/ingest/antigravity`.
- **Deployment:** `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `.env.example`.
- **Tests:** 9 Vitest files, 80 tests covering parsers, windows (including PT DST and Monday 00:00 UTC), SSE, error classification, predictor, alerts, adapters and vault.
- **Docs:** `README.md`, `CHANGELOG.md`, `LICENSE` (MIT), `docs/ARCHITECTURE.md`, `docs/OPERATIONS.md`, `docs/TESTING.md`, `docs/AUDIT.md`, `docs/ROADMAP.md`.

### Changed

- Renamed the project folder from `AIDash` to `quotawatch`.
- Demo accounts and their buckets are skipped by the poller and proxy bucket refresh, so seeded values stay stable.

### Fixed

- Fixed web typecheck errors: missing `setSecretValues` call in `AddProviderModal`, missing `projectGroupId` in `keyTag`, and missing Vite client types for the CSS import.
- Fixed `/api/logs` and `/api/logs/export` to return camelCase fields from raw SQLite rows (`snake_case` columns were leaking to the UI).

### Added after initial smoke test (documentation and scripts)

- Added `seed:clear-demo` npm scripts (root and server) so demo data can be removed with one command.
- Added the audit, roadmap and operations documentation.

### Verification

Verified on 2026-12-22:

- `npm run typecheck` for server and web: exit 0.
- `npm test`: 9 files, 80 tests passed.
- `npm run build`: server bundle and web `dist` built.
- Smoke test with a temporary database: demo seed created 20 accounts, 47 buckets and 418 logs; the server answered `/api/health`, `/api/auth/status`, `/api/telemetry`, `/api/logs`, `/api/accounts/:id/stats`, `/` and `/providers/...`; an unknown proxy slug returned 404; the Antigravity script dry run printed the payload.
- Web UI was not viewed in a browser. Docker image was not built. No live provider keys were used.

### Known limitations

See `docs/AUDIT.md` for open findings and `docs/ROADMAP.md` for the next planned work.

[Unreleased]: https://github.com/youngcoder45/QuotaWatch/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/youngcoder45/QuotaWatch/releases/tag/v1.0.0

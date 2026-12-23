# QuotaWatch

[![CI](https://github.com/youngcoder45/QuotaWatch/actions/workflows/ci.yml/badge.svg)](https://github.com/youngcoder45/QuotaWatch/actions/workflows/ci.yml)
[![CodeQL](https://github.com/youngcoder45/QuotaWatch/actions/workflows/codeql.yml/badge.svg)](https://github.com/youngcoder45/QuotaWatch/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node.js >= 22](https://img.shields.io/badge/node-%3E%3D22-3c873a)

One dashboard for all your AI providers. QuotaWatch reads provider usage, balance and cost APIs **directly with your keys** (the proxy is optional), predicts which limit you will hit first, and sends browser, email and webhook alerts before you get blocked.

- **Direct first:** configured provider pollers read reports or balances without proxy traffic. Antigravity uses an opt-in cached snapshot connector. See [docs/PROVIDERS.md](docs/PROVIDERS.md) for the full matrix.
- **All providers on one screen:** Overview shows one row per provider with its tightest limit, % used, ETA to limit, reset time, month-to-date reported spend, local estimates, balances, data source and an honest "No live data" warning when a provider has no source yet.
- **Optional logging proxy:** Route SDK traffic through `/proxy/<slug>/...` only if you want exact request logs, SSE token counting and response-header rate limits for providers with no usage API.

- **Stack:** TypeScript, Fastify, Drizzle ORM + SQLite (`better-sqlite3`, WAL), React 19 + Vite + Tailwind CSS v4, SSE at `/api/stream`.
- **Design:** flat solid palette (`#0d1117`, `#161b22`, `#30363d`, `#e6edf3`, `#8b949e`; `#2ea043` OK, `#d29922` warn, `#f85149` critical, `#58a6ff` accent), Roboto UI, Noto Mono tabular numbers. No gradients, no fake live data.
- **Secrets:** AES-256-GCM encryption for stored keys, admin tokens, SMTP passwords and webhook secrets. The UI only shows masked suffixes. Authorization headers are never logged.
- **Telemetry honesty:** each bucket shows its source: `LIVE_API`, `LIVE_HEADER`, `PROXY_METER`, `LOCAL_DAEMON` or `MANUAL`.

> **Local Ollama is intentionally excluded.** QuotaWatch tracks **Ollama Cloud** only. Local Ollama (`http://localhost:11434`) runs on your hardware and has no rate-limited quota.

## Unified tracking setup

See [UNIFIED_TRACKING.md](docs/UNIFIED_TRACKING.md) for billing-scope linking, SDK telemetry,
durable CLI import, collector-token creation and accounting coverage. Global sums exclude
unverified billing identities. Reported spend and local estimates remain separate when
reporting delays make overlap uncertain. The optional proxy now requires an account
access token or server token on loopback too.

## Documentation

- [docs/README.md](docs/README.md) — documentation index.
- [docs/PROVIDERS.md](docs/PROVIDERS.md) — which providers give live data without the proxy, which need keys and which stay manual.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — parts, data flow, database tables and API list.
- [docs/OPERATIONS.md](docs/OPERATIONS.md) — run, Docker, backup, upgrade and troubleshooting.
- [docs/TESTING.md](docs/TESTING.md) — test coverage and the manual verification checklist.
- [docs/ALL_IN_ONE_PLAN.md](docs/ALL_IN_ONE_PLAN.md) — direct-first dashboard plan, scope and provider matrix.
- [docs/AUDIT.md](docs/AUDIT.md) — known defects, risks and fixes found in the 1.0.0 review.
- [docs/ROADMAP.md](docs/ROADMAP.md) — planned work in phases with exit criteria.
- [SECURITY.md](SECURITY.md) — how to report vulnerabilities and how secrets are handled.
- [CONTRIBUTING.md](CONTRIBUTING.md) — setup, checks and pull request rules.
- [AGENTS.md](AGENTS.md) — rules for AI coding agents (Graphify, commit rule).
- [CHANGELOG.md](CHANGELOG.md) — release history.
- [LICENSE](LICENSE) — MIT license.

---

## 1. Quick start (local)

Requirements: Node.js 22+ (tested on Node 26), npm, and a C++ toolchain for `better-sqlite3` if no prebuilt binary matches your platform.

```bash
cp .env.example .env
# Generate the encryption key and paste it into QUOTAWATCH_MASTER_KEY:
openssl rand -hex 32

npm install
npm run build          # builds server (tsup) + web (vite)
npm start              # http://127.0.0.1:4100  (clean DB, zero demo data)
```

Development with hot reload (server :4100, Vite :5173, `/api` and `/proxy` proxied):

```bash
npm run dev
```

Optional preview with clearly badged **DEMO** data (never needed in production):

```bash
npm run seed:demo         # or Settings → Seed DEMO data
npm run seed              # defaults only: settings + global alert rules, no accounts
npm run seed:clear-demo   # remove demo data (or Settings → Clear DEMO data)
```

Open `http://127.0.0.1:4100`. With `QUOTAWATCH_DEV_BYPASS=true` (or Settings → Local dev bypass), loopback requests are signed in automatically. Create an owner password in **Settings → Owner Password** before exposing the server beyond localhost.

### Docker Compose

```bash
cp .env.example .env       # set QUOTAWATCH_MASTER_KEY=$(openssl rand -hex 32)
docker compose up -d --build
docker compose logs -f quotawatch
```

Compose publishes `127.0.0.1:4100:4100` and stores the database in the `quotawatch-data` volume at `/data/quotawatch.db`. The dev bypass is forced off in Compose. To publish on all interfaces, change the port mapping to `"4100:4100"` and use a strong owner password (and HTTPS/reverse proxy for cookie security).

---

## 2. Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `QUOTAWATCH_MASTER_KEY` | *(dev key file)* | 64 hex chars (32 bytes). Generate: `openssl rand -hex 32`. Encrypts stored keys, SMTP password, webhook secret and sessions. If unset in dev, `data/.master_key` (0600) is generated. Changing it makes old encrypted secrets unreadable. |
| `HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` in containers. |
| `PORT` | `4100` | Listen port. (`QUOTAWATCH_PORT` is also accepted.) |
| `QUOTAWATCH_DB_PATH` | `./data/quotawatch.db` | SQLite database file. |
| `QUOTAWATCH_DATA_DIR` | `./data` | Used for the dev `.master_key` fallback. |
| `QUOTAWATCH_DEV_BYPASS` | unset | `true` = auto sign-in for `127.0.0.1`/`::1` only. Remote clients still need the session cookie. |
| `QUOTAWATCH_COOKIE_SECURE` | unset | `true` when served over HTTPS. |
| `QUOTAWATCH_WEB_DIST` | auto | Override the built web UI directory. |
| `SEED_DEMO` | unset | `true` makes `npm run seed` behave like `seed:demo`. |
| `QUOTAWATCH_ANTIGRAVITY_*` | unset | Options for `scripts/antigravity-sync.mjs` (`SLUG`, `TOKEN`, `DIR`, `INTERVAL`, `QUOTAWATCH_URL`). |

Optional admin keys mentioned in the spec (`OPENAI_ADMIN_KEY`, `KIMI_ADMIN_KEY`, `OPENROUTER_MANAGEMENT_KEY`) can be added to `.env`; each adapter also accepts a read-only/admin key in the provider modal. Normal provider API keys belong in the UI, never in `.env`.

Run these checks after changes:

```bash
npm run typecheck
npm test
npm run build
npm run check:secrets
```

`npm run check:secrets` scans tracked files for provider keys, tokens and private key blocks. CI runs it on every push and pull request.

`npm test` runs the server and Node collector suites covering duration/header parsers, reset windows (including PT DST and Monday 00:00 UTC), SSE tee parsing, DeepSeek keep-alive handling, error classification, burn-rate prediction, alerts, the crypto vault, and fixture-based poller tests for OpenRouter, OpenAI admin, Cloudflare, OpenCode and Z.ai.

---

## 3. Built-in logging proxy (optional)

Point any OpenAI- or Anthropic-compatible SDK/CLI at:

```
http://127.0.0.1:4100/proxy/<provider-slug>/v1/...
http://127.0.0.1:4100/proxy/<provider-slug>/...      (native endpoints, e.g. /v1/messages)
```

`<provider-slug>` is shown on the Provider Detail page (for example `openai`, `openrouter`, `anthropic`, or a custom slug). The proxy:

- Forwards JSON and SSE streaming responses with no buffering lag. Upstream chunks go to the client immediately while a side parser reads OpenAI Chat Completions, OpenAI Responses API, Anthropic Messages and Kilo AI Gateway usage fields.
- Injects `stream_options: { include_usage: true }` for OpenAI-compatible streams when the client omits it, and retries once without it if upstream rejects it with `400`.
- Skips SSE `: keep-alive` comments and blank keep-alive lines (DeepSeek) without breaking JSON parsing.
- Tracks concurrency (`in_flight_requests`) from request start until the stream ends, aborts or errors.
- Estimates tokens as `chars / 4` with `estimated = true` if a stream disconnects before final usage arrives.
- Flags `is_retry` when an identical payload repeats within 10 seconds after a 429/5xx, and stores `client_request_id` (`x-quotawatch-id`), `upstream_request_id`, latency and TTFT.
- Classifies errors: temporary rate limit, ramp (`slow_down`), concurrency (`1302` Z.ai, DeepSeek), billing/credit (`402`, `credit_balance_exhausted`, `organization_spend_limit_exceeded`, `openrouter_credits`, `openrouter_key_limit`, Mistral `2314`, `enforced_spend_limit_reached`) tagged `ACCOUNT_ACTION_REQUIRED`, and upstream overload (`529 overloaded_error`, `503 server_is_overloaded`, Z.ai `1305`) which is not your quota.
- Stored provider keys are injected server-side. With no stored key, the client's `Authorization` / `x-api-key` header is forwarded. OpenCode's `x-opencode-session` header is forwarded untouched.

Examples:

```bash
# OpenAI-compatible
export OPENAI_BASE_URL=http://127.0.0.1:4100/proxy/openai/v1
curl http://127.0.0.1:4100/proxy/openai/v1/chat/completions \
  -H "content-type: application/json" \
  -H "authorization: Bearer $OPENAI_API_KEY" \
  -d '{"model":"gpt-5","stream":true,"messages":[{"role":"user","content":"hi"}]}'

# Anthropic
export ANTHROPIC_BASE_URL=http://127.0.0.1:4100/proxy/anthropic
# OpenCode / Kilo Code BYOK: set provider base URL to
#   http://127.0.0.1:4100/proxy/<slug>/v1
```

The Provider Detail page has ready-to-copy snippets for curl, OpenAI SDK (TS/Python), OpenCode config, Kilo BYOK and environment variables.

---

## 4. Providers (19 pre-built + custom wizard)

| # | Adapter id | Telemetry modes | Notes / optional keys |
| --- | --- | --- | --- |
| 1 | `opencode` | LIVE_API, PROXY_METER, MANUAL | Modes: Free Models (unpublished daily cap via proxy counts + Mark Exhausted), Go / Go Plus / Go Teams (usage poller: 5h rolling from first use, weekly Mon 00:00 UTC, monthly), Pay-as-you-go console (`oc_sk_...`). |
| 2 | `kilo` | LIVE_HEADER, PROXY_METER | Kilo AI Gateway: `cost_microdollars`, cache write/hit tokens, TTFT, `is_byok`; `:free` models against 200 req/hr per IP; 402 = zero balance; org daily limit resets 00:00 UTC. |
| 3 | `zai` | LIVE_API (unofficial), LIVE_HEADER, PROXY_METER | Key-type selector: Coding Plan (`api.z.ai/api/coding/paas/v4`), Standard (`api.z.ai/api/paas/v4`), Compatible. Quota poller sends **raw `Authorization: <key>`** (no `Bearer`), is labelled UNOFFICIAL/BEST-EFFORT and fails closed. Presets for Lite/Pro/Max/Team; error codes 1302/1305/1113/1000/1001/1003/1005/1220. |
| 4 | `openai` | LIVE_API, LIVE_HEADER, MANUAL | Header parser for request/token limits and Go-style durations; optional org usage + costs with `OPENAI_ADMIN_KEY` (or admin key in UI); manual ChatGPT Plus/Codex 5h/weekly sub-card. |
| 5 | `antigravity` | LOCAL_DAEMON, MANUAL | No fake REST polling. Plans Free/AI Plus/AI Pro/Ultra 5x/20x. Shared Gemini pool vs partner pool, plus optional AI credit overage log. Opt-in read-only connector `scripts/antigravity-sync.mjs`. |
| 6 | `kimi` | LIVE_API, LIVE_HEADER | Region selector: International `api.moonshot.ai` (USD) vs China `api.moonshot.cn` (CNY); a saved key is bound to its region host. Balance endpoint `/v1/users/me/balance`, `X-RateLimit-*` parser, optional admin usage (`billing:read`). |
| 7 | `cloudflare` | LIVE_API, PROXY_METER | Account ID + read-only Account Analytics token. GraphQL `aiInferenceAdaptiveGroups`; empty `[]` is marked `GRAPHQL_EMPTY_OR_DELAYED` and never wipes the local proxy estimate (`max(graphql, proxy)`). 10,000 neurons/day (00:00 UTC), editable per-model neuron rates, RPM notes. |
| 8 | `ollama_cloud` | PROXY_METER | **Ollama Cloud only, not local Ollama.** Tiers Pay-as-you-go / Pro / Max / Team / Legacy; concurrency (3 or 10), monthly credit burn with editable per-model table, off-peak (outside 12:00–18:00 UTC weekdays and weekends), monthly reset day. |
| 9 | `openrouter` | LIVE_API, LIVE_HEADER, PROXY_METER | `/api/v1/key` usage/limit poll, optional Management key for `/api/v1/credits`; free-model bucket 20 RPM + 50 RPD (or 1,000 RPD after ≥$10 credits); failed attempts count; error distinctions. |
| 10 | `groq` | LIVE_HEADER, PROXY_METER | Quirk handled: `x-ratelimit-*-requests` is RPD (not RPM), `x-ratelimit-*-tokens` is TPM; durations like `2m59.56s`; cached tokens excluded from token math; audio seconds tracked. |
| 11 | `sambanova` | LIVE_HEADER | Separate RPM and RPD headers (`x-ratelimit-*-requests` and `-requests-day`); Free vs Developer presets. |
| 12 | `deepseek` | LIVE_API, PROXY_METER | `/user/balance` poll (currency, total/granted/topped-up); account-level concurrency pools; peak/off-peak pricing indicator (01–04 & 06–10 UTC Mon–Fri peak; weekends off-peak). |
| 13 | `anthropic` | LIVE_HEADER | `anthropic-ratelimit-*` RFC 3339 headers and rounded-to-1000 values; cache read tokens tracked separately; cache hit-rate drop alert; 529 overload tracked separately from 429; `enforced_spend_limit_reached` incident. |
| 14 | `gemini_api` | PROXY_METER | Group multiple keys under one Project ID; per-model RPM/TPM/RPD, 10-minute spend cap, 402 prepay depletion; RPD resets at midnight `America/Los_Angeles` with DST handling. |
| 15 | `cohere` | PROXY_METER | Per-endpoint buckets (chat, embed, rerank, tokenize, embed_images); Trial key 1,000 calls/month ceiling. |
| 16 | `mistral` | PROXY_METER | RPM/TPM + monthly token allowance; 402 code 2314 (Free mode no API access); pinned model ID warning. |
| 17 | `siliconflow` | PROXY_METER | Per-model RPM/TPM/RPH/RPD/TPD/IPM/IPD presets for tiers L0–L5 plus the unverified 30 RPH / 100 RPD preset. |
| 18 | `agnes` | PROXY_METER, MANUAL | Text requests (5h + weekly + RPM), image generation daily cap, video seconds daily cap, or monthly Agent Plan credits. |
| 19 | `freebuff` | MANUAL | Informational `AD_FUNDED / UNLIMITED` card (no fake quota bar), optional daily notes and session timer. |
| 20 | `custom_openai`, `custom_anthropic`, `manual_bucket` | PROXY_METER, LIVE_API, MANUAL | Add any gateway (Freemodel, Adzuki, AIHubMix, web seats and more): base URL, auth format, optional balance endpoint + JSONPath extractor with **Test Extraction**, header mapping, and arbitrary buckets (`RPM`, `RPD`, `RPH`, `TPM`, `TPD`, `CONCURRENCY`, `CREDITS`, `NEURONS`, `USD_BALANCE`, `MONTHLY_CALLS`) with reset rules. |

Every preset ceiling, price, neuron rate and manual percentage is editable in the UI.

### Google Antigravity connector

1. In the Antigravity provider config, enable **opt-in local connector** and optionally set a connector token.
2. Place a cached aggregated snapshot at `~/.gemini/antigravity-cli/quota-snapshot.json` (or `cache/quota-snapshot.json`):
   ```json
   { "shared": { "fiveHourPercent": 42, "weeklyPercent": 18 }, "partner": { "weeklyPercent": 7 } }
   ```
3. Run:
   ```bash
   node scripts/antigravity-sync.mjs --slug antigravity --token <connector-token> --interval 60
   # test without sending:
   node scripts/antigravity-sync.mjs --dry-run
   ```
The script is read-only and loopback-only: it never reads OAuth tokens, never writes to Antigravity's SQLite database, and refuses non-loopback targets. Disable the connector in the UI at any time.

---

## 5. Engine, alerts and dashboard

- **Metrics per bucket** (evaluated every 15 seconds and on 429/402/header updates): percent used, 5m/30m burn rate, ETA to exhaustion, time until reset, `willExhaustBeforeReset`, risk `OK` / `WATCH` / `WARNING` / `CRITICAL` / `EXHAUSTED`.
- **Alert rules** (global defaults + per-account + per-bucket): thresholds 75 WATCH / 90 WARNING / 98 CRITICAL, projected exhaustion, 429 spike, `ACCOUNT_ACTION_REQUIRED`, stale poller, auth error, cache hit-rate drop.
- **Anti-spam:** per `(account, bucket, rule, severity)` dedup while FIRING, cooldown after resolve (default 30 min), auto-resolve with 10-point hysteresis, quiet hours (`Asia/Kolkata` by default) that queue non-CRITICAL alerts.
- **Channels:** Email via Nodemailer SMTP (Gmail app password, Brevo, Zoho, Postfix) or Resend; browser notifications + in-app toasts over SSE; generic/Discord/Slack webhook. Each has a **Send Test** button. Optional daily digest email.
- **Pages:** Overview (summary strip, UTC peak/off-peak badges, priority strip, filters, card grid), Providers, Provider Detail (bucket editor, snippets, live feed, stats), Alerts & Channels, Proxy Logs & Debugger (filters, detail, CSV/JSON export), Cost Estimator (editable price table), Settings & Backup.
- **Auth:** local owner password hashed with scrypt (the permitted alternative to Argon2id in Node core), HMAC-signed `qw_session` cookie, loopback-only dev bypass, 10-attempt login throttle.
- **Retention:** request logs are pruned after `retentionDays` (default 30); demo accounts are never polled.

### Config export / import

- **Redacted export** (`GET /api/config/export` or Settings): settings, alert rules, accounts and bucket presets; secrets are masked (`••••1234`).
- **Encrypted export** (`POST /api/config/export` with `{mode:'encrypted', password}`): requires the owner password and returns an AES-256-GCM envelope containing secrets. Import it on another instance with the same `QUOTAWATCH_MASTER_KEY`.
- **Import** replaces accounts, buckets, alert rules, logs, snapshots and alert events after confirmation.

---

## 6. Repository layout

```
quotawatch/
├── apps/
│   ├── server/
│   │   ├── src/
│   │   │   ├── db/            schema.ts, migrate.ts, seed.ts, demo.ts
│   │   │   ├── crypto/        vault.ts (AES-256-GCM, scrypt, session HMAC)
│   │   │   ├── proxy/         handler.ts, sse.ts, concurrency.ts
│   │   │   ├── providers/     types.ts, registry.ts, parsers/, adapters/ (19 + custom)
│   │   │   ├── engine/        windows.ts, predictor.ts, evaluator.ts, monitor.ts
│   │   │   ├── alerts/        dispatcher.ts (email, webhook, browser queue)
│   │   │   ├── poller/        index.ts (backoff + jitter)
│   │   │   ├── routes/        auth, accounts, alerts, logs, settings, stream
│   │   │   └── index.ts
│   │   └── test/              Vitest suites (95 tests) + fixtures/ (sanitized API samples)
│   └── web/
│       └── src/
│           ├── components/    ProviderCard, MeterBar, LimitBadge, BurnRateSparkline, AddProviderModal, Layout
│           ├── pages/         Overview, Providers, ProviderDetail, Alerts, ProxyLogs, CostEstimator, Settings, Login
│           └── lib/           api.ts, sse.ts, notifications.ts, format.ts, store.tsx, types.ts
├── scripts/                   antigravity-sync.mjs, check-secrets.mjs
├── docs/                      README, PROVIDERS, ARCHITECTURE, OPERATIONS, TESTING, AUDIT, ROADMAP, ALL_IN_ONE_PLAN
├── .github/                   ISSUE_TEMPLATE/ (forms), PULL_REQUEST_TEMPLATE.md, dependabot.yml, workflows/ (ci, codeql, release)
├── graphify-out/              graph.json, GRAPH_REPORT.md (local code graph)
├── AGENTS.md                  agent rules: Graphify, commit and stage rule
├── CONTRIBUTING.md, SECURITY.md
├── Dockerfile
├── docker-compose.yml
├── .env.example
├── CHANGELOG.md
├── LICENSE                    MIT
└── README.md
```

## 7. Data and security notes

- SQLite runs in WAL mode. Back up `QUOTAWATCH_DB_PATH` together with `QUOTAWATCH_MASTER_KEY` (or the dev `data/.master_key`); without the key, stored provider keys cannot be decrypted.
- Never log or share raw authorization headers. The proxy and log routes store only sanitized rate-limit/request-id headers.
- Demo accounts are tagged `demo` in the database and shown with a `DEMO` badge in the UI. `seed:demo` creates 20 preview accounts and never touches real accounts.
- Before you expose QuotaWatch beyond localhost, read the open findings in [docs/AUDIT.md](docs/AUDIT.md). The two High items are: config import drops alert rule scope, and the proxy has no session check (safe only because the default bind is `127.0.0.1`).
- The web UI was not viewed in a browser, and the Docker image was not built, in the 1.0.0 verification. Use the checklist in [docs/TESTING.md](docs/TESTING.md).

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md). Run `npm run typecheck`, `npm test`, `npm run build` and `npm run check:secrets` before you commit. Use the issue forms for bug reports, feature requests, docs and provider adapter drift.

CI runs on Node 22 and 24: secret scan, typecheck, tests, build, dependency audit, Docker build with a `/api/health` smoke test. CodeQL scans JavaScript and TypeScript. Dependabot keeps npm, GitHub Actions and Docker updated. A `v*` tag builds and publishes the container image to GHCR and creates a GitHub release.

## Security

Never commit `.env`, `data/`, databases or real provider keys. Read [SECURITY.md](SECURITY.md) for secret handling and private vulnerability reporting. The default bind is `127.0.0.1`; read the open findings in [docs/AUDIT.md](docs/AUDIT.md) before you expose the server.

## License

MIT. See [LICENSE](LICENSE).

# All-in-one dashboard plan (proxy optional)

## Implementation status — 2026-12-24

The durable observation ledger, scoped collector ingestion, report reconciliation,
direct cost history, direct-first setup and coverage-aware dashboard are implemented.
See [UNIFIED_TRACKING.md](UNIFIED_TRACKING.md) for actual coverage and deployment gates.
The phases below preserve the original roadmap; live provider reconciliation and
deployment acceptance remain unverified. Delayed reports are partial, not final invoices.
Global totals require explicitly linked billing identities.

## Goal

One screen shows every AI provider you use, their limits and spend, and which limit you will hit first. QuotaWatch reads provider usage **directly** with your API keys. You do not need to route traffic through the QuotaWatch proxy.

The proxy stays as an optional tool for response-header capture and request logs. It is not the only data source.

## Decisions from the user (scope)

- **Providers in use:** OpenCode, Kilo, Z.ai, OpenAI, Gemini API, OpenRouter, Groq, Cohere, Cloudflare Workers AI, Antigravity, Agnes, Freebuff.
- **Admin keys:** available for most providers that offer them.
- **No probes:** QuotaWatch must not send extra test requests to read limit headers. Manual entry is the fallback.
- **Main screen:** both. A "next limit to hit" banner and a provider table with spend.

## Honest limit of no-proxy, no-probe monitoring

The rate-limit windows (RPM, TPM, RPD) are visible only in response headers or the provider web console for some providers. With no proxy and no probe, QuotaWatch cannot read them live.

| Provider | Direct source (no proxy) | Data without proxy |
| --- | --- | --- |
| OpenRouter | Key poll `/api/v1/key`; management key `/api/v1/credits` (exists) | Live balance, key limit and usage |
| OpenAI | Admin key poll org usage + costs (exists) | Live org spend/usage. Per-key RPM/TPM are manual. |
| Cloudflare Workers AI | Account ID + token GraphQL analytics (exists) | Reported neurons/day; spend remains unknown without a cost source |
| OpenCode | Usage endpoint poll (exists, set in account config) | Live 5h/weekly/monthly percentages |
| Z.ai | Coding-plan monitor poll (exists, unofficial/best-effort) | Live plan quota where the endpoint answers |
| Antigravity | Local read-only connector `scripts/antigravity-sync.mjs` (exists) | Live percentages from local snapshot |
| Gemini API | None public for AI Studio keys | Manual buckets |
| Groq | None public; limits are header-only | Manual buckets |
| Cohere | None public; limits are header-only | Manual buckets |
| Kilo | Header-only (`cost_microdollars`, rate limits) | Manual buckets |
| Agnes | None public | Manual buckets |
| Freebuff | None (informational) | Manual note |

If a provider is proxy-only and has no manual value, the UI must show a clear "no live data" hint with the two options: enter a manual value, or send traffic through the optional proxy.

## Phases

### Phase 1 — One-screen dashboard and data-source honesty (this slice)

- Overview: add an **All Providers** table: provider, data source badge, tightest limit with % used, ETA to limit, reset in, 24h logged spend, risk, and a "no live data" warning when an account has no usable values.
- Per-account 24h spend in telemetry, from `request_logs`.
- Empty state and banner text must not tell the user that the proxy is required. Say "add a provider key or enter a manual value".
- Exit: build passes, typecheck passes, tests pass. Overview shows every provider in one table with one row per provider.

### Phase 2 — Direct polling for the chosen providers (verify and fix)

- Done on 2026-12-22 (fixtures only, not a live run): fixture tests and fixes for OpenRouter (base URL, empty payload), OpenAI admin (day start, pagination, costs), Cloudflare (GraphQL errors), OpenCode (endpoint fields saved to config, ISO timestamps), Z.ai (`rawType`, `usage` limit, `remaining`, error envelope, window units).
- Verify in a live run with real keys: OpenRouter, OpenAI admin, Cloudflare, OpenCode, Z.ai, Antigravity connector.
- For providers with no public endpoint (Gemini API, Groq, Cohere, Kilo, Agnes, Freebuff): set their default presets to `MANUAL` and show in the add-provider modal that live limits need the optional proxy or manual entry. Do not show proxy-only buckets as if they were live.
- Exit: each chosen provider shows either a live value or an honest "manual only" state.

### Phase 3 — Unified spend and balances

- Show month-to-date spend across providers where cost is known (logged requests plus provider cost pollers). Mark providers with unknown cost.
- Show balances (OpenRouter credits, Cloudflare, DeepSeek-style) in one row.
- Exit: spend totals match the provider dashboards for the same period where data exists.

### Phase 4 — Add-provider flow

- Ask for the API key or admin key first. Proxy config and manual buckets become secondary sections.
- Add a "what will I get" hint per provider: live limits, live spend, or manual only.
- Exit: a new provider can be added with a key alone, with no proxy step.

### Phase 5 — Docs, tests, cleanup

- Update README, ARCHITECTURE and TESTING for the direct-first flow.
- Done on 2026-12-22: removed the two untracked debug scripts in `apps/server/src/engine/` (`debug_cohere_usage.ts`, `debug_usage_check.ts`). They used `require` in an ESM package and did not run.
- Update `CHANGELOG.md`.
- Exit: `npm run typecheck`, `npm test`, `npm run build` pass and docs match the code.

## Risks and limits

- Providers do not publish all limits. RPM/TPM/RPD stay manual (or proxy-only) without a probe.
- Admin keys (OpenAI, OpenRouter management) have more access than normal keys. They stay encrypted and are never shown in the browser.
- Coding-plan seats with no API (ChatGPT Plus, Claude Pro, web plans) keep manual entry.
- The proxy remains optional. The UI must not imply it is required.

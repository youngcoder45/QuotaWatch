# All-in-one dashboard plan (proxy optional)

## Goal

One screen shows every AI provider you use, their limits and spend, and which limit you will hit first. QuotaWatch must read provider usage **directly** with your API keys. You must not need to route your traffic through the QuotaWatch proxy.

The proxy stays as an optional extra for header capture and request logs. It is not the only data source.

## What the repo does today

| Area | Today | Gap |
| --- | --- | --- |
| `LIVE_API` pollers | OpenAI (admin key), Anthropic (admin key), OpenRouter, DeepSeek, Kimi, Z.ai (unofficial), Cloudflare, OpenCode, custom | These need special admin/management keys in some cases. They report spend and balance, not the short rate-limit windows (RPM/TPM). |
| `PROXY_METER` / `LIVE_HEADER` only | Groq, Cohere, Gemini API, Mistral, SambaNova, SiliconFlow, Kilo, Ollama Cloud, Agnes, Antigravity, Freebuff | No data at all unless traffic passes through the proxy, or the user types a manual value. This is the problem the user sees. |
| Overview page | Card grid, summary strip, priority table sorted by ETA to exhaustion, 24h spend | It only looks complete when accounts have live data. Proxy-only accounts show empty buckets. There is no clear "data source" warning and no unified monthly spend. |
| Onboarding | Provider modal mentions proxy; docs lead with the proxy | User must find the direct poll option or the proxy. The flow should ask only for a key or admin key first. |

## Target design: three direct data modes (no proxy)

1. **Direct poll (`LIVE_API`)** — server calls a provider usage, balance or cost endpoint with the stored key. Already exists for some providers. Extend it where a real endpoint exists.
2. **Direct probe (`PROBE_HEADER`)** — new mode. Server sends one small, scheduled request with the stored key and reads the rate-limit headers (`x-ratelimit-*`, `anthropic-ratelimit-*`, `x-ratelimit-*` Groq/SambaNova) from the response. Traffic does not pass through QuotaWatch. This gives live RPM/TPM/RPD limits for providers that have no usage API.
   - Per-account choice of a cheap model and interval (default 15 minutes, minimum 5 minutes).
   - The request is marked `is_probe` so it never counts as real user usage or spend.
   - Shows estimated probe cost in the UI. Probe stops on auth error. Probe 429 does not raise a usage-spike alert.
   - Works only after the user enables it for that account.
3. **Manual (`MANUAL`)** — for seats with no API (ChatGPT Plus, Claude Pro, web plans). User enters a percentage or marks a bucket.

The UI labels the data source for each account and bucket: `Direct API`, `Direct probe`, `Proxy`, `Local daemon`, `Manual`. If an account has no direct source and no recent data, the overview shows a "no data source" warning with a link to fix it.

## Phases

### Phase A — Decide scope (needs user answers)

Answer these questions before Phase B:

1. Which providers do you actually use? (list from the 20 adapters or a custom gateway)
2. For OpenAI, Anthropic, Kimi and OpenRouter: do you have an admin/management key, or only a normal API key?
3. For providers without a usage API (Groq, Cohere, Mistral, Gemini API, SambaNova, SiliconFlow): is a small periodic probe request OK? (It costs a few tokens or is free, about 0.001 USD each time for paid models.)
4. Do you want the main screen to be the "hit first" limit ranking, unified spend, or both?

### Phase B — Direct probe mode (server)

- Add `PROBE_HEADER` to `TelemetryMode` in `providers/types.ts` and to the UI badge map.
- Add an optional `probe` recipe to `ProviderAdapter`: endpoint, method, body builder (1 output token), model default, and header parser (reuse `parseResponseHeaders`).
- Add recipes for Groq, Cohere, Gemini API, Mistral, SambaNova, SiliconFlow, Kilo, Ollama Cloud.
- Add a `probe()` runner in `engine/` called by the poller on a per-account interval.
- Add `probe_enabled`, `probe_model`, `probe_interval_sec` to account config and modal.
- Add request-log flag `is_probe` (migration) and exclude probe rows from usage and spend totals.
- Add "Test probe" button on Provider Detail that shows parsed limits and estimated cost.
- Exit: on a test account (e.g. Groq or Cohere), enabling probe fills RPM/RPD/TPM buckets every 15 minutes without any proxy traffic. Unit tests cover header parse, cost guard, auth stop and the probe-exclusion query.

### Phase C — Direct pollers for the user's providers

- For each provider the user uses, check for a real usage/balance/quota endpoint and add a `poll()` if one exists:
  - already present: OpenRouter, DeepSeek, Kimi, Z.ai, Cloudflare, OpenCode, OpenAI admin, Anthropic admin, custom.
  - to check and add if real: SiliconFlow account/balance endpoint, Ollama Cloud balance, Mistral usage, Gemini project quota (only for GCP projects, not AI Studio keys), Groq (none public), Cohere (none public), SambaNova (none public).
- When no endpoint exists, mark the adapter "direct probe recommended" and keep probe as the way to get live limits.
- Exit: each of the user's providers has one working direct mode without the proxy.

### Phase D — One-screen dashboard (web)

- Overview header: one global "next limit to hit" banner (provider, bucket, % used, ETA, reset time), across all providers.
- New "Limits at risk" table on Overview: every bucket across all providers, sorted by ETA and risk. Works on phone width.
- Unified spend: today / 24h / month to date across providers where cost is known. Mark providers with unknown cost.
- Provider table: data source badge, status, tightest bucket, reset in, spend, and a "Fix data source" link when no direct source is set.
- Add-provider flow: key or admin key first. Proxy is an optional collapsible section, not the default.
- Exit: with several providers connected directly, the overview shows which one hits its limit first and why, with no proxy traffic.

### Phase E — Docs, tests, cleanup

- Update README, ARCHITECTURE and TESTING with the direct modes and probe rules.
- Add route/engine tests for probe and direct status.
- Remove the two untracked debug scripts in `apps/server/src/engine/` (`debug_cohere_usage.ts`, `debug_usage_check.ts`) if they are no longer needed. They use `require` in an ESM package and do not run.
- Update `CHANGELOG.md`.
- Exit: checks pass (`npm run typecheck`, `npm test`, `npm run build`) and docs match the code.

## Risks and limits

- Providers do not publish all limits. Some rate limits are visible only in response headers. Probes are the only no-proxy way to see them.
- A probe is a real request. It counts toward that provider's rate limit and can cost a few tokens. Keep the interval 15 minutes or more.
- Admin keys (OpenAI, Anthropic, Kimi, OpenRouter management) have more access than normal keys. Store them encrypted as the current code already does; never show them in the browser.
- Coding-plan seats (ChatGPT Plus, Claude Pro, web plans) have no API usage endpoint. Keep manual entry for them.

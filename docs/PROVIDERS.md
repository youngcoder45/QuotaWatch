# Provider data sources

QuotaWatch can read some providers directly with your key, with no proxy traffic. Other providers publish no usage endpoint and their rate limits appear only in response headers. This page shows which is which.

## Direct monitoring without the proxy

| Adapter id | Direct live data | Credentials | Needs proxy or manual for |
| --- | --- | --- | --- |
| `openrouter` | Key poll `/api/v1/key` (usage, limit, remaining) and `/api/v1/credits` with a Management key | API key; optional Management key | Free-model RPM/RPD buckets (proxy meter preset) |
| `openai` | Admin usage and cost poll (`/v1/organization/usage/completions`, `/v1/organization/costs`) | API key for proxy; optional Admin key (`sk-admin-...`) | Per-key RPM/TPM headers; ChatGPT Plus / Codex seat (manual) |
| `cloudflare` | GraphQL `aiInferenceAdaptiveGroups` neurons/day (10,000 free, 00:00 UTC) | Account ID + read-only token (`Account Analytics: Read`) | Text RPM (proxy meter) |
| `opencode` | Optional `usageEndpoint` gives rolling 5h, weekly and monthly percentages; optional `exportUrl` gives spend | API key for Go / PAYG; mode `free`, `go`, `go_plus`, `go_teams` or `payg` | Free-model daily cap (proxy meter or manual) |
| `zai` | Unofficial, best-effort quota monitor `/api/monitor/usage/quota/limit` (5h, weekly, monthly) | API key sent as raw `Authorization` (no `Bearer`); key type `coding` / `standard` / `compatible` | In-flight concurrency; proxy meter presets |
| `anthropic` | Admin usage report and cost report with an Admin key | API key for proxy; optional Admin key | `anthropic-ratelimit-*` headers via proxy; Claude Pro seat (manual) |
| `deepseek` | Balance poll `/user/balance` | API key | Concurrency pools and header limits via proxy |
| `kimi` | Balance poll `/v1/users/me/balance`; optional admin usage poll | API key; optional admin key (`billing:read`) | Rate limit headers via proxy |
| `antigravity` | Read-only local connector `scripts/antigravity-sync.mjs` posts a local snapshot | Connector token (optional); snapshot file | Manual plan percentages |

## Proxy or manual only

| Adapter id | Why | How to get data |
| --- | --- | --- |
| `groq` | No public usage endpoint. Limits are in `x-ratelimit-*` headers (requests = RPD, tokens = TPM). | Optional proxy header capture, or a manual bucket. |
| `cohere` | No public usage endpoint. Limits are in `x-ratelimit-*` headers. | Optional proxy, or manual. Trial key ceiling is 1,000 calls/month. |
| `gemini_api` | No per-key quota endpoint for AI Studio keys. | Optional proxy meter + manual presets (park multiple keys in one Project ID). |
| `mistral` | No public usage endpoint. | Optional proxy meter, or manual. |
| `sambanova` | No public usage endpoint. | Optional proxy headers (RPM + RPD), or manual. |
| `siliconflow` | No public usage endpoint. | Optional proxy meter + editable presets, or manual. |
| `kilo` | Headers carry cost and limits only. | Optional proxy, or manual. |
| `ollama_cloud` | No public usage endpoint. Tracks Ollama Cloud only, not local Ollama. | Optional proxy meter + editable model credits, or manual. |
| `agnes` | No public usage endpoint. | Optional proxy meter, or manual. |
| `freebuff` | Informational, ad-funded. | Manual note only. |

## Custom providers

The custom wizard (`custom_openai`, `custom_anthropic`, `manual_bucket`) adds any gateway:

- Set the base URL and auth format.
- Optionally add a balance endpoint and a JSONPath extractor, then press **Test Extraction**.
- Add arbitrary buckets (`RPM`, `RPD`, `RPH`, `TPM`, `TPD`, `CONCURRENCY`, `CREDITS`, `NEURONS`, `USD_BALANCE`, `MONTHLY_CALLS`) with reset rules.

## Credentials and admin keys

- Normal provider API keys are entered in the provider modal and stored encrypted. Never put user keys in `.env`.
- Admin and management keys are optional per provider and also stored encrypted: OpenAI Admin key, Anthropic Admin key, Kimi admin key (`billing:read`), OpenRouter Management key.
- Admin keys have more access than normal keys. Use the least privilege the provider offers, usually read-only usage or billing.
- The UI shows masked suffixes only. Authorization headers are never logged.

## Telemetry source labels

| Badge | Meaning |
| --- | --- |
| `LIVE_API` | The server polled a provider usage, balance or cost endpoint with your key. |
| `LIVE_HEADER` | The value came from response headers. Without the proxy this needs a header capture. |
| `PROXY_METER` | The proxy counted requests or tokens locally and compared them with an editable ceiling. |
| `LOCAL_DAEMON` | A read-only local connector sent the value. |
| `MANUAL` | You entered the value, or the bucket is informational. |

A provider with no direct source and no manual value shows a "No live data" warning on Overview. Enter a manual value or use the optional proxy. QuotaWatch does not send probe requests on its own.

## Related docs

- [ALL_IN_ONE_PLAN.md](ALL_IN_ONE_PLAN.md) — direct-first dashboard plan and scope decisions.
- [ARCHITECTURE.md](ARCHITECTURE.md) — proxy pipeline, engine and data tables.
- [SECURITY.md](../SECURITY.md) — secret handling and reporting.

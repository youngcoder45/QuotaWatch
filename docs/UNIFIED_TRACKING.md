# Proxy-optional unified tracking

## Implemented accounting

Schema versions 3–4 add billing scopes, observations, report revisions, collector
credentials and per-stream sync state. Proxy completions and SDK/CLI events feed
the same durable ledger. Existing real proxy logs are backfilled once at startup.
Raw-log pruning does not delete accounting evidence.

Overview shows UTC month-to-date reported spend, local estimates and balances
separately. Unknown cost is not measured zero. The old 24-hour request/latency
statistics remain explicitly proxy-only.

## Billing identities

Set **Billing scope ID** while adding an account. Use the same value for credentials
observing exactly the same provider organization/project and billing population.
Different providers remain separate namespaces. For existing accounts, use
**Provider → Unified spend → Link billing scope**. Linking merges stored history.
A history already shared by multiple accounts cannot be split automatically.

Accounts without an explicit scope remain visible individually but are excluded
from global spend sums because overlap is unknown. OpenAI's optional project filter
applies to usage and cost requests. Match its billing scope to the filter; never mix
organization-wide and project-only reports. Key budgets and management balances
are not additional spend. For BYOK, distinguish actual gateway fees from upstream
provider charges; a local model-price estimate is not another billed charge.

## Reconciliation

- Stable event IDs make delivery idempotent. Conflicting replay is rejected.
- Provider request IDs and explicit physical-attempt IDs join SDK/proxy evidence.
  Retries require distinct attempt IDs. Payload similarity is never a dedup key.
- A complete report replaces local events inside its half-open interval. Local
  events outside complete coverage remain provisional.
- Delayed, overlapping or misaligned reports do not produce a claimed exact total.
  Current adapters deliberately mark billing reports partial. Reported and local
  amounts may overlap and must not be added by the reader.
- New revisions supersede older revisions of the same report stream/bucket.
- Accounting cost reports use USD; currency conversion is not automatic.
- Generic fallback model prices become unknown cost in the new ledger. Legacy
  proxy costs remain historical estimates.
- Enable **local traffic metering** for deduplicated proxy/SDK quota counts.
  These measure observed traffic, not unseen bypass usage.
- Local burn-rate forecasts require **all traffic in this quota scope is captured
  locally**. Provider snapshot trends can otherwise supply projections.

## Direct reporting coverage

| Adapter | Durable reports | Limits |
| --- | --- | --- |
| OpenAI | Current-day completions usage; month-to-date costs | Usage is not every API family; billing may lag. |
| Anthropic | Paginated legacy message usage and available costs | Cost permission failure preserves usage; reports may lag. |
| OpenRouter | Explicit monthly key usage | Lifetime usage and management credits remain separate. |
| OpenCode | Dated costs from the configured export | Endpoint and payload are user supplied; completeness is unverified. |
| Other adapters | Existing quota/balance polling where configured | Balances and percentages are not spend reports. |

No inference probes are sent for headers. Headers come from real proxy/SDK
responses. Without reporting APIs or client instrumentation, usage stays unknown.

Antigravity reads a user-provided cached JSON snapshot, not CLI credentials.
Each snapshot requires a capturedAt timestamp within the last 24 hours.
Old/out-of-order samples do not refresh freshness or overwrite manual overrides.

## Node SDK collector

Use an authenticated owner request to POST /api/accounts/<id>/collector-tokens
with an empty object for a 30-day token, or expiresAt in epoch milliseconds within
one year. Store the returned credential in the collector environment. Collector
credentials cannot read dashboard APIs or invoke inference. Revoke with
DELETE /api/accounts/<id>/collector-tokens/<token-id>.

    import { createTelemetryClient, createObservedFetch } from './scripts/telemetry-client.mjs';

    const telemetry = createTelemetryClient({
      url: 'http://127.0.0.1:4100',
      token: process.env.QUOTAWATCH_COLLECTOR_TOKEN,
      directory: './.quotawatch-spool',
    });
    const observedFetch = createObservedFetch(telemetry);
    // Pass observedFetch as the Node SDK's fetch option.
    // Consume response bodies before flushing final usage.
    await telemetry.flush();

Schedule flush regularly and during graceful shutdown. The wrapper supports common
OpenAI/Anthropic JSON/SSE usage shapes. It records an initial attempt before dispatch,
so failed/cancelled requests remain visible with unknown final usage. Inspection is
bounded; prompts, completion text and provider credentials are never spooled.
Unsupported shapes remain unknown. SDK retries outside the wrapped fetch are unseen.

The record(event) method supports other SDK integrations. Omit unavailable amounts.
Spool publication is atomic, files use private modes, batches are bounded, and only
acknowledged events are removed. Failed uploads remain queued. Remote upload uses HTTPS.

## CLI import

    export QUOTAWATCH_URL=http://127.0.0.1:4100
    # Set QUOTAWATCH_COLLECTOR_TOKEN securely in the environment.
    node scripts/telemetry-import.mjs /path/to/usage.jsonl
    node scripts/telemetry-import.mjs # retry the existing spool

Each JSONL row needs a stable eventId, occurredAt in epoch milliseconds, and known
requests, tokens, costUsd, model, upstreamRequestId or attemptId fields. The importer
forces source cli. Import telemetry, not raw prompts or arbitrary provider logs.

## Optional proxy

Send x-quotawatch-proxy-key matching the account proxy access token, or
QUOTAWATCH_PROXY_TOKEN when no account token is configured. This applies on loopback
too. Development opt-in QUOTAWATCH_ALLOW_LOCAL_PROXY=true permits direct loopback
only when neither token is configured.

Browser proxy requests are rejected. Default paths cover common inference APIs,
not administration. Configure explicit path prefixes for custom gateways.
Redirects and private outbound destinations are blocked by default. Enable private
outbound only for trusted local gateways.

## Deployment acceptance still needed

Live provider/dashboard comparisons, frontend browser walkthroughs and Docker
smoke tests require execution in the target deployment. Earlier-month recovery
beyond retained reports is not an automatic archival importer. Collector credentials
and accounting histories are not included in configuration exports; full database
backups preserve them. Accounting evidence grows until account deletion or config
replacement; include it in storage planning.

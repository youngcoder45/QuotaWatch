# Audit — QuotaWatch 1.0.0

Audit date: 2026-12-22.
Scope: source code in `apps/server`, `apps/web`, `scripts`, Docker files and docs. This audit is based on code reading and the checks listed in [TESTING.md](TESTING.md). The UI was not viewed in a browser, the Docker image was not built, and no live provider keys were used.

Severity scale:

- **High** — data loss, secret exposure, or a broken core function.
- **Medium** — security weakness in a realistic deployment, or a function that does not do what the UI or docs say.
- **Low** — minor defect, polish, or documentation gap.
- **Info** — note for operators, no code change needed now.

## Summary

| ID | Severity | Finding | Status |
| --- | --- | --- | --- |
| A1 | High | Config import drops account and bucket scope from alert rules | Open |
| A2 | High | Proxy has no authentication; stored keys can be used by any client that can reach the port | Open (mitigated by localhost default) |
| A3 | Medium | Password change does not revoke existing sessions | Open |
| A4 | Medium | "Refresh All" only reschedules polling; it does not poll now | Open |
| A5 | Medium | Adapter endpoints are not verified against live providers | Open |
| A6 | Medium | UI and browser flows are not verified | Open |
| A7 | Medium | Docker image is not built or tested | Open |
| A8 | Medium | URL inputs (webhook, test extraction, custom balance URL) allow requests to private network addresses | Open |
| A9 | Medium | Login throttle is in-memory and not pruned | Open |
| A10 | Low | No CSRF token on state-changing API routes | Open |
| A11 | Low | Alert event list has no pagination; API caps at 500 | Open |
| A12 | Low | Log export silently caps at 5,000 rows | Open |
| A13 | Low | Import deletes data without an automatic backup | Open |
| A14 | Low | Stored upstream `errorMessage` can contain parts of the upstream response | Open |
| A15 | Low | Cost Estimator saves a merged price table, not only overrides | Open |
| A16 | Low | CPU cost of token columns stored as `REAL` | Info |
| A17 | Low | README clear-demo command passed the flag to npm, not the script | Fixed in docs and scripts (not re-run) |
| A18 | Info | Dev master key file fallback must not be used in production | Documented |

## Findings

### A1 — Config import drops alert rule scope (High)

**Where:** `apps/server/src/routes/settings.ts`, `importConfig()`.

**Evidence:** each imported alert rule is written with `accountId: null` (both branches of the ternary return `null`) and `bucketId: null`. Imported accounts also get new random IDs, so the old IDs in a rule would not match even if copied.

**Effect:** after an import, account-scoped and bucket-scoped rules become global rules. The user gets extra alerts or alerts for the wrong provider. No warning is shown.

**Fix plan:**
1. Build a map from imported account index or old `slug`/`label` to the new account ID.
2. Include the source account ID and bucket ID, or a stable bucket key, in exported rules.
3. On import, remap rules to the new IDs. Drop a rule with a clear warning if its target is not found.
4. Add an import test with one global, one account and one bucket rule.

**Acceptance:** an export → import round trip keeps rule scope and targets, and a test proves it.

### A2 — Proxy has no authentication (High)

**Where:** `apps/server/src/index.ts`; `apps/server/src/proxy/handler.ts`.

**Evidence:** `/proxy/:slug` and `/proxy/:slug/*` do not use `requireAuth`. When the account has a stored key, the proxy injects it.

**Effect:** if the server listens on a non-loopback address, anyone who can reach it can send requests through stored provider keys and spend the owner's quota.

**Current mitigation:** default `HOST=127.0.0.1`; Docker Compose maps the port to `127.0.0.1` only; the operations guide says not to expose the proxy.

**Fix plan:**
- Add an optional per-account proxy token (`x-quotawatch-proxy-key`) and require it when the request is not from loopback.
- Or check a global `QUOTAWATCH_PROXY_AUTH=true` flag and validate the session cookie for non-loopback clients.
- Refuse startup or log a loud warning when `HOST` is not loopback and proxy auth is off.
- Add a test: non-loopback request without a token is rejected when the guard is on.

**Acceptance:** a non-loopback request cannot use a stored key unless it presents a valid credential.

### A3 — Password change does not revoke sessions (Medium)

**Where:** `apps/server/src/routes/auth.ts`, `apps/server/src/crypto/vault.ts`.

**Evidence:** the session token is `{ uid, exp }` signed with the master key. `POST /api/auth/password` replaces the hash but does not change any session state. A stolen cookie stays valid for up to 30 days.

**Fix plan:** add a `session_epoch` (integer) or `password_changed_at` to `users`. Put it in the signed token. Reject tokens with an old epoch. Bump it on password change and offer "sign out everywhere".

**Acceptance:** after a password change, an old cookie gets `401`.

### A4 — "Refresh All" does not poll immediately (Medium)

**Where:** `apps/server/src/poller/index.ts`, `pollAllAccounts()`; `apps/server/src/routes/accounts.ts`.

**Evidence:** `pollAllAccounts` sets `state.nextPollAt = Date.now()` for each enabled account and returns an empty array. The next scheduler tick (up to 5 seconds) does the actual work.

**Effect:** the button label and the user's expectation say "poll now". The UI cannot report per-account failures. The 15-second engine pass may still be needed before new numbers show.

**Fix plan:** make the endpoint await `pollAccount()` for enabled, non-demo accounts with a small concurrency limit (for example 4), then return `{ polled, results }`. Keep the background tick as a fallback. Or rename the action to "Schedule refresh" if the async behavior is kept.

**Acceptance:** the endpoint returns per-account results, and the UI shows failures.

### A5 — Live provider endpoints are not verified (Medium)

**Where:** `apps/server/src/providers/adapters/*`.

**Evidence:** adapters were written from the specification and documented behavior. No live API keys were available. Tests check Z.ai raw auth, Cloudflare empty-result guard and presets, not full live schemas.

**Effect:** an upstream schema change or an endpoint difference shows as a failed poll or an empty snapshot. The engine fails closed, but the bucket may stay stale. The UI shows the poll error, which helps.

**Fix plan:** save sanitized response fixtures for each `LIVE_API` adapter under `apps/server/test/fixtures/`. Add parser tests. Add a manual smoke script `scripts/adapter-smoke.mjs` that calls each adapter with keys from `.env` and prints status without showing secrets.

**Acceptance:** every `LIVE_API` adapter has at least one fixture test and one live smoke result recorded in release notes.

### A6 — UI and browser flows are not verified (Medium)

**Where:** `apps/web`.

**Evidence:** typecheck and production build pass. The UI was not opened in a browser after the final edit. The user log showed a dev session from before the last pages existed, plus a down API server.

**Fix plan:** run `npm run dev`, open the UI, and complete the checklist in [TESTING.md](TESTING.md). Then add Playwright smoke tests for: login/setup, overview loads, provider modal opens, provider detail renders, logs table renders, settings save.

**Acceptance:** checklist is complete with no console errors; smoke tests pass in CI.

### A7 — Docker image is not built (Medium)

**Where:** `Dockerfile`, `docker-compose.yml`.

**Evidence:** both files exist and are written for `node:22-bookworm-slim`. No `docker build` or `docker compose up` was run.

**Risks to check:** `better-sqlite3` needs its native binding to match the runtime image; the runtime stage copies all of `node_modules`, including dev packages (larger image); the container runs as root; `env_file: .env` fails if `.env` is missing.

**Fix plan:** run `docker compose up --build`, check `/api/health`, restart the container and check that data remains. Then copy only production dependencies (`npm ci --omit=dev` in a separate runtime stage or `npm prune --omit=dev` after build). Switch to `USER node` with a writable `/data` volume. Document the `.env` requirement.

**Acceptance:** image builds, health check is green, data persists across restart, container runs as non-root.

### A8 — Outbound URL inputs allow private addresses (Medium)

**Where:** `apps/server/src/routes/accounts.ts` (`/api/custom/test-extract`), `apps/server/src/routes/alerts.ts` and `alerts/dispatcher.ts` (webhook test and send), custom adapter balance URL.

**Evidence:** the server fetches user-supplied URLs with no host allowlist. That is convenient for a single owner on localhost. If the server is exposed or shared with untrusted users, it becomes a request forgery path to internal services and cloud metadata endpoints.

**Fix plan:** add a shared `assertSafeOutboundUrl()` helper: allow `http(s)` only; block loopback, link-local, private ranges and cloud metadata IPs by default; add an env flag `QUOTAWATCH_ALLOW_PRIVATE_OUTBOUND=true` for users who need local webhooks. Resolve DNS before the request and check the resolved address.

**Acceptance:** private addresses are rejected unless the flag is set; a test covers each blocked range.

### A9 — Login throttle is in-memory and not pruned (Medium)

**Where:** `apps/server/src/routes/auth.ts`.

**Evidence:** `loginAttempts` is a `Map` keyed by `req.ip`. Entries are only cleaned when the same IP tries again after 5 minutes. A restart clears all counters. `trustProxy` is false, so behind a reverse proxy all clients share one IP.

**Fix plan:** prune expired entries on a timer. Add a `QUOTAWATCH_TRUST_PROXY=true` option when behind a trusted reverse proxy. Optionally store failures in SQLite so restarts keep the lockout.

**Acceptance:** the map does not grow without bound; reverse proxy deployments can see real client IPs.

### A10 — No CSRF token on API routes (Low)

**Evidence:** the session cookie uses `SameSite=Lax`. That blocks cross-site cookie POSTs in modern browsers. There is no explicit Origin or CSRF check.

**Fix plan:** for cookie-authenticated non-GET requests, reject when the `Origin` header is present and does not match the request host. Add one test.

**Acceptance:** a cross-origin POST with the cookie is rejected.

### A11 — Alert event list has no pagination (Low)

**Evidence:** API caps at 500 events and sorts newest first. The UI shows all returned events with no page control and no account filter.

**Fix plan:** add `offset`, `accountId` and a page control. Keep the default limit at 200.

**Acceptance:** 1,000 events can be browsed; the count matches the filter.

### A12 — Log export caps at 5,000 rows (Low)

**Evidence:** `/api/logs/export` applies `LIMIT 5000`. The UI does not say so.

**Fix plan:** show the cap in the UI or page the export. For larger exports, add a streaming writer.

**Acceptance:** the UI states the cap, or an export larger than 5,000 rows works.

### A13 — Import deletes data without an automatic backup (Low)

**Evidence:** `importConfig()` deletes snapshots, logs, events, rules, buckets and accounts, then inserts the new data. A malformed payload can still pass the first checks and then fail during insert.

**Fix plan:** run the import in a SQLite transaction. Before deleting, write an automatic redacted snapshot to `data/backups/` (keep the last 3). Show the backup path in the result.

**Acceptance:** a failed import leaves the old data in place.

### A14 — Stored upstream error text (Low)

**Evidence:** `request_logs.error_message` stores an error message from the classified upstream body. The UI displays it in log detail. Upstream error bodies usually contain codes and messages, but can echo request details.

**Fix plan:** cap length, strip control characters, and check the classifier output for any echoed headers or prompt text. Document the retention period.

**Acceptance:** a test shows no `Authorization` or `x-api-key` value can reach `errorMessage`.

### A15 — Price table save semantics (Low)

**Where:** `apps/web/src/pages/CostEstimator.tsx`.

**Evidence:** the editor loads `{...defaultPriceTable, ...settings.priceTable}` and saves the whole object as `settings.priceTable`.

**Effect:** after saving once, every default model becomes an override. Future changes to built-in default prices will not apply to existing tables until the user resets them. This is easy to understand but worth stating in the UI.

**Fix plan:** save only keys that differ from defaults, and show "overrides: N".

**Acceptance:** unchanged defaults are not stored.

### A16 — Token columns use `REAL` (Info)

**Evidence:** `request_logs` token counters are `REAL` columns. SQLite stores them as numbers and integers up to 2^53 are exact.

**Note:** not a defect today. Changing to `INTEGER` is cosmetic and needs a migration. Leave for a later schema cleanup.

### A17 — Clear-demo command in README (Low, fixed)

**Evidence:** README said `npm run seed:demo -- --clear-demo`. With the root script `npm run seed:demo -w @quotawatch/server`, the extra flag goes to npm, not to the script.

**Fix:** added `seed:clear-demo` scripts in the root and server `package.json` and updated the README. This change was written after the last terminal check and has not been run.

**Acceptance:** `npm run seed:clear-demo` removes demo accounts and prints the count.

### A18 — Dev master key fallback (Info)

If `QUOTAWATCH_MASTER_KEY` is missing, the vault creates `data/.master_key` (mode 0600). This helps local use. A production host must set the env var so the key is not stored next to the database.

**Action:** keep the warning log. The Settings page and README already tell operators to set the key.

## Verified good

- API routes other than health, auth and Antigravity ingest use `requireAuth`.
- `GET /api/stream` and `GET /api/telemetry` use `requireAuth`.
- Secrets are encrypted at rest and masked in API responses (`maskSecret`).
- Passwords use scrypt with a random salt and timing-safe compare.
- Vault decrypt uses a GCM auth tag; tampering throws.
- Proxy log rows store only sanitized headers; the server error handler does not log request headers or bodies.
- Demo accounts are skipped by the poller and proxy refresh.
- `scripts/antigravity-sync.mjs` is loopback-only, read-only, and never reads OAuth files.
- Z.ai poller sends raw `Authorization` without `Bearer`, as the provider requires.
- Cloudflare GraphQL empty `[]` does not reset proxy neuron counts.
- Local Ollama is excluded from all adapters and documented in the UI and README.

## How to use this audit

Fix High items before exposing QuotaWatch beyond localhost or using it for important accounts. Fix Medium items before a team deployment. Track the rest in [ROADMAP.md](ROADMAP.md).

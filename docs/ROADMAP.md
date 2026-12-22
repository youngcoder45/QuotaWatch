# Roadmap and further plan

This plan lists work that can still be done after version 1.0.0. Each phase has a goal and clear exit criteria. Fix IDs refer to [AUDIT.md](AUDIT.md).

## Phase 0 — Verify the current build (do first)

Goal: confirm that the shipped code works outside the test harness.

Tasks:
- [ ] Open the UI in a browser. Run the checklist in [TESTING.md](TESTING.md).
- [ ] Start `npm run dev` from the repo root. Confirm that both server and web start, and that `/api/health` answers on port 4100. If the API is down, the UI shows `ECONNREFUSED 127.0.0.1:4100`.
- [ ] Run `npm run seed:demo` and `npm run seed:clear-demo` on a scratch database.
- [ ] Build the Docker image and start Compose. Check `/api/health` and a data restart. (A7)
- [ ] Fix the A1 import bug and add a round-trip test.

Exit criteria: checklist passes with no console errors; import keeps rule scope; Docker health check is green.

## Phase 1 — Security and stability

Goal: make the server safe for a small team or a public host.

Tasks:
- [ ] A2: add proxy authentication for non-loopback clients (per-account proxy token or session cookie check). Add a startup warning when the bind address is not loopback.
- [ ] A3: add a session epoch to `users`; bump it on password change; add "Sign out everywhere".
- [ ] A8: add an outbound URL guard for webhooks, custom balance URLs and Test Extraction. Block private and link-local addresses unless an env flag allows them.
- [ ] A9: prune the login attempt map; add `QUOTAWATCH_TRUST_PROXY` for reverse proxy use.
- [ ] A10: check the `Origin` header on cookie-authenticated state-changing routes.
- [ ] A13: wrap import in a transaction and write an automatic backup before delete.
- [ ] Add transaction around import inserts; return a clear result object.
- [ ] Add a `npm audit` step and pin direct dependencies.

Exit criteria: High findings closed; Medium security findings closed; tests for each new guard.

## Phase 2 — Correctness of polling and alerts

Goal: make every button and rule do what its label says.

Tasks:
- [ ] A4: make Refresh All poll immediately with bounded concurrency and return per-account results. Update the UI to show progress and failures.
- [ ] A11: add pagination and account filter to alert events.
- [ ] A12: paging or streaming for log export; state the cap in the UI.
- [ ] A14: sanitize stored upstream error text; add a test.
- [ ] A15: store only price-table overrides; show the override count.
- [ ] Add route tests with Fastify `inject`: auth, accounts, buckets, settings, alerts, logs.
- [ ] Add proxy integration tests with a local mock upstream: streaming pass-through, `stream_options` 400 retry, keep-alive comments, client abort estimate, concurrency release, retry flag.
- [ ] Add a migration test from an empty database and from the 1.0.0 schema.

Exit criteria: route, proxy and migration tests pass; all Medium findings in the audit are closed.

## Phase 3 — Adapter fidelity

Goal: reduce the risk of silent poll failures when providers change.

Tasks:
- [ ] A5: save sanitized JSON fixtures for each `LIVE_API` adapter under `test/fixtures/`; add parser tests.
- [ ] Add `scripts/adapter-smoke.mjs`: calls enabled adapters with keys from `.env` and prints status, snapshot count and error text. Never prints keys.
- [ ] Show the last raw sanitized poll response on Provider Detail (collapsed panel, already partly present via Test Connection).
- [ ] For adapters without a stable public endpoint (Z.ai, OpenCode Go, Kimi admin, OpenAI admin), mark the mode "best effort" in the UI and add a "schema changed" error class.
- [ ] Optional: add new adapters through the custom wizard only and link them in the docs.

Exit criteria: every `LIVE_API` adapter has at least one fixture test; a live smoke result is recorded for at least OpenAI, OpenRouter, DeepSeek, Kimi and Z.ai.

## Phase 4 — User experience

Goal: make the dashboard faster to read and easier to use.

Tasks:
- [ ] Overview: add a time-range selector for spend and tokens (24h / 7d / 30d).
- [ ] Provider Detail: add latency and error charts, not only the cache trend; add a copy button for the proxy key.
- [ ] Alerts: show rule targets by name; add inline edit for threshold and severity.
- [ ] Logs: add date range picker; keep filters in the URL so a link can be shared.
- [ ] Settings: show the master key status (env var or dev file) without showing the value.
- [ ] Keyboard navigation and focus rings; check contrast of muted text.
- [ ] Check small screens (390 px) for tables, cards and modal.
- [ ] Add a loading skeleton and empty states for every page.

Exit criteria: checklist passes at desktop and mobile widths; no horizontal scroll on 390 px.

## Phase 5 — Features

Goal: extend what QuotaWatch can do after the base is solid.

Candidates, in rough order of value:

1. **Metric and alert plugins:** Prometheus `/metrics` endpoint; ntfy, Pushover and PagerDuty channels.
2. **Alert delivery reliability:** retry queue with backoff for failed email and webhook sends; delivery history per event; "resend" action.
3. **Multiple users:** read-only viewer role, audit log of config changes, per-user timezone.
4. **Postgres option:** Drizzle already abstracts the schema; add a Postgres driver behind `QUOTAWATCH_DB=postgres` for shared deployments.
5. **Proxy routing rules:** model wildcard rewrite per account, request caps per client token, per-model budget buckets.
6. **Forecast view:** spend forecast for the rest of the month per provider; budget alerts based on spend, not only quota.
7. **CLI:** `npx quotawatch add-provider`, `quotawatch poll`, and a headless `quotawatch status` table.
8. **Docker images:** publish to GHCR with version tags and multi-arch builds; add a Compose example behind Caddy with HTTPS.

Exit criteria: each feature has docs, tests and a changelog entry. Do not start Phase 5 work before Phase 1 is complete.

## Phase 6 — Release engineering

Goal: make releases repeatable.

Tasks:
- [x] Add a GitHub Actions workflow: `npm ci`, typecheck, test, build on Node 22 and 24. (CI also runs secret scan and `npm audit`.)
- [x] Add Docker build and a smoke run in CI.
- [ ] Add a tag-driven release: GHCR image and GitHub release on `v*` tags are done; changelog check and version bump are still manual.
- [x] Add an issue template for adapter drift with a sanitized response sample.
- [ ] Tag `v1.0.0` once Phase 0 passes.

Exit criteria: a new tag produces a green pipeline and a published image.

## Backlog ideas (not committed)

- Import/export of a single provider account.
- Per-bucket history table with CSV export.
- Browser extension or bookmarklet for manual web-seat check-ins (ChatGPT Plus, Claude Pro).
- Optional SQLite encryption at rest (SQLCipher) or a clear note that disk encryption is the operator's job.
- Read-only public status page for one owner with no auth.
- i18n of the UI (English only today).

# Graph Report - quotawatch  (2026-12-22)

## Corpus Check
- 125 files · ~93,924 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .example 1, .tsbuildinfo 1)

## Summary
- 1081 nodes · 2794 edges · 49 communities (46 shown, 3 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 8 edges (avg confidence: 0.81)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `b2060056`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- registry.ts
- ci.yml
- handler.ts
- refreshProxyBuckets
- ProviderDetail.tsx
- web/package.json
- poller/index.ts
- Alerts.tsx
- post
- quotawatch
- store.tsx
- package.json
- with
- server/package.json
- analyze
- outbound.ts
- compilerOptions
- evaluator.ts
- windows.ts
- App.tsx
- format.ts
- compilerOptions
- api.ts
- ProviderDetail
- routes/settings.ts
- ConcurrencyTracker
- updates
- db/index.ts
- attributes
- src/index.ts
- attributes
- documentation.yml
- feature_request.yml
- auth.ts
- contact_links
- EventBus
- migrate.ts
- accounts.ts
- monitor.ts
- vault.ts
- alerts.ts
- schema.ts
- steps
- check-secrets.mjs
- checks
- docker
- on
- secret-scan

## God Nodes (most connected - your core abstractions)
1. `ProviderDetail()` - 35 edges
2. `registerAccountRoutes()` - 33 edges
3. `createProxyHandler()` - 28 edges
4. `getSqlite()` - 28 edges
5. `post()` - 28 edges
6. `classifyGeneric()` - 27 edges
7. `evaluateAlerts()` - 26 edges
8. `ProviderAdapter` - 25 edges
9. `ParsedLimitSignal` - 25 edges
10. `loadSettings()` - 25 edges

## Surprising Connections (you probably didn't know these)
- `testConnection()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/ProviderDetail.tsx → apps/web/src/lib/api.ts
- `getDbForTests()` --calls--> `getDb()`  [EXTRACTED]
  apps/server/test/helpers.ts → apps/server/src/db/index.ts
- `sessionCookieFor()` --calls--> `signSession()`  [EXTRACTED]
  apps/server/test/helpers.ts → apps/server/src/crypto/vault.ts
- `addRule()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `eventAction()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts

## Import Cycles
- None detected.

## Communities (49 total, 3 thin omitted)

### Community 0 - "registry.ts"
Cohesion: 0.06
Nodes (80): agnes, anthropic, antigravity, PLANS, cloudflare, cohere, bearer(), fetchJson() (+72 more)

### Community 1 - "ci.yml"
Cohesion: 0.17
Nodes (11): name, runs-on, timeout-minutes, concurrency, cancel-in-progress, group, jobs, audit (+3 more)

### Community 2 - "handler.ts"
Cohesion: 0.07
Nodes (48): safeEqual(), ProviderAccountRow, extractModelFromRequest(), extractModelFromResponse(), computeCostUsd(), DEFAULT_MODEL_PRICES, DEFAULT_NEURON_RATES, DEFAULT_PRICE_TABLE (+40 more)

### Community 3 - "refreshProxyBuckets"
Cohesion: 0.14
Nodes (19): applySnapshot(), burnWindowFloor(), computeResetForSnapshot(), consumptionForRows(), errors429ForBucket(), handleProxyCompletion(), projectAccountIds(), queryLogs() (+11 more)

### Community 4 - "ProviderDetail.tsx"
Cohesion: 0.16
Nodes (28): BurnRateSparkline(), Props, RISK_HEX, DemoBadge(), RiskBadge(), Tag(), TelemetryBadge(), MeterBar() (+20 more)

### Community 5 - "web/package.json"
Cohesion: 0.09
Nodes (29): dependencies, react@^19.3.1, react-dom@^19.3.1, react-router-dom@^7.18.8, devDependencies, tailwindcss@^4.3.5, @tailwindcss/vite@^4.3.5, @types/react@^19.3.4 (+21 more)

### Community 6 - "poller/index.ts"
Cohesion: 0.15
Nodes (25): getDb(), flushQueuedAlerts(), notifyTelemetryDirty(), pruneOldData(), recordSnapshots(), reportPollerProblem(), resolvePollerProblems(), getPollerState() (+17 more)

### Community 7 - "Alerts.tsx"
Cohesion: 0.11
Nodes (22): SeverityBadge(), toggleEnabled(), del(), patch(), notificationPermission(), requestNotificationPermission(), Alerts(), addRule() (+14 more)

### Community 8 - "post"
Cohesion: 0.11
Nodes (22): AddProviderModal(), buildPayload(), extractBalance(), pickAdapter(), save(), verify(), CATEGORY_LABELS, defaultForField() (+14 more)

### Community 9 - "quotawatch"
Cohesion: 0.08
Nodes (25): HOST, NODE_ENV, PORT, QUOTAWATCH_DATA_DIR, QUOTAWATCH_DB_PATH, QUOTAWATCH_DEV_BYPASS, QUOTAWATCH_WEB_DIST, interval (+17 more)

### Community 10 - "store.tsx"
Cohesion: 0.18
Nodes (17): showBrowserNotification(), openStream(), StreamHandlers, AppContext, AppContextValue, AppProvider(), ToastItem, AlertEvent (+9 more)

### Community 11 - "package.json"
Cohesion: 0.10
Nodes (21): description, devDependencies, concurrently@^9.1.2, engines, node, name, private, scripts (+13 more)

### Community 12 - "with"
Cohesion: 0.06
Nodes (34): GH_TOKEN, name, needs, runs-on, steps, timeout-minutes, name, runs-on (+26 more)

### Community 13 - "server/package.json"
Cohesion: 0.07
Nodes (37): dependencies, drizzle-orm@^0.45.4, fastify@^5.12.10, @fastify/cookie@^11.1.6, @fastify/static@^11.0.0, nodemailer@^10.6.10, devDependencies, tsup@^9.0.0 (+29 more)

### Community 14 - "analyze"
Cohesion: 0.08
Nodes (23): name, runs-on, steps, timeout-minutes, jobs, analyze, name, on (+15 more)

### Community 15 - "outbound.ts"
Cohesion: 0.19
Nodes (13): AlertMessage, ChannelResult, DispatchResult, escapeHtml(), RaiseAlertContext, allowPrivateOutbound(), assertSafeHost(), assertSafeOutboundUrl() (+5 more)

### Community 16 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+9 more)

### Community 17 - "evaluator.ts"
Cohesion: 0.12
Nodes (25): canFire(), cooldownKey(), inQuietHours(), is429Spike(), localMinutes(), parseHHMM(), QuietHoursConfig, quietHoursEnd() (+17 more)

### Community 18 - "windows.ts"
Cohesion: 0.28
Nodes (12): windowStartFor(), currentMonthlyCycleStart(), nextMidnightInZone(), nextMondayUtc(), nextMonthlyCycleReset(), nextResetAt(), nextUtcMidnight(), ResetContext (+4 more)

### Community 19 - "App.tsx"
Cohesion: 0.27
Nodes (9): App(), Shell(), Layout(), NAV, severityStyle(), useApp(), Login(), react (+1 more)

### Community 20 - "format.ts"
Cohesion: 0.21
Nodes (12): fmtCompact(), fmtDateTime(), fmtTime(), fmtUsd(), fmtUtcClock(), pad(), RISK_STYLES, statusChip() (+4 more)

### Community 21 - "compilerOptions"
Cohesion: 0.13
Nodes (14): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, lib, module, moduleResolution, noEmit, noUncheckedIndexedAccess (+6 more)

### Community 22 - "api.ts"
Cohesion: 0.26
Nodes (7): api(), ApiError, get(), fmtNumber(), CostEstimator(), findPrice(), PriceEntry

### Community 23 - "ProviderDetail"
Cohesion: 0.24
Nodes (10): ProviderDetail(), applyManualPercent(), bucketAction(), pollNow(), refreshAllData(), resetPresets(), saveBucket(), startEdit() (+2 more)

### Community 24 - "routes/settings.ts"
Cohesion: 0.16
Nodes (30): encryptJson(), maskSecret(), clearDemo(), DEMO_LOGS, demoAccounts(), DemoAccountSpec, seedDemo(), ModelPrice (+22 more)

### Community 26 - "updates"
Cohesion: 0.10
Nodes (19): include, prefix, dependency-type, patterns, development, github-actions, production, dependency-type (+11 more)

### Community 27 - "db/index.ts"
Cohesion: 0.24
Nodes (9): closeDb(), getSqlite(), initDb(), resolveDbPath(), resolveAlert(), DEFAULT_ALERT_RULES, DefaultRule, ensureDefaults() (+1 more)

### Community 29 - "attributes"
Cohesion: 0.12
Nodes (16): description, label, options, placeholder, render, value, body, attributes (+8 more)

### Community 30 - "src/index.ts"
Cohesion: 0.12
Nodes (18): hashPassword(), app, cwd, db, port, proxyHandler, webDist, webDistCandidates (+10 more)

### Community 31 - "attributes"
Cohesion: 0.12
Nodes (15): description, label, placeholder, render, value, body, attributes, id (+7 more)

### Community 32 - "documentation.yml"
Cohesion: 0.13
Nodes (14): description, label, placeholder, value, body, attributes, id, type (+6 more)

### Community 33 - "feature_request.yml"
Cohesion: 0.13
Nodes (14): description, label, options, value, body, attributes, id, type (+6 more)

### Community 34 - "auth.ts"
Cohesion: 0.20
Nodes (16): bodyJson(), HttpError, isLoopbackRequest(), Attempt, attempts, clearThrottle(), isThrottled(), prune() (+8 more)

### Community 35 - "contact_links"
Cohesion: 0.33
Nodes (5): blank_issues_enabled, contact_links, about, name, url

### Community 37 - "migrate.ts"
Cohesion: 0.08
Nodes (29): better-sqlite3@^13.2.0, addColumnIfMissing(), BASE_TABLES, hasColumn(), hasTable(), LATEST_SCHEMA_VERSION, migrate(), MigrateResult (+21 more)

### Community 38 - "accounts.ts"
Cohesion: 0.19
Nodes (22): decryptJson(), accountRowToLike(), bucketResetRule(), parseJson(), seedAccountBuckets(), asBool(), slugify(), extractJsonPath() (+14 more)

### Community 39 - "monitor.ts"
Cohesion: 0.09
Nodes (37): dispatchAlert(), isEmailConfigured(), sendEmail(), DemoBucketSpec, AlertEventRow, AlertRuleRow, AccountTelemetry, AlertRuleLite (+29 more)

### Community 40 - "vault.ts"
Cohesion: 0.38
Nodes (8): decryptString(), encryptString(), loadMasterKey(), maskSecrets(), resetVaultKeyCache(), signSession(), verifyPassword(), verifySession()

### Community 41 - "alerts.ts"
Cohesion: 0.17
Nodes (18): sendWebhook(), Db, asNumber(), publicEvent(), publicRule(), registerAlertRoutes(), VALID_RULE_TYPES, VALID_SCOPES (+10 more)

### Community 42 - "schema.ts"
Cohesion: 0.14
Nodes (13): alertEvents, alertRules, providerAccounts, QuotaBucketRow, quotaBuckets, RequestLogRow, requestLogs, settings (+5 more)

### Community 43 - "steps"
Cohesion: 0.27
Nodes (11): steps, steps, steps, steps, if, name, run, uses (+3 more)

### Community 45 - "check-secrets.mjs"
Cohesion: 0.22
Nodes (5): ALLOW_FILES, ALLOW_PREFIXES, findings, PATTERNS, SKIP_FILES

### Community 46 - "checks"
Cohesion: 0.25
Nodes (8): name, runs-on, strategy, timeout-minutes, checks, node, fail-fast, matrix

### Community 48 - "docker"
Cohesion: 0.40
Nodes (5): name, needs, runs-on, timeout-minutes, docker

### Community 49 - "on"
Cohesion: 0.40
Nodes (5): on, pull_request, push, workflow_dispatch, branches

### Community 50 - "secret-scan"
Cohesion: 0.50
Nodes (4): secret-scan, name, runs-on, timeout-minutes

## Knowledge Gaps
- **1 isolated node(s):** `RFC-3339`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 402 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `jobs` connect `ci.yml` to `checks`, `docker`, `secret-scan`?**
  _High betweenness centrality (0.027) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `createProxyHandler()` (e.g. with `.feed()` and `.finish()`) actually correct?**
  _`createProxyHandler()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-3339` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06296774193548386 - nodes in this community are weakly interconnected._
- **Why does `ConcurrencyTracker` connect `ConcurrencyTracker` to `handler.ts`?**
  _High betweenness centrality (0.016) - this node is a cross-community bridge._
- **Should `handler.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07071887784921099 - nodes in this community are weakly interconnected._
- **Why does `drizzle-orm` connect `db/index.ts` to `poller/index.ts`, `server/package.json`, `routes/settings.ts`, `src/index.ts`, `auth.ts`, `accounts.ts`, `monitor.ts`, `alerts.ts`, `schema.ts`?**
  _High betweenness centrality (0.016) - this node is a cross-community bridge._
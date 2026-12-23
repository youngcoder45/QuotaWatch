# Graph Report - quotawatch  (2026-12-23)

## Corpus Check
- 138 files · ~99,207 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .example 1, .tsbuildinfo 1)

## Summary
- 1119 nodes · 3003 edges · 48 communities (45 shown, 3 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 15 edges (avg confidence: 0.83)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `97623bb7`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- registry.ts
- ci.yml
- handler.ts
- alerts.ts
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
- refreshProxyBuckets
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
- src/index.ts
- attributes
- getSqlite
- attributes
- documentation.yml
- feature_request.yml
- db/index.ts
- contact_links
- migrate.ts
- accounts.ts
- monitor.ts
- schema.ts
- routes/ingest.ts
- steps
- check-secrets.mjs
- checks
- docker
- on
- secret-scan
- EventBus

## God Nodes (most connected - your core abstractions)
1. `getSqlite()` - 37 edges
2. `ProviderDetail()` - 35 edges
3. `registerAccountRoutes()` - 33 edges
4. `createProxyHandler()` - 29 edges
5. `post()` - 28 edges
6. `classifyGeneric()` - 27 edges
7. `evaluateAlerts()` - 26 edges
8. `buildTelemetry()` - 26 edges
9. `ProviderAdapter` - 25 edges
10. `ParsedLimitSignal` - 25 edges

## Surprising Connections (you probably didn't know these)
- `worker()` --calls--> `pollAccount()`  [EXTRACTED]
  apps/server/src/routes/accounts.ts → apps/server/src/poller/index.ts
- `TestContext` --references--> `Db`  [EXTRACTED]
  apps/server/test/helpers.ts → apps/server/src/db/index.ts
- `testConnection()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/ProviderDetail.tsx → apps/web/src/lib/api.ts
- `getDbForTests()` --calls--> `getDb()`  [EXTRACTED]
  apps/server/test/helpers.ts → apps/server/src/db/index.ts
- `addRule()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts

## Import Cycles
- None detected.

## Communities (48 total, 3 thin omitted)

### Community 0 - "registry.ts"
Cohesion: 0.06
Nodes (87): DemoBucketSpec, BucketTelemetry, agnes, anthropic, antigravity, PLANS, cloudflare, cohere (+79 more)

### Community 1 - "ci.yml"
Cohesion: 0.17
Nodes (11): name, runs-on, timeout-minutes, concurrency, cancel-in-progress, group, jobs, audit (+3 more)

### Community 2 - "handler.ts"
Cohesion: 0.08
Nodes (45): extractModelFromRequest(), extractModelFromResponse(), computeCostUsd(), DEFAULT_MODEL_PRICES, DEFAULT_NEURON_RATES, DEFAULT_PRICE_TABLE, estimateNeurons(), findModelPrice() (+37 more)

### Community 3 - "alerts.ts"
Cohesion: 0.12
Nodes (26): AlertMessage, ChannelResult, dispatchAlert(), DispatchResult, escapeHtml(), isEmailConfigured(), sendEmail(), sendWebhook() (+18 more)

### Community 4 - "ProviderDetail.tsx"
Cohesion: 0.16
Nodes (28): BurnRateSparkline(), Props, RISK_HEX, DemoBadge(), RiskBadge(), Tag(), TelemetryBadge(), MeterBar() (+20 more)

### Community 5 - "web/package.json"
Cohesion: 0.09
Nodes (29): dependencies, react@^19.3.1, react-dom@^19.3.1, react-router-dom@^7.18.8, devDependencies, tailwindcss@^4.3.5, @tailwindcss/vite@^4.3.5, @types/react@^19.3.4 (+21 more)

### Community 6 - "poller/index.ts"
Cohesion: 0.16
Nodes (23): getDb(), flushQueuedAlerts(), notifyTelemetryDirty(), pruneOldData(), recordSnapshots(), reportPollerProblem(), resolvePollerProblems(), getPollerState() (+15 more)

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
Nodes (36): dependencies, better-sqlite3@^13.2.0, drizzle-orm@^0.45.4, fastify@^5.12.10, @fastify/static@^11.0.0, nodemailer@^10.6.10, devDependencies, tsup@^9.0.0 (+28 more)

### Community 14 - "analyze"
Cohesion: 0.08
Nodes (23): name, runs-on, steps, timeout-minutes, jobs, analyze, name, on (+15 more)

### Community 15 - "refreshProxyBuckets"
Cohesion: 0.15
Nodes (17): is429Spike(), burnWindowFloor(), computeMetricsForBucket(), consumptionForRows(), errors429ForBucket(), projectAccountIds(), queryLogs(), rateFromLogs() (+9 more)

### Community 16 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+9 more)

### Community 17 - "evaluator.ts"
Cohesion: 0.18
Nodes (16): canFire(), cooldownKey(), inQuietHours(), localMinutes(), parseHHMM(), QuietHoursConfig, quietHoursEnd(), shouldAutoResolve() (+8 more)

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
Cohesion: 0.09
Nodes (58): decryptJson(), decryptString(), encryptJson(), encryptString(), hashPassword(), loadMasterKey(), maskSecret(), maskSecrets() (+50 more)

### Community 26 - "updates"
Cohesion: 0.10
Nodes (19): include, prefix, dependency-type, patterns, development, github-actions, production, dependency-type (+11 more)

### Community 27 - "src/index.ts"
Cohesion: 0.12
Nodes (18): @fastify/cookie@^11.1.6, app, cwd, db, port, proxyHandler, webDist, webDistCandidates (+10 more)

### Community 29 - "attributes"
Cohesion: 0.12
Nodes (16): description, label, options, placeholder, render, value, body, attributes (+8 more)

### Community 30 - "getSqlite"
Cohesion: 0.30
Nodes (13): getSqlite(), ProviderAccountRow, resolveAlert(), backfillProxyLogs(), amount(), ensureScope(), identifier(), ingestObservation() (+5 more)

### Community 31 - "attributes"
Cohesion: 0.12
Nodes (15): description, label, placeholder, render, value, body, attributes, id (+7 more)

### Community 32 - "documentation.yml"
Cohesion: 0.13
Nodes (14): description, label, placeholder, value, body, attributes, id, type (+6 more)

### Community 33 - "feature_request.yml"
Cohesion: 0.13
Nodes (14): description, label, options, value, body, attributes, id, type (+6 more)

### Community 34 - "db/index.ts"
Cohesion: 0.18
Nodes (15): closeDb(), initDb(), resolveDbPath(), DEFAULT_ALERT_RULES, DefaultRule, ensureDefaults(), installBodyParsers(), installErrorHandler() (+7 more)

### Community 35 - "contact_links"
Cohesion: 0.33
Nodes (5): blank_issues_enabled, contact_links, about, name, url

### Community 37 - "migrate.ts"
Cohesion: 0.08
Nodes (28): addColumnIfMissing(), BASE_TABLES, hasColumn(), hasTable(), LATEST_SCHEMA_VERSION, migrate(), MigrateResult, migrateV1() (+20 more)

### Community 38 - "accounts.ts"
Cohesion: 0.19
Nodes (21): accountRowToLike(), bucketResetRule(), parseJson(), seedAccountBuckets(), slugify(), extractJsonPath(), forgetAccount(), rescheduleAccount() (+13 more)

### Community 39 - "monitor.ts"
Cohesion: 0.09
Nodes (36): AlertEventRow, AlertRuleRow, AccountTelemetry, AlertRuleLite, applicableRules(), bucketLabel(), BucketMetricsEx, buildTelemetry() (+28 more)

### Community 40 - "schema.ts"
Cohesion: 0.14
Nodes (13): alertEvents, alertRules, providerAccounts, QuotaBucketRow, quotaBuckets, RequestLogRow, requestLogs, settings (+5 more)

### Community 42 - "routes/ingest.ts"
Cohesion: 0.17
Nodes (18): applySnapshot(), handleProxyCompletion(), signalToSnapshot(), Observation, preference, reconcileMetric(), reconcileScope(), Report (+10 more)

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
  These have ≤1 connection - possible missing edges. (Counts symbols only; 405 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `jobs` connect `ci.yml` to `checks`, `docker`, `secret-scan`?**
  _High betweenness centrality (0.023) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `createProxyHandler()` (e.g. with `.feed()` and `.finish()`) actually correct?**
  _`createProxyHandler()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-3339` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05989430416911333 - nodes in this community are weakly interconnected._
- **Why does `drizzle-orm` connect `routes/settings.ts` to `alerts.ts`, `poller/index.ts`, `server/package.json`, `src/index.ts`, `db/index.ts`, `accounts.ts`, `monitor.ts`, `schema.ts`, `routes/ingest.ts`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Should `handler.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07518796992481203 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `db/index.ts` to `registry.ts`, `handler.ts`, `alerts.ts`, `server/package.json`, `evaluator.ts`, `windows.ts`, `routes/settings.ts`, `getSqlite`, `migrate.ts`?**
  _High betweenness centrality (0.012) - this node is a cross-community bridge._
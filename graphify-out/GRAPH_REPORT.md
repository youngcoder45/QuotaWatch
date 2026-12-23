# Graph Report - quotawatch  (2026-12-23)

## Corpus Check
- 132 files · ~95,784 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .example 1, .tsbuildinfo 1)

## Summary
- 1104 nodes · 2866 edges · 51 communities (48 shown, 3 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 9 edges (avg confidence: 0.82)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `baf73f67`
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
- Db
- ingest.ts
- steps
- ref_node_fs
- check-secrets.mjs
- checks
- evaluateAlerts
- docker
- on
- secret-scan

## God Nodes (most connected - your core abstractions)
1. `ProviderDetail()` - 35 edges
2. `registerAccountRoutes()` - 33 edges
3. `createProxyHandler()` - 29 edges
4. `getSqlite()` - 29 edges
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
- `addRule()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `eventAction()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `ProxyCompletionPayload` --references--> `ProviderAccountRow`  [EXTRACTED]
  apps/server/src/proxy/handler.ts → apps/server/src/db/schema.ts

## Import Cycles
- None detected.

## Communities (51 total, 3 thin omitted)

### Community 0 - "registry.ts"
Cohesion: 0.06
Nodes (79): agnes, anthropic, antigravity, PLANS, cloudflare, cohere, bearer(), fetchJson() (+71 more)

### Community 1 - "ci.yml"
Cohesion: 0.17
Nodes (11): name, runs-on, timeout-minutes, concurrency, cancel-in-progress, group, jobs, audit (+3 more)

### Community 2 - "handler.ts"
Cohesion: 0.05
Nodes (60): alertEvents, alertRules, ProviderAccountRow, providerAccounts, QuotaBucketRow, quotaBuckets, RequestLogRow, requestLogs (+52 more)

### Community 3 - "alerts.ts"
Cohesion: 0.11
Nodes (28): AlertMessage, ChannelResult, dispatchAlert(), DispatchResult, escapeHtml(), isEmailConfigured(), sendEmail(), sendWebhook() (+20 more)

### Community 4 - "ProviderDetail.tsx"
Cohesion: 0.16
Nodes (28): BurnRateSparkline(), Props, RISK_HEX, DemoBadge(), RiskBadge(), Tag(), TelemetryBadge(), MeterBar() (+20 more)

### Community 5 - "web/package.json"
Cohesion: 0.09
Nodes (29): dependencies, react@^19.3.1, react-dom@^19.3.1, react-router-dom@^7.18.8, devDependencies, tailwindcss@^4.3.5, @tailwindcss/vite@^4.3.5, @types/react@^19.3.4 (+21 more)

### Community 6 - "poller/index.ts"
Cohesion: 0.15
Nodes (24): getDb(), flushQueuedAlerts(), notifyTelemetryDirty(), pruneOldData(), recordSnapshots(), reportPollerProblem(), resolvePollerProblems(), getPollerState() (+16 more)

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

### Community 15 - "refreshProxyBuckets"
Cohesion: 0.13
Nodes (19): applySnapshot(), burnWindowFloor(), computeResetForSnapshot(), consumptionForRows(), errors429ForBucket(), handleProxyCompletion(), projectAccountIds(), queryLogs() (+11 more)

### Community 16 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+9 more)

### Community 17 - "evaluator.ts"
Cohesion: 0.17
Nodes (17): canFire(), cooldownKey(), inQuietHours(), is429Spike(), localMinutes(), parseHHMM(), QuietHoursConfig, quietHoursEnd() (+9 more)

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
Cohesion: 0.15
Nodes (33): decryptJson(), decryptString(), encryptJson(), verifyPassword(), clearDemo(), DEMO_LOGS, demoAccounts(), DemoAccountSpec (+25 more)

### Community 26 - "updates"
Cohesion: 0.10
Nodes (19): include, prefix, dependency-type, patterns, development, github-actions, production, dependency-type (+11 more)

### Community 27 - "db/index.ts"
Cohesion: 0.27
Nodes (7): closeDb(), initDb(), resolveDbPath(), DEFAULT_ALERT_RULES, DefaultRule, ensureDefaults(), drizzle-orm

### Community 29 - "attributes"
Cohesion: 0.12
Nodes (16): description, label, options, placeholder, render, value, body, attributes (+8 more)

### Community 30 - "src/index.ts"
Cohesion: 0.15
Nodes (14): app, cwd, db, port, proxyHandler, webDist, webDistCandidates, installBodyParsers() (+6 more)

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
Cohesion: 0.19
Nodes (17): hashPassword(), safeEqual(), hasProxyHeaders(), isLoopbackRequest(), Attempt, attempts, isThrottled(), prune() (+9 more)

### Community 35 - "contact_links"
Cohesion: 0.33
Nodes (5): blank_issues_enabled, contact_links, about, name, url

### Community 37 - "migrate.ts"
Cohesion: 0.09
Nodes (25): better-sqlite3@^13.2.0, addColumnIfMissing(), BASE_TABLES, hasColumn(), hasTable(), LATEST_SCHEMA_VERSION, migrate(), MigrateResult (+17 more)

### Community 38 - "accounts.ts"
Cohesion: 0.20
Nodes (21): accountRowToLike(), bucketResetRule(), parseJson(), seedAccountBuckets(), slugify(), extractJsonPath(), forgetAccount(), rescheduleAccount() (+13 more)

### Community 39 - "monitor.ts"
Cohesion: 0.11
Nodes (30): DemoBucketSpec, AlertEventRow, AlertRuleRow, AccountTelemetry, AlertRuleLite, bucketLabel(), BucketMetricsEx, BucketTelemetry (+22 more)

### Community 40 - "vault.ts"
Cohesion: 0.25
Nodes (11): encryptString(), loadMasterKey(), maskSecret(), maskSecrets(), resetVaultKeyCache(), signSession(), verifySession(), redactConfigForClient() (+3 more)

### Community 41 - "Db"
Cohesion: 0.21
Nodes (13): Db, emitTelemetryNow(), bus, BusClient, asNumber(), requireAuth(), buildFilters(), csvEscape() (+5 more)

### Community 42 - "ingest.ts"
Cohesion: 0.26
Nodes (12): HttpError, amount(), ensureScope(), identifier(), ingestObservation(), ingestReport(), mintCollectorToken(), tokenHash() (+4 more)

### Community 43 - "steps"
Cohesion: 0.27
Nodes (11): steps, steps, steps, steps, if, name, run, uses (+3 more)

### Community 44 - "ref_node_fs"
Cohesion: 0.28
Nodes (5): args, clear, db, applyEnvFile(), loadEnv()

### Community 45 - "check-secrets.mjs"
Cohesion: 0.22
Nodes (5): ALLOW_FILES, ALLOW_PREFIXES, findings, PATTERNS, SKIP_FILES

### Community 46 - "checks"
Cohesion: 0.25
Nodes (8): name, runs-on, strategy, timeout-minutes, checks, node, fail-fast, matrix

### Community 47 - "evaluateAlerts"
Cohesion: 0.31
Nodes (8): applicableRules(), cacheHitStats(), clearManualResolve(), evaluateAlerts(), formatNumber(), pickThresholdRules(), scopeRank(), formatDuration()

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
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `createProxyHandler()` (e.g. with `.feed()` and `.finish()`) actually correct?**
  _`createProxyHandler()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-3339` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06346708628376606 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `alerts.ts` to `registry.ts`, `handler.ts`, `server/package.json`, `evaluator.ts`, `windows.ts`, `db/index.ts`, `migrate.ts`, `vault.ts`?**
  _High betweenness centrality (0.015) - this node is a cross-community bridge._
- **Should `handler.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05289193302891933 - nodes in this community are weakly interconnected._
- **Why does `drizzle-orm` connect `db/index.ts` to `handler.ts`, `alerts.ts`, `poller/index.ts`, `server/package.json`, `routes/settings.ts`, `src/index.ts`, `auth.ts`, `accounts.ts`, `monitor.ts`?**
  _High betweenness centrality (0.013) - this node is a cross-community bridge._
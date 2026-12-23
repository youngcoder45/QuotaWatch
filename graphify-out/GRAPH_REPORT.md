# Graph Report - quotawatch  (2026-12-23)

## Corpus Check
- 136 files · ~97,516 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .example 1, .tsbuildinfo 1)

## Summary
- 1116 nodes · 2962 edges · 52 communities (49 shown, 3 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 11 edges (avg confidence: 0.82)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `b37618c1`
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
- outbound.ts
- updates
- src/index.ts
- attributes
- dependencies
- attributes
- documentation.yml
- feature_request.yml
- getSqlite
- contact_links
- logs.ts
- migrate.ts
- accounts.ts
- monitor.ts
- scripts
- evaluateAlerts
- routes/ingest.ts
- steps
- ConcurrencyTracker
- check-secrets.mjs
- checks
- predictor.ts
- docker
- on
- secret-scan
- EventBus

## God Nodes (most connected - your core abstractions)
1. `getSqlite()` - 36 edges
2. `ProviderDetail()` - 35 edges
3. `registerAccountRoutes()` - 33 edges
4. `createProxyHandler()` - 29 edges
5. `post()` - 28 edges
6. `classifyGeneric()` - 27 edges
7. `evaluateAlerts()` - 26 edges
8. `ParsedLimitSignal` - 25 edges
9. `ProviderAdapter` - 25 edges
10. `loadSettings()` - 25 edges

## Surprising Connections (you probably didn't know these)
- `TestContext` --references--> `Db`  [EXTRACTED]
  apps/server/test/helpers.ts → apps/server/src/db/index.ts
- `testConnection()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/ProviderDetail.tsx → apps/web/src/lib/api.ts
- `getDbForTests()` --calls--> `getDb()`  [EXTRACTED]
  apps/server/test/helpers.ts → apps/server/src/db/index.ts
- `addRule()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `eventAction()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts

## Import Cycles
- None detected.

## Communities (52 total, 3 thin omitted)

### Community 0 - "registry.ts"
Cohesion: 0.06
Nodes (85): DemoBucketSpec, agnes, anthropic, antigravity, PLANS, cloudflare, cohere, bearer() (+77 more)

### Community 1 - "ci.yml"
Cohesion: 0.17
Nodes (11): name, runs-on, timeout-minutes, concurrency, cancel-in-progress, group, jobs, audit (+3 more)

### Community 2 - "handler.ts"
Cohesion: 0.05
Nodes (58): alertEvents, alertRules, ProviderAccountRow, providerAccounts, QuotaBucketRow, quotaBuckets, RequestLogRow, requestLogs (+50 more)

### Community 3 - "alerts.ts"
Cohesion: 0.19
Nodes (18): AlertMessage, ChannelResult, dispatchAlert(), DispatchResult, escapeHtml(), isEmailConfigured(), sendEmail(), sendWebhook() (+10 more)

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
Cohesion: 0.13
Nodes (19): devDependencies, tsup@^9.0.0, tsx@^4.23.16, @types/better-sqlite3@^9.6.0, @types/node@^26.6.12, @types/nodemailer@^8.0.2, typescript@^7.1.2, vitest@^5.1.2 (+11 more)

### Community 14 - "analyze"
Cohesion: 0.08
Nodes (23): name, runs-on, steps, timeout-minutes, jobs, analyze, name, on (+15 more)

### Community 15 - "refreshProxyBuckets"
Cohesion: 0.16
Nodes (17): is429Spike(), burnWindowFloor(), computeMetricsForBucket(), consumptionForRows(), errors429ForBucket(), projectAccountIds(), queryLogs(), rateFromLogs() (+9 more)

### Community 16 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+9 more)

### Community 17 - "evaluator.ts"
Cohesion: 0.27
Nodes (11): canFire(), cooldownKey(), inQuietHours(), localMinutes(), parseHHMM(), QuietHoursConfig, quietHoursEnd(), shouldAutoResolve() (+3 more)

### Community 18 - "windows.ts"
Cohesion: 0.25
Nodes (13): computeResetForSnapshot(), windowStartFor(), currentMonthlyCycleStart(), nextMidnightInZone(), nextMondayUtc(), nextMonthlyCycleReset(), nextResetAt(), nextUtcMidnight() (+5 more)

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
Cohesion: 0.08
Nodes (61): decryptJson(), decryptString(), encryptJson(), encryptString(), hashPassword(), loadMasterKey(), maskSecret(), maskSecrets() (+53 more)

### Community 25 - "outbound.ts"
Cohesion: 0.25
Nodes (8): allowPrivateOutbound(), assertSafeHost(), assertSafeOutboundUrl(), isPrivateAddress(), OutboundUrlError, privateIpv4(), privateIpv6(), safeFetch()

### Community 26 - "updates"
Cohesion: 0.10
Nodes (19): include, prefix, dependency-type, patterns, development, github-actions, production, dependency-type (+11 more)

### Community 27 - "src/index.ts"
Cohesion: 0.11
Nodes (20): @fastify/cookie@^11.1.6, app, cwd, db, port, proxyHandler, webDist, webDistCandidates (+12 more)

### Community 29 - "attributes"
Cohesion: 0.12
Nodes (16): description, label, options, placeholder, render, value, body, attributes (+8 more)

### Community 30 - "dependencies"
Cohesion: 0.29
Nodes (7): dependencies, drizzle-orm@^0.45.4, fastify@^5.12.10, @fastify/static@^11.0.0, nodemailer@^10.6.10, @fastify/static, nodemailer

### Community 31 - "attributes"
Cohesion: 0.12
Nodes (15): description, label, placeholder, render, value, body, attributes, id (+7 more)

### Community 32 - "documentation.yml"
Cohesion: 0.13
Nodes (14): description, label, placeholder, value, body, attributes, id, type (+6 more)

### Community 33 - "feature_request.yml"
Cohesion: 0.13
Nodes (14): description, label, options, value, body, attributes, id, type (+6 more)

### Community 34 - "getSqlite"
Cohesion: 0.29
Nodes (9): closeDb(), getSqlite(), initDb(), resolveDbPath(), resolveAlert(), event(), report(), drizzle-orm (+1 more)

### Community 35 - "contact_links"
Cohesion: 0.33
Nodes (5): blank_issues_enabled, contact_links, about, name, url

### Community 36 - "logs.ts"
Cohesion: 0.52
Nodes (6): asNumber(), buildFilters(), csvEscape(), LogFilters, mapLogRow(), registerLogRoutes()

### Community 37 - "migrate.ts"
Cohesion: 0.08
Nodes (29): better-sqlite3@^13.2.0, addColumnIfMissing(), BASE_TABLES, hasColumn(), hasTable(), LATEST_SCHEMA_VERSION, migrate(), MigrateResult (+21 more)

### Community 38 - "accounts.ts"
Cohesion: 0.19
Nodes (22): accountRowToLike(), bucketResetRule(), parseJson(), seedAccountBuckets(), slugify(), extractJsonPath(), forgetAccount(), rescheduleAccount() (+14 more)

### Community 39 - "monitor.ts"
Cohesion: 0.12
Nodes (26): AlertEventRow, AlertRuleRow, AccountTelemetry, AlertRuleLite, bucketLabel(), BucketTelemetry, buildTelemetry(), emitTelemetryNow() (+18 more)

### Community 40 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, seed, seed:clear-demo, seed:demo, start, test (+1 more)

### Community 41 - "evaluateAlerts"
Cohesion: 0.31
Nodes (8): applicableRules(), cacheHitStats(), clearManualResolve(), evaluateAlerts(), formatNumber(), pickThresholdRules(), scopeRank(), formatDuration()

### Community 42 - "routes/ingest.ts"
Cohesion: 0.17
Nodes (23): applySnapshot(), handleProxyCompletion(), signalToSnapshot(), Observation, preference, reconcileMetric(), reconcileScope(), Report (+15 more)

### Community 43 - "steps"
Cohesion: 0.27
Nodes (11): steps, steps, steps, steps, if, name, run, uses (+3 more)

### Community 45 - "check-secrets.mjs"
Cohesion: 0.22
Nodes (5): ALLOW_FILES, ALLOW_PREFIXES, findings, PATTERNS, SKIP_FILES

### Community 46 - "checks"
Cohesion: 0.25
Nodes (8): name, runs-on, strategy, timeout-minutes, checks, node, fail-fast, matrix

### Community 47 - "predictor.ts"
Cohesion: 0.29
Nodes (7): BucketMetricsEx, BucketMetrics, BucketMetricsInput, computeBucketMetrics(), exhaustionSortKey(), isFiniteNumber(), RISK_ORDER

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
  These have ≤1 connection - possible missing edges. (Counts symbols only; 406 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `jobs` connect `ci.yml` to `checks`, `docker`, `secret-scan`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `createProxyHandler()` (e.g. with `.feed()` and `.finish()`) actually correct?**
  _`createProxyHandler()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-3339` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05986881335718545 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `getSqlite` to `registry.ts`, `handler.ts`, `server/package.json`, `evaluator.ts`, `windows.ts`, `routes/settings.ts`, `outbound.ts`, `src/index.ts`, `migrate.ts`?**
  _High betweenness centrality (0.019) - this node is a cross-community bridge._
- **Should `handler.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05472837022132797 - nodes in this community are weakly interconnected._
- **Why does `EventBus` connect `EventBus` to `monitor.ts`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
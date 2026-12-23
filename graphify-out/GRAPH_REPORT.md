# Graph Report - quotawatch  (2026-12-24)

## Corpus Check
- 146 files · ~104,923 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .example 1, .tsbuildinfo 1)

## Summary
- 1144 nodes · 3093 edges · 49 communities (46 shown, 3 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 13 edges (avg confidence: 0.83)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `0a606b34`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- registry.ts
- ci.yml
- handler.ts
- alerts.ts
- ProviderDetail.tsx
- web/package.json
- Settings
- Alerts.tsx
- post
- quotawatch
- store.tsx
- package.json
- with
- server/package.json
- analyze
- monitor.ts
- compilerOptions
- ConcurrencyTracker
- BurnRateSparkline.tsx
- post
- windows.ts
- compilerOptions
- predictor.ts
- ProviderDetail
- accounts.ts
- evaluator.ts
- updates
- evaluateAlerts
- attributes
- db/index.ts
- attributes
- documentation.yml
- feature_request.yml
- refreshProxyBuckets
- contact_links
- telemetry/ingest.ts
- migrate.ts
- getSqlite
- schema.ts
- ResetRule
- poller/index.ts
- steps
- check-secrets.mjs
- checks
- docker
- on
- secret-scan
- EventBus

## God Nodes (most connected - your core abstractions)
1. `getSqlite()` - 39 edges
2. `ProviderDetail()` - 37 edges
3. `registerAccountRoutes()` - 33 edges
4. `post()` - 31 edges
5. `createProxyHandler()` - 30 edges
6. `classifyGeneric()` - 27 edges
7. `buildTelemetry()` - 27 edges
8. `evaluateAlerts()` - 26 edges
9. `ProviderAdapter` - 25 edges
10. `ParsedLimitSignal` - 25 edges

## Surprising Connections (you probably didn't know these)
- `TestContext` --references--> `Db`  [EXTRACTED]
  apps/server/test/helpers.ts → apps/server/src/db/index.ts
- `getDbForTests()` --calls--> `getDb()`  [EXTRACTED]
  apps/server/test/helpers.ts → apps/server/src/db/index.ts
- `changePassword()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Settings.tsx → apps/web/src/lib/api.ts
- `setupOwner()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Settings.tsx → apps/web/src/lib/api.ts
- `addRule()` --calls--> `post()`  [EXTRACTED]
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
Nodes (48): extractModelFromRequest(), extractModelFromResponse(), computeCostUsd(), DEFAULT_MODEL_PRICES, DEFAULT_NEURON_RATES, DEFAULT_PRICE_TABLE, estimateNeurons(), findModelPrice() (+40 more)

### Community 3 - "alerts.ts"
Cohesion: 0.12
Nodes (24): AlertMessage, ChannelResult, dispatchAlert(), DispatchResult, escapeHtml(), isEmailConfigured(), sendEmail(), sendWebhook() (+16 more)

### Community 4 - "ProviderDetail.tsx"
Cohesion: 0.18
Nodes (30): AccountingValue(), BurnRateSparkline(), DemoBadge(), RiskBadge(), Tag(), TelemetryBadge(), MeterBar(), Props (+22 more)

### Community 5 - "web/package.json"
Cohesion: 0.09
Nodes (29): dependencies, react@^19.3.1, react-dom@^19.3.1, react-router-dom@^7.18.8, devDependencies, tailwindcss@^4.3.5, @tailwindcss/vite@^4.3.5, @types/react@^19.3.4 (+21 more)

### Community 6 - "Settings"
Cohesion: 0.24
Nodes (6): Settings(), changePassword(), downloadBlob(), exportEncrypted(), exportRedacted(), setupOwner()

### Community 7 - "Alerts.tsx"
Cohesion: 0.11
Nodes (23): SeverityBadge(), toggleEnabled(), del(), patch(), fmtDateTime(), notificationPermission(), requestNotificationPermission(), Alerts() (+15 more)

### Community 8 - "post"
Cohesion: 0.15
Nodes (19): AddProviderModal(), buildPayload(), extractBalance(), pickAdapter(), save(), verify(), CATEGORY_LABELS, defaultForField() (+11 more)

### Community 9 - "quotawatch"
Cohesion: 0.08
Nodes (25): HOST, NODE_ENV, PORT, QUOTAWATCH_DATA_DIR, QUOTAWATCH_DB_PATH, QUOTAWATCH_DEV_BYPASS, QUOTAWATCH_WEB_DIST, interval (+17 more)

### Community 10 - "store.tsx"
Cohesion: 0.17
Nodes (17): showBrowserNotification(), openStream(), StreamHandlers, AppContext, AppContextValue, AppProvider(), ToastItem, Accounting (+9 more)

### Community 11 - "package.json"
Cohesion: 0.10
Nodes (21): description, devDependencies, concurrently@^9.1.2, engines, node, name, private, scripts (+13 more)

### Community 12 - "with"
Cohesion: 0.06
Nodes (34): GH_TOKEN, name, needs, runs-on, steps, timeout-minutes, name, runs-on (+26 more)

### Community 13 - "server/package.json"
Cohesion: 0.06
Nodes (38): dependencies, better-sqlite3@^13.2.0, drizzle-orm@^0.45.4, fastify@^5.12.10, @fastify/cookie@^11.1.6, @fastify/static@^11.0.0, nodemailer@^10.6.10, devDependencies (+30 more)

### Community 14 - "analyze"
Cohesion: 0.08
Nodes (23): name, runs-on, steps, timeout-minutes, jobs, analyze, name, on (+15 more)

### Community 15 - "monitor.ts"
Cohesion: 0.12
Nodes (28): AlertRuleRow, is429Spike(), AlertRuleLite, bucketLabel(), buildTelemetry(), burnWindowFloor(), computeMetricsForBucket(), computeResetForSnapshot() (+20 more)

### Community 16 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+9 more)

### Community 19 - "post"
Cohesion: 0.11
Nodes (21): App(), Shell(), Layout(), NAV, api(), ApiError, get(), severityStyle() (+13 more)

### Community 20 - "windows.ts"
Cohesion: 0.28
Nodes (12): windowStartFor(), currentMonthlyCycleStart(), nextMidnightInZone(), nextMondayUtc(), nextMonthlyCycleReset(), nextResetAt(), nextUtcMidnight(), ResetContext (+4 more)

### Community 21 - "compilerOptions"
Cohesion: 0.13
Nodes (14): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, lib, module, moduleResolution, noEmit, noUncheckedIndexedAccess (+6 more)

### Community 22 - "predictor.ts"
Cohesion: 0.18
Nodes (11): AlertEventRow, AccountTelemetry, BucketMetricsEx, TelemetrySnapshot, BucketMetrics, BucketMetricsInput, computeBucketMetrics(), exhaustionSortKey() (+3 more)

### Community 23 - "ProviderDetail"
Cohesion: 0.17
Nodes (14): fmtTime(), fmtUtcClock(), pad(), buildSnippets(), ProviderDetail(), applyManualPercent(), bucketAction(), pollNow() (+6 more)

### Community 24 - "accounts.ts"
Cohesion: 0.05
Nodes (99): decryptJson(), decryptString(), encryptJson(), encryptString(), loadMasterKey(), maskSecret(), maskSecrets(), resetVaultKeyCache() (+91 more)

### Community 25 - "evaluator.ts"
Cohesion: 0.29
Nodes (10): canFire(), cooldownKey(), inQuietHours(), localMinutes(), parseHHMM(), QuietHoursConfig, quietHoursEnd(), shouldAutoResolve() (+2 more)

### Community 26 - "updates"
Cohesion: 0.10
Nodes (19): include, prefix, dependency-type, patterns, development, github-actions, production, dependency-type (+11 more)

### Community 27 - "evaluateAlerts"
Cohesion: 0.31
Nodes (8): applicableRules(), cacheHitStats(), clearManualResolve(), evaluateAlerts(), formatNumber(), pickThresholdRules(), scopeRank(), formatDuration()

### Community 29 - "attributes"
Cohesion: 0.12
Nodes (16): description, label, options, placeholder, render, value, body, attributes (+8 more)

### Community 30 - "db/index.ts"
Cohesion: 0.19
Nodes (13): hashPassword(), closeDb(), initDb(), resolveDbPath(), ensureDefaults(), installBodyParsers(), installErrorHandler(), installSecurityHooks() (+5 more)

### Community 31 - "attributes"
Cohesion: 0.12
Nodes (15): description, label, placeholder, render, value, body, attributes, id (+7 more)

### Community 32 - "documentation.yml"
Cohesion: 0.13
Nodes (14): description, label, placeholder, value, body, attributes, id, type (+6 more)

### Community 33 - "feature_request.yml"
Cohesion: 0.13
Nodes (14): description, label, options, value, body, attributes, id, type (+6 more)

### Community 34 - "refreshProxyBuckets"
Cohesion: 0.15
Nodes (15): consumptionForRows(), rawMetaOf(), refreshProxyBuckets(), logsSince(), tokensForBucket(), updateBucketRow(), Observation, preference (+7 more)

### Community 35 - "contact_links"
Cohesion: 0.33
Nodes (5): blank_issues_enabled, contact_links, about, name, url

### Community 36 - "telemetry/ingest.ts"
Cohesion: 0.34
Nodes (11): ProviderAccountRow, backfillProxyLogs(), amount(), ensureScope(), identifier(), ingestObservation(), ingestReport(), event() (+3 more)

### Community 37 - "migrate.ts"
Cohesion: 0.06
Nodes (33): addColumnIfMissing(), BASE_TABLES, hasColumn(), hasTable(), LATEST_SCHEMA_VERSION, migrate(), MigrateResult, migrateV1() (+25 more)

### Community 38 - "getSqlite"
Cohesion: 0.32
Nodes (11): getSqlite(), applySnapshot(), handleProxyCompletion(), raiseAlert(), resolveAlert(), signalToSnapshot(), reconcileScope(), HttpError (+3 more)

### Community 39 - "schema.ts"
Cohesion: 0.14
Nodes (13): alertEvents, alertRules, providerAccounts, QuotaBucketRow, quotaBuckets, RequestLogRow, requestLogs, settings (+5 more)

### Community 40 - "ResetRule"
Cohesion: 0.43
Nodes (7): DemoBucketSpec, BucketTelemetry, CustomBucketConfig, BucketKind, ResetRule, TelemetryMode, WindowKind

### Community 42 - "poller/index.ts"
Cohesion: 0.14
Nodes (26): getDb(), flushQueuedAlerts(), notifyTelemetryDirty(), pruneOldData(), recordSnapshots(), reportPollerProblem(), resolvePollerProblems(), runDigestIfDue() (+18 more)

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

### Community 51 - "EventBus"
Cohesion: 0.25
Nodes (3): bus, BusClient, EventBus

## Knowledge Gaps
- **1 isolated node(s):** `RFC-3339`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 413 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `jobs` connect `ci.yml` to `checks`, `docker`, `secret-scan`?**
  _High betweenness centrality (0.033) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `createProxyHandler()` (e.g. with `.feed()` and `.finish()`) actually correct?**
  _`createProxyHandler()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-3339` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06322580645161291 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `telemetry/ingest.ts` to `registry.ts`, `handler.ts`, `alerts.ts`, `server/package.json`, `windows.ts`, `accounts.ts`, `evaluator.ts`, `db/index.ts`, `migrate.ts`, `getSqlite`?**
  _High betweenness centrality (0.018) - this node is a cross-community bridge._
- **Should `handler.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06994535519125683 - nodes in this community are weakly interconnected._
- **Why does `checks` connect `checks` to `ci.yml`, `steps`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
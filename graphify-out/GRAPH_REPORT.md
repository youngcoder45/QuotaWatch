# Graph Report - quotawatch  (2026-12-23)

## Corpus Check
- 142 files · ~101,705 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .example 1, .tsbuildinfo 1)

## Summary
- 1136 nodes · 3040 edges · 47 communities (46 shown, 1 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 13 edges (avg confidence: 0.83)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `486793b3`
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
- post
- format.ts
- compilerOptions
- src/index.ts
- ProviderDetail
- routes/settings.ts
- schema.ts
- updates
- evaluateAlerts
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
- routes/ingest.ts
- steps
- check-secrets.mjs
- checks
- docker
- on
- secret-scan
- buildTelemetry

## God Nodes (most connected - your core abstractions)
1. `getSqlite()` - 37 edges
2. `ProviderDetail()` - 36 edges
3. `registerAccountRoutes()` - 33 edges
4. `createProxyHandler()` - 29 edges
5. `post()` - 28 edges
6. `classifyGeneric()` - 27 edges
7. `buildTelemetry()` - 26 edges
8. `evaluateAlerts()` - 26 edges
9. `ProviderAdapter` - 25 edges
10. `ParsedLimitSignal` - 25 edges

## Surprising Connections (you probably didn't know these)
- `TestContext` --references--> `Db`  [EXTRACTED]
  apps/server/test/helpers.ts → apps/server/src/db/index.ts
- `extractBalance()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/components/AddProviderModal.tsx → apps/web/src/lib/api.ts
- `toggleEnabled()` --calls--> `patch()`  [EXTRACTED]
  apps/web/src/components/ProviderCard.tsx → apps/web/src/lib/api.ts
- `saveChannels()` --calls--> `patch()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `toggleRule()` --calls--> `patch()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts

## Import Cycles
- None detected.

## Communities (47 total, 1 thin omitted)

### Community 0 - "registry.ts"
Cohesion: 0.06
Nodes (87): DemoBucketSpec, BucketTelemetry, agnes, anthropic, antigravity, PLANS, cloudflare, cohere (+79 more)

### Community 1 - "ci.yml"
Cohesion: 0.17
Nodes (11): name, runs-on, timeout-minutes, concurrency, cancel-in-progress, group, jobs, audit (+3 more)

### Community 2 - "handler.ts"
Cohesion: 0.06
Nodes (45): extractModelFromRequest(), extractModelFromResponse(), computeCostUsd(), DEFAULT_MODEL_PRICES, DEFAULT_NEURON_RATES, DEFAULT_PRICE_TABLE, estimateNeurons(), findModelPrice() (+37 more)

### Community 3 - "alerts.ts"
Cohesion: 0.12
Nodes (26): AlertMessage, ChannelResult, dispatchAlert(), DispatchResult, escapeHtml(), isEmailConfigured(), sendEmail(), sendWebhook() (+18 more)

### Community 4 - "ProviderDetail.tsx"
Cohesion: 0.12
Nodes (35): AccountingValue(), BurnRateSparkline(), Props, RISK_HEX, DemoBadge(), RiskBadge(), SeverityBadge(), Tag() (+27 more)

### Community 5 - "web/package.json"
Cohesion: 0.09
Nodes (29): dependencies, react@^19.3.1, react-dom@^19.3.1, react-router-dom@^7.18.8, devDependencies, tailwindcss@^4.3.5, @tailwindcss/vite@^4.3.5, @types/react@^19.3.4 (+21 more)

### Community 6 - "poller/index.ts"
Cohesion: 0.12
Nodes (29): applySnapshot(), flushQueuedAlerts(), handleProxyCompletion(), notifyTelemetryDirty(), pruneOldData(), recordSnapshots(), refreshProxyBuckets(), logsSince() (+21 more)

### Community 7 - "Alerts.tsx"
Cohesion: 0.18
Nodes (13): del(), notificationPermission(), requestNotificationPermission(), Alerts(), deleteRule(), enableBrowser(), saveChannels(), toggleRule() (+5 more)

### Community 8 - "post"
Cohesion: 0.21
Nodes (13): AddProviderModal(), buildPayload(), extractBalance(), pickAdapter(), save(), verify(), CATEGORY_LABELS, defaultForField() (+5 more)

### Community 9 - "quotawatch"
Cohesion: 0.08
Nodes (25): HOST, NODE_ENV, PORT, QUOTAWATCH_DATA_DIR, QUOTAWATCH_DB_PATH, QUOTAWATCH_DEV_BYPASS, QUOTAWATCH_WEB_DIST, interval (+17 more)

### Community 10 - "store.tsx"
Cohesion: 0.16
Nodes (18): showBrowserNotification(), openStream(), StreamHandlers, AppContext, AppContextValue, AppProvider(), ToastItem, Accounting (+10 more)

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
Cohesion: 0.20
Nodes (14): is429Spike(), burnWindowFloor(), computeMetricsForBucket(), consumptionForRows(), errors429ForBucket(), projectAccountIds(), queryLogs(), rateFromLogs() (+6 more)

### Community 16 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+9 more)

### Community 17 - "evaluator.ts"
Cohesion: 0.18
Nodes (16): canFire(), cooldownKey(), inQuietHours(), localMinutes(), parseHHMM(), QuietHoursConfig, quietHoursEnd(), shouldAutoResolve() (+8 more)

### Community 18 - "windows.ts"
Cohesion: 0.28
Nodes (12): windowStartFor(), currentMonthlyCycleStart(), nextMidnightInZone(), nextMondayUtc(), nextMonthlyCycleReset(), nextResetAt(), nextUtcMidnight(), ResetContext (+4 more)

### Community 19 - "post"
Cohesion: 0.10
Nodes (26): App(), Shell(), Layout(), logout(), NAV, api(), ApiError, get() (+18 more)

### Community 20 - "format.ts"
Cohesion: 0.21
Nodes (10): fmtDateTime(), fmtTime(), fmtUtcClock(), pad(), RISK_STYLES, statusChip(), EMPTY_FILTERS, ERROR_CLASSES (+2 more)

### Community 21 - "compilerOptions"
Cohesion: 0.13
Nodes (14): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, lib, module, moduleResolution, noEmit, noUncheckedIndexedAccess (+6 more)

### Community 22 - "src/index.ts"
Cohesion: 0.13
Nodes (11): @fastify/cookie@^11.1.6, app, cwd, db, port, proxyHandler, webDist, webDistCandidates (+3 more)

### Community 23 - "ProviderDetail"
Cohesion: 0.19
Nodes (15): patch(), fmtAgo(), fmtDuration(), keyTag(), ProviderDetail(), applyManualPercent(), bucketAction(), pollNow() (+7 more)

### Community 24 - "routes/settings.ts"
Cohesion: 0.08
Nodes (60): decryptJson(), decryptString(), encryptJson(), encryptString(), loadMasterKey(), maskSecret(), maskSecrets(), resetVaultKeyCache() (+52 more)

### Community 25 - "schema.ts"
Cohesion: 0.14
Nodes (13): alertEvents, alertRules, providerAccounts, QuotaBucketRow, quotaBuckets, RequestLogRow, requestLogs, settings (+5 more)

### Community 26 - "updates"
Cohesion: 0.10
Nodes (19): include, prefix, dependency-type, patterns, development, github-actions, production, dependency-type (+11 more)

### Community 27 - "evaluateAlerts"
Cohesion: 0.27
Nodes (9): applicableRules(), bucketLabel(), cacheHitStats(), clearManualResolve(), evaluateAlerts(), formatNumber(), pickThresholdRules(), scopeRank() (+1 more)

### Community 29 - "attributes"
Cohesion: 0.12
Nodes (16): description, label, options, placeholder, render, value, body, attributes (+8 more)

### Community 30 - "getSqlite"
Cohesion: 0.39
Nodes (8): getSqlite(), resolveAlert(), asNumber(), buildFilters(), csvEscape(), LogFilters, mapLogRow(), registerLogRoutes()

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
Nodes (17): hashPassword(), closeDb(), getDb(), initDb(), resolveDbPath(), DEFAULT_ALERT_RULES, DefaultRule, ensureDefaults() (+9 more)

### Community 35 - "contact_links"
Cohesion: 0.33
Nodes (5): blank_issues_enabled, contact_links, about, name, url

### Community 37 - "migrate.ts"
Cohesion: 0.06
Nodes (34): addColumnIfMissing(), BASE_TABLES, hasColumn(), hasTable(), LATEST_SCHEMA_VERSION, migrate(), MigrateResult, migrateV1() (+26 more)

### Community 38 - "accounts.ts"
Cohesion: 0.19
Nodes (21): accountRowToLike(), bucketResetRule(), parseJson(), seedAccountBuckets(), slugify(), extractJsonPath(), forgetAccount(), adapterCatalog() (+13 more)

### Community 39 - "monitor.ts"
Cohesion: 0.17
Nodes (15): AlertEventRow, AlertRuleRow, AccountTelemetry, AlertRuleLite, BucketMetricsEx, computeResetForSnapshot(), FIXED_WINDOW_KINDS, LogLite (+7 more)

### Community 42 - "routes/ingest.ts"
Cohesion: 0.15
Nodes (26): ProviderAccountRow, signalToSnapshot(), Observation, preference, reconcileMetric(), reconcileScope(), Report, bodyJson() (+18 more)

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

### Community 51 - "buildTelemetry"
Cohesion: 0.16
Nodes (10): buildTelemetry(), emitTelemetryNow(), isTighter(), metricsIsExhausting(), bus, BusClient, EventBus, isDeepSeekPeak() (+2 more)

## Knowledge Gaps
- **1 isolated node(s):** `RFC-3339`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 413 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `jobs` connect `ci.yml` to `checks`, `docker`, `secret-scan`?**
  _High betweenness centrality (0.039) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `createProxyHandler()` (e.g. with `.feed()` and `.finish()`) actually correct?**
  _`createProxyHandler()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-3339` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05910247513300949 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `db/index.ts` to `registry.ts`, `handler.ts`, `alerts.ts`, `server/package.json`, `evaluator.ts`, `windows.ts`, `routes/settings.ts`, `migrate.ts`, `routes/ingest.ts`?**
  _High betweenness centrality (0.018) - this node is a cross-community bridge._
- **Should `handler.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06201923076923077 - nodes in this community are weakly interconnected._
- **Why does `drizzle-orm` connect `routes/settings.ts` to `alerts.ts`, `poller/index.ts`, `server/package.json`, `src/index.ts`, `schema.ts`, `db/index.ts`, `accounts.ts`, `monitor.ts`, `routes/ingest.ts`?**
  _High betweenness centrality (0.016) - this node is a cross-community bridge._
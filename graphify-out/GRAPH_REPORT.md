# Graph Report - quotawatch  (2026-12-23)

## Corpus Check
- 145 files · ~102,551 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .example 1, .tsbuildinfo 1)

## Summary
- 1141 nodes · 3077 edges · 43 communities (41 shown, 2 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 16 edges (avg confidence: 0.83)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `a12d5d0a`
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
- monitor.ts
- compilerOptions
- evaluator.ts
- windows.ts
- post
- format.ts
- compilerOptions
- buildTelemetry
- ProviderDetail
- routes/settings.ts
- refreshProxyBuckets
- updates
- attributes
- attributes
- documentation.yml
- feature_request.yml
- contact_links
- migrate.ts
- accounts.ts
- src/index.ts
- steps
- check-secrets.mjs
- checks
- docker
- on
- secret-scan
- EventBus

## God Nodes (most connected - your core abstractions)
1. `getSqlite()` - 38 edges
2. `ProviderDetail()` - 36 edges
3. `registerAccountRoutes()` - 33 edges
4. `createProxyHandler()` - 30 edges
5. `post()` - 28 edges
6. `buildTelemetry()` - 27 edges
7. `classifyGeneric()` - 27 edges
8. `evaluateAlerts()` - 26 edges
9. `ProviderAdapter` - 25 edges
10. `ParsedLimitSignal` - 25 edges

## Surprising Connections (you probably didn't know these)
- `extractBalance()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/components/AddProviderModal.tsx → apps/web/src/lib/api.ts
- `toggleEnabled()` --calls--> `patch()`  [EXTRACTED]
  apps/web/src/components/ProviderCard.tsx → apps/web/src/lib/api.ts
- `saveChannels()` --calls--> `patch()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `toggleRule()` --calls--> `patch()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `remove()` --calls--> `del()`  [EXTRACTED]
  apps/web/src/pages/Providers.tsx → apps/web/src/lib/api.ts

## Import Cycles
- None detected.

## Communities (43 total, 2 thin omitted)

### Community 0 - "registry.ts"
Cohesion: 0.06
Nodes (87): DemoBucketSpec, BucketTelemetry, agnes, anthropic, antigravity, PLANS, cloudflare, cohere (+79 more)

### Community 1 - "ci.yml"
Cohesion: 0.17
Nodes (11): name, runs-on, timeout-minutes, concurrency, cancel-in-progress, group, jobs, audit (+3 more)

### Community 2 - "handler.ts"
Cohesion: 0.06
Nodes (48): extractModelFromRequest(), extractModelFromResponse(), computeCostUsd(), DEFAULT_MODEL_PRICES, DEFAULT_NEURON_RATES, DEFAULT_PRICE_TABLE, estimateNeurons(), findModelPrice() (+40 more)

### Community 3 - "alerts.ts"
Cohesion: 0.12
Nodes (25): AlertMessage, ChannelResult, dispatchAlert(), DispatchResult, escapeHtml(), isEmailConfigured(), sendEmail(), sendWebhook() (+17 more)

### Community 4 - "ProviderDetail.tsx"
Cohesion: 0.12
Nodes (35): AccountingValue(), BurnRateSparkline(), Props, RISK_HEX, DemoBadge(), RiskBadge(), SeverityBadge(), Tag() (+27 more)

### Community 5 - "web/package.json"
Cohesion: 0.09
Nodes (29): dependencies, react@^19.3.1, react-dom@^19.3.1, react-router-dom@^7.18.8, devDependencies, tailwindcss@^4.3.5, @tailwindcss/vite@^4.3.5, @types/react@^19.3.4 (+21 more)

### Community 6 - "poller/index.ts"
Cohesion: 0.15
Nodes (25): getDb(), flushQueuedAlerts(), notifyTelemetryDirty(), pruneOldData(), recordSnapshots(), reportPollerProblem(), runDigestIfDue(), getPollerState() (+17 more)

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

### Community 15 - "monitor.ts"
Cohesion: 0.10
Nodes (38): getSqlite(), AlertEventRow, AlertRuleRow, QuotaBucketRow, is429Spike(), AccountTelemetry, AlertRuleLite, applicableRules() (+30 more)

### Community 16 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+9 more)

### Community 17 - "evaluator.ts"
Cohesion: 0.14
Nodes (19): canFire(), cooldownKey(), inQuietHours(), localMinutes(), parseHHMM(), QuietHoursConfig, quietHoursEnd(), shouldAutoResolve() (+11 more)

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

### Community 22 - "buildTelemetry"
Cohesion: 0.23
Nodes (10): bucketLabel(), buildTelemetry(), emitTelemetryNow(), isTighter(), metricsIsExhausting(), bus, BusClient, isDeepSeekPeak() (+2 more)

### Community 23 - "ProviderDetail"
Cohesion: 0.19
Nodes (15): patch(), fmtAgo(), fmtDuration(), keyTag(), ProviderDetail(), applyManualPercent(), bucketAction(), pollNow() (+7 more)

### Community 24 - "routes/settings.ts"
Cohesion: 0.08
Nodes (59): decryptString(), encryptJson(), encryptString(), hashPassword(), loadMasterKey(), maskSecret(), resetVaultKeyCache(), safeEqual() (+51 more)

### Community 25 - "refreshProxyBuckets"
Cohesion: 0.28
Nodes (8): applySnapshot(), computeResetForSnapshot(), consumptionForRows(), handleProxyCompletion(), rawMetaOf(), refreshProxyBuckets(), tokensForBucket(), updateBucketRow()

### Community 26 - "updates"
Cohesion: 0.10
Nodes (19): include, prefix, dependency-type, patterns, development, github-actions, production, dependency-type (+11 more)

### Community 29 - "attributes"
Cohesion: 0.12
Nodes (16): description, label, options, placeholder, render, value, body, attributes (+8 more)

### Community 31 - "attributes"
Cohesion: 0.12
Nodes (15): description, label, placeholder, render, value, body, attributes, id (+7 more)

### Community 32 - "documentation.yml"
Cohesion: 0.13
Nodes (14): description, label, placeholder, value, body, attributes, id, type (+6 more)

### Community 33 - "feature_request.yml"
Cohesion: 0.13
Nodes (14): description, label, options, value, body, attributes, id, type (+6 more)

### Community 35 - "contact_links"
Cohesion: 0.33
Nodes (5): blank_issues_enabled, contact_links, about, name, url

### Community 37 - "migrate.ts"
Cohesion: 0.06
Nodes (34): addColumnIfMissing(), BASE_TABLES, hasColumn(), hasTable(), LATEST_SCHEMA_VERSION, migrate(), MigrateResult, migrateV1() (+26 more)

### Community 38 - "accounts.ts"
Cohesion: 0.18
Nodes (23): decryptJson(), maskSecrets(), accountRowToLike(), bucketResetRule(), parseJson(), seedAccountBuckets(), slugify(), extractJsonPath() (+15 more)

### Community 42 - "src/index.ts"
Cohesion: 0.06
Nodes (67): @fastify/cookie@^11.1.6, closeDb(), initDb(), resolveDbPath(), alertEvents, alertRules, ProviderAccountRow, providerAccounts (+59 more)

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
  These have ≤1 connection - possible missing edges. (Counts symbols only; 412 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `jobs` connect `ci.yml` to `checks`, `docker`, `secret-scan`?**
  _High betweenness centrality (0.036) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `createProxyHandler()` (e.g. with `.feed()` and `.finish()`) actually correct?**
  _`createProxyHandler()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-3339` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05910247513300949 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `src/index.ts` to `registry.ts`, `handler.ts`, `alerts.ts`, `server/package.json`, `evaluator.ts`, `windows.ts`, `routes/settings.ts`, `migrate.ts`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._
- **Should `handler.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.057971014492753624 - nodes in this community are weakly interconnected._
- **Why does `checks` connect `checks` to `ci.yml`, `steps`?**
  _High betweenness centrality (0.018) - this node is a cross-community bridge._
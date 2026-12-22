# Graph Report - quotawatch  (2026-12-22)

## Corpus Check
- 99 files · ~81,180 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .example 1, .tsbuildinfo 1)

## Summary
- 800 nodes · 2343 edges · 25 communities (24 shown, 1 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 7 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `893466ff`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- registry.ts
- routes/settings.ts
- handler.ts
- monitor.ts
- ProviderDetail.tsx
- web/package.json
- poller/index.ts
- Alerts.tsx
- post
- quotawatch
- store.tsx
- package.json
- schema.ts
- server/package.json
- accounts.ts
- src/index.ts
- compilerOptions
- evaluator.ts
- windows.ts
- App.tsx
- format.ts
- compilerOptions
- api.ts
- ProviderDetail

## God Nodes (most connected - your core abstractions)
1. `ProviderDetail()` - 35 edges
2. `registerAccountRoutes()` - 30 edges
3. `post()` - 28 edges
4. `classifyGeneric()` - 27 edges
5. `createProxyHandler()` - 26 edges
6. `ProviderAdapter` - 25 edges
7. `ParsedLimitSignal` - 25 edges
8. `evaluateAlerts()` - 23 edges
9. `NormalizedSnapshot` - 23 edges
10. `loadSettings()` - 23 edges

## Surprising Connections (you probably didn't know these)
- `testConnection()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/ProviderDetail.tsx → apps/web/src/lib/api.ts
- `addRule()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `eventAction()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `publicEvent()` --calls--> `parseJson()`  [EXTRACTED]
  apps/server/src/routes/alerts.ts → apps/server/src/engine/monitor.ts
- `publicRule()` --calls--> `parseJson()`  [EXTRACTED]
  apps/server/src/routes/alerts.ts → apps/server/src/engine/monitor.ts

## Import Cycles
- None detected.

## Communities (25 total, 1 thin omitted)

### Community 0 - "registry.ts"
Cohesion: 0.06
Nodes (85): DemoBucketSpec, BucketTelemetry, agnes, anthropic, antigravity, PLANS, cloudflare, cohere (+77 more)

### Community 1 - "routes/settings.ts"
Cohesion: 0.06
Nodes (84): better-sqlite3@^13.2.0, AlertMessage, ChannelResult, dispatchAlert(), DispatchResult, escapeHtml(), isEmailConfigured(), sendEmail() (+76 more)

### Community 2 - "handler.ts"
Cohesion: 0.06
Nodes (46): ProviderAccountRow, extractModelFromRequest(), extractModelFromResponse(), modelMatches(), computeCostUsd(), DEFAULT_MODEL_PRICES, DEFAULT_NEURON_RATES, DEFAULT_PRICE_TABLE (+38 more)

### Community 3 - "monitor.ts"
Cohesion: 0.11
Nodes (37): AlertEventRow, AccountTelemetry, applicableRules(), applySnapshot(), bucketLabel(), buildTelemetry(), cacheHitStats(), computeMetricsForBucket() (+29 more)

### Community 4 - "ProviderDetail.tsx"
Cohesion: 0.16
Nodes (28): BurnRateSparkline(), Props, RISK_HEX, DemoBadge(), RiskBadge(), Tag(), TelemetryBadge(), MeterBar() (+20 more)

### Community 5 - "web/package.json"
Cohesion: 0.09
Nodes (29): dependencies, react@^19.3.1, react-dom@^19.3.1, react-router-dom@^7.18.8, devDependencies, tailwindcss@^4.3.5, @tailwindcss/vite@^4.3.5, @types/react@^19.3.4 (+21 more)

### Community 6 - "poller/index.ts"
Cohesion: 0.16
Nodes (23): getDb(), notifyTelemetryDirty(), pruneOldData(), recordSnapshots(), refreshProxyBuckets(), reportPollerProblem(), updateBucketRow(), getPollerState() (+15 more)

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
Nodes (20): description, devDependencies, concurrently@^9.1.2, engines, node, name, private, scripts (+12 more)

### Community 12 - "schema.ts"
Cohesion: 0.09
Nodes (19): alertEvents, AlertRuleRow, alertRules, providerAccounts, QuotaBucketRow, quotaBuckets, RequestLogRow, requestLogs (+11 more)

### Community 13 - "server/package.json"
Cohesion: 0.06
Nodes (38): dependencies, drizzle-orm@^0.45.4, fastify@^5.12.10, @fastify/cookie@^11.1.6, @fastify/static@^11.0.0, nodemailer@^10.6.10, devDependencies, tsup@^9.0.0 (+30 more)

### Community 14 - "accounts.ts"
Cohesion: 0.22
Nodes (19): safeEqual(), accountRowToLike(), bucketResetRule(), parseJson(), seedAccountBuckets(), slugify(), extractJsonPath(), forgetAccount() (+11 more)

### Community 15 - "src/index.ts"
Cohesion: 0.07
Nodes (20): args, clear, db, app, cwd, db, port, proxyHandler (+12 more)

### Community 16 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+9 more)

### Community 17 - "evaluator.ts"
Cohesion: 0.15
Nodes (17): canFire(), cooldownKey(), inQuietHours(), is429Spike(), localMinutes(), parseHHMM(), QuietHoursConfig, shouldAutoResolve() (+9 more)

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

## Knowledge Gaps
- **1 isolated node(s):** `RFC-3339`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 247 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `drizzle-orm` connect `routes/settings.ts` to `monitor.ts`, `poller/index.ts`, `schema.ts`, `server/package.json`, `accounts.ts`, `src/index.ts`?**
  _High betweenness centrality (0.022) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `createProxyHandler()` (e.g. with `.feed()` and `.finish()`) actually correct?**
  _`createProxyHandler()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-3339` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06222222222222222 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `server/package.json` to `registry.ts`, `routes/settings.ts`, `handler.ts`, `evaluator.ts`, `windows.ts`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Should `routes/settings.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05893980233602875 - nodes in this community are weakly interconnected._
- **Why does `fastify` connect `routes/settings.ts` to `handler.ts`, `server/package.json`, `accounts.ts`, `src/index.ts`?**
  _High betweenness centrality (0.015) - this node is a cross-community bridge._
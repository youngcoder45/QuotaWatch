# Graph Report - quotawatch  (2026-12-22)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 799 nodes · 2343 edges · 29 communities (28 shown, 1 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 7 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `d33c1fa5`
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
- drizzle-orm
- antigravity-sync.mjs
- scripts
- events.ts

## God Nodes (most connected - your core abstractions)
1. `ProviderDetail()` - 35 edges
2. `registerAccountRoutes()` - 30 edges
3. `post()` - 28 edges
4. `classifyGeneric()` - 27 edges
5. `createProxyHandler()` - 26 edges
6. `ProviderAdapter` - 25 edges
7. `ParsedLimitSignal` - 25 edges
8. `NormalizedSnapshot` - 23 edges
9. `loadSettings()` - 23 edges
10. `useApp()` - 23 edges

## Surprising Connections (you probably didn't know these)
- `ParsedUsage` --inherits--> `UsageNumbers`  [EXTRACTED]
  apps/server/src/proxy/sse.ts → apps/server/src/providers/types.ts
- `testConnection()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/ProviderDetail.tsx → apps/web/src/lib/api.ts
- `addRule()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `eventAction()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `ProxyCompletionPayload` --references--> `ProviderAccountRow`  [EXTRACTED]
  apps/server/src/proxy/handler.ts → apps/server/src/db/schema.ts

## Import Cycles
- None detected.

## Communities (29 total, 1 thin omitted)

### Community 0 - "registry.ts"
Cohesion: 0.06
Nodes (90): DemoBucketSpec, BucketTelemetry, DEFAULT_MODEL_PRICES, DEFAULT_PRICE_TABLE, estimateNeurons(), extractJsonPath(), agnes, anthropic (+82 more)

### Community 1 - "routes/settings.ts"
Cohesion: 0.06
Nodes (85): AlertMessage, ChannelResult, dispatchAlert(), DispatchResult, escapeHtml(), isEmailConfigured(), sendEmail(), sendWebhook() (+77 more)

### Community 2 - "handler.ts"
Cohesion: 0.07
Nodes (43): ProviderAccountRow, extractModelFromRequest(), extractModelFromResponse(), modelMatches(), computeCostUsd(), findModelPrice(), ModelPrice, AppSettings (+35 more)

### Community 3 - "monitor.ts"
Cohesion: 0.11
Nodes (36): is429Spike(), applicableRules(), applySnapshot(), bucketLabel(), BucketMetricsEx, buildTelemetry(), cacheHitStats(), computeMetricsForBucket() (+28 more)

### Community 4 - "ProviderDetail.tsx"
Cohesion: 0.16
Nodes (28): BurnRateSparkline(), Props, RISK_HEX, DemoBadge(), RiskBadge(), Tag(), TelemetryBadge(), MeterBar() (+20 more)

### Community 5 - "web/package.json"
Cohesion: 0.08
Nodes (30): typescript@^7.1.2, dependencies, react@^19.3.1, react-dom@^19.3.1, react-router-dom@^7.18.8, devDependencies, tailwindcss@^4.3.5, @tailwindcss/vite@^4.3.5 (+22 more)

### Community 6 - "poller/index.ts"
Cohesion: 0.13
Nodes (24): getDb(), db, debugCohereUsage(), db, recordSnapshots(), refreshProxyBuckets(), updateBucketRow(), getPollerState() (+16 more)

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
Cohesion: 0.10
Nodes (19): AlertEventRow, alertEvents, AlertRuleRow, alertRules, providerAccounts, QuotaBucketRow, quotaBuckets, RequestLogRow (+11 more)

### Community 13 - "server/package.json"
Cohesion: 0.14
Nodes (18): devDependencies, tsup@^9.0.0, tsx@^4.23.16, @types/better-sqlite3@^9.6.0, @types/node@^26.6.12, @types/nodemailer@^8.0.2, vitest@^5.1.2, main (+10 more)

### Community 14 - "accounts.ts"
Cohesion: 0.25
Nodes (17): safeEqual(), accountRowToLike(), bucketResetRule(), parseJson(), seedAccountBuckets(), slugify(), forgetAccount(), rescheduleAccount() (+9 more)

### Community 15 - "src/index.ts"
Cohesion: 0.14
Nodes (12): args, clear, db, app, cwd, db, port, proxyHandler (+4 more)

### Community 16 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+9 more)

### Community 17 - "evaluator.ts"
Cohesion: 0.18
Nodes (14): canFire(), cooldownKey(), inQuietHours(), localMinutes(), parseHHMM(), QuietHoursConfig, shouldAutoResolve(), SpikeWindowStats (+6 more)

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

### Community 24 - "drizzle-orm"
Cohesion: 0.18
Nodes (11): dependencies, better-sqlite3@^13.2.0, drizzle-orm@^0.45.4, fastify@^5.12.10, @fastify/cookie@^11.1.6, @fastify/static@^11.0.0, nodemailer@^10.6.10, drizzle-orm (+3 more)

### Community 25 - "antigravity-sync.mjs"
Cohesion: 0.27
Nodes (5): buildPayload(), numberOrUndefined(), opts, readSnapshot(), syncOnce()

### Community 26 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, seed, seed:clear-demo, seed:demo, start, test (+1 more)

### Community 27 - "events.ts"
Cohesion: 0.25
Nodes (3): bus, BusClient, EventBus

## Knowledge Gaps
- **1 isolated node(s):** `RFC-3339`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 247 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `typescript` connect `web/package.json` to `server/package.json`?**
  _High betweenness centrality (0.327) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `createProxyHandler()` (e.g. with `.feed()` and `.finish()`) actually correct?**
  _`createProxyHandler()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-3339` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.0568269762299613 - nodes in this community are weakly interconnected._
- **Why does `react` connect `App.tsx` to `ProviderDetail.tsx`, `web/package.json`, `Alerts.tsx`, `post`, `store.tsx`, `format.ts`, `api.ts`?**
  _High betweenness centrality (0.173) - this node is a cross-community bridge._
- **Should `routes/settings.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05825242718446602 - nodes in this community are weakly interconnected._
- **Why does `drizzle-orm` connect `drizzle-orm` to `routes/settings.ts`, `monitor.ts`, `poller/index.ts`, `schema.ts`, `server/package.json`, `accounts.ts`, `src/index.ts`?**
  _High betweenness centrality (0.159) - this node is a cross-community bridge._
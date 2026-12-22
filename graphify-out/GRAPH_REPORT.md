# Graph Report - quotawatch  (2026-12-22)

## Corpus Check
- 111 files · ~83,267 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .example 1, .tsbuildinfo 1)

## Summary
- 805 nodes · 2361 edges · 32 communities (30 shown, 2 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 7 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `d2ee3065`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- registry.ts
- alerts.ts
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
- routes/settings.ts
- db/index.ts
- vault.ts
- auth.ts
- antigravity-sync.mjs
- stream.ts
- EventBus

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
- `testConnection()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/ProviderDetail.tsx → apps/web/src/lib/api.ts
- `addRule()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `eventAction()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `ProxyCompletionPayload` --references--> `ProviderAccountRow`  [EXTRACTED]
  apps/server/src/proxy/handler.ts → apps/server/src/db/schema.ts
- `Props` --references--> `BucketTelemetry`  [EXTRACTED]
  apps/web/src/components/MeterBar.tsx → apps/web/src/lib/types.ts

## Import Cycles
- None detected.

## Communities (32 total, 2 thin omitted)

### Community 0 - "registry.ts"
Cohesion: 0.06
Nodes (87): DemoBucketSpec, BucketTelemetry, agnes, anthropic, antigravity, PLANS, cloudflare, cohere (+79 more)

### Community 1 - "alerts.ts"
Cohesion: 0.15
Nodes (22): AlertMessage, ChannelResult, dispatchAlert(), DispatchResult, escapeHtml(), isEmailConfigured(), sendEmail(), sendWebhook() (+14 more)

### Community 2 - "handler.ts"
Cohesion: 0.06
Nodes (46): ProviderAccountRow, extractModelFromRequest(), extractModelFromResponse(), modelMatches(), computeCostUsd(), DEFAULT_MODEL_PRICES, DEFAULT_NEURON_RATES, DEFAULT_PRICE_TABLE (+38 more)

### Community 3 - "monitor.ts"
Cohesion: 0.10
Nodes (40): AlertEventRow, AlertRuleRow, AccountTelemetry, AlertRuleLite, applicableRules(), applySnapshot(), bucketLabel(), buildTelemetry() (+32 more)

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
Cohesion: 0.12
Nodes (14): alertEvents, alertRules, providerAccounts, QuotaBucketRow, quotaBuckets, RequestLogRow, requestLogs, settings (+6 more)

### Community 13 - "server/package.json"
Cohesion: 0.08
Nodes (28): devDependencies, tsup@^9.0.0, tsx@^4.23.16, @types/better-sqlite3@^9.6.0, @types/node@^26.6.12, @types/nodemailer@^8.0.2, typescript@^7.1.2, vitest@^5.1.2 (+20 more)

### Community 14 - "accounts.ts"
Cohesion: 0.16
Nodes (24): safeEqual(), db, debugCohereUsage(), accountRowToLike(), bucketResetRule(), parseJson(), seedAccountBuckets(), asBool() (+16 more)

### Community 15 - "src/index.ts"
Cohesion: 0.09
Nodes (23): dependencies, better-sqlite3@^13.2.0, drizzle-orm@^0.45.4, fastify@^5.12.10, @fastify/cookie@^11.1.6, @fastify/static@^11.0.0, nodemailer@^10.6.10, args (+15 more)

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

### Community 24 - "routes/settings.ts"
Cohesion: 0.23
Nodes (23): encryptJson(), clearDemo(), DEMO_LOGS, demoAccounts(), DemoAccountSpec, seedDemo(), getSqlite(), ModelPrice (+15 more)

### Community 25 - "db/index.ts"
Cohesion: 0.19
Nodes (11): closeDb(), Db, initDb(), resolveDbPath(), migrate(), MIGRATION_SQL, DEFAULT_ALERT_RULES, DefaultRule (+3 more)

### Community 26 - "vault.ts"
Cohesion: 0.35
Nodes (10): decryptJson(), decryptString(), encryptString(), hashPassword(), loadMasterKey(), maskSecret(), maskSecrets(), resetVaultKeyCache() (+2 more)

### Community 27 - "auth.ts"
Cohesion: 0.33
Nodes (11): verifyPassword(), isLoopbackIp(), AuthContext, bypassEnabled(), loginAttempts, readAuth(), recordFailedAttempt(), registerAuthRoutes() (+3 more)

### Community 29 - "antigravity-sync.mjs"
Cohesion: 0.24
Nodes (5): buildPayload(), numberOrUndefined(), opts, readSnapshot(), syncOnce()

### Community 30 - "stream.ts"
Cohesion: 0.47
Nodes (4): emitTelemetryNow(), bus, BusClient, registerStreamRoutes()

## Knowledge Gaps
- **1 isolated node(s):** `RFC-3339`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 251 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `drizzle-orm` connect `src/index.ts` to `alerts.ts`, `monitor.ts`, `poller/index.ts`, `schema.ts`, `server/package.json`, `accounts.ts`, `routes/settings.ts`, `db/index.ts`, `auth.ts`?**
  _High betweenness centrality (0.022) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `createProxyHandler()` (e.g. with `.feed()` and `.finish()`) actually correct?**
  _`createProxyHandler()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-3339` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05898681471200555 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `registry.ts` to `handler.ts`, `server/package.json`, `evaluator.ts`, `windows.ts`, `db/index.ts`, `vault.ts`?**
  _High betweenness centrality (0.018) - this node is a cross-community bridge._
- **Should `alerts.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.1452991452991453 - nodes in this community are weakly interconnected._
- **Why does `fastify` connect `alerts.ts` to `handler.ts`, `server/package.json`, `accounts.ts`, `src/index.ts`, `routes/settings.ts`, `auth.ts`, `stream.ts`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
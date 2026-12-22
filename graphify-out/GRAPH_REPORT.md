# Graph Report - quotawatch  (2026-12-22)

## Corpus Check
- 119 files · ~86,342 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .example 1, .tsbuildinfo 1)

## Summary
- 1002 nodes · 2550 edges · 37 communities (34 shown, 3 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 8 edges (avg confidence: 0.81)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `a898a427`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- registry.ts
- ci.yml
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
- with
- server/package.json
- analyze
- src/index.ts
- compilerOptions
- evaluator.ts
- windows.ts
- App.tsx
- format.ts
- compilerOptions
- api.ts
- ProviderDetail
- accounts.ts
- db/index.ts
- updates
- ConcurrencyTracker
- attributes
- stream.ts
- attributes
- documentation.yml
- feature_request.yml
- evaluateAlerts
- contact_links
- EventBus

## God Nodes (most connected - your core abstractions)
1. `ProviderDetail()` - 35 edges
2. `registerAccountRoutes()` - 30 edges
3. `post()` - 28 edges
4. `classifyGeneric()` - 27 edges
5. `createProxyHandler()` - 26 edges
6. `ParsedLimitSignal` - 25 edges
7. `ProviderAdapter` - 25 edges
8. `evaluateAlerts()` - 23 edges
9. `loadSettings()` - 23 edges
10. `NormalizedSnapshot` - 23 edges

## Surprising Connections (you probably didn't know these)
- `addRule()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `eventAction()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/Alerts.tsx → apps/web/src/lib/api.ts
- `testConnection()` --calls--> `post()`  [EXTRACTED]
  apps/web/src/pages/ProviderDetail.tsx → apps/web/src/lib/api.ts
- `runDigestIfDue()` --calls--> `isEmailConfigured()`  [EXTRACTED]
  apps/server/src/engine/monitor.ts → apps/server/src/alerts/dispatcher.ts
- `runDigestIfDue()` --calls--> `sendEmail()`  [EXTRACTED]
  apps/server/src/engine/monitor.ts → apps/server/src/alerts/dispatcher.ts

## Import Cycles
- None detected.

## Communities (37 total, 3 thin omitted)

### Community 0 - "registry.ts"
Cohesion: 0.06
Nodes (86): DemoBucketSpec, BucketTelemetry, agnes, anthropic, antigravity, PLANS, cloudflare, cohere (+78 more)

### Community 1 - "ci.yml"
Cohesion: 0.05
Nodes (44): name, runs-on, steps, timeout-minutes, name, runs-on, steps, strategy (+36 more)

### Community 2 - "handler.ts"
Cohesion: 0.06
Nodes (53): alertEvents, alertRules, ProviderAccountRow, providerAccounts, QuotaBucketRow, quotaBuckets, RequestLogRow, requestLogs (+45 more)

### Community 3 - "monitor.ts"
Cohesion: 0.12
Nodes (34): getSqlite(), AlertEventRow, AlertRuleRow, is429Spike(), AccountTelemetry, AlertRuleLite, bucketLabel(), BucketMetricsEx (+26 more)

### Community 4 - "ProviderDetail.tsx"
Cohesion: 0.16
Nodes (28): BurnRateSparkline(), Props, RISK_HEX, DemoBadge(), RiskBadge(), Tag(), TelemetryBadge(), MeterBar() (+20 more)

### Community 5 - "web/package.json"
Cohesion: 0.09
Nodes (29): dependencies, react@^19.3.1, react-dom@^19.3.1, react-router-dom@^7.18.8, devDependencies, tailwindcss@^4.3.5, @tailwindcss/vite@^4.3.5, @types/react@^19.3.4 (+21 more)

### Community 6 - "poller/index.ts"
Cohesion: 0.15
Nodes (24): getDb(), applySnapshot(), notifyTelemetryDirty(), pruneOldData(), recordSnapshots(), reportPollerProblem(), getPollerState(), PollerAccountState (+16 more)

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
Cohesion: 0.06
Nodes (38): dependencies, better-sqlite3@^13.2.0, drizzle-orm@^0.45.4, fastify@^5.12.10, @fastify/cookie@^11.1.6, @fastify/static@^11.0.0, nodemailer@^10.6.10, devDependencies (+30 more)

### Community 14 - "analyze"
Cohesion: 0.08
Nodes (23): name, runs-on, steps, timeout-minutes, jobs, analyze, name, on (+15 more)

### Community 15 - "src/index.ts"
Cohesion: 0.07
Nodes (22): args, clear, db, app, cwd, db, port, proxyHandler (+14 more)

### Community 16 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+9 more)

### Community 17 - "evaluator.ts"
Cohesion: 0.18
Nodes (14): canFire(), cooldownKey(), inQuietHours(), localMinutes(), parseHHMM(), QuietHoursConfig, shouldAutoResolve(), SpikeWindowStats (+6 more)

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

### Community 24 - "accounts.ts"
Cohesion: 0.06
Nodes (92): AlertMessage, ChannelResult, dispatchAlert(), DispatchResult, escapeHtml(), isEmailConfigured(), sendEmail(), sendWebhook() (+84 more)

### Community 25 - "db/index.ts"
Cohesion: 0.20
Nodes (10): closeDb(), initDb(), resolveDbPath(), migrate(), MIGRATION_SQL, DEFAULT_ALERT_RULES, DefaultRule, ensureDefaults() (+2 more)

### Community 26 - "updates"
Cohesion: 0.10
Nodes (19): include, prefix, dependency-type, patterns, development, github-actions, production, dependency-type (+11 more)

### Community 29 - "attributes"
Cohesion: 0.12
Nodes (16): description, label, options, placeholder, render, value, body, attributes (+8 more)

### Community 30 - "stream.ts"
Cohesion: 0.47
Nodes (4): emitTelemetryNow(), bus, BusClient, registerStreamRoutes()

### Community 31 - "attributes"
Cohesion: 0.12
Nodes (15): description, label, placeholder, render, value, body, attributes, id (+7 more)

### Community 32 - "documentation.yml"
Cohesion: 0.13
Nodes (14): description, label, placeholder, value, body, attributes, id, type (+6 more)

### Community 33 - "feature_request.yml"
Cohesion: 0.13
Nodes (14): description, label, options, value, body, attributes, id, type (+6 more)

### Community 34 - "evaluateAlerts"
Cohesion: 0.25
Nodes (11): applicableRules(), evaluateAlerts(), formatNumber(), handleProxyCompletion(), pickThresholdRules(), raiseAlert(), resolveAlert(), runDigestIfDue() (+3 more)

### Community 35 - "contact_links"
Cohesion: 0.33
Nodes (5): blank_issues_enabled, contact_links, about, name, url

## Knowledge Gaps
- **1 isolated node(s):** `RFC-3339`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 382 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `drizzle-orm` connect `accounts.ts` to `handler.ts`, `monitor.ts`, `poller/index.ts`, `server/package.json`, `src/index.ts`, `db/index.ts`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `createProxyHandler()` (e.g. with `.feed()` and `.finish()`) actually correct?**
  _`createProxyHandler()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-3339` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `registry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05942454492072813 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `db/index.ts` to `registry.ts`, `handler.ts`, `server/package.json`, `evaluator.ts`, `windows.ts`, `accounts.ts`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Should `ci.yml` be split into smaller, more focused modules?**
  _Cohesion score 0.052525252525252523 - nodes in this community are weakly interconnected._
- **Should `handler.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06001984126984127 - nodes in this community are weakly interconnected._
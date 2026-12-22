import { randomUUID } from 'node:crypto';
import type { Db } from './index';
import { getSqlite, schema } from './index';
import type { BucketKind, ResetRule, TelemetryMode, WindowKind } from '../providers/types';
import { encryptJson } from '../crypto/vault';
import { saveSettings, loadSettings } from '../lib/settings';
import { evaluateAlerts, refreshProxyBuckets } from '../engine/monitor';
import { nextResetAt } from '../engine/windows';

/**
 * Demo data is OPTIONAL (npm run seed:demo). Every demo account, log and alert
 * is tagged with demo=1 / DEMO badge so it can never be mistaken for live telemetry.
 */

interface DemoBucketSpec {
  label: string;
  modelPattern: string;
  bucketKind: BucketKind;
  windowKind: WindowKind;
  limit: number | null;
  used: number | null;
  remaining?: number | null;
  unit: string;
  telemetrySource: TelemetryMode;
  confidence?: 'high' | 'medium' | 'low';
  resetRule?: ResetRule;
  meta?: Record<string, unknown>;
}

interface DemoAccountSpec {
  adapterId: string;
  label: string;
  slug: string;
  keyType?: string | null;
  tierPreset?: string | null;
  region?: string | null;
  currency?: string | null;
  projectGroupId?: string | null;
  config?: Record<string, unknown>;
  secrets?: Record<string, string>;
  models: string[];
  buckets: DemoBucketSpec[];
  logs?: { total: number; errors429?: number };
}

const DEMO_LOGS: DemoAccountSpec[] = [];
void DEMO_LOGS;

function demoAccounts(now: number): DemoAccountSpec[] {
  const monthReset: ResetRule = { type: 'monthly_cycle_day', resetDayOfMonth: 1 };
  return [
    {
      adapterId: 'openai',
      label: 'OpenAI (DEMO)',
      slug: 'demo-openai',
      secrets: { apiKey: 'sk-demo-openai-000000000000a9f2' },
      models: ['gpt-5', 'gpt-5-mini', 'gpt-4.1'],
      buckets: [
        { label: 'Requests / min', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'rolling_1m', limit: 1000, used: 380, unit: 'requests', telemetrySource: 'LIVE_HEADER' },
        { label: 'Tokens / min', modelPattern: '*', bucketKind: 'TOKENS', windowKind: 'rolling_1m', limit: 40000, used: 31200, unit: 'tokens', telemetrySource: 'LIVE_HEADER' },
      ],
      logs: { total: 36 },
    },
    {
      adapterId: 'anthropic',
      label: 'Anthropic / Claude (DEMO)',
      slug: 'demo-anthropic',
      secrets: { apiKey: 'sk-ant-demo-0000000000000b7c' },
      models: ['claude-sonnet-4-5', 'claude-haiku-4-5'],
      buckets: [
        { label: 'Requests / min', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'rolling_1m', limit: 1000, used: 420, unit: 'requests', telemetrySource: 'LIVE_HEADER' },
        { label: 'Input tokens / min', modelPattern: '*', bucketKind: 'TOKENS', windowKind: 'rolling_1m', limit: 200000, used: 126000, unit: 'input_tokens', telemetrySource: 'LIVE_HEADER' },
        { label: 'Output tokens / min', modelPattern: '*', bucketKind: 'TOKENS', windowKind: 'rolling_1m', limit: 80000, used: 56800, unit: 'output_tokens', telemetrySource: 'LIVE_HEADER' },
      ],
      logs: { total: 30 },
    },
    {
      adapterId: 'groq',
      label: 'Groq (DEMO)',
      slug: 'demo-groq',
      secrets: { apiKey: 'gsk_demo000000000000000000000000c3d4' },
      models: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile'],
      buckets: [
        { label: 'openai/gpt-oss-120b — RPD', modelPattern: 'openai/gpt-oss-120b', bucketKind: 'REQUESTS', windowKind: 'fixed_daily_utc', limit: 1000, used: 860, unit: 'requests', telemetrySource: 'LIVE_HEADER' },
        { label: 'openai/gpt-oss-120b — TPM', modelPattern: 'openai/gpt-oss-120b', bucketKind: 'TOKENS', windowKind: 'rolling_1m', limit: 8000, used: 2600, unit: 'tokens', telemetrySource: 'LIVE_HEADER' },
      ],
      logs: { total: 48, errors429: 2 },
    },
    {
      adapterId: 'openrouter',
      label: 'OpenRouter (DEMO)',
      slug: 'demo-openrouter',
      secrets: { apiKey: 'sk-or-demo-0000000000000000e5f6' },
      config: { freeDailyLimit: '50', resetDayOfMonth: 1 },
      models: ['openai/gpt-4o-mini', 'deepseek/deepseek-chat-v3:free'],
      buckets: [
        { label: 'Key budget / credits', modelPattern: '*', bucketKind: 'USD_BALANCE', windowKind: 'monthly_cycle_day', limit: 50, used: 34, unit: 'USD', telemetrySource: 'LIVE_API', resetRule: monthReset },
        { label: 'Free models — requests / day', modelPattern: ':free', bucketKind: 'REQUESTS', windowKind: 'fixed_daily_utc', limit: 50, used: 41, unit: 'requests', telemetrySource: 'PROXY_METER' },
        { label: 'Free models — requests / min', modelPattern: ':free', bucketKind: 'REQUESTS', windowKind: 'rolling_1m', limit: 20, used: 6, unit: 'requests', telemetrySource: 'PROXY_METER' },
      ],
      logs: { total: 28 },
    },
    {
      adapterId: 'zai',
      label: 'Z.ai Coding Plan Pro (DEMO)',
      slug: 'demo-zai',
      keyType: 'coding',
      tierPreset: 'pro',
      secrets: { apiKey: 'zai-demo-000000000000000000000000g7h8' },
      config: { keyType: 'coding', tierPreset: 'pro', unofficialMonitor: true, offPeakMultiplier: 0.67 },
      models: ['glm-4.6', 'glm-4.5-air'],
      buckets: [
        { label: 'Coding Plan credits — 5h window', modelPattern: '*', bucketKind: 'CREDITS', windowKind: 'rolling_5h', limit: 12000, used: 8640, unit: 'credits', telemetrySource: 'LIVE_API', confidence: 'low', meta: { note: 'UNOFFICIAL/BEST-EFFORT poller (demo data)' } },
        { label: 'Coding Plan credits — 7d window', modelPattern: '*', bucketKind: 'CREDITS', windowKind: 'weekly_monday_utc', limit: 60000, used: 21000, unit: 'credits', telemetrySource: 'PROXY_METER' },
        { label: 'In-flight concurrency', modelPattern: '*', bucketKind: 'CONCURRENCY', windowKind: 'rolling_1m', limit: 5, used: 2, unit: 'requests', telemetrySource: 'PROXY_METER' },
      ],
      logs: { total: 22 },
    },
    {
      adapterId: 'deepseek',
      label: 'DeepSeek API (DEMO)',
      slug: 'demo-deepseek',
      secrets: { apiKey: 'sk-demo-deepseek-000000000000i9j0' },
      config: { monthlyBudget: 10 },
      currency: 'USD',
      models: ['deepseek-chat', 'deepseek-reasoner'],
      buckets: [
        { label: 'Prepaid balance', modelPattern: '*', bucketKind: 'USD_BALANCE', windowKind: 'manual', limit: 10, used: 5.8, remaining: 4.2, unit: 'USD', telemetrySource: 'LIVE_API', meta: { isAvailable: true, totalBalance: 4.2, peakNow: true } },
        { label: 'Concurrency — deepseek-flash', modelPattern: 'deepseek-flash', bucketKind: 'CONCURRENCY', windowKind: 'rolling_1m', limit: 2500, used: 12, unit: 'requests', telemetrySource: 'PROXY_METER' },
        { label: 'Concurrency — deepseek-v4-pro', modelPattern: 'deepseek-v4-pro', bucketKind: 'CONCURRENCY', windowKind: 'rolling_1m', limit: 500, used: 3, unit: 'requests', telemetrySource: 'PROXY_METER' },
      ],
      logs: { total: 24 },
    },
    {
      adapterId: 'cloudflare',
      label: 'Cloudflare Workers AI (DEMO)',
      slug: 'demo-cloudflare',
      secrets: { accountId: 'demo-account-id', apiToken: 'cf-demo-token-0000000000000000k1l2' },
      models: ['@cf/meta/llama-3.1-8b-instruct', '@cf/qwen/qwen2.5-coder-32b-instruct'],
      buckets: [
        { label: 'Neurons / day (free allowance)', modelPattern: '*', bucketKind: 'NEURONS', windowKind: 'fixed_daily_utc', limit: 10000, used: 8900, unit: 'neurons', telemetrySource: 'LIVE_API', meta: { graphqlNeurons: 7200, localProxyEstimatedNeurons: 1700, graphqlEmpty: false, status: 'OK', displayFormula: 'max(graphqlNeurons, localProxyEstimatedNeurons)' } },
        { label: 'Text generation RPM (300 default)', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'rolling_1m', limit: 300, used: 45, unit: 'requests', telemetrySource: 'PROXY_METER' },
      ],
      logs: { total: 20 },
    },
    {
      adapterId: 'ollama_cloud',
      label: 'Ollama Cloud Pro (DEMO)',
      slug: 'demo-ollama-cloud',
      tierPreset: 'pro',
      secrets: { apiKey: 'ollama-demo-0000000000000000000000m3n4' },
      config: { tierPreset: 'pro', resetDayOfMonth: 1, offPeakDiscount: 0.5 },
      models: ['gpt-oss:120b', 'qwen3:235b'],
      buckets: [
        { label: 'In-flight concurrency (3 allowed)', modelPattern: '*', bucketKind: 'CONCURRENCY', windowKind: 'rolling_1m', limit: 3, used: 3, unit: 'requests', telemetrySource: 'PROXY_METER' },
        { label: 'Monthly credit burn', modelPattern: '*', bucketKind: 'USD_BALANCE', windowKind: 'monthly_cycle_day', limit: 60, used: 41.5, unit: 'USD', telemetrySource: 'PROXY_METER', resetRule: monthReset },
      ],
      logs: { total: 18 },
    },
    {
      adapterId: 'gemini_api',
      label: 'Google AI Studio · demo-project (DEMO)',
      slug: 'demo-gemini',
      projectGroupId: 'demo-project',
      secrets: { apiKey: 'AIza-demo-000000000000000000000000o5p6' },
      config: { projectId: 'demo-project', tier: 'tier1' },
      models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
      buckets: [
        { label: 'gemini-2.5-flash — RPD (resets midnight PT)', modelPattern: 'gemini-2.5-flash', bucketKind: 'REQUESTS', windowKind: 'fixed_daily_pt', limit: 250, used: 220, unit: 'requests', telemetrySource: 'PROXY_METER' },
        { label: 'gemini-2.5-flash — RPM', modelPattern: 'gemini-2.5-flash', bucketKind: 'REQUESTS', windowKind: 'rolling_1m', limit: 10, used: 3, unit: 'requests', telemetrySource: 'PROXY_METER' },
        { label: 'gemini-2.5-pro — RPD (resets midnight PT)', modelPattern: 'gemini-2.5-pro', bucketKind: 'REQUESTS', windowKind: 'fixed_daily_pt', limit: 100, used: 55, unit: 'requests', telemetrySource: 'PROXY_METER' },
        { label: 'Spend cap — 10 minute rolling window', modelPattern: '*', bucketKind: 'SPEND', windowKind: 'rolling_10m', limit: 10, used: 4.2, unit: 'USD', telemetrySource: 'PROXY_METER' },
      ],
      logs: { total: 26 },
    },
    {
      adapterId: 'opencode',
      label: 'OpenCode Go (DEMO)',
      slug: 'demo-opencode-go',
      keyType: 'go',
      secrets: { apiKey: 'oc_sk_demo00000000000000000000q7r8' },
      config: { mode: 'go' },
      models: ['opencode/grok-code', 'opencode/kimi-k2'],
      buckets: [
        { label: 'Go — rolling 5h from first use (20% of plan)', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'rolling_5h', limit: 100, used: 82, unit: '%', telemetrySource: 'LIVE_API', resetRule: { type: 'rolling_5h', fromFirstUse: true }, meta: { windowShare: '20%' } },
        { label: 'Go — weekly (Monday 00:00 UTC, 50%)', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'weekly_monday_utc', limit: 100, used: 46, unit: '%', telemetrySource: 'LIVE_API', meta: { windowShare: '50%' } },
        { label: 'Go — monthly billing cycle (100%)', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'monthly_cycle_day', limit: 100, used: 52, unit: '%', telemetrySource: 'LIVE_API', meta: { windowShare: '100%' } },
      ],
      logs: { total: 34 },
    },
    {
      adapterId: 'opencode',
      label: 'OpenCode Free Models (DEMO)',
      slug: 'demo-opencode-free',
      keyType: 'free',
      config: { mode: 'free' },
      models: ['opencode/grok-code'],
      buckets: [
        { label: 'Free models — requests / day (unpublished cap, editable)', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'fixed_daily_utc', limit: 100, used: 64, unit: 'requests', telemetrySource: 'PROXY_METER', meta: { unpublishedCap: true, canMarkExhausted: true } },
      ],
      logs: { total: 20 },
    },
    {
      adapterId: 'antigravity',
      label: 'Google Antigravity AI Pro (DEMO)',
      slug: 'demo-antigravity',
      config: { plan: 'ai_pro', localConnectorEnabled: false, aiCreditsOverage: false },
      models: ['gemini-3-pro', 'partner-model'],
      buckets: [
        { label: 'Shared Gemini model pool — 5h window', modelPattern: 'gemini/*', bucketKind: 'REQUESTS', windowKind: 'rolling_5h', limit: 100, used: 68, unit: '%', telemetrySource: 'MANUAL', resetRule: { type: 'rolling_5h', fromFirstUse: true }, meta: { pool: 'shared-gemini', plan: 'ai_pro' } },
        { label: 'Shared Gemini model pool — weekly', modelPattern: 'gemini/*', bucketKind: 'REQUESTS', windowKind: 'weekly_monday_utc', limit: 100, used: 45, unit: '%', telemetrySource: 'MANUAL', meta: { pool: 'shared-gemini', plan: 'ai_pro' } },
        { label: 'Separate 3rd-party partner model pool — weekly', modelPattern: 'partner/*', bucketKind: 'REQUESTS', windowKind: 'weekly_monday_utc', limit: 100, used: 20, unit: '%', telemetrySource: 'MANUAL', meta: { pool: 'partner', plan: 'ai_pro' } },
      ],
      logs: { total: 12 },
    },
    {
      adapterId: 'freebuff',
      label: 'Freebuff (DEMO)',
      slug: 'demo-freebuff',
      config: { plan: 'AD_FUNDED / UNLIMITED', dailyUsageNote: 'Unlimited with ads (informational only)' },
      models: ['deepseek-v4.1-flash', 'solar-pro-4', 'solar-mini-4.5'],
      buckets: [
        { label: 'Ad-funded · unlimited (informational)', modelPattern: 'freebuff', bucketKind: 'REQUESTS', windowKind: 'rolling_24h', limit: null, used: null, unit: 'requests', telemetrySource: 'MANUAL', meta: { informational: true, adFunded: true, unlimited: true, models: ['DeepSeek V4.1 Flash', 'Solar Pro 4', 'Solar Mini 4.5'] } },
      ],
      logs: undefined,
    },
    {
      adapterId: 'kimi',
      label: 'Kimi International (DEMO)',
      slug: 'demo-kimi',
      region: 'intl',
      currency: 'USD',
      secrets: { apiKey: 'sk-demo-kimi-0000000000000000000s9t0' },
      config: { region: 'intl', usageType: 'api' },
      models: ['kimi-k2.5', 'kimi-k2'],
      buckets: [
        { label: 'Balance (api.moonshot.ai · USD)', modelPattern: '*', bucketKind: 'USD_BALANCE', windowKind: 'manual', limit: null, used: null, remaining: 12.4, unit: 'USD', telemetrySource: 'LIVE_API', meta: { availableBalance: 12.4, voucherBalance: 2.4, cashBalance: 10, deficit: false } },
        { label: 'Requests / min', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'rolling_1m', limit: 60, used: 12, unit: 'requests', telemetrySource: 'LIVE_HEADER' },
      ],
      logs: { total: 16 },
    },
    {
      adapterId: 'cohere',
      label: 'Cohere Trial (DEMO)',
      slug: 'demo-cohere',
      secrets: { apiKey: 'cohere-demo-0000000000000000000000u1v2' },
      config: { trialKey: true, resetDayOfMonth: 1 },
      models: ['chat', 'embed_text', 'rerank'],
      buckets: [
        { label: 'Trial calls / month (hard ceiling)', modelPattern: '*', bucketKind: 'MONTHLY_CALLS', windowKind: 'monthly_cycle_day', limit: 1000, used: 820, unit: 'calls', telemetrySource: 'PROXY_METER', resetRule: monthReset },
        { label: 'Chat requests / min', modelPattern: 'chat', bucketKind: 'REQUESTS', windowKind: 'rolling_1m', limit: 20, used: 4, unit: 'requests', telemetrySource: 'PROXY_METER' },
      ],
      logs: { total: 14 },
    },
    {
      adapterId: 'kilo',
      label: 'Kilo Code AI Gateway (DEMO)',
      slug: 'demo-kilo',
      secrets: { apiKey: 'kilo-demo-0000000000000000000000w3x4' },
      config: { creditBudget: 10, resetDayOfMonth: 1 },
      models: ['openai/gpt-5:free', 'anthropic/claude-sonnet-4.5'],
      buckets: [
        { label: ':free models — requests / hour (per IP)', modelPattern: ':free', bucketKind: 'REQUESTS', windowKind: 'rolling_1h', limit: 200, used: 150, unit: 'requests', telemetrySource: 'PROXY_METER' },
        { label: 'Credit balance / spend', modelPattern: '*', bucketKind: 'USD_BALANCE', windowKind: 'monthly_cycle_day', limit: 10, used: 4.2, unit: 'USD', telemetrySource: 'PROXY_METER', resetRule: monthReset },
      ],
      logs: { total: 18 },
    },
    {
      adapterId: 'mistral',
      label: 'Mistral (DEMO)',
      slug: 'demo-mistral',
      secrets: { apiKey: 'mistral-demo-000000000000000000000y5z6' },
      config: { resetDayOfMonth: 1 },
      models: ['mistral-large-latest', 'mistral-small-latest'],
      buckets: [
        { label: 'Requests / min', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'rolling_1m', limit: 60, used: 24, unit: 'requests', telemetrySource: 'PROXY_METER' },
        { label: 'Tokens / month', modelPattern: '*', bucketKind: 'TOKENS', windowKind: 'monthly_cycle_day', limit: 1000000, used: 340000, unit: 'tokens', telemetrySource: 'PROXY_METER', resetRule: monthReset },
      ],
      logs: { total: 14 },
    },
    {
      adapterId: 'siliconflow',
      label: 'SiliconFlow (DEMO)',
      slug: 'demo-siliconflow',
      secrets: { apiKey: 'sk-demo-siliconflow-0000000000000000a1b2' },
      config: { tier: 'L0' },
      models: ['deepseek-ai/DeepSeek-R1', 'deepseek-ai/DeepSeek-V3'],
      buckets: [
        { label: 'Account RPM (L0)', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'rolling_1m', limit: 100, used: 55, unit: 'requests', telemetrySource: 'PROXY_METER', meta: { preset: true } },
        { label: 'Account RPD (L0)', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'fixed_daily_utc', limit: 1000, used: 480, unit: 'requests', telemetrySource: 'PROXY_METER', meta: { preset: true } },
        { label: 'deepseek-ai/DeepSeek-R1 — RPH (unverified preset)', modelPattern: 'deepseek-ai/DeepSeek-R1', bucketKind: 'REQUESTS', windowKind: 'rolling_1h', limit: 30, used: 12, unit: 'requests', telemetrySource: 'PROXY_METER', meta: { unverified: true } },
      ],
      logs: { total: 16 },
    },
    {
      adapterId: 'agnes',
      label: 'Agnes AI Image (DEMO)',
      slug: 'demo-agnes',
      secrets: { apiKey: 'agnes-demo-0000000000000000000000c3d4' },
      config: { mode: 'image', imageDailyLimit: 20 },
      models: ['agnes-image'],
      buckets: [
        { label: 'Image generations / day', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'fixed_daily_utc', limit: 20, used: 14, unit: 'images', telemetrySource: 'PROXY_METER' },
      ],
      logs: { total: 10 },
    },
    {
      adapterId: 'sambanova',
      label: 'SambaNova Free (DEMO)',
      slug: 'demo-sambanova',
      secrets: { apiKey: 'samba-demo-0000000000000000000000e5f6' },
      config: { tier: 'free' },
      models: ['Meta-Llama-3.3-70B-Instruct', 'DeepSeek-R1'],
      buckets: [
        { label: 'Requests / min (RPM)', modelPattern: 'Meta-Llama-3.3-70B-Instruct', bucketKind: 'REQUESTS', windowKind: 'rolling_1m', limit: 20, used: 7, unit: 'requests', telemetrySource: 'LIVE_HEADER' },
        { label: 'Requests / day (RPD)', modelPattern: 'Meta-Llama-3.3-70B-Instruct', bucketKind: 'REQUESTS', windowKind: 'fixed_daily_utc', limit: 20, used: 18, unit: 'requests', telemetrySource: 'LIVE_HEADER' },
        { label: 'Tokens / day (TPD)', modelPattern: 'Meta-Llama-3.3-70B-Instruct', bucketKind: 'TOKENS', windowKind: 'fixed_daily_utc', limit: 200000, used: 96000, unit: 'tokens', telemetrySource: 'LIVE_HEADER' },
      ],
      logs: { total: 12 },
    },
  ];
}

/** Delete all demo accounts plus their buckets, logs, snapshots and alert events. */
export function clearDemo(db: Db): { removedAccounts: number } {
  const sqlite = getSqlite();
  const demoAccounts = db.select().from(schema.providerAccounts).all().filter((a) => a.demo === 1);
  for (const account of demoAccounts) {
    sqlite.prepare('DELETE FROM usage_snapshots WHERE account_id = ?').run(account.id);
    sqlite.prepare('DELETE FROM request_logs WHERE account_id = ?').run(account.id);
    sqlite.prepare('DELETE FROM alert_events WHERE account_id = ?').run(account.id);
    sqlite.prepare('DELETE FROM quota_buckets WHERE account_id = ?').run(account.id);
    sqlite.prepare('DELETE FROM provider_accounts WHERE id = ?').run(account.id);
  }
  const { settings } = loadSettings(db);
  saveSettings(db, { ...settings, demoSeeded: false });
  return { removedAccounts: demoAccounts.length };
}

/** Seed clearly-badged DEMO accounts, logs, snapshots and alerts. */
export async function seedDemo(db: Db): Promise<{ accounts: number; buckets: number; logs: number }> {
  clearDemo(db);
  const now = Date.now();
  const specs = demoAccounts(now);
  const sqlite = getSqlite();
  let bucketCount = 0;
  let logCount = 0;
  let alertCount = 0;

  for (const spec of specs) {
    const accountId = randomUUID();
    const config = { ...(spec.config || {}) };
    db.insert(schema.providerAccounts)
      .values({
        id: accountId,
        slug: spec.slug,
        adapterId: spec.adapterId,
        label: spec.label,
        baseUrl: null,
        region: spec.region ?? null,
        currency: spec.currency ?? null,
        tierPreset: spec.tierPreset ?? null,
        keyType: spec.keyType ?? null,
        projectGroupId: spec.projectGroupId ?? null,
        pollIntervalSec: 300,
        isEnabled: 1,
        authMode: null,
        encryptedSecretsJson: spec.secrets ? encryptJson(spec.secrets) : null,
        configJson: JSON.stringify(config),
        demo: 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    for (const b of spec.buckets) {
      const rule: ResetRule = b.resetRule || { type: b.windowKind, resetDayOfMonth: 1 };
      const resetAt = b.windowKind === 'manual' ? null : nextResetAt(b.windowKind, rule, now);
      const limit = b.limit;
      let used = b.used;
      let remaining = b.remaining;
      if (remaining === undefined) {
        remaining = limit != null && used != null ? Math.max(0, limit - used) : null;
      }
      if (used === null && limit != null && remaining != null) used = Math.max(0, limit - remaining);
      const bucketId = randomUUID();
      const meta: Record<string, any> = {
        ...(b.meta || {}),
        label: b.label,
        demo: true,
      };
      db.insert(schema.quotaBuckets)
        .values({
          id: bucketId,
          accountId,
          modelPattern: b.modelPattern,
          bucketKind: b.bucketKind,
          windowKind: b.windowKind,
          limitValue: limit,
          usedValue: used,
          remainingValue: remaining,
          resetAt,
          resetRuleJson: JSON.stringify(rule),
          unit: b.unit,
          telemetrySource: b.telemetrySource,
          confidence: b.confidence || 'high',
          manualOverride: 0,
          rawMetadataJson: JSON.stringify(meta),
          updatedAt: now,
        })
        .run();
      bucketCount += 1;

      // Sparkline + burn-rate history: 13 points over the last 60 minutes.
      const usedBurnPer5m = used != null && used > 0 ? Math.max(used * 0.015, 0.1) : 0;
      const remainingBurnPer5m = remaining != null && remaining > 0 ? Math.max(remaining * 0.008, 0.01) : 0;
      for (let i = 12; i >= 0; i -= 1) {
        const ts = now - i * 5 * 60_000 - (12 - i >= 0 ? 0 : 0);
        let snapUsed: number | null = used;
        let snapRemaining: number | null = remaining;
        if (b.bucketKind === 'CONCURRENCY' || limit == null && remaining == null) {
          snapUsed = used;
          snapRemaining = remaining;
        } else if (used != null && limit != null) {
          snapUsed = Math.max(0, used - i * usedBurnPer5m);
          snapRemaining = Math.max(0, limit - snapUsed);
        } else if (remaining != null) {
          snapRemaining = remaining + i * remainingBurnPer5m;
        }
        db.insert(schema.usageSnapshots)
          .values({ accountId, bucketId, ts, used: snapUsed, remaining: snapRemaining, limitValue: limit })
          .run();
      }
    }

    // Demo request logs (clearly marked demo=1).
    const logSpec = spec.logs;
    if (logSpec && logSpec.total > 0) {
      for (let i = 0; i < logSpec.total; i += 1) {
        const ts = now - Math.floor((i / logSpec.total) * 90 * 60_000) - 5_000;
        const model = spec.models[i % spec.models.length] || 'demo-model';
        const isError = logSpec.errors429 != null && i < logSpec.errors429;
        const statusCode = isError ? 429 : i % 17 === 16 ? 500 : 200;
        const inputTokens = 180 + ((i * 137) % 1400);
        const outputTokens = 60 + ((i * 71) % 500);
        const cachedTokens = Math.floor(inputTokens * 0.22);
        const costUsd = (inputTokens * 0.000001 + outputTokens * 0.000003) * (1 + (i % 3));
        sqlite
          .prepare(
            `INSERT INTO request_logs (account_id, client_request_id, model, endpoint, is_stream, status_code, error_class, error_code,
              error_message, retry_after_sec, is_retry, is_estimated, is_aborted, input_tokens, output_tokens, cached_tokens,
              cache_write_tokens, reasoning_tokens, cost_usd, cost_microdollars, neurons_est, latency_ms, ttft_ms,
              upstream_request_id, raw_headers_json, is_byok, demo, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            accountId,
            `demo-req-${accountId.slice(0, 6)}-${i}`,
            model,
            '/v1/chat/completions',
            i % 3 === 0 ? 1 : 0,
            statusCode,
            isError ? 'rate_limit' : statusCode === 500 ? 'server_error' : 'none',
            isError ? 'rate_limit_exceeded' : null,
            isError ? 'Demo: rate limit reached' : null,
            isError ? 7 : null,
            isError && i > 0 ? 1 : 0,
            0,
            0,
            inputTokens,
            outputTokens,
            cachedTokens,
            i % 5 === 0 ? 120 : 0,
            i % 7 === 0 ? 64 : 0,
            Number(costUsd.toFixed(6)),
            Math.round(costUsd * 1_000_000),
            spec.adapterId === 'cloudflare' ? Math.round((inputTokens * 4344 + outputTokens * 32940) / 1_000_000) : 0,
            450 + ((i * 97) % 1800),
            120 + ((i * 41) % 400),
            `demo-upstream-${i}`,
            JSON.stringify(isError ? { 'retry-after': '7' } : { 'x-request-id': `demo-upstream-${i}` }),
            0,
            1,
            ts,
          );
        logCount += 1;
      }
    }
  }

  // Alert events for demo thresholds/projections (no external email/webhook configured by default).
  refreshProxyBuckets(db, undefined, now);
  await evaluateAlerts(db, now);
  alertCount = db.select().from(schema.alertEvents).all().filter((e) => e.accountId != null).length;

  const { settings } = loadSettings(db);
  saveSettings(db, { ...settings, demoSeeded: true });
  return { accounts: specs.length, buckets: bucketCount, logs: logCount };
}

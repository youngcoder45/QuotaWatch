import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter, UsageNumbers } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { getHeader, num } from '../parsers/headers';
import { parseResetTime } from '../parsers/duration';
import { preset } from './common';
import { DEFAULT_PRICE_TABLE, computeCostUsd, findModelPrice, type ModelPrice } from '../../lib/pricing';

/** Ollama Cloud off-peak schedule: all weekend plus weekdays outside 12:00-18:00 UTC. */
export function isOllamaOffPeak(now: number): boolean {
  const d = new Date(now);
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return true;
  const hour = d.getUTCHours();
  return hour < 12 || hour >= 18;
}

const TIERS: Record<string, { concurrency: number; credits: number | null }> = {
  payg: { concurrency: 3, credits: null },
  pro: { concurrency: 3, credits: 60 },
  max: { concurrency: 10, credits: 300 },
  team: { concurrency: 10, credits: 1000 },
  legacy: { concurrency: 3, credits: null },
};

function tierOf(account: { tier_preset?: string | null; config?: Record<string, any> }) {
  const raw = String(account.tier_preset || account.config?.tierPreset || 'payg').toLowerCase();
  return TIERS[raw] ? raw : 'payg';
}

/**
 * Ollama CLOUD only. Local Ollama (http://localhost:11434) is NOT a quota and is
 * intentionally excluded from monitoring.
 */
const ollamaCloud: ProviderAdapter = {
  id: 'ollama_cloud',
  displayName: 'Ollama Cloud',
  category: 'cloud_subscription',
  description: 'Ollama Cloud concurrency and monthly credit burn with off-peak pricing awareness. Local Ollama is not tracked.',
  defaultBaseUrl: 'https://ollama.com/v1',
  authType: 'bearer',
  telemetryModes: ['PROXY_METER', 'LIVE_HEADER'],
  needsKey: true,
  docsHint:
    'Ollama Cloud only. Tiers: Pay-as-you-go (3 concurrent), Pro ($20/mo, $60 credits, 3 concurrent), Max ($100/mo, $300 credits, 10 concurrent), Team ($500/mo, $1,000 shared, 10 concurrent). Off-peak = weekends + weekdays outside 12:00-18:00 UTC.',
  credentialFields: [{ key: 'apiKey', label: 'Ollama Cloud API key', type: 'password' }],
  configFields: [
    {
      key: 'tierPreset',
      label: 'Cloud tier',
      type: 'select',
      options: [
        { value: 'payg', label: 'Pay as you go — 3 concurrent' },
        { value: 'pro', label: 'Pro — $20/mo, $60 credits, 3 concurrent' },
        { value: 'max', label: 'Max — $100/mo, $300 credits, 10 concurrent' },
        { value: 'team', label: 'Team — $500/mo, $1,000 shared, 10 concurrent' },
        { value: 'legacy', label: 'Legacy 5h/7d' },
      ],
      default: 'payg',
    },
    { key: 'resetDayOfMonth', label: 'Monthly billing reset day', type: 'number', default: 1 },
    {
      key: 'priceTable',
      label: 'Per-model price table JSON (optional, USD per 1M tokens)',
      type: 'json',
      help: 'Example: {"gpt-oss:120b":{"input":0.15,"output":0.75,"cachedInput":0.05}}',
    },
    { key: 'offPeakDiscount', label: 'Off-peak price multiplier (editable)', type: 'number', default: 0.5 },
  ],
  defaultLimitsPreset: [],
  buildDefaultPresets(account) {
    const tierKey = tierOf(account);
    const tier = TIERS[tierKey];
    const resetDay = Number(account.config?.resetDayOfMonth || 1);
    return [
      preset({
        label: `In-flight concurrency (${tier.concurrency} allowed)`,
        modelPattern: '*',
        bucketKind: 'CONCURRENCY',
        windowKind: 'rolling_1m',
        limit: tier.concurrency,
        unit: 'requests',
        telemetrySource: 'PROXY_METER',
        rawMetadata: { tier: tierKey },
      }),
      preset({
        label: 'Monthly credit burn',
        modelPattern: '*',
        bucketKind: 'USD_BALANCE',
        windowKind: 'monthly_cycle_day',
        limit: tier.credits,
        unit: 'USD',
        telemetrySource: 'PROXY_METER',
        resetRule: { type: 'monthly_cycle_day', resetDayOfMonth: resetDay },
        rawMetadata: { tier: tierKey, offPeakSchedule: 'Weekends + weekdays outside 12:00-18:00 UTC' },
      }),
    ];
  },
  async poll(): Promise<NormalizedSnapshot[]> {
    // Ollama Cloud has no documented usage API; concurrency and credit burn are proxy-metered.
    return [];
  },
  parseResponseHeaders(headers, model, _status): ParsedLimitSignal[] {
    const limit = num(getHeader(headers, 'x-ratelimit-limit-requests'));
    const remaining = num(getHeader(headers, 'x-ratelimit-remaining-requests'));
    const resetAt = parseResetTime(getHeader(headers, 'x-ratelimit-reset-requests'));
    if (limit == null && remaining == null) return [];
    return [
      {
        bucketKind: 'REQUESTS',
        modelPattern: model || '*',
        windowKind: 'rolling_1m',
        limit,
        remaining,
        used: limit != null && remaining != null ? Math.max(0, limit - remaining) : null,
        resetAt,
        unit: 'requests',
      },
    ];
  },
  estimateCostUsd(usage: UsageNumbers, model: string, account, now: number) {
    const custom: Record<string, ModelPrice> = {
      ...DEFAULT_PRICE_TABLE,
      ...(account.config?.priceTable && typeof account.config.priceTable === 'object' ? account.config.priceTable : {}),
    };
    const price = findModelPrice(custom, model);
    let cost = computeCostUsd(usage, price);
    const discount = Number(account.config?.offPeakDiscount ?? 0.5);
    if (isOllamaOffPeak(now) && Number.isFinite(discount)) {
      cost *= Math.max(0, discount);
    }
    return cost;
  },
  classifyError(status, body, headers) {
    return classifyGeneric(status, body, headers, 'ollama_cloud');
  },
};

export default ollamaCloud;

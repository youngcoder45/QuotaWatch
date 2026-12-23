import type { UsageNumbers } from '../providers/types';

export interface ModelPrice {
  /** USD per 1M input tokens. */
  input: number;
  /** USD per 1M output tokens. */
  output: number;
  /** USD per 1M cached input tokens (defaults to input price). */
  cachedInput?: number;
  /** USD per 1M cache-write tokens (defaults to input price). */
  cacheWrite?: number;
}

/**
 * Editable default price table (USD per 1M tokens). These are estimates for
 * cost display only. Users can override values in Settings -> Price table.
 */
export const DEFAULT_PRICE_TABLE: Record<string, ModelPrice> = {
  default: { input: 1, output: 3, cachedInput: 0.25 },
  'gpt-4o': { input: 2.5, output: 10, cachedInput: 1.25 },
  'gpt-4o-mini': { input: 0.15, output: 0.6, cachedInput: 0.075 },
  'gpt-4.1': { input: 2, output: 8, cachedInput: 0.5 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6, cachedInput: 0.1 },
  'gpt-5': { input: 1.25, output: 10, cachedInput: 0.125 },
  'gpt-5-mini': { input: 0.25, output: 2, cachedInput: 0.025 },
  'gpt-5-nano': { input: 0.05, output: 0.4, cachedInput: 0.005 },
  'o4-mini': { input: 1.1, output: 4.4, cachedInput: 0.275 },
  'claude-sonnet-4-5': { input: 3, output: 15, cachedInput: 0.3, cacheWrite: 3.75 },
  'claude-sonnet-4': { input: 3, output: 15, cachedInput: 0.3, cacheWrite: 3.75 },
  'claude-opus-4-1': { input: 15, output: 75, cachedInput: 1.5, cacheWrite: 18.75 },
  'claude-opus-4': { input: 15, output: 75, cachedInput: 1.5, cacheWrite: 18.75 },
  'claude-haiku-4-5': { input: 1, output: 5, cachedInput: 0.1, cacheWrite: 1.25 },
  'claude-3-5-haiku': { input: 0.8, output: 4, cachedInput: 0.08, cacheWrite: 1 },
  'deepseek-chat': { input: 0.27, output: 1.1, cachedInput: 0.07 },
  'deepseek-reasoner': { input: 0.55, output: 2.19, cachedInput: 0.14 },
  'deepseek-v3': { input: 0.27, output: 1.1, cachedInput: 0.07 },
  'deepseek-r1': { input: 0.55, output: 2.19, cachedInput: 0.14 },
  'gemini-2.5-pro': { input: 1.25, output: 10, cachedInput: 0.3125 },
  'gemini-2.5-flash': { input: 0.3, output: 2.5, cachedInput: 0.075 },
  'gemini-2.5-flash-lite': { input: 0.1, output: 0.4, cachedInput: 0.025 },
  'gemini-2.0-flash': { input: 0.1, output: 0.4, cachedInput: 0.025 },
  'llama-3.3-70b-versatile': { input: 0.59, output: 0.79 },
  'llama-3.1-8b-instant': { input: 0.05, output: 0.08 },
  'openai/gpt-oss-120b': { input: 0.15, output: 0.75 },
  'openai/gpt-oss-20b': { input: 0.1, output: 0.5 },
  'moonshotai/kimi-k2-instruct': { input: 0.6, output: 2.5, cachedInput: 0.15 },
  'kimi-k2': { input: 0.6, output: 2.5, cachedInput: 0.15 },
  'kimi-k2.5': { input: 0.6, output: 3, cachedInput: 0.15 },
  'mistral-large-latest': { input: 2, output: 6 },
  'mistral-small-latest': { input: 0.2, output: 0.6 },
  'glm-4.6': { input: 0.6, output: 2.2, cachedInput: 0.11 },
  'glm-4.5': { input: 0.6, output: 2.2, cachedInput: 0.11 },
  'glm-4.5-air': { input: 0.2, output: 1.1, cachedInput: 0.03 },
  'qwen3-coder': { input: 0.3, output: 1.2 },
  'gpt-oss:120b': { input: 0.15, output: 0.75 },
  'gpt-oss:20b': { input: 0.1, output: 0.5 },
  'qwen3:235b': { input: 0.2, output: 0.6 },
  'deepseek-v3.1:671b': { input: 0.5, output: 2 },
  'deepseek-v4.1-flash': { input: 0.2, output: 0.6 },
  'solar-pro-4': { input: 0.3, output: 0.9 },
  'solar-mini-4.5': { input: 0.1, output: 0.3 },
};

/** Find the best matching price entry for a model id. */
export function findModelPrice(table: Record<string, ModelPrice> | null | undefined, model: string | null | undefined): ModelPrice & { priceKey: string | null } {
  const source = table && Object.keys(table).length > 0 ? table : DEFAULT_PRICE_TABLE;
  const key = (model || '').trim().toLowerCase();
  const fallback: ModelPrice & { priceKey: string | null } = { ...(source.default || DEFAULT_PRICE_TABLE.default), priceKey: null };
  if (!key) return fallback;
  if (source[key]) return { ...fallback, ...source[key], priceKey: key };
  // Strip a leading provider prefix (e.g. "openai/gpt-4o" -> "gpt-4o").
  const slash = key.indexOf('/');
  if (slash >= 0) {
    const tail = key.slice(slash + 1);
    if (source[tail]) return { ...fallback, ...source[tail], priceKey: tail };
  }
  // Match by longest key contained in the model string (e.g. "claude-sonnet-4-5-20250929").
  let best: string | null = null;
  for (const candidate of Object.keys(source)) {
    if (candidate === 'default') continue;
    if (key.includes(candidate) && (!best || candidate.length > best.length)) best = candidate;
  }
  if (best) return { ...fallback, ...source[best], priceKey: best };
  return fallback;
}

/** Estimate cost in USD from token usage and a price entry. */
export function computeCostUsd(usage: UsageNumbers, price: ModelPrice): number {
  const input = Math.max(0, usage.inputTokens || 0);
  const output = Math.max(0, usage.outputTokens || 0);
  const cached = Math.max(0, usage.cachedTokens || 0);
  const cacheWrite = Math.max(0, usage.cacheWriteTokens || 0);
  const nonCachedInput = Math.max(0, input - cached);
  const cachedPrice = price.cachedInput ?? price.input;
  const writePrice = price.cacheWrite ?? price.input;
  const cost =
    (nonCachedInput * price.input + cached * cachedPrice + cacheWrite * writePrice + output * price.output) / 1_000_000;
  return Number.isFinite(cost) ? Math.max(0, cost) : 0;
}

/**
 * Editable neuron-rate table for Cloudflare Workers AI estimates.
 * Values are "neurons per 1M tokens" and are approximations only.
 */
export const DEFAULT_NEURON_RATES: Record<string, { input: number; output: number }> = {
  default: { input: 4344, output: 32940 },
  'llama-3.1-8b': { input: 4119, output: 34868 },
  'llama-3.3-70b': { input: 24112, output: 24278 },
  'llama-4-scout': { input: 45925, output: 155279 },
  'deepseek-r1': { input: 4344, output: 32940 },
  'qwen2.5-coder': { input: 11000, output: 87000 },
  'qwen3': { input: 22000, output: 87000 },
  'mistral-small': { input: 1000, output: 3000 },
  'whisper': { input: 0, output: 0 },
};

export function estimateNeurons(
  usage: UsageNumbers,
  model: string | null | undefined,
  rates: Record<string, { input: number; output: number }> | null | undefined,
): number {
  const table = rates && Object.keys(rates).length > 0 ? rates : DEFAULT_NEURON_RATES;
  const key = (model || '').toLowerCase();
  let rate = table.default || DEFAULT_NEURON_RATES.default;
  let best: string | null = null;
  for (const candidate of Object.keys(table)) {
    if (candidate === 'default') continue;
    if (key.includes(candidate) && (!best || candidate.length > best.length)) best = candidate;
  }
  if (best) rate = { ...rate, ...table[best] };
  const neurons = ((usage.inputTokens || 0) * rate.input + (usage.outputTokens || 0) * rate.output) / 1_000_000;
  return Number.isFinite(neurons) ? Math.max(0, Math.round(neurons)) : 0;
}

/** Extract a simple JSONPath such as "$.data.balance" or "$.items[0].value". */
export function extractJsonPath(input: unknown, path: string): unknown {
  if (!path) return undefined;
  let expr = path.trim();
  if (expr.startsWith('$')) expr = expr.slice(1);
  if (!expr) return input;
  const tokens: (string | number)[] = [];
  const re = /\.([^.[\]]+)|\[(\d+|'[^']*'|"[^"]*")\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(expr)) !== null) {
    if (match[1] != null) tokens.push(match[1]);
    else {
      const raw = match[2];
      if (/^\d+$/.test(raw)) tokens.push(Number(raw));
      else tokens.push(raw.slice(1, -1));
    }
  }
  let current: any = input;
  for (const token of tokens) {
    if (current == null) return undefined;
    current = current[token as any];
  }
  return current;
}

export const DEFAULT_MODEL_PRICES = DEFAULT_PRICE_TABLE;

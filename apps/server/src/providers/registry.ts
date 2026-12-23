import type { AccountLike, BucketPreset, ProviderAdapter } from './types';
import opencode from './adapters/opencode';
import kilo from './adapters/kilo';
import zai from './adapters/zai';
import openai from './adapters/openai';
import antigravity from './adapters/antigravity';
import kimi from './adapters/kimi';
import cloudflare from './adapters/cloudflare';
import ollamaCloud from './adapters/ollama_cloud';
import openrouter from './adapters/openrouter';
import groq from './adapters/groq';
import sambanova from './adapters/sambanova';
import deepseek from './adapters/deepseek';
import anthropic from './adapters/anthropic';
import geminiApi from './adapters/gemini_api';
import cohere from './adapters/cohere';
import mistral from './adapters/mistral';
import siliconflow from './adapters/siliconflow';
import agnes from './adapters/agnes';
import freebuff from './adapters/freebuff';
import { customAnthropic, customOpenAi, manualBucket } from './adapters/custom';

export const ADAPTERS: ProviderAdapter[] = [
  opencode,
  kilo,
  zai,
  openai,
  antigravity,
  kimi,
  cloudflare,
  ollamaCloud,
  openrouter,
  groq,
  sambanova,
  deepseek,
  anthropic,
  geminiApi,
  cohere,
  mistral,
  siliconflow,
  agnes,
  freebuff,
  customOpenAi,
  customAnthropic,
  manualBucket,
];

/** The 19 pre-built providers (everything except the generic custom adapters). */
export const PREBUILT_ADAPTERS = ADAPTERS.filter((a) => !a.id.startsWith('custom_') && a.id !== 'manual_bucket');

const adapterMap = new Map<string, ProviderAdapter>(ADAPTERS.map((a) => [a.id, a]));

export function getAdapter(id: string): ProviderAdapter | undefined {
  return adapterMap.get(id);
}

/** Presets for a new account. Adapters with tier/plan logic build them from the account config. */
export function getPresetsForAccount(adapter: ProviderAdapter, account: AccountLike): BucketPreset[] {
  try {
    if (adapter.buildDefaultPresets) return adapter.buildDefaultPresets(account);
  } catch {
    /* fall back to the static preset */
  }
  return adapter.defaultLimitsPreset;
}

/** Resolve the upstream base URL for proxy requests. */
export function resolveUpstreamBase(adapter: ProviderAdapter, account: AccountLike): string {
  if (adapter.resolveBaseUrl) return adapter.resolveBaseUrl(account).replace(/\/+$/, '');
  const base = account.base_url || (account.config?.baseUrl as string | undefined) || adapter.defaultBaseUrl;
  return String(base || '').replace(/\/+$/, '');
}

/** JSON-safe catalog for the Add Provider wizard. */
export function adapterCatalog() {
  return ADAPTERS.map((adapter) => ({
    id: adapter.id,
    displayName: adapter.displayName,
    category: adapter.category,
    description: adapter.description,
    defaultBaseUrl: adapter.defaultBaseUrl,
    authType: adapter.authType,
    telemetryModes: adapter.telemetryModes,
    needsKey: adapter.needsKey,
    docsHint: adapter.docsHint,
    credentialFields: adapter.credentialFields,
    configFields: [
      { key: 'billingScope', label: 'Billing scope ID (optional)', type: 'text', help: 'Use the same provider organization/project identity for credentials reporting the same usage. Set before first collection; scope is then fixed.' },
      ...(adapter.configFields || []),
    ],
    prebuilt: !adapter.id.startsWith('custom_') && adapter.id !== 'manual_bucket',
    defaultPollIntervalSec: adapter.defaultPollIntervalSec ?? 300,
  }));
}

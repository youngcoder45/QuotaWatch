import type {
  AccountLike,
  AuthType,
  BucketKind,
  BucketPreset,
  NormalizedSnapshot,
  ParsedLimitSignal,
  ProviderAdapter,
  ResetRule,
  WindowKind,
} from '../types';
import { classifyGeneric } from '../parsers/errors';
import { getHeader, num } from '../parsers/headers';
import { parseResetTime } from '../parsers/duration';
import { bearer, fetchJson, firstNumber, preset, snapshot } from './common';
import { extractJsonPath } from '../../lib/pricing';

const VALID_KINDS: BucketKind[] = [
  'RPM', 'RPD', 'RPH', 'TPM', 'TPD', 'REQUESTS', 'CONCURRENCY', 'CREDITS', 'NEURONS',
  'USD_BALANCE', 'MONTHLY_CALLS', 'AUDIO_SECONDS', 'TOKENS', 'SPEND', 'CUSTOM',
];
const VALID_WINDOWS: WindowKind[] = [
  'rolling_1m', 'rolling_5m', 'rolling_10m', 'rolling_1h', 'rolling_5h', 'rolling_24h',
  'rolling_7d', 'fixed_daily_utc', 'fixed_daily_pt', 'weekly_monday_utc', 'monthly_cycle_day', 'manual',
];

interface CustomBucketConfig {
  label?: string;
  modelPattern?: string;
  bucketKind: BucketKind;
  windowKind: WindowKind;
  limit?: number | null;
  unit?: string;
  telemetrySource?: 'LIVE_API' | 'LIVE_HEADER' | 'PROXY_METER' | 'LOCAL_DAEMON' | 'MANUAL';
  resetRule?: ResetRule;
}

export function parseCustomBuckets(config: Record<string, any>): CustomBucketConfig[] {
  const raw = config?.buckets;
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((b: any) => b && typeof b === 'object')
    .map((b: any) => ({
      label: typeof b.label === 'string' ? b.label : undefined,
      modelPattern: typeof b.modelPattern === 'string' && b.modelPattern ? b.modelPattern : '*',
      bucketKind: VALID_KINDS.includes(b.bucketKind) ? b.bucketKind : 'REQUESTS',
      windowKind: VALID_WINDOWS.includes(b.windowKind) ? b.windowKind : 'rolling_1m',
      limit: b.limit == null || b.limit === '' ? null : Number(b.limit),
      unit: typeof b.unit === 'string' && b.unit ? b.unit : 'requests',
      telemetrySource: ['LIVE_API', 'LIVE_HEADER', 'PROXY_METER', 'LOCAL_DAEMON', 'MANUAL'].includes(b.telemetrySource)
        ? b.telemetrySource
        : 'PROXY_METER',
      resetRule: b.resetRule && typeof b.resetRule === 'object' ? b.resetRule : undefined,
    }));
}

function authHeadersForAccount(account: AccountLike, secrets: Record<string, string>, authType: AuthType): Record<string, string> {
  const key = secrets.apiKey?.trim();
  if (!key) return {};
  if (authType === 'x_api_key') return { 'x-api-key': key };
  if (authType === 'raw_header') return { Authorization: key };
  return bearer(key);
}

function customHeaderSignals(headers: any, model: string, account?: AccountLike): ParsedLimitSignal[] {
  const config = account?.config || {};
  const limitHeader = config.limitHeader;
  const remainingHeader = config.remainingHeader;
  const resetHeader = config.resetHeader;
  if (!limitHeader && !remainingHeader) return [];
  const limit = num(getHeader(headers, String(limitHeader || '')));
  const remaining = num(getHeader(headers, String(remainingHeader || '')));
  const resetAt = resetHeader ? parseResetTime(getHeader(headers, String(resetHeader))) : null;
  const bucketKind: BucketKind = VALID_KINDS.includes(config.headerBucketKind) ? config.headerBucketKind : 'REQUESTS';
  const windowKind: WindowKind = VALID_WINDOWS.includes(config.headerWindowKind) ? config.headerWindowKind : 'rolling_1m';
  const modelPattern = String(config.headerModelPattern || model || '*');
  return [
    {
      bucketKind,
      modelPattern,
      windowKind,
      limit,
      remaining,
      used: limit != null && remaining != null ? Math.max(0, limit - remaining) : null,
      resetAt,
      unit: String(config.headerUnit || 'requests'),
    },
  ];
}

function createCustomAdapter(
  id: 'custom_openai' | 'custom_anthropic' | 'manual_bucket',
  displayName: string,
  authType: AuthType,
  category: ProviderAdapter['category'],
  description: string,
): ProviderAdapter {
  const adapter: ProviderAdapter = {
    id,
    displayName,
    category,
    description,
    defaultBaseUrl: '',
    authType,
    telemetryModes: ['PROXY_METER', 'LIVE_HEADER', 'LIVE_API', 'MANUAL'],
    needsKey: false,
    docsHint:
      'Add any gateway (Freemodel, Modelliss, Adzuki, AIHubMix, AgentRouter, Charm Hyper, web seats...). Optional balance URL with a JSONPath extractor, custom header mapping, and arbitrary quota buckets with reset rules. Use "Test Extraction" before saving.',
    credentialFields: [{ key: 'apiKey', label: 'API key (optional)', type: 'password' }],
    configFields: [
      { key: 'balanceUrl', label: 'Balance JSON endpoint (optional)', type: 'text', placeholder: 'https://gateway.example/v1/balance', help: 'GET request. Auth uses the same auth type as the proxy.' },
      { key: 'balanceJsonPath', label: 'Balance JSONPath', type: 'text', placeholder: '$.data.balance', help: 'Simple path: $.data.balance or $.items[0].value' },
      { key: 'balanceLimit', label: 'Balance budget limit (optional)', type: 'number' },
      { key: 'balanceUnit', label: 'Balance unit', type: 'text', default: 'USD' },
      { key: 'headerMappingNote', label: 'Header mapping (optional)', type: 'text', default: '' },
      { key: 'limitHeader', label: 'Limit header name', type: 'text', placeholder: 'x-ratelimit-limit-requests' },
      { key: 'remainingHeader', label: 'Remaining header name', type: 'text', placeholder: 'x-ratelimit-remaining-requests' },
      { key: 'resetHeader', label: 'Reset header name', type: 'text', placeholder: 'x-ratelimit-reset-requests' },
      {
        key: 'headerFormat',
        label: 'Reset header format',
        type: 'select',
        options: [
          { value: 'auto', label: 'Auto (duration | unix_s | unix_ms | rfc3339)' },
          { value: 'duration', label: 'duration (Go style)' },
          { value: 'unix_s', label: 'unix seconds' },
          { value: 'unix_ms', label: 'unix milliseconds' },
          { value: 'rfc3339', label: 'RFC 3339' },
        ],
        default: 'auto',
      },
      {
        key: 'headerBucketKind',
        label: 'Header bucket kind',
        type: 'select',
        options: VALID_KINDS.map((k) => ({ value: k, label: k })),
        default: 'REQUESTS',
      },
      {
        key: 'headerWindowKind',
        label: 'Header window',
        type: 'select',
        options: VALID_WINDOWS.map((k) => ({ value: k, label: k })),
        default: 'rolling_1m',
      },
      { key: 'headerUnit', label: 'Header unit', type: 'text', default: 'requests' },
      { key: 'headerModelPattern', label: 'Header model pattern (optional)', type: 'text', placeholder: '*' },
      { key: 'balanceCurrency', label: 'Region / currency', type: 'text', placeholder: 'USD' },
      { key: 'buckets', label: 'Quota buckets JSON', type: 'json', default: [], help: 'Array of {label, modelPattern, bucketKind, windowKind, limit, unit, telemetrySource, resetRule}' },
    ],
    defaultLimitsPreset: [],
    buildDefaultPresets(account) {
      const custom = parseCustomBuckets(account.config || {});
      if (custom.length > 0) {
        return custom.map((b) =>
          preset({
            label: b.label,
            modelPattern: b.modelPattern || '*',
            bucketKind: b.bucketKind,
            windowKind: b.windowKind,
            limit: b.limit ?? null,
            unit: b.unit || 'requests',
            telemetrySource: b.telemetrySource || 'PROXY_METER',
            resetRule: b.resetRule || { type: b.windowKind, resetDayOfMonth: Number(account.config?.resetDayOfMonth || 1) },
          }),
        );
      }
      const list: BucketPreset[] = [];
      if (account.config?.balanceUrl) {
        list.push(
          preset({
            label: 'Balance',
            modelPattern: '*',
            bucketKind: 'USD_BALANCE',
            windowKind: 'manual',
            limit: account.config?.balanceLimit != null ? Number(account.config.balanceLimit) : null,
            unit: String(account.config?.balanceUnit || 'USD'),
            telemetrySource: 'LIVE_API',
          }),
        );
      }
      if (account.config?.limitHeader || account.config?.remainingHeader) {
        list.push(
          preset({
            label: 'Custom header limit',
            modelPattern: String(account.config?.headerModelPattern || '*'),
            bucketKind: VALID_KINDS.includes(account.config?.headerBucketKind) ? account.config.headerBucketKind : 'REQUESTS',
            windowKind: VALID_WINDOWS.includes(account.config?.headerWindowKind) ? account.config.headerWindowKind : 'rolling_1m',
            limit: null,
            unit: String(account.config?.headerUnit || 'requests'),
            telemetrySource: 'LIVE_HEADER',
          }),
        );
      }
      if (list.length === 0) {
        if (id === 'manual_bucket') {
          list.push(
            preset({
              label: 'Manual quota bucket',
              modelPattern: '*',
              bucketKind: 'REQUESTS',
              windowKind: 'rolling_24h',
              limit: null,
              unit: 'requests',
              telemetrySource: 'MANUAL',
              rawMetadata: { editable: true },
            }),
          );
        } else {
          list.push(
            preset({ label: 'Requests / min', modelPattern: '*', bucketKind: 'REQUESTS', windowKind: 'rolling_1m', limit: null, unit: 'requests', telemetrySource: 'LIVE_HEADER', rawMetadata: { placeholder: true } }),
            preset({ label: 'Tokens / min', modelPattern: '*', bucketKind: 'TOKENS', windowKind: 'rolling_1m', limit: null, unit: 'tokens', telemetrySource: 'LIVE_HEADER', rawMetadata: { placeholder: true } }),
          );
        }
      }
      return list;
    },
    async poll(account, secrets, opts = {}): Promise<NormalizedSnapshot[]> {
      const balanceUrl = account.config?.balanceUrl;
      if (!balanceUrl) return [];
      const headers = authHeadersForAccount(account, secrets, authType);
      const res = await fetchJson(String(balanceUrl), { headers }, opts);
      if (!res.ok) throw new Error(`Custom balance poll ${res.status}: ${res.text.slice(0, 200)}`);
      const path = String(account.config?.balanceJsonPath || '$');
      const value = firstNumber(extractJsonPath(res.json, path));
      if (value == null) throw new Error(`Balance JSONPath "${path}" did not resolve to a number`);
      const limit = account.config?.balanceLimit != null ? Number(account.config.balanceLimit) : null;
      return [
        snapshot({
          modelPattern: '*',
          bucketKind: 'USD_BALANCE',
          windowKind: 'manual',
          limit,
          used: limit != null ? Math.max(0, limit - value) : null,
          remaining: value,
          unit: String(account.config?.balanceUnit || 'USD'),
          telemetrySource: 'LIVE_API',
          confidence: 'high',
          rawMetadata: { balanceUrl: String(balanceUrl), jsonPath: path },
        }),
      ];
    },
    parseResponseHeaders(headers, model, _status, _body, account) {
      return customHeaderSignals(headers, model, account);
    },
    classifyError(status, body, headers) {
      return classifyGeneric(status, body, headers, id);
    },
  };
  return adapter;
}

export const customOpenAi = createCustomAdapter(
  'custom_openai',
  'Custom OpenAI-compatible',
  'bearer',
  'gateway',
  'Any OpenAI-compatible gateway. Custom headers, balance endpoint, and arbitrary quota buckets.',
);
export const customAnthropic = createCustomAdapter(
  'custom_anthropic',
  'Custom Anthropic-compatible',
  'x_api_key',
  'gateway',
  'Any Anthropic-compatible gateway. Custom headers, balance endpoint, and arbitrary quota buckets.',
);
export const manualBucket = createCustomAdapter(
  'manual_bucket',
  'Manual Bucket',
  'none',
  'manual',
  'A manual quota bucket for web seats and subscriptions (Claude Pro, ChatGPT Plus, etc.).',
);

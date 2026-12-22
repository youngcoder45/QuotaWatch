import type { NormalizedSnapshot, ParsedLimitSignal, ProviderAdapter } from '../types';
import { classifyGeneric } from '../parsers/errors';
import { getHeader, num } from '../parsers/headers';
import { parseResetTime } from '../parsers/duration';
import { bearer, firstNumber, fetchJson, preset, snapshot, utcDayStart } from './common';

const HOSTS: Record<string, string> = {
  intl: 'https://api.moonshot.ai',
  cn: 'https://api.moonshot.cn',
};

function regionOf(account: { region?: string | null; config?: Record<string, any> }): 'intl' | 'cn' {
  const value = (account.region || account.config?.region || 'intl').toLowerCase();
  return value === 'cn' || value === 'china' ? 'cn' : 'intl';
}

const kimi: ProviderAdapter = {
  id: 'kimi',
  displayName: 'Kimi / Moonshot',
  category: 'api',
  description: 'Moonshot/Kimi balance polling, LIVE_HEADER rate limits and optional Admin usage. Region is pinned per saved key.',
  defaultBaseUrl: 'https://api.moonshot.ai',
  authType: 'bearer',
  telemetryModes: ['LIVE_API', 'LIVE_HEADER', 'PROXY_METER'],
  needsKey: true,
  docsHint:
    'Pick the region that matches your key. International keys only work on api.moonshot.ai (USD); China keys only on api.moonshot.cn (CNY). Keys are never sent to the other host.',
  credentialFields: [
    {
      key: 'config.region',
      label: 'Region',
      type: 'select',
      options: [
        { value: 'intl', label: 'International — api.moonshot.ai (USD)' },
        { value: 'cn', label: 'China Mainland — api.moonshot.cn (CNY)' },
      ],
      help: 'Saved with the key. Changing the region requires re-entering the key.',
    },
    { key: 'apiKey', label: 'API key', type: 'password', placeholder: 'sk-...' },
    {
      key: 'adminKey',
      label: 'Admin key (optional)',
      type: 'password',
      help: 'Needs billing:read for /v1/admin/organizations/usage/*.',
    },
  ],
  configFields: [{ key: 'usageType', label: 'Admin usage type', type: 'text', default: 'api', help: 'Path segment for the admin usage endpoint.' }],
  defaultLimitsPreset: [],
  buildDefaultPresets(account) {
    const region = regionOf(account);
    const currency = account.currency || (region === 'cn' ? 'CNY' : 'USD');
    return [
      preset({
        label: `Balance (${region === 'cn' ? 'api.moonshot.cn' : 'api.moonshot.ai'} · ${currency})`,
        modelPattern: '*',
        bucketKind: 'USD_BALANCE',
        windowKind: 'manual',
        limit: null,
        unit: currency,
        telemetrySource: 'LIVE_API',
      }),
      preset({
        label: 'Requests / min',
        modelPattern: '*',
        bucketKind: 'REQUESTS',
        windowKind: 'rolling_1m',
        telemetrySource: 'LIVE_HEADER',
        unit: 'requests',
        rawMetadata: { placeholder: true },
      }),
    ];
  },
  resolveBaseUrl(account) {
    // Strict region binding: a saved key is only ever sent to its own region host.
    return HOSTS[regionOf(account)];
  },
  async poll(account, secrets, opts = {}) {
    const key = secrets.apiKey?.trim();
    if (!key) return [];
    const host = HOSTS[regionOf(account)];
    const now = opts.now ?? Date.now();
    const out: NormalizedSnapshot[] = [];

    const res = await fetchJson(`${host}/v1/users/me/balance`, { headers: bearer(key) }, opts);
    if (!res.ok) throw new Error(`Kimi balance ${res.status}: ${res.text.slice(0, 300)}`);
    const data = res.json?.data ?? res.json ?? {};
    const available = firstNumber(data.available_balance, data.availableBalance);
    const voucher = firstNumber(data.voucher_balance, data.voucherBalance);
    const cash = firstNumber(data.cash_balance, data.cashBalance);
    const currency = account.currency || (regionOf(account) === 'cn' ? 'CNY' : 'USD');
    const deficit = cash != null && cash < 0;
    out.push(
      snapshot({
        modelPattern: '*',
        bucketKind: 'USD_BALANCE',
        windowKind: 'manual',
        limit: firstNumber(data.limit, account.config?.monthlyBudget),
        remaining: available,
        used: null,
        unit: currency,
        telemetrySource: 'LIVE_API',
        confidence: 'high',
        status: deficit ? 'CASH_DEFICIT' : undefined,
        rawMetadata: { availableBalance: available, voucherBalance: voucher, cashBalance: cash, deficit },
      }),
    );

    const adminKey = secrets.adminKey?.trim();
    if (adminKey) {
      const usageType = encodeURIComponent(account.config?.usageType || 'api');
      let cursor: string | null = null;
      let total = 0;
      const dayStart = utcDayStart(now);
      for (let page = 0; page < 10; page += 1) {
        const url = `${host}/v1/admin/organizations/usage/${usageType}?granularity=1h${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
        const ures = await fetchJson(url, { headers: bearer(adminKey) }, opts);
        if (ures.status === 404) break;
        if (!ures.ok) throw new Error(`Kimi admin usage ${ures.status}: ${ures.text.slice(0, 300)}`);
        const rows = ures.json?.data ?? ures.json?.items ?? ures.json?.results ?? [];
        for (const row of Array.isArray(rows) ? rows : []) {
          const ts = firstNumber(row?.timestamp, row?.created_at, row?.time);
          const tsMs = ts != null ? (ts > 1e11 ? ts : ts * 1000) : null;
          if (tsMs != null && tsMs < dayStart) continue;
          total += firstNumber(row?.total_tokens, row?.tokens, row?.input_tokens, row?.usage) ?? 0;
        }
        const next = ures.json?.next ?? ures.json?.cursor ?? ures.json?.pagination?.next;
        if (!next || next === cursor) break;
        cursor = String(next);
      }
      if (total > 0) {
        out.push(
          snapshot({
            modelPattern: '*',
            bucketKind: 'TOKENS',
            windowKind: 'fixed_daily_utc',
            limit: null,
            used: total,
            unit: 'tokens',
            telemetrySource: 'LIVE_API',
            confidence: 'medium',
            rawMetadata: { source: 'admin/organizations/usage', usageType },
          }),
        );
      }
    }
    return out;
  },
  parseResponseHeaders(headers, model, _status): ParsedLimitSignal[] {
    const limit = num(getHeader(headers, 'x-ratelimit-limit'));
    const remaining = num(getHeader(headers, 'x-ratelimit-remaining'));
    const resetRaw = getHeader(headers, 'x-ratelimit-reset');
    const resetAt = parseResetTime(resetRaw);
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
        meta: { resetRaw: resetRaw ?? null },
      },
    ];
  },
  classifyError(status, body, headers) {
    return classifyGeneric(status, body, headers, 'kimi');
  },
};

export default kimi;

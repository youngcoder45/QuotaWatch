import BillingScopeSetup from '../components/BillingScopeSetup';
import AccountingValue from '../components/AccountingValue';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../lib/store';
import { del, get, patch, post } from '../lib/api';
import type { AccountTelemetry, BucketTelemetry, LogRow } from '../lib/types';
import MeterBar from '../components/MeterBar';
import AddProviderModal from '../components/AddProviderModal';
import { DemoBadge, RiskBadge, TelemetryBadge } from '../components/LimitBadge';
import {
  bucketWindowLabel,
  fmtAgo,
  fmtCompact,
  fmtDateTime,
  fmtDuration,
  fmtNumber,
  fmtTime,
  fmtUnit,
  fmtUntil,
  fmtUsd,
  keyTag,
  riskStyle,
  statusChip,
} from '../lib/format';

const WINDOW_OPTIONS = [
  'rolling_1m',
  'rolling_5m',
  'rolling_10m',
  'rolling_1h',
  'rolling_5h',
  'rolling_24h',
  'rolling_7d',
  'fixed_daily_utc',
  'fixed_daily_pt',
  'weekly_monday_utc',
  'monthly_cycle_day',
  'manual',
];

function useNow(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function toDatetimeLocal(ts: number | null): string {
  if (ts == null) return '';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function buildSnippets(account: AccountTelemetry) {
  const proxyOrigin = window.location.port === '5173' ? 'http://127.0.0.1:4100' : window.location.origin;
  const base = `${proxyOrigin}/proxy/${account.slug}`;
  const openAiBase = `${base}/v1`;
  const anthropicLike = account.adapterId === 'anthropic' || account.adapterId === 'custom_anthropic';
  const modelBucket = account.buckets.find(
    (b) => b.modelPattern !== '*' && !b.modelPattern.startsWith('@') && !b.modelPattern.startsWith(':::') && !b.modelPattern.startsWith(':'),
  );
  const model = modelBucket?.modelPattern || 'your-model';
  const modelEscaped = model.replace(/\*/g, 'x');

  const curl = anthropicLike
    ? `curl ${base}/v1/messages \\
  -H "content-type: application/json" \\
  -H "x-api-key: <client-key-or-anything>" \\
  -H "anthropic-version: 2023-06-01" \\
  -d '{
    "model": "${modelEscaped}",
    "max_tokens": 256,
    "messages": [{"role": "user", "content": "hello"}]
  }'`
    : `curl ${openAiBase}/chat/completions \\
  -H "content-type: application/json" \\
  -H "authorization: Bearer <client-key-or-anything>" \\
  -d '{
    "model": "${modelEscaped}",
    "stream": true,
    "messages": [{"role": "user", "content": "hello"}]
  }'`;

  const tsSdk = anthropicLike
    ? `import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic({
  baseURL: '${base}',
  apiKey: process.env.ANTHROPIC_API_KEY ?? 'stored-key-is-injected',
});

const msg = await client.messages.create({
  model: '${modelEscaped}',
  max_tokens: 256,
  messages: [{ role: 'user', content: 'hello' }],
});`
    : `import OpenAI from 'openai';

const client = new OpenAI({
  baseURL: '${openAiBase}',
  apiKey: process.env.OPENAI_API_KEY ?? 'stored-key-is-injected',
});

const stream = await client.chat.completions.create({
  model: '${modelEscaped}',
  stream: true,
  messages: [{ role: 'user', content: 'hello' }],
});`;

  const pySdk = anthropicLike
    ? `from anthropic import Anthropic

client = Anthropic(base_url="${base}", api_key="stored-key-is-injected")
message = client.messages.create(
    model="${modelEscaped}",
    max_tokens=256,
    messages=[{"role": "user", "content": "hello"}],
)`
    : `from openai import OpenAI

client = OpenAI(base_url="${openAiBase}", api_key="stored-key-is-injected")
stream = client.chat.completions.create(
    model="${modelEscaped}",
    stream=True,
    messages=[{"role": "user", "content": "hello"}],
)`;

  const opencode = `{
  "provider": {
    "${account.slug}": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "${account.label}",
      "options": {
        "baseURL": "${openAiBase}",
        "apiKey": "stored-key-is-injected"
      },
      "models": {
        "${modelEscaped}": { "name": "${modelEscaped}" }
      }
    }
  }
}`;

  const kilo = `Kilo Code → Settings → Providers → API Provider → OpenAI Compatible
Base URL: ${openAiBase}
API Key:  stored-key-is-injected (or your Kilo key)
Model:    ${modelEscaped}
Tip: point Kilo BYOK at the proxy to capture microdollar cost, cache tokens and TTFT.`;

  const envVars = anthropicLike
    ? `ANTHROPIC_BASE_URL=${base}
# The proxy injects the stored x-api-key, or forwards your client header when no key is stored.
export ANTHROPIC_BASE_URL`
    : `OPENAI_BASE_URL=${openAiBase}
# Any OpenAI-compatible CLI (OpenCode, Kilo, SDKs) accepts OPENAI_BASE_URL.
export OPENAI_BASE_URL`;

  return [
    { id: 'curl', label: 'curl', code: curl },
    { id: 'ts', label: 'OpenAI SDK (TS)', code: tsSdk },
    { id: 'py', label: 'Python SDK', code: pySdk },
    { id: 'opencode', label: 'OpenCode config', code: opencode },
    { id: 'kilo', label: 'Kilo Code BYOK', code: kilo },
    { id: 'env', label: 'Environment variables', code: envVars },
  ];
}

export default function ProviderDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { telemetry, recentRequests, refreshTelemetry, addToast } = useApp();
  const now = useNow();
  const account = telemetry?.accounts.find((a) => a.id === id) || null;

  const [stats, setStats] = useState<any>(null);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [selectedLog, setSelectedLog] = useState<LogRow | null>(null);
  const [editingBucket, setEditingBucket] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<any>({});
  const [snippetTab, setSnippetTab] = useState('curl');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState('');
  const [testResult, setTestResult] = useState<any>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [manualPercents, setManualPercents] = useState<Record<string, string>>({});
  const liveRequests = recentRequests.filter((r) => r.accountId === id);
  const lastLiveKey = useRef<string>('');

  const loadData = useCallback(async () => {
    if (!id) return;
    try {
      const [statsRes, logsRes] = await Promise.all([
        get(`/api/accounts/${id}/stats?hours=24`),
        get(`/api/logs?accountId=${encodeURIComponent(id)}&limit=40`),
      ]);
      setStats(statsRes);
      setLogs(logsRes.logs || []);
    } catch {
      /* ignore */
    }
  }, [id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Merge SSE-arriving requests into the live feed.
  useEffect(() => {
    const latest = liveRequests[0];
    if (!latest) return;
    const key = `${latest.createdAt}:${latest.model}:${latest.statusCode}:${latest.latencyMs}`;
    if (key === lastLiveKey.current) return;
    lastLiveKey.current = key;
    setLogs((prev) => {
      if (prev.some((l) => l.createdAt === latest.createdAt && l.model === latest.model && l.statusCode === latest.statusCode)) {
        return prev;
      }
      const row: LogRow = {
        ...latest,
        id: -latest.createdAt,
        clientRequestId: null,
        errorCode: null,
        errorMessage: null,
        retryAfterSec: null,
        isAborted: false,
        cacheWriteTokens: 0,
        reasoningTokens: 0,
        costMicrodollars: latest.costUsd * 1_000_000,
        neuronsEst: 0,
        upstreamRequestId: null,
        rawHeaders: {},
        isByok: false,
        demo: false,
      };
      return [row, ...prev].slice(0, 60);
    });
  }, [liveRequests]);

  const snippets = useMemo(() => (account ? buildSnippets(account) : []), [account]);
  const activeSnippet = snippets.find((s) => s.id === snippetTab) || snippets[0];

  if (!account) {
    return (
      <div className="space-y-3">
        <div className="text-[14px]">Provider not found.</div>
        <Link to="/providers" className="btn">
          ← Back to providers
        </Link>
      </div>
    );
  }

  const tag = keyTag(account);
  const isDemo = account.demo;

  async function refreshAllData() {
    await refreshTelemetry();
    await loadData();
  }

  async function pollNow() {
    setBusy('poll');
    try {
      const result = await post<{ ok: boolean; error?: string; snapshots?: number }>(`/api/accounts/${account!.id}/poll`);
      addToast({
        kind: result.ok ? 'info' : 'error',
        severity: result.ok ? 'INFO' : 'ERROR',
        title: result.ok ? `Polled ${account!.label}` : `Poll failed: ${account!.label}`,
        body: result.ok ? `${result.snapshots ?? 0} snapshot(s) applied.` : result.error,
      });
      await refreshAllData();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Poll failed', body: String(err?.message || err) });
    } finally {
      setBusy('');
    }
  }

  async function testConnection() {
    setBusy('test');
    setTestResult(null);
    try {
      const result = await post(`/api/accounts/${account!.id}/test`);
      setTestResult(result);
    } catch (err: any) {
      setTestResult({ ok: false, error: String(err?.message || err), snapshots: [] });
    } finally {
      setBusy('');
    }
  }

  async function toggleEnabled() {
    setBusy('toggle');
    try {
      await patch(`/api/accounts/${account!.id}`, { isEnabled: !account!.isEnabled });
      await refreshTelemetry();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Update failed', body: String(err?.message || err) });
    } finally {
      setBusy('');
    }
  }

  async function resetPresets() {
    if (!window.confirm(`Reset buckets for "${account!.label}" to adapter presets? Existing bucket data for this provider will be replaced.`)) {
      return;
    }
    setBusy('presets');
    try {
      await post(`/api/accounts/${account!.id}/reset-presets`);
      addToast({ kind: 'info', severity: 'INFO', title: 'Buckets reset to presets' });
      await refreshAllData();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Reset failed', body: String(err?.message || err) });
    } finally {
      setBusy('');
    }
  }

  async function deleteAccount() {
    if (!window.confirm(`Delete "${account!.label}" and all of its buckets, logs, snapshots and alert events?`)) return;
    try {
      await del(`/api/accounts/${account!.id}`);
      await refreshTelemetry();
      navigate('/providers');
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Delete failed', body: String(err?.message || err) });
    }
  }

  function startEdit(bucket: BucketTelemetry) {
    setEditingBucket(bucket.id);
    setEditForm({
      label: bucket.label,
      limitValue: bucket.limit ?? '',
      usedValue: bucket.used ?? '',
      remainingValue: bucket.remaining ?? '',
      windowKind: bucket.windowKind,
      resetDayOfMonth: bucket.resetRule?.resetDayOfMonth ?? 1,
      resetAt: toDatetimeLocal(bucket.resetAt),
      unit: bucket.unit,
    });
  }

  async function saveBucket(bucket: BucketTelemetry) {
    setBusy(`bucket-${bucket.id}`);
    try {
      const resetAtMs = editForm.resetAt ? new Date(editForm.resetAt).getTime() : null;
      await patch(`/api/buckets/${bucket.id}`, {
        label: editForm.label,
        limitValue: editForm.limitValue === '' || editForm.limitValue == null ? null : Number(editForm.limitValue),
        usedValue: editForm.usedValue === '' || editForm.usedValue == null ? null : Number(editForm.usedValue),
        remainingValue: editForm.remainingValue === '' || editForm.remainingValue == null ? null : Number(editForm.remainingValue),
        unit: editForm.unit,
        resetAt: resetAtMs,
        resetRule: {
          type: editForm.windowKind,
          resetDayOfMonth: Number(editForm.resetDayOfMonth) || 1,
        },
        clearManualOverride: editForm.clearManual,
      });
      setEditingBucket(null);
      await refreshAllData();
      addToast({ kind: 'info', severity: 'INFO', title: `Updated ${bucket.label}` });
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Update failed', body: String(err?.message || err) });
    } finally {
      setBusy('');
    }
  }

  async function bucketAction(bucket: BucketTelemetry, path: 'reset' | 'mark-exhausted') {
    setBusy(`bucket-${bucket.id}`);
    try {
      await post(`/api/buckets/${bucket.id}/${path}`);
      await refreshAllData();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Action failed', body: String(err?.message || err) });
    } finally {
      setBusy('');
    }
  }

  async function applyManualPercent(bucket: BucketTelemetry) {
    const raw = manualPercents[bucket.id];
    if (raw === '' || raw == null) return;
    const percent = Math.max(0, Math.min(100, Number(raw)));
    if (!Number.isFinite(percent)) return;
    setBusy(`bucket-${bucket.id}`);
    try {
      await patch(`/api/buckets/${bucket.id}`, { limitValue: 100, usedValue: percent, unit: '%' });
      setManualPercents((prev) => ({ ...prev, [bucket.id]: '' }));
      await refreshAllData();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Update failed', body: String(err?.message || err) });
    } finally {
      setBusy('');
    }
  }

  async function copySnippet() {
    if (!activeSnippet) return;
    try {
      await navigator.clipboard.writeText(activeSnippet.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Copy failed', body: 'Select and copy the text manually.' });
    }
  }

  const zaiWarning =
    account.adapterId === 'zai'
      ? account.keyType === 'standard' || account.keyType === 'compatible'
        ? 'Standard API key selected. Coding Plan quota tracking needs a Coding Plan key and the /api/coding/paas/v4 base URL. Quota Poller results may not apply to this key type.'
        : 'Coding Plan key selected. Base URL: https://api.z.ai/api/coding/paas/v4. Keys are sent as raw Authorization (no Bearer prefix). The usage poller is UNOFFICIAL/BEST-EFFORT and fails closed if the schema drifts.'
      : null;

  const cacheTrend = Array.isArray(stats?.series)
    ? stats.series.map((s: any) => (s.cacheHitRate != null ? s.cacheHitRate * 100 : null)).filter((v: any) => v != null)
    : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to="/providers" className="text-[11px] text-muted hover:text-accent">
            ← Providers
          </Link>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <h1 className="text-[18px] font-medium">{account.label}</h1>
            {account.demo && <DemoBadge />}
            <RiskBadge level={account.riskLevel} />
            {!account.isEnabled && <span className="badge border-line text-muted">PAUSED</span>}
            {tag && <span className="badge border-line text-muted">{tag}</span>}
          </div>
          <div className="text-[12px] text-muted mt-0.5">
            {account.adapterName} · <span className="mono">/proxy/{account.slug}/…</span> · poll every {account.pollIntervalSec}s
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button className="btn btn-sm" onClick={() => void testConnection()} disabled={!!busy || isDemo}>
            {busy === 'test' ? 'Testing…' : 'Test Connection'}
          </button>
          <button className="btn btn-sm" onClick={() => void pollNow()} disabled={!!busy || isDemo}>
            {busy === 'poll' ? 'Polling…' : 'Poll Now'}
          </button>
          <button className="btn btn-sm" onClick={() => void toggleEnabled()} disabled={!!busy}>
            {account.isEnabled ? 'Pause' : 'Resume'}
          </button>
          <button className="btn btn-sm" onClick={() => setEditOpen(true)}>
            Edit provider
          </button>
          <button className="btn btn-sm" onClick={() => void resetPresets()} disabled={!!busy}>
            Reset buckets to presets
          </button>
          <button className="btn btn-sm btn-danger" onClick={() => void deleteAccount()}>
            Delete
          </button>
        </div>
      </div>

      {isDemo && (
        <div className="border border-warn/40 bg-[#211a0d] text-warn text-[12px] px-3 py-2 rounded-[4px]">
          This account contains clearly badged DEMO sample data. Polling is disabled for demo accounts; clear demo data in Settings when you are done previewing.
        </div>
      )}
      {zaiWarning && (
        <div className={`border rounded-[4px] px-3 py-2 text-[12px] ${account.keyType === 'coding' ? 'border-line text-muted' : 'border-warn/50 text-warn bg-[#211a0d]'}`}>
          {zaiWarning}
        </div>
      )}
      {account.poller.lastError && (
        <div className="border border-warn/40 bg-[#211a0d] text-warn text-[12px] px-3 py-2 rounded-[4px]">
          Last poll error{account.poller.failures > 1 ? ` (${account.poller.failures} failures)` : ''}:{' '}
          <span className="mono break-words">{account.poller.lastError}</span>
        </div>
      )}

      {testResult && (
        <div className="card p-3 text-[12px]">
          <div className="flex items-center justify-between gap-2">
            <div className={`font-mono ${testResult.ok ? 'text-ok' : 'text-crit'}`}>
              TEST CONNECTION: {testResult.ok ? 'OK' : 'FAILED'}
              {testResult.durationMs != null ? ` · ${testResult.durationMs} ms` : ''}
              {testResult.snapshotCount != null ? ` · ${testResult.snapshotCount} snapshot(s)` : ''}
            </div>
            <button className="btn btn-sm btn-ghost" onClick={() => setTestResult(null)}>
              Dismiss
            </button>
          </div>
          {testResult.error && <div className="text-crit mono mt-1 break-words">{String(testResult.error)}</div>}
          {testResult.message && <div className="text-muted mt-1">{String(testResult.message)}</div>}
          {Array.isArray(testResult.snapshots) && testResult.snapshots.length > 0 && (
            <div className="mt-2 overflow-x-auto thin-scroll">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="th">Model</th>
                    <th className="th">Kind</th>
                    <th className="th">Window</th>
                    <th className="th">Limit</th>
                    <th className="th">Used</th>
                    <th className="th">Remaining</th>
                    <th className="th">Reset</th>
                    <th className="th">Source</th>
                    <th className="th">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {testResult.snapshots.map((snap: any, idx: number) => (
                    <tr key={idx}>
                      <td className="td mono">{snap.modelPattern}</td>
                      <td className="td mono">{snap.bucketKind}</td>
                      <td className="td mono">{snap.windowKind}</td>
                      <td className="td mono">{snap.limit ?? '—'}</td>
                      <td className="td mono">{snap.used ?? '—'}</td>
                      <td className="td mono">{snap.remaining ?? '—'}</td>
                      <td className="td mono">{snap.resetAt ? fmtDateTime(snap.resetAt) : '—'}</td>
                      <td className="td">{snap.telemetrySource}</td>
                      <td className="td mono">{snap.status || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <details className="mt-2">
            <summary className="text-[11px] text-muted cursor-pointer">Raw sanitized response fields</summary>
            <pre className="mt-1 bg-canvas border border-line rounded-[4px] p-2 mono text-[10px] text-muted overflow-auto thin-scroll max-h-[220px]">
              {JSON.stringify(testResult.snapshots ?? testResult, null, 2)}
            </pre>
          </details>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-4">
        {/* Buckets column */}
        <div className="space-y-4">
          <section className="card">
            <div className="px-4 py-2.5 border-b border-line flex items-center justify-between gap-2">
              <div className="text-[13px] font-medium">Quota Buckets</div>
              <span className="text-[11px] text-muted">
                {account.buckets.length} bucket{account.buckets.length === 1 ? '' : 's'} · edit ceilings or check in manual values
              </span>
            </div>
            <div className="p-4 space-y-4">
              {account.docsHint && <div className="text-[11px] text-muted border-l-2 border-line pl-2.5">{account.docsHint}</div>}
              {account.adapterId === 'antigravity' && (
                <div className="text-[11px] text-muted border border-line rounded-[4px] p-2.5 bg-panel-2">
                  <div className="text-fg font-medium mb-1">Google Antigravity connector</div>
                  No REST quota API is used (no fake polling). Either edit the percentages below, or enable the opt-in
                  read-only local connector in the provider config and run{' '}
                  <span className="mono">scripts/antigravity-sync.mjs</span> on this machine. It reads local{' '}
                  <span className="mono">~/.gemini/antigravity-cli</span> metadata on 127.0.0.1 and POSTs only aggregated
                  percentages to <span className="mono">/api/ingest/antigravity</span>. OAuth tokens are never read or uploaded.
                  Current connector: <span className="text-fg">{account.config.localConnectorEnabled ? 'ENABLED' : 'disabled'}</span>.
                </div>
              )}
              {account.buckets.length === 0 && (
                <div className="text-[12px] text-muted">
                  No buckets. Use "Reset buckets to presets" to create them, or edit the provider config.
                </div>
              )}
              {account.buckets.map((bucket) => {
                const editing = editingBucket === bucket.id;
                const manualPercent = bucket.telemetrySource === 'MANUAL' && bucket.windowKind !== 'manual';
                const canMarkExhausted = bucket.rawMetadata?.canMarkExhausted || bucket.rawMetadata?.unpublishedCap || bucket.telemetrySource === 'MANUAL';
                return (
                  <div key={bucket.id} className="border border-line rounded-[4px] p-3 bg-panel">
                    <MeterBar bucket={bucket} now={now} showTelemetry showSparkline />
                    <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                      <RiskBadge level={bucket.metrics.riskLevel} />
                      <span className="badge border-line text-muted">confidence {bucket.confidence}</span>
                      {bucket.metrics.burnRate5m != null && (
                        <span className="badge border-line text-muted mono">
                          5m {fmtNumber(bucket.metrics.burnRate5m, 3)}/min · 30m {fmtNumber(bucket.metrics.burnRate30m, 3)}/min
                        </span>
                      )}
                      {bucket.metrics.etaSecondsToExhaustion != null && (
                        <span className="badge border-line text-muted mono">
                          ETA {fmtDuration(bucket.metrics.etaSecondsToExhaustion)}
                        </span>
                      )}
                      <span className="badge border-line text-muted" title={bucket.resetAt ? fmtDateTime(bucket.resetAt) : ''}>
                        reset {fmtUntil(bucket.resetAt, now)}
                      </span>
                    </div>

                    {manualPercent && (
                      <div className="flex flex-wrap items-center gap-2 mt-2.5 border-t border-line-soft pt-2.5">
                        <span className="text-[11px] text-muted">Check in % used:</span>
                        <input
                          className="input mono w-[90px] py-1"
                          type="number"
                          min={0}
                          max={100}
                          value={manualPercents[bucket.id] ?? ''}
                          placeholder={bucket.metrics.percentUsed != null ? bucket.metrics.percentUsed.toFixed(0) : '0'}
                          onChange={(e) => setManualPercents((prev) => ({ ...prev, [bucket.id]: e.target.value }))}
                        />
                        <button className="btn btn-sm" onClick={() => void applyManualPercent(bucket)} disabled={!!busy}>
                          Set %
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                      <button className="btn btn-sm" onClick={() => (editing ? setEditingBucket(null) : startEdit(bucket))}>
                        {editing ? 'Close edit' : 'Edit bucket'}
                      </button>
                      <button className="btn btn-sm" onClick={() => void bucketAction(bucket, 'reset')} disabled={!!busy}>
                        Reset Manually
                      </button>
                      {canMarkExhausted && (
                        <button className="btn btn-sm" onClick={() => void bucketAction(bucket, 'mark-exhausted')} disabled={!!busy}>
                          Mark Exhausted
                        </button>
                      )}
                      <details className="ml-auto">
                        <summary className="text-[11px] text-muted cursor-pointer">metadata</summary>
                        <pre className="mt-1 bg-canvas border border-line rounded-[4px] p-2 mono text-[10px] text-muted overflow-auto thin-scroll max-h-[160px]">
                          {JSON.stringify(
                            { bucketKind: bucket.bucketKind, windowKind: bucket.windowKind, resetRule: bucket.resetRule, raw: bucket.rawMetadata },
                            null,
                            2,
                          )}
                        </pre>
                      </details>
                    </div>

                    {editing && (
                      <div className="mt-3 border-t border-line pt-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div className="col-span-2">
                          <label className="label">Label</label>
                          <input className="input" value={editForm.label ?? ''} onChange={(e) => setEditForm({ ...editForm, label: e.target.value })} />
                        </div>
                        <div>
                          <label className="label">Limit</label>
                          <input className="input mono" type="number" value={editForm.limitValue ?? ''} onChange={(e) => setEditForm({ ...editForm, limitValue: e.target.value })} />
                        </div>
                        <div>
                          <label className="label">Used</label>
                          <input className="input mono" type="number" value={editForm.usedValue ?? ''} onChange={(e) => setEditForm({ ...editForm, usedValue: e.target.value })} />
                        </div>
                        <div>
                          <label className="label">Remaining</label>
                          <input className="input mono" type="number" value={editForm.remainingValue ?? ''} onChange={(e) => setEditForm({ ...editForm, remainingValue: e.target.value })} />
                        </div>
                        <div>
                          <label className="label">Unit</label>
                          <input className="input" value={editForm.unit ?? ''} onChange={(e) => setEditForm({ ...editForm, unit: e.target.value })} />
                        </div>
                        <div>
                          <label className="label">Window</label>
                          <select className="input" value={editForm.windowKind ?? ''} onChange={(e) => setEditForm({ ...editForm, windowKind: e.target.value })}>
                            {WINDOW_OPTIONS.map((w) => (
                              <option key={w} value={w}>
                                {w}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="label">Monthly reset day</label>
                          <input className="input mono" type="number" min={1} max={28} value={editForm.resetDayOfMonth ?? 1} onChange={(e) => setEditForm({ ...editForm, resetDayOfMonth: e.target.value })} />
                        </div>
                        <div className="col-span-2">
                          <label className="label">Reset at (local time)</label>
                          <input className="input mono" type="datetime-local" value={editForm.resetAt ?? ''} onChange={(e) => setEditForm({ ...editForm, resetAt: e.target.value })} />
                        </div>
                        <div className="col-span-2 sm:col-span-4 flex flex-wrap items-center gap-3">
                          <label className="flex items-center gap-2 text-[11px] text-muted cursor-pointer">
                            <input
                              type="checkbox"
                              checked={!!editForm.clearManual}
                              onChange={(e) => setEditForm({ ...editForm, clearManual: e.target.checked })}
                              className="accent-[#1f6feb]"
                            />
                            Clear manual override (resume automatic updates)
                          </label>
                          <div className="flex-1" />
                          <button className="btn btn-sm btn-primary" onClick={() => void saveBucket(bucket)} disabled={!!busy}>
                            {busy === `bucket-${bucket.id}` ? 'Saving…' : 'Save bucket'}
                          </button>
                        </div>
                        <div className="col-span-2 sm:col-span-4 text-[10px] text-muted">
                          Editing values pins this bucket (manual override) so pollers do not overwrite it. Use "Reset Manually" to unpin and recompute.
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Live request feed */}
          <section className="card">
            <div className="px-4 py-2.5 border-b border-line flex items-center justify-between gap-2">
              <div className="text-[13px] font-medium">Live Request Feed</div>
              <div className="flex items-center gap-2">
                <span className="flex items-center gap-1.5 text-[11px] text-muted">
                  <span className={`inline-block w-2 h-2 rounded-full ${liveRequests.length > 0 ? 'bg-ok' : 'bg-unknown'}`} />
                  SSE tail
                </span>
                <button className="btn btn-sm" onClick={() => void loadData()}>
                  Reload
                </button>
              </div>
            </div>
            {logs.length === 0 ? (
              <div className="px-4 py-4 text-[12px] text-muted">
                No proxied requests logged yet. Point a CLI or SDK at <span className="mono">/proxy/{account.slug}/…</span> to see traffic here.
              </div>
            ) : (
              <div className="overflow-x-auto thin-scroll max-h-[360px] overflow-y-auto">
                <table className="w-full border-collapse text-[11px]">
                  <thead className="sticky top-0 bg-panel">
                    <tr>
                      <th className="th">Time</th>
                      <th className="th">Model</th>
                      <th className="th">Status</th>
                      <th className="th">Tokens in/out</th>
                      <th className="th">Cached</th>
                      <th className="th">Latency</th>
                      <th className="th">TTFT</th>
                      <th className="th">Cost</th>
                      <th className="th">Flags</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((log) => {
                      const sc = statusChip(log.statusCode);
                      return (
                        <tr
                          key={`${log.id}-${log.createdAt}`}
                          className="hover:bg-panel-2 cursor-pointer"
                          onClick={() => setSelectedLog(log)}
                        >
                          <td className="td mono text-muted">{fmtTime(log.createdAt)}</td>
                          <td className="td mono">{log.model || '—'}</td>
                          <td className="td">
                            <span className={`badge border ${sc.border} ${sc.text} bg-panel`}>{log.statusCode}</span>
                          </td>
                          <td className="td mono">
                            {fmtCompact(log.inputTokens)} / {fmtCompact(log.outputTokens)}
                          </td>
                          <td className="td mono">{fmtCompact(log.cachedTokens)}</td>
                          <td className="td mono">{log.latencyMs} ms</td>
                          <td className="td mono">{log.ttftMs != null ? `${log.ttftMs} ms` : '—'}</td>
                          <td className="td mono">{fmtUsd(log.costUsd, true)}</td>
                          <td className="td">
                            <div className="flex flex-wrap gap-1">
                              {log.isStream ? <span className="badge border-line text-muted">stream</span> : null}
                              {log.isEstimated ? <span className="badge border-warn/50 text-warn">est</span> : null}
                              {log.isRetry ? <span className="badge border-warn/50 text-warn">retry</span> : null}
                              {log.demo ? <span className="badge border-warn/50 text-warn">demo</span> : null}
                              {log.errorClass && log.errorClass !== 'none' ? (
                                <span className="badge border-crit/50 text-crit">{log.errorClass}</span>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {selectedLog && (
              <div className="border-t border-line p-3 bg-panel-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[12px] font-medium">
                    Request detail · {selectedLog.model || '—'} · <span className="mono">HTTP {selectedLog.statusCode}</span>
                  </div>
                  <button className="btn btn-sm btn-ghost" onClick={() => setSelectedLog(null)}>
                    Close
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2 text-[11px]">
                  <div className="space-y-1">
                    <div>
                      <span className="text-muted">Endpoint:</span> <span className="mono">{selectedLog.endpoint}</span>
                    </div>
                    <div>
                      <span className="text-muted">Client request id:</span> <span className="mono">{selectedLog.clientRequestId || '—'}</span>
                    </div>
                    <div>
                      <span className="text-muted">Upstream request id:</span> <span className="mono">{selectedLog.upstreamRequestId || '—'}</span>
                    </div>
                    <div>
                      <span className="text-muted">Cache write / reasoning / neurons:</span>{' '}
                      <span className="mono">
                        {selectedLog.cacheWriteTokens} / {selectedLog.reasoningTokens} / {selectedLog.neuronsEst}
                      </span>
                    </div>
                    {selectedLog.errorMessage && (
                      <div className="text-crit">
                        Error {selectedLog.errorCode ? `(${selectedLog.errorCode})` : ''}: {selectedLog.errorMessage}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-muted mb-1">Sanitized rate-limit headers</div>
                    <pre className="bg-canvas border border-line rounded-[4px] p-2 mono text-[10px] text-muted overflow-auto thin-scroll max-h-[130px]">
                      {JSON.stringify(selectedLog.rawHeaders || {}, null, 2)}
                    </pre>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Right column */}
        <div className="space-y-4">
          <section className="card p-4">
            <div className="text-[13px] font-medium">Unified spend · UTC month to date</div>
            <AccountingValue value={account.accounting?.cost} />
            <BillingScopeSetup accountId={account.id} current={String(account.config.billingScope || '')} onSaved={refreshAllData} />
            <div className="text-[11px] text-muted mt-2">Provider reports include bypass traffic where supported. Local estimates may overlap partial reports.
              Billing scope: {account.config.billingScope || 'this account only'}.
            </div>
          </section>
          {/* Usage stats */}
          <section className="card">
            <div className="px-4 py-2.5 border-b border-line text-[13px] font-medium">Proxy Usage & Latency (24h)</div>
            <div className="p-4 space-y-3">
              {!stats ? (
                <div className="text-[12px] text-muted">Loading stats…</div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <div className="border border-line rounded-[4px] p-2">
                      <div className="panel-title">Requests</div>
                      <div className="mono text-[16px] mt-0.5">{fmtCompact(stats.totals?.requests ?? 0)}</div>
                      <div className="text-[10px] text-muted">{stats.totals?.errors ?? 0} errors</div>
                    </div>
                    <div className="border border-line rounded-[4px] p-2">
                      <div className="panel-title">Tokens</div>
                      <div className="mono text-[16px] mt-0.5">{fmtCompact(stats.totals?.tokens ?? 0)}</div>
                      <div className="text-[10px] text-muted">in + out</div>
                    </div>
                    <div className="border border-line rounded-[4px] p-2">
                      <div className="panel-title">Est. Spend</div>
                      <div className="mono text-[16px] mt-0.5">{fmtUsd(stats.totals?.costUsd ?? 0, true)}</div>
                      <div className="text-[10px] text-muted">from proxy logs</div>
                    </div>
                    <div className="border border-line rounded-[4px] p-2">
                      <div className="panel-title">Cache Hit Rate</div>
                      <div className="mono text-[16px] mt-0.5">
                        {stats.totals?.cacheHitRate != null ? `${(stats.totals.cacheHitRate * 100).toFixed(1)}%` : '—'}
                      </div>
                      <div className="text-[10px] text-muted">cached / (input + cached)</div>
                    </div>
                    <div className="border border-line rounded-[4px] p-2">
                      <div className="panel-title">Latency p50 / p95</div>
                      <div className="mono text-[14px] mt-0.5">
                        {stats.latencyMs?.p50 != null ? `${stats.latencyMs.p50} ms` : '—'} / {stats.latencyMs?.p95 != null ? `${stats.latencyMs.p95} ms` : '—'}
                      </div>
                    </div>
                    <div className="border border-line rounded-[4px] p-2">
                      <div className="panel-title">TTFT p50 / p95</div>
                      <div className="mono text-[14px] mt-0.5">
                        {stats.ttftMs?.p50 != null ? `${stats.ttftMs.p50} ms` : '—'} / {stats.ttftMs?.p95 != null ? `${stats.ttftMs.p95} ms` : '—'}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-muted mb-1">Cache hit-rate trend (5-minute buckets)</div>
                    {cacheTrend.length >= 2 ? (
                      <div className="flex items-center gap-2">
                        <svg width="100%" height="34" viewBox="0 0 300 34" preserveAspectRatio="none" role="img" aria-label="Cache hit rate trend">
                          <line x1="0" y1="33" x2="300" y2="33" stroke="#21262d" strokeWidth="1" />
                          <polyline
                            points={cacheTrend
                              .map((v: number, i: number) => `${(i / (cacheTrend.length - 1)) * 300},${33 - (Math.max(0, Math.min(100, v)) / 100) * 30}`)
                              .join(' ')}
                            fill="none"
                            stroke="#58a6ff"
                            strokeWidth="1.5"
                          />
                        </svg>
                        <span className="mono text-[11px] text-muted shrink-0">{cacheTrend[cacheTrend.length - 1].toFixed(1)}%</span>
                      </div>
                    ) : (
                      <div className="text-[11px] text-muted">Not enough cache data yet.</div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(stats.statusBreakdown || {}).map(([status, count]) => {
                      const sc = statusChip(Number(status));
                      return (
                        <span key={status} className={`badge border ${sc.border} ${sc.text} mono`}>
                          {status} × {String(count)}
                        </span>
                      );
                    })}
                    {Object.entries(stats.errorBreakdown || {}).map(([cls, count]) => (
                      <span key={cls} className="badge border-crit/50 text-crit mono">
                        {cls} × {String(count)}
                      </span>
                    ))}
                  </div>
                </>
              )}
            </div>
          </section>

          {/* Proxy integration snippets */}
          <section className="card">
            <div className="px-4 py-2.5 border-b border-line flex items-center justify-between gap-2">
              <div className="text-[13px] font-medium">Proxy Integration Snippets</div>
              <button className="btn btn-sm" onClick={() => void copySnippet()}>
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="p-4 space-y-2">
              <div className="text-[11px] text-muted">
                Proxy base: <span className="mono text-fg">/proxy/{account.slug}/v1</span>. Streaming (SSE) and non-streaming
                responses are tee-parsed for usage. Stored keys are injected server-side; with no stored key the client
                Authorization/x-api-key header is forwarded.
              </div>
              <div className="flex flex-wrap gap-1">
                {snippets.map((snippet) => (
                  <button
                    key={snippet.id}
                    className={`btn btn-sm ${snippetTab === snippet.id ? 'border-accent text-accent' : ''}`}
                    onClick={() => setSnippetTab(snippet.id)}
                  >
                    {snippet.label}
                  </button>
                ))}
              </div>
              {activeSnippet && (
                <pre className="bg-canvas border border-line rounded-[4px] p-3 mono text-[11px] text-fg overflow-auto thin-scroll max-h-[260px] whitespace-pre">
                  {activeSnippet.code}
                </pre>
              )}
              {account.adapterId === 'opencode' && (
                <div className="text-[10px] text-muted">
                  OpenCode note: the proxy sends its own User-Agent and forwards <span className="mono">x-opencode-session</span> untouched.
                </div>
              )}
            </div>
          </section>

          {/* Poller info */}
          <section className="card">
            <div className="px-4 py-2.5 border-b border-line text-[13px] font-medium">Poller</div>
            <div className="p-4 grid grid-cols-2 gap-2 text-[11px]">
              <div>
                <div className="text-muted">Last poll</div>
                <div className="mono">{account.poller.lastPollAt ? fmtAgo(account.poller.lastPollAt) : 'never'}</div>
              </div>
              <div>
                <div className="text-muted">Next poll</div>
                <div className="mono">
                  {account.demo
                    ? 'static demo'
                    : account.poller.nextPollAt
                      ? `in ${fmtDuration(Math.max(0, (account.poller.nextPollAt - now) / 1000))}`
                      : 'not scheduled'}
                </div>
              </div>
              <div>
                <div className="text-muted">Last success</div>
                <div className="mono">{account.poller.lastSuccessAt ? fmtAgo(account.poller.lastSuccessAt) : 'never'}</div>
              </div>
              <div>
                <div className="text-muted">Failures</div>
                <div className={`mono ${account.poller.failures > 0 ? 'text-warn' : ''}`}>
                  {account.poller.failures} {account.poller.stale ? '(stale)' : ''}
                </div>
              </div>
              <div className="col-span-2">
                <div className="text-muted">Key</div>
                <div className="mono text-muted break-all">
                  {Object.keys(account.maskedSecrets).length > 0
                    ? Object.entries(account.maskedSecrets)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(' · ')
                    : 'no stored key (proxy passthrough / manual / no key needed)'}
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      <AddProviderModal
        open={editOpen}
        account={account}
        onClose={() => setEditOpen(false)}
        onSaved={async (saved) => {
          addToast({ kind: 'info', severity: 'INFO', title: `Updated ${saved.label}` });
          await refreshAllData();
        }}
      />
    </div>
  );
}

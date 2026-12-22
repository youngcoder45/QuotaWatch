import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../lib/store';
import { get } from '../lib/api';
import type { LogRow } from '../lib/types';
import { fmtCompact, fmtDateTime, fmtTime, fmtUsd, statusChip } from '../lib/format';

interface Filters {
  accountId: string;
  model: string;
  status: string;
  errorClass: string;
  estimated: string;
  isRetry: string;
}

const EMPTY_FILTERS: Filters = {
  accountId: '',
  model: '',
  status: '',
  errorClass: '',
  estimated: '',
  isRetry: '',
};

const ERROR_CLASSES = [
  'rate_limit',
  'ramp_limit',
  'concurrency_limit',
  'billing',
  'overload',
  'auth',
  'bad_request',
  'server_error',
  'upstream',
  'none',
];

const PAGE_SIZE = 100;

export default function ProxyLogs() {
  const { telemetry } = useApp();
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<Filters>(EMPTY_FILTERS);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<LogRow | null>(null);
  const [loading, setLoading] = useState(false);

  const accounts = telemetry?.accounts ?? [];

  const queryString = useCallback(
    (extra?: Record<string, string | number>) => {
      const params = new URLSearchParams();
      if (applied.accountId) params.set('accountId', applied.accountId);
      if (applied.model.trim()) params.set('model', applied.model.trim());
      if (applied.status) params.set('status', applied.status);
      if (applied.errorClass) params.set('errorClass', applied.errorClass);
      if (applied.estimated) params.set('estimated', applied.estimated);
      if (applied.isRetry) params.set('isRetry', applied.isRetry);
      if (extra) {
        for (const [k, v] of Object.entries(extra)) params.set(k, String(v));
      }
      const text = params.toString();
      return text ? `?${text}` : '';
    },
    [applied],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get<{ logs: LogRow[]; total: number }>(`/api/logs${queryString({ limit: PAGE_SIZE, offset })}`);
      setLogs(res.logs || []);
      setTotal(res.total || 0);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [queryString, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  function applyFilters() {
    setOffset(0);
    setApplied({ ...filters });
    setSelected(null);
  }

  function resetFilters() {
    setFilters(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    setOffset(0);
    setSelected(null);
  }

  async function download(format: 'csv' | 'json') {
    try {
      const res = await fetch(`/api/logs/export${queryString({ format })}`, { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `quotawatch-logs.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
  }

  const page = Math.floor(offset / PAGE_SIZE) + 1;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-medium">Proxy Logs & Debugger</h1>
          <div className="text-[12px] text-muted">
            Every proxied request with sanitized rate-limit headers, classified errors, token usage and estimates.
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn btn-sm" onClick={() => void load()} disabled={loading}>
            {loading ? 'Loading…' : '↻ Refresh'}
          </button>
          <button className="btn btn-sm" onClick={() => void download('csv')}>
            Export CSV
          </button>
          <button className="btn btn-sm" onClick={() => void download('json')}>
            Export JSON
          </button>
        </div>
      </div>

      <div className="card p-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div>
            <label className="label">Provider</label>
            <select className="input" value={filters.accountId} onChange={(e) => setFilters({ ...filters, accountId: e.target.value })}>
              <option value="">All providers</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Model contains</label>
            <input className="input mono" value={filters.model} onChange={(e) => setFilters({ ...filters, model: e.target.value })} placeholder="gpt-5" />
          </div>
          <div>
            <label className="label">HTTP status</label>
            <input className="input mono" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} placeholder="429" />
          </div>
          <div>
            <label className="label">Error class</label>
            <select className="input" value={filters.errorClass} onChange={(e) => setFilters({ ...filters, errorClass: e.target.value })}>
              <option value="">Any</option>
              {ERROR_CLASSES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Estimated tokens</label>
            <select className="input" value={filters.estimated} onChange={(e) => setFilters({ ...filters, estimated: e.target.value })}>
              <option value="">Any</option>
              <option value="true">Yes (chars/4 fallback)</option>
              <option value="false">No (exact usage)</option>
            </select>
          </div>
          <div>
            <label className="label">Retry / double-count</label>
            <select className="input" value={filters.isRetry} onChange={(e) => setFilters({ ...filters, isRetry: e.target.value })}>
              <option value="">Any</option>
              <option value="true">Retries only</option>
              <option value="false">Non-retries</option>
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <button className="btn btn-primary btn-sm" onClick={applyFilters}>
            Apply filters
          </button>
          <button className="btn btn-sm" onClick={resetFilters}>
            Reset
          </button>
          <span className="text-[11px] text-muted">
            {total} log{total === 1 ? '' : 's'} · page {page} of {pages}
          </span>
          <div className="flex-1" />
          <button className="btn btn-sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>
            ← Prev
          </button>
          <button className="btn btn-sm" disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset(offset + PAGE_SIZE)}>
            Next →
          </button>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto thin-scroll">
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr>
                <th className="th">Time</th>
                <th className="th">Provider</th>
                <th className="th">Model</th>
                <th className="th">Status</th>
                <th className="th">Error class</th>
                <th className="th">In / Out</th>
                <th className="th">Cached</th>
                <th className="th">Cost</th>
                <th className="th">Latency / TTFT</th>
                <th className="th">Flags</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => {
                const sc = statusChip(log.statusCode);
                const account = accounts.find((a) => a.id === log.accountId);
                return (
                  <tr
                    key={log.id}
                    className={`hover:bg-panel-2 cursor-pointer ${selected?.id === log.id ? 'bg-panel-2' : ''}`}
                    onClick={() => setSelected(log)}
                  >
                    <td className="td mono text-muted whitespace-nowrap">{fmtDateTime(log.createdAt, telemetry?.timezone)}</td>
                    <td className="td">
                      {account?.label || log.accountId.slice(0, 8)}
                      {log.demo ? <span className="badge border-warn/50 text-warn ml-1">DEMO</span> : null}
                    </td>
                    <td className="td mono">{log.model || '—'}</td>
                    <td className="td">
                      <span className={`badge border ${sc.border} ${sc.text} bg-panel mono`}>{log.statusCode}</span>
                    </td>
                    <td className="td mono">{log.errorClass}</td>
                    <td className="td mono">
                      {fmtCompact(log.inputTokens)} / {fmtCompact(log.outputTokens)}
                    </td>
                    <td className="td mono">{fmtCompact(log.cachedTokens)}</td>
                    <td className="td mono">{fmtUsd(log.costUsd, true)}</td>
                    <td className="td mono">
                      {log.latencyMs} ms{log.ttftMs != null ? ` / ${log.ttftMs} ms` : ''}
                    </td>
                    <td className="td">
                      <div className="flex flex-wrap gap-1">
                        {log.isStream ? <span className="badge border-line text-muted">stream</span> : null}
                        {log.isEstimated ? <span className="badge border-warn/50 text-warn">est</span> : null}
                        {log.isRetry ? <span className="badge border-warn/50 text-warn">retry</span> : null}
                        {log.isAborted ? <span className="badge border-warn/50 text-warn">aborted</span> : null}
                        {log.isByok ? <span className="badge border-line text-muted">byok</span> : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {logs.length === 0 && !loading && (
                <tr>
                  <td className="td text-muted text-[12px]" colSpan={10}>
                    No log entries match the filters. Send a request through <span className="mono">/proxy/&lt;slug&gt;/…</span> to see it here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <div className="card p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[13px] font-medium">
                Log #{selected.id} · {selected.model || '—'} ·{' '}
                <span className="mono">HTTP {selected.statusCode}</span>
              </div>
              <div className="text-[11px] text-muted mono">
                {selected.endpoint} · {fmtTime(selected.createdAt)} · client {selected.clientRequestId || '—'} · upstream{' '}
                {selected.upstreamRequestId || '—'}
              </div>
            </div>
            <button className="btn btn-sm btn-ghost" onClick={() => setSelected(null)}>
              Close
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-[11px]">
            <div className="border border-line rounded-[4px] p-2">
              <div className="text-muted">Tokens</div>
              <div className="mono mt-0.5">
                in {selected.inputTokens} · out {selected.outputTokens}
              </div>
            </div>
            <div className="border border-line rounded-[4px] p-2">
              <div className="text-muted">Cache</div>
              <div className="mono mt-0.5">
                read {selected.cachedTokens} · write {selected.cacheWriteTokens}
              </div>
            </div>
            <div className="border border-line rounded-[4px] p-2">
              <div className="text-muted">Reasoning / neurons</div>
              <div className="mono mt-0.5">
                {selected.reasoningTokens} / {selected.neuronsEst}
              </div>
            </div>
            <div className="border border-line rounded-[4px] p-2">
              <div className="text-muted">Cost</div>
              <div className="mono mt-0.5">
                ${selected.costUsd.toFixed(6)}
                <div className="text-[10px] text-muted">{selected.costMicrodollars} µ$</div>
              </div>
            </div>
            <div className="border border-line rounded-[4px] p-2">
              <div className="text-muted">Latency / TTFT</div>
              <div className="mono mt-0.5">
                {selected.latencyMs} ms / {selected.ttftMs != null ? `${selected.ttftMs} ms` : '—'}
              </div>
            </div>
            <div className="border border-line rounded-[4px] p-2">
              <div className="text-muted">Retry-After / retry</div>
              <div className="mono mt-0.5">
                {selected.retryAfterSec != null ? `${selected.retryAfterSec}s` : '—'} · {selected.isRetry ? 'retry' : 'no'}
              </div>
            </div>
          </div>

          {(selected.errorClass !== 'none' || selected.errorMessage) && (
            <div className="border border-crit/40 rounded-[4px] p-3 text-[12px]">
              <div className="text-crit mono">
                {selected.errorClass}
                {selected.errorCode ? ` · ${selected.errorCode}` : ''}
              </div>
              {selected.errorMessage && <div className="text-muted mt-1 whitespace-pre-line break-words">{selected.errorMessage}</div>}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div>
              <div className="text-[11px] text-muted mb-1">Sanitized rate-limit / request-id headers</div>
              <pre className="bg-canvas border border-line rounded-[4px] p-3 mono text-[11px] text-muted overflow-auto thin-scroll max-h-[240px]">
                {JSON.stringify(selected.rawHeaders || {}, null, 2)}
              </pre>
            </div>
            <div>
              <div className="text-[11px] text-muted mb-1">Raw log record</div>
              <pre className="bg-canvas border border-line rounded-[4px] p-3 mono text-[11px] text-muted overflow-auto thin-scroll max-h-[240px]">
                {JSON.stringify(
                  {
                    id: selected.id,
                    accountId: selected.accountId,
                    endpoint: selected.endpoint,
                    isStream: selected.isStream,
                    statusCode: selected.statusCode,
                    errorClass: selected.errorClass,
                    isEstimated: selected.isEstimated,
                    isAborted: selected.isAborted,
                    isRetry: selected.isRetry,
                    isByok: selected.isByok,
                    demo: selected.demo,
                    createdAt: selected.createdAt,
                  },
                  null,
                  2,
                )}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import AccountingValue from '../components/AccountingValue';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../lib/store';
import ProviderCard from '../components/ProviderCard';
import { DemoBadge, RiskBadge, TelemetryBadge } from '../components/LimitBadge';
import { get, post } from '../lib/api';
import {
  RISK_ORDER,
  bucketWindowLabel,
  fmtCompact,
  fmtDuration,
  fmtNumber,
  fmtUnit,
  fmtUntil,
  fmtUsd,
  keyTag,
  riskStyle,
} from '../lib/format';

function useNow(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

type SortKey = 'risk' | 'name' | 'tightest';

export default function Overview() {
  const { telemetry, addToast, refreshTelemetry } = useApp();
  const now = useNow();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [telemetryFilter, setTelemetryFilter] = useState('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('risk');
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get<{ paused: boolean }>('/api/polling')
      .then((result) => setPaused(result.paused))
      .catch(() => undefined);
  }, []);

  const accounts = telemetry?.accounts ?? [];
  const summary = telemetry?.summary;
  const priority = telemetry?.priority ?? [];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = accounts.filter((account) => {
      if (q) {
        const haystack = [
          account.label,
          account.adapterName,
          account.slug,
          account.keyType || '',
          account.region || '',
          ...account.buckets.map((b) => `${b.label} ${b.modelPattern}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      if (statusFilter !== 'ALL' && account.riskLevel !== statusFilter) return false;
      if (telemetryFilter !== 'ALL') {
        const hasMode = account.buckets.some((b) => b.telemetrySource === telemetryFilter);
        if (!hasMode) return false;
      }
      return true;
    });
    return list.sort((a, b) => {
      if (sortKey === 'name') return a.label.localeCompare(b.label);
      if (sortKey === 'tightest') {
        const etaA = a.tightestBucket?.metrics.etaSecondsToExhaustion ?? Number.POSITIVE_INFINITY;
        const etaB = b.tightestBucket?.metrics.etaSecondsToExhaustion ?? Number.POSITIVE_INFINITY;
        if (etaA !== etaB) return etaA - etaB;
      }
      const risk = (RISK_ORDER[a.riskLevel] ?? 9) - (RISK_ORDER[b.riskLevel] ?? 9);
      if (risk !== 0) return risk;
      return (b.tightestBucket?.metrics.percentUsed ?? -1) - (a.tightestBucket?.metrics.percentUsed ?? -1);
    });
  }, [accounts, query, statusFilter, telemetryFilter, sortKey]);

  async function togglePolling() {
    setBusy(true);
    try {
      const result = await post<{ paused: boolean }>('/api/polling', { paused: !paused });
      setPaused(result.paused);
      addToast({ kind: 'info', severity: 'INFO', title: result.paused ? 'Polling paused' : 'Polling resumed' });
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Failed to change polling', body: String(err?.message || err) });
    } finally {
      setBusy(false);
    }
  }

  async function refreshAll() {
    setBusy(true);
    try {
      const result = await post<{ ok: boolean; count: number; failed: number }>('/api/poll-all');
      addToast({
        kind: 'info',
        severity: 'INFO',
        title: `Polled ${result.count} provider(s)`,
        body: result.failed > 0 ? `${result.failed} poll(s) failed; check provider cards for details.` : undefined,
      });
      await refreshTelemetry();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Refresh failed', body: String(err?.message || err) });
    } finally {
      setBusy(false);
    }
  }

  if (!telemetry || !summary) {
    return <div className="text-muted text-[13px]">Loading telemetry…</div>;
  }

  const tightest = summary.tightest;
  const tightestStyle = riskStyle(tightest?.riskLevel || 'OK');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-medium">Overview</h1>
          <div className="text-[12px] text-muted">
            Provider reports, observed usage and quota estimates across your accounts
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="badge border-line text-fg bg-panel mono" title="Current UTC time">
            UTC {new Date(now).toISOString().slice(11, 19)}
          </span>
          <span
            className={`badge ${summary.peakDeepSeek ? 'text-warn border-warn/60' : 'text-ok border-ok/60'} bg-panel`}
            title="DeepSeek UTC peak pricing: Mon–Fri 01:00–04:00 and 06:00–10:00 UTC. Weekends are off-peak."
          >
            DeepSeek {summary.peakDeepSeek ? 'PEAK' : 'OFF-PEAK'}
          </span>
          <span
            className={`badge ${summary.ollamaOffPeak ? 'text-ok border-ok/60' : 'text-warn border-warn/60'} bg-panel`}
            title="Ollama Cloud off-peak: weekends + weekdays outside 12:00–18:00 UTC"
          >
            Ollama Cloud {summary.ollamaOffPeak ? 'OFF-PEAK' : 'PEAK'}
          </span>
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
        <div className="card p-3">
          <div className="panel-title">Active Providers</div>
          <div className="mono text-[20px] mt-1">
            {summary.activeProviders}
            <span className="text-muted text-[13px]"> / {summary.totalProviders}</span>
          </div>
          <div className="text-[11px] text-muted mt-0.5">{summary.inFlight} in-flight request{summary.inFlight === 1 ? '' : 's'}</div>
        </div>
        <div className="card p-3 col-span-2 md:col-span-1 xl:col-span-2">
          <div className="panel-title">Tightest Limit Right Now</div>
          {tightest ? (
            <Link to={`/providers/${tightest.accountId}`} className="block mt-1 group">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-medium truncate group-hover:text-accent" title={`${tightest.accountLabel} · ${tightest.bucketLabel}`}>
                  {tightest.accountLabel} · {tightest.bucketLabel}
                </span>
                <RiskBadge level={tightest.riskLevel} />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[11px] text-muted">
                <span className={`mono ${tightestStyle.text}`}>
                  {tightest.percentUsed != null ? `${tightest.percentUsed.toFixed(1)}% used` : `${fmtUnit(tightest.remaining, tightest.unit)} left`}
                </span>
                {tightest.etaSecondsToExhaustion != null && (
                  <span className="mono">ETA {fmtDuration(tightest.etaSecondsToExhaustion)}</span>
                )}
                <span className="mono">reset in {fmtDuration(tightest.timeUntilResetSeconds)}</span>
                <TelemetryBadge mode={tightest.telemetrySource} />
              </div>
            </Link>
          ) : (
            <div className="text-[12px] text-muted mt-1">
              No telemetry yet. Add a provider key, or enter a manual value on a provider.
            </div>
          )}
        </div>
        <div className="card p-3">
          <div className="panel-title">Alerts Firing</div>
          <div className={`mono text-[20px] mt-1 ${summary.alertsFiring > 0 ? 'text-crit' : 'text-fg'}`}>{summary.alertsFiring}</div>
          <Link to="/alerts" className="text-[11px] text-muted hover:text-accent">
            View alert timeline →
          </Link>
        </div>
        <div className="card p-3">
          <div className="panel-title">Month-to-date Requests</div>
          <div className="mono text-[20px] mt-1">{fmtCompact(summary.accounting?.requestsReported)} reported</div>
          <div className="text-[11px] text-muted">{fmtCompact(summary.accounting?.requestsLocal)} observed locally</div>
          <div className="text-[11px] text-muted mt-0.5">tokens: {fmtCompact(summary.accounting?.tokensReported)} reported · {fmtCompact(summary.accounting?.tokensLocal)} local</div>
        </div>
        <div className="card p-3">
          <div className="panel-title">Month-to-date Reported Spend</div>
          <div className="mono text-[20px] mt-1">{fmtUsd(summary.accounting?.reportedUsd, true)}</div>
          <div className="text-[11px] text-muted mt-0.5">{summary.accounting?.provisionalUsd != null ? fmtUsd(summary.accounting.provisionalUsd, true) + ' local estimate (may overlap)' : 'Local cost unknown'}
            <div>{summary.accounting?.unknownScopes ?? 0} scopes with incomplete coverage · UTC month</div>
            <div>{summary.accounting?.unverifiedScopes ?? 0} unverified billing scopes excluded</div></div>
        </div>
      </div>

      {/* All providers table */}
      <section className="card">
        <div className="px-4 py-2.5 border-b border-line flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-medium">All Providers</span>
            <span className="badge border-line text-muted">{filtered.length}</span>
          </div>
          <span className="text-[11px] text-muted hidden sm:inline">
            one row per provider: tightest limit, spend and data source. Proxy traffic is optional.
          </span>
        </div>
        {filtered.length === 0 ? (
          <div className="px-4 py-3 text-[12px] text-muted">No provider matches the current filters.</div>
        ) : (
          <div className="overflow-x-auto thin-scroll">
            <table className="w-full text-[12px] border-collapse">
              <thead>
                <tr>
                  <th className="th">Provider</th>
                  <th className="th">Data source</th>
                  <th className="th">Tightest limit</th>
                  <th className="th">Used</th>
                  <th className="th">ETA to 0</th>
                  <th className="th">Reset in</th>
                  <th className="th">MTD spend (UTC)</th>
                  <th className="th">Reported balances</th>
                  <th className="th">Risk</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((account) => {
                  const bucket = account.tightestBucket;
                  const hasData = account.buckets.some(
                    (b) => b.used != null || b.remaining != null,
                  );
                  const sources = account.telemetrySources.length > 0 ? account.telemetrySources : ['MANUAL'];
                  return (
                    <tr key={account.id} className="hover:bg-panel-2">
                      <td className="td">
                        <Link to={`/providers/${account.id}`} className="hover:text-accent font-medium">
                          {account.label}
                        </Link>
                        {account.demo && (
                          <span className="ml-1.5">
                            <DemoBadge />
                          </span>
                        )}
                        {!hasData && (
                          <div className="text-[10px] text-warn">
                            No observed quota — connect a supported source or enter usage
                          </div>
                        )}
                      </td>
                      <td className="td">
                        <div className="flex flex-wrap gap-1">
                          {sources.slice(0, 2).map((mode) => (
                            <TelemetryBadge key={mode} mode={mode} />
                          ))}
                          {sources.length > 2 && (
                            <span className="text-[10px] text-muted">+{sources.length - 2}</span>
                          )}
                        </div>
                        <div className="text-[10px] text-muted">{account.sourceHealth?.status ?? 'No direct poll'}
                          {account.sourceHealth && ' · ' + fmtDuration((now - account.sourceHealth.observedAt) / 1000) + ' ago'}
                        </div>
                      </td>
                      <td className="td">{bucket ? bucket.label + (bucket.isStale ? ' (stale)' : '') : '—'}</td>
                      <td className="td mono">
                        {bucket?.metrics.percentUsed != null
                          ? `${bucket.metrics.percentUsed.toFixed(1)}%`
                          : '—'}
                      </td>
                      <td className="td mono">
                        {bucket?.metrics.etaSecondsToExhaustion != null && bucket.metrics.willExhaustBeforeReset
                          ? fmtDuration(bucket.metrics.etaSecondsToExhaustion)
                          : '—'}
                      </td>
                      <td className="td mono">
                        {bucket ? fmtDuration(bucket.metrics.timeUntilResetSeconds) : '—'}
                      </td>
                      <td className="td"><AccountingValue value={account.accounting?.cost} />
                        {!account.config.billingScope && <div className="text-[10px] text-warn">Set billing scope to include in global totals</div>}
                      </td>
                      <td className="td mono">{account.buckets.filter(b => b.bucketKind === 'USD_BALANCE' && b.remaining != null).map(b =>
                        <div key={b.id}>{fmtUnit(b.remaining, b.unit)} <span className="text-[10px] text-muted">{b.label}</span></div>
                      )}</td>
                      <td className="td">
                        {hasData ? (
                          <RiskBadge level={account.riskLevel} />
                        ) : (
                          <Link to={`/providers/${account.id}`} className="text-accent hover:underline">
                            Set up →
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Priority strip */}
      <section className="card">
        <div className="px-4 py-2.5 border-b border-line flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-medium">Will Hit Limit Soon</span>
            <span className="badge border-line text-muted">{priority.length}</span>
          </div>
          <span className="text-[11px] text-muted hidden sm:inline">
            sorted by smallest ETA to exhaustion, only buckets projected to hit 0 before reset
          </span>
        </div>
        {priority.length === 0 ? (
          <div className="px-4 py-3 text-[12px] text-muted">
            No bucket is projected to exhaust before its reset at the current burn rate.
          </div>
        ) : (
          <div className="overflow-x-auto thin-scroll">
            <table className="w-full text-[12px] border-collapse">
              <thead>
                <tr>
                  <th className="th">#</th>
                  <th className="th">Provider</th>
                  <th className="th">Bucket</th>
                  <th className="th">Remaining / Limit</th>
                  <th className="th">Used</th>
                  <th className="th">Burn rate</th>
                  <th className="th">ETA to 0</th>
                  <th className="th">Reset in</th>
                  <th className="th">Risk</th>
                  <th className="th">Source</th>
                </tr>
              </thead>
              <tbody>
                {priority.map((item, index) => {
                  const account = accounts.find((a) => a.id === item.accountId);
                  const bucket = account?.buckets.find((b) => b.id === item.bucketId);
                  return (
                    <tr key={`${item.accountId}:${item.bucketId}`} className="hover:bg-panel-2">
                      <td className="td mono text-muted">{index + 1}</td>
                      <td className="td">
                        <Link to={`/providers/${item.accountId}`} className="hover:text-accent font-medium">
                          {item.accountLabel}
                        </Link>
                        {item.demo && (
                          <span className="ml-1.5">
                            <DemoBadge />
                          </span>
                        )}
                      </td>
                      <td className="td">
                        <div>{item.bucketLabel}</div>
                        <div className="text-[10px] text-muted">{bucket ? bucketWindowLabel(bucket.windowKind) : item.bucketKind}</div>
                      </td>
                      <td className="td mono">
                        {fmtUnit(item.remaining, item.unit)} / {item.limit != null ? fmtUnit(item.limit, item.unit) : '—'}
                      </td>
                      <td className="td mono">{item.percentUsed != null ? `${item.percentUsed.toFixed(1)}%` : '—'}</td>
                      <td className="td mono">{bucket?.metrics.burnRatePerMin ? `${fmtNumber(bucket.metrics.burnRatePerMin, 3)} /min` : '—'}</td>
                      <td className={`td mono font-medium ${riskStyle(item.riskLevel).text}`}>{fmtDuration(item.etaSecondsToExhaustion)}</td>
                      <td className="td mono">{fmtDuration(item.timeUntilResetSeconds)}</td>
                      <td className="td">
                        <RiskBadge level={item.riskLevel} />
                      </td>
                      <td className="td">
                        <TelemetryBadge mode={item.telemetrySource} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="input max-w-[260px]"
          placeholder="Search providers, models, keys…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select className="input w-auto" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by risk">
          <option value="ALL">All statuses</option>
          <option value="OK">OK</option>
          <option value="WATCH">Watch</option>
          <option value="WARNING">Warning</option>
          <option value="CRITICAL">Critical</option>
          <option value="EXHAUSTED">Exhausted</option>
        </select>
        <select className="input w-auto" value={telemetryFilter} onChange={(e) => setTelemetryFilter(e.target.value)} aria-label="Filter by telemetry mode">
          <option value="ALL">All telemetry modes</option>
          <option value="LIVE_API">LIVE_API</option>
          <option value="LIVE_HEADER">LIVE_HEADER</option>
          <option value="PROXY_METER">PROXY_METER</option>
          <option value="LOCAL_DAEMON">LOCAL_DAEMON</option>
          <option value="MANUAL">MANUAL</option>
        </select>
        <select className="input w-auto" value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} aria-label="Sort providers">
          <option value="risk">Sort: risk first</option>
          <option value="tightest">Sort: soonest ETA</option>
          <option value="name">Sort: name</option>
        </select>
        <div className="flex-1" />
        <button className="btn" onClick={togglePolling} disabled={busy}>
          {paused ? '▶ Resume polling' : '❚❚ Pause polling'}
        </button>
        <button className="btn" onClick={refreshAll} disabled={busy}>
          {busy ? 'Working…' : '↻ Refresh All'}
        </button>
      </div>

      {/* Provider grid */}
      {accounts.length === 0 ? (
        <div className="card p-8 text-center">
          <div className="text-[14px] font-medium">No providers configured yet</div>
          <div className="text-[12px] text-muted mt-1 max-w-[520px] mx-auto">
            Production startup is clean with zero fake numbers. Add a provider with its API key. The proxy is optional.
            To preview the UI first, you can seed clearly badged DEMO data in Settings.
          </div>
          <div className="flex items-center justify-center gap-2 mt-4">
            <Link to="/providers" className="btn btn-primary">
              Add a provider
            </Link>
            <Link to="/settings" className="btn">
              Seed DEMO data
            </Link>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card p-6 text-[12px] text-muted text-center">No provider matches the current filters.</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filtered.map((account) => (
            <ProviderCard key={account.id} account={account} now={now} />
          ))}
        </div>
      )}

      {paused && (
        <div className="text-[11px] text-warn border border-warn/40 rounded-[4px] px-3 py-2 bg-[#211a0d]">
          Background polling is paused. The proxy still logs requests and manual polls still work.
        </div>
      )}
    </div>
  );
}

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AccountTelemetry, BucketTelemetry } from '../lib/types';
import { RISK_ORDER } from '../lib/format';
import { post, patch } from '../lib/api';
import { useApp } from '../lib/store';
import MeterBar from './MeterBar';
import { DemoBadge, RiskBadge, Tag, TelemetryBadge } from './LimitBadge';
import { fmtDuration, fmtUntil, keyTag, telemetryStyle } from '../lib/format';

function sortBuckets(buckets: BucketTelemetry[]): BucketTelemetry[] {
  return [...buckets].sort((a, b) => {
    const r = (RISK_ORDER[a.metrics.riskLevel] ?? 9) - (RISK_ORDER[b.metrics.riskLevel] ?? 9);
    if (r !== 0) return r;
    return (b.metrics.percentUsed ?? -1) - (a.metrics.percentUsed ?? -1);
  });
}

export default function ProviderCard({ account, now }: { account: AccountTelemetry; now: number }) {
  const navigate = useNavigate();
  const { addToast, refreshTelemetry, telemetry } = useApp();
  const [busy, setBusy] = useState(false);

  const buckets = sortBuckets(account.buckets.filter((b) => !b.isPlaceholder));
  const visible = buckets.slice(0, 3);
  const tightest = account.tightestBucket;
  const primaryTelemetry = tightest?.telemetrySource || account.telemetrySources[0] || 'MANUAL';
  const isInformational = buckets.some((b) => b.rawMetadata?.informational === true);
  const tag = keyTag(account);
  const sessionStartedAt = Number(account.config?.sessionStartedAt || 0);
  const risk = account.riskLevel;

  async function refreshNow(e: React.MouseEvent) {
    e.stopPropagation();
    setBusy(true);
    try {
      const result = await post<{ ok: boolean; error?: string }>(`/api/accounts/${account.id}/poll`);
      addToast({
        kind: result.ok ? 'info' : 'error',
        severity: result.ok ? 'INFO' : 'ERROR',
        title: result.ok ? `${account.label}: poll complete` : `${account.label}: poll failed`,
        body: result.error,
      });
      await refreshTelemetry();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Poll failed', body: String(err?.message || err) });
    } finally {
      setBusy(false);
    }
  }

  async function toggleEnabled(e: React.MouseEvent) {
    e.stopPropagation();
    setBusy(true);
    try {
      await patch(`/api/accounts/${account.id}`, { isEnabled: !account.isEnabled });
      await refreshTelemetry();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Update failed', body: String(err?.message || err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="card p-3.5 hover:border-[#484f58] transition-colors cursor-pointer flex flex-col gap-3"
      onClick={() => navigate(`/providers/${account.id}`)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter') navigate(`/providers/${account.id}`);
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[13px] font-medium truncate max-w-[220px]" title={account.label}>
              {account.label}
            </span>
            {account.demo && <DemoBadge />}
            {!account.isEnabled && <Tag>PAUSED</Tag>}
            {account.poller.stale && <Tag title={account.poller.lastError || ''}>POLLER STALE</Tag>}
          </div>
          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            <span className="text-[11px] text-muted">{account.adapterName}</span>
            {tag && <span className="text-[10px] text-muted border border-line px-1.5 py-0.5 rounded-[3px]">{tag}</span>}
            <TelemetryBadge mode={primaryTelemetry} />
          </div>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          {!isInformational && <RiskBadge level={risk} />}
          <div className="flex items-center gap-1">
            <button
              className="btn btn-sm btn-ghost px-1.5 text-muted hover:text-fg"
              onClick={refreshNow}
              disabled={busy || !account.isEnabled || account.demo}
              title={account.demo ? 'Demo data is static' : 'Poll now'}
            >
              ↻
            </button>
            <button
              className="btn btn-sm btn-ghost px-1.5 text-muted hover:text-fg"
              onClick={toggleEnabled}
              disabled={busy}
              title={account.isEnabled ? 'Pause polling (and proxy access)' : 'Resume'}
            >
              {account.isEnabled ? '❚❚' : '▶'}
            </button>
          </div>
        </div>
      </div>

      {isInformational ? (
        <div className="space-y-1.5">
          <MeterBar bucket={buckets[0]} now={now} compact />
          <div className="text-[11px] text-muted">
            Models: {(buckets[0]?.rawMetadata?.models || []).join(', ') || '—'}
          </div>
          {account.config?.dailyUsageNote && (
            <div className="text-[11px] text-muted">Note: {account.config.dailyUsageNote}</div>
          )}
          {sessionStartedAt > 0 && now > sessionStartedAt && (
            <div className="text-[11px] text-muted font-mono">Session: {fmtDuration((now - sessionStartedAt) / 1000)}</div>
          )}
        </div>
      ) : visible.length > 0 ? (
        <div className="space-y-3">
          {visible.map((bucket) => (
            <MeterBar key={bucket.id} bucket={bucket} now={now} compact showSparkline />
          ))}
          {buckets.length > 3 && (
            <div className="text-[10px] text-muted">+{buckets.length - 3} more bucket{buckets.length - 3 === 1 ? '' : 's'}</div>
          )}
        </div>
      ) : (
        <div className="text-[12px] text-muted border border-dashed border-line rounded-[4px] px-3 py-4 text-center">
          No quota buckets yet. Open to add or reset buckets.
        </div>
      )}

      {account.poller.lastError && (
        <div className="text-[10px] text-warn font-mono truncate" title={account.poller.lastError}>
          poll error: {account.poller.lastError}
        </div>
      )}
      {tightest && !isInformational && (
        <div className="flex items-center justify-between text-[10px] text-muted border-t border-line-soft pt-2 -mb-0.5">
          <span>
            {fmtUntil(tightest.resetAt, now) !== '—' ? `next reset in ${fmtUntil(tightest.resetAt, now)}` : 'no scheduled reset'}
          </span>
          <span className="flex items-center gap-2">
            {account.poller.lastSuccessAt && <span>polled {fmtUntil(account.poller.lastSuccessAt, now).replace('resetting…', 'now')}</span>}
            <span className={telemetryStyle(primaryTelemetry).text}>{account.buckets.length} bucket{account.buckets.length === 1 ? '' : 's'}</span>
          </span>
        </div>
      )}
    </div>
  );
}

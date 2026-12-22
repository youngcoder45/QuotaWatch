import type { BucketTelemetry } from '../lib/types';
import {
  bucketWindowLabel,
  fmtDuration,
  fmtUnit,
  fmtUntil,
  riskStyle,
} from '../lib/format';
import BurnRateSparkline from './BurnRateSparkline';
import { TelemetryBadge } from './LimitBadge';

interface Props {
  bucket: BucketTelemetry;
  compact?: boolean;
  now?: number;
  showTelemetry?: boolean;
  showSparkline?: boolean;
}

/** Flat quota meter: solid bar, exact remaining/limit, reset countdown, burn arrow and optional sparkline. */
export default function MeterBar({ bucket, compact = false, now = Date.now(), showTelemetry = false, showSparkline = false }: Props) {
  const m = bucket.metrics;
  const style = riskStyle(m.riskLevel);
  const hasPercent = m.percentUsed != null;
  const width = hasPercent ? Math.max(0, Math.min(100, m.percentUsed as number)) : 0;
  const burn = m.burnRatePerMin ?? 0;
  const informational = bucket.rawMetadata?.informational === true;

  if (informational) {
    return (
      <div className="border border-line rounded-[4px] bg-panel-2 px-2.5 py-2">
        <div className="text-[12px] font-medium">{bucket.label}</div>
        <div className="font-mono text-[10px] text-ok mt-1 uppercase tracking-wider">AD_FUNDED / UNLIMITED</div>
      </div>
    );
  }

  const barColor = style.bg;
  const percentText = hasPercent ? `${(m.percentUsed as number).toFixed(1)}%` : null;

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`${compact ? 'text-[12px]' : 'text-[13px]'} font-medium truncate`} title={bucket.label}>
            {bucket.label}
          </span>
          {showTelemetry && <TelemetryBadge mode={bucket.telemetrySource} />}
          {bucket.manualOverride && (
            <span className="badge text-muted border-line" title="Manual override is active; automatic updates are paused for this bucket">
              MANUAL OVERRIDE
            </span>
          )}
        </div>
        <div className={`mono ${compact ? 'text-[11px]' : 'text-[12px]'} ${style.text} shrink-0`}>
          {percentText ?? fmtUnit(m.remaining, bucket.unit)}
        </div>
      </div>

      <div className="flex items-center gap-3 mt-1.5">
        <div className="flex-1 min-w-0">
          <div className="h-[6px] w-full bg-[#21262d] rounded-[1px] overflow-hidden" title={hasPercent ? `${m.percentUsed?.toFixed(1)}% used` : 'No percentage limit'}>
            <div className={`h-full ${barColor}`} style={{ width: `${width}%` }} />
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 text-[10px] text-muted">
            <span className="mono">
              {m.remaining != null ? `${fmtUnit(m.remaining, bucket.unit)} left` : 'remaining —'}
              {m.limit != null ? ` / ${fmtUnit(m.limit, bucket.unit)}` : ''}
            </span>
            <span className="mono" title={`Reset at ${bucket.resetAt ? new Date(bucket.resetAt).toLocaleString() : 'n/a'}`}>
              reset in {fmtUntil(bucket.resetAt, now)}
            </span>
            <span title="Burn rate over the last 5–30 minutes">
              {burn > 0 ? '▲' : '■'} <span className="mono">{burn > 0 ? `${burn < 0.01 ? burn.toFixed(4) : burn.toFixed(2)} ${bucket.unit}/min` : 'no burn'}</span>
            </span>
            {!compact && <span>{bucketWindowLabel(bucket.windowKind)}</span>}
            {compact && <span>{bucket.modelPattern !== '*' ? bucket.modelPattern : bucketWindowLabel(bucket.windowKind)}</span>}
          </div>
          {m.willExhaustBeforeReset && m.etaSecondsToExhaustion != null && (
            <div className={`text-[11px] mt-1 ${style.text} font-mono`}>
              hits 0 in {fmtDuration(m.etaSecondsToExhaustion)} — before reset
            </div>
          )}
          {!m.willExhaustBeforeReset && m.active429Spike && (
            <div className="text-[11px] mt-1 text-crit font-mono">429 spike in the last 5 minutes</div>
          )}
        </div>
        {showSparkline && (
          <div className="shrink-0" title="60-minute trend">
            <BurnRateSparkline values={bucket.sparkline} risk={m.riskLevel} /></div>
        )}
      </div>
    </div>
  );
}

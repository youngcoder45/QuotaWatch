import type { RiskLevel, TelemetryMode } from './types';

export function fmtNumber(value: number | null | undefined, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return '—';
  if (Number.isInteger(value)) return value.toLocaleString('en-US');
  return value.toLocaleString('en-US', { maximumFractionDigits: digits });
}

export function fmtCompact(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${(value / 1000).toFixed(1)}K`;
  return fmtNumber(value, 2);
}

export function fmtUsd(value: number | null | undefined, precise = false): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs === 0) return '$0.00';
  if (precise && abs < 0.01) return `$${value.toFixed(6)}`;
  if (abs < 1) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

/** Format a number in its unit (tokens, USD, credits, percent, requests...). */
export function fmtUnit(value: number | null | undefined, unit: string): string {
  if (value == null || !Number.isFinite(value)) return '—';
  if (unit === 'USD' || unit === 'CNY') return `${unit === 'CNY' ? '¥' : '$'}${fmtNumber(value, value < 1 ? 4 : 2)}`;
  if (unit === '%') return `${fmtNumber(value, 1)}%`;
  if (unit === 'tokens' || unit === 'input_tokens' || unit === 'output_tokens') return fmtCompact(value);
  if (unit === 'neurons') return fmtCompact(value);
  return fmtNumber(value, 2);
}

export function fmtDuration(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null || !Number.isFinite(totalSeconds)) return '—';
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}h`;
}

export function fmtUntil(ts: number | null | undefined, now = Date.now()): string {
  if (ts == null) return '—';
  if (ts <= now) return 'resetting…';
  return fmtDuration((ts - now) / 1000);
}

const pad = (n: number) => String(n).padStart(2, '0');

export function fmtTime(ts: number | null | undefined): string {
  if (ts == null) return '—';
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function fmtDateTime(ts: number | null | undefined, timeZone?: string): string {
  if (ts == null) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone,
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export function fmtUtcClock(ts: number): string {
  const d = new Date(ts);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`;
}

export function fmtAgo(ts: number | null | undefined, now = Date.now()): string {
  if (ts == null) return 'never';
  const diff = Math.max(0, now - ts);
  return `${fmtDuration(diff / 1000)} ago`;
}

export const RISK_ORDER: Record<string, number> = {
  EXHAUSTED: 0,
  CRITICAL: 1,
  WARNING: 2,
  WATCH: 3,
  OK: 4,
};

export interface RiskStyle {
  label: string;
  text: string;
  border: string;
  bg: string;
  dot: string;
}

export const RISK_STYLES: Record<RiskLevel, RiskStyle> = {
  OK: { label: 'OK', text: 'text-ok', border: 'border-ok/50', bg: 'bg-ok', dot: 'bg-ok' },
  WATCH: { label: 'WATCH', text: 'text-warn', border: 'border-warn/50', bg: 'bg-warn', dot: 'bg-warn' },
  WARNING: { label: 'WARNING', text: 'text-warn', border: 'border-warn/50', bg: 'bg-warn', dot: 'bg-warn' },
  CRITICAL: { label: 'CRITICAL', text: 'text-crit', border: 'border-crit/60', bg: 'bg-crit', dot: 'bg-crit' },
  EXHAUSTED: { label: 'EXHAUSTED', text: 'text-crit', border: 'border-crit/60', bg: 'bg-crit', dot: 'bg-crit' },
};

export function riskStyle(risk: RiskLevel | null | undefined): RiskStyle {
  return RISK_STYLES[(risk || 'OK') as RiskLevel] || RISK_STYLES.OK;
}

export function severityStyle(severity: string): { text: string; border: string } {
  const s = severity.toUpperCase();
  if (s === 'CRITICAL' || s === 'EXHAUSTED') return { text: 'text-crit', border: 'border-crit/60' };
  if (s === 'WARNING' || s === 'WATCH') return { text: 'text-warn', border: 'border-warn/60' };
  if (s === 'OK') return { text: 'text-ok', border: 'border-ok/60' };
  return { text: 'text-muted', border: 'border-line' };
}

export function telemetryStyle(mode: TelemetryMode | string | undefined): { text: string; border: string; title: string } {
  switch (mode) {
    case 'LIVE_API':
      return { text: 'text-accent', border: 'border-accent/50', title: 'Direct balance/usage/quota endpoint polled on a schedule' };
    case 'LIVE_HEADER':
      return { text: 'text-fg', border: 'border-line', title: 'Captured from real HTTP response headers via the proxy' };
    case 'PROXY_METER':
      return { text: 'text-muted', border: 'border-line', title: 'Exact local counting through the proxy against a configured ceiling' };
    case 'LOCAL_DAEMON':
      return { text: 'text-warn', border: 'border-warn/50', title: 'Read read-only from a local 127.0.0.1 connector' };
    case 'MANUAL':
    default:
      return { text: 'text-muted', border: 'border-line', title: 'Manually checked in' };
  }
}

export function bucketWindowLabel(windowKind: string): string {
  switch (windowKind) {
    case 'rolling_1m':
      return '1m rolling';
    case 'rolling_5m':
      return '5m rolling';
    case 'rolling_10m':
      return '10m rolling';
    case 'rolling_1h':
      return '1h rolling';
    case 'rolling_5h':
      return '5h rolling';
    case 'rolling_24h':
      return '24h rolling';
    case 'rolling_7d':
      return '7d rolling';
    case 'fixed_daily_utc':
      return 'daily · 00:00 UTC';
    case 'fixed_daily_pt':
      return 'daily · midnight PT';
    case 'weekly_monday_utc':
      return 'weekly · Mon 00:00 UTC';
    case 'monthly_cycle_day':
      return 'monthly cycle';
    case 'manual':
      return 'manual';
    default:
      return windowKind;
  }
}

export function keyTag(account: {
  adapterId: string;
  keyType: string | null;
  region: string | null;
  tierPreset: string | null;
  currency: string | null;
  projectGroupId?: string | null;
  config: Record<string, any>;
}): string | null {
  const keyType = account.keyType || account.config?.keyType || account.config?.mode;
  if (account.adapterId === 'zai') {
    const kt = String(keyType || 'coding');
    const label = kt === 'coding' ? 'Coding Plan' : kt === 'standard' ? 'Standard API' : 'Compatible';
    return account.tierPreset ? `${label} · ${account.tierPreset.toUpperCase()}` : label;
  }
  if (account.adapterId === 'kimi') {
    const region = account.region || account.config?.region || 'intl';
    return `${region === 'cn' ? '.cn CNY' : '.ai USD'}`;
  }
  if (account.adapterId === 'opencode') {
    const mode = String(keyType || 'free');
    if (mode === 'free') return 'Free Models';
    if (mode === 'payg') return 'Pay-as-you-go';
    return mode === 'go' ? 'OpenCode Go' : mode === 'go_plus' ? 'Go Plus' : 'Go Teams';
  }
  if (account.adapterId === 'ollama_cloud') return account.tierPreset ? `Ollama Cloud ${account.tierPreset.toUpperCase()}` : 'Ollama Cloud';
  if (account.adapterId === 'antigravity') return `Plan: ${String(account.config?.plan || 'free')}`;
  if (account.adapterId === 'cohere') return account.config?.trialKey !== false ? 'Trial key' : 'Production key';
  if (account.adapterId === 'siliconflow') return `Tier ${String(account.config?.tier || 'L0')}`;
  if (account.adapterId === 'gemini_api' && (account.projectGroupId || account.config?.projectId)) {
    return `Project ${account.projectGroupId || account.config?.projectId}`;
  }
  if (account.adapterId === 'sambanova') return `${String(account.config?.tier || 'free')} tier`;
  if (account.adapterId === 'openrouter') return Number(account.config?.freeDailyLimit) === 1000 ? 'Free 1,000 RPD' : 'Free tier';
  if (account.adapterId === 'freebuff') return 'Ad-funded';
  if (account.currency) return account.currency;
  return null;
}

export function statusChip(status: number): { text: string; border: string } {
  if (status >= 200 && status < 300) return { text: 'text-ok', border: 'border-ok/50' };
  if (status === 429 || status === 402) return { text: 'text-crit', border: 'border-crit/50' };
  if (status >= 400) return { text: 'text-warn', border: 'border-warn/50' };
  return { text: 'text-muted', border: 'border-line' };
}

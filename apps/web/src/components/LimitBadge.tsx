import type { TelemetryMode } from '../lib/types';
import { riskStyle, severityStyle, telemetryStyle } from '../lib/format';
import type { RiskLevel } from '../lib/types';

export function TelemetryBadge({ mode, title }: { mode: TelemetryMode | string | undefined; title?: string }) {
  const style = telemetryStyle(mode);
  return (
    <span className={`badge ${style.text} ${style.border} bg-panel`} title={title || style.title}>
      {mode || 'MANUAL'}
    </span>
  );
}

export function RiskBadge({ level }: { level: RiskLevel | string | null | undefined }) {
  const style = riskStyle((level || 'OK') as RiskLevel);
  return (
    <span className={`badge ${style.text} ${style.border} bg-panel`}>
      <span className={`inline-block w-1.5 h-1.5 rounded-full ${style.dot}`} />
      {String(level || 'OK').toUpperCase()}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: string }) {
  const style = severityStyle(severity);
  return <span className={`badge ${style.text} ${style.border} bg-panel`}>{severity}</span>;
}

export function DemoBadge() {
  return (
    <span className="badge text-warn border-warn/60 bg-[#211a0d]" title="Sample data, not live telemetry">
      DEMO
    </span>
  );
}

export function Tag({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <span className="badge text-muted border-line bg-panel" title={title}>
      {children}
    </span>
  );
}

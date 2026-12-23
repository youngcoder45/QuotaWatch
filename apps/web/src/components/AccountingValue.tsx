import type { ReconciledMetric } from '../lib/types';
import { fmtUsd } from '../lib/format';

/** Reported and local amounts remain separate when overlap is unresolved. */
export default function AccountingValue({ value }: { value: ReconciledMetric | null | undefined }) {
  if (!value || value.coverage === 'unknown') return <span className="text-muted">Unknown</span>;
  return <div className="mono">
    {value.reported != null && <div>{fmtUsd(value.reported, true)} reported</div>}
    {value.provisional != null && <div className="text-muted">{fmtUsd(value.provisional, true)} local estimate</div>}
    {value.coverage === 'partial' && <div className="text-[10px] text-warn">Partial report · overlap unresolved</div>}
    {value.coverage === 'local_only' && <div className="text-[10px] text-muted">Observed traffic only</div>}
    {value.unknownEvents > 0 && <div className="text-[10px] text-warn">{value.unknownEvents} events with unknown cost</div>}
  </div>;
}

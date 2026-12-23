import { useEffect, useState } from 'react';
import { post } from '../lib/api';

export default function BillingScopeSetup({ accountId, current, onSaved }: { accountId: string; current: string; onSaved: () => Promise<void> }) {
  const [value, setValue] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setValue(current); setError(''); }, [accountId, current]);
  async function save() {
    setBusy(true); setError('');
    try { await post('/api/accounts/' + accountId + '/billing-scope', { billingScope: value }); await onSaved(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not link billing scope.'); }
    finally { setBusy(false); }
  }
  return <div className="mt-3">
    <label className="label" htmlFor="billing-scope">Provider billing scope</label>
    <div className="flex flex-wrap gap-2">
      <input id="billing-scope" className="input mono" value={value} onChange={e => setValue(e.target.value)} placeholder="Organization/project identity" maxLength={256} />
      <button className="btn btn-sm" disabled={busy || !value.trim() || value === current} onClick={save}>Link billing scope</button>
    </div>
    <p className="text-[11px] text-muted mt-1">Use the same identity only for credentials observing the same provider billing account and project. Linking merges stored history. Shared histories cannot be split automatically.</p>
    {error && <p role="alert" className="text-[11px] text-crit mt-1">{error}</p>}
  </div>;
}

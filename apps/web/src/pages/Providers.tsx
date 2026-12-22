import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../lib/store';
import { del, patch } from '../lib/api';
import AddProviderModal from '../components/AddProviderModal';
import { DemoBadge, RiskBadge, TelemetryBadge } from '../components/LimitBadge';
import { fmtAgo, fmtDuration, keyTag } from '../lib/format';
import type { AccountTelemetry } from '../lib/types';

export default function Providers() {
  const { telemetry, refreshTelemetry, addToast } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editAccount, setEditAccount] = useState<AccountTelemetry | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const accounts = telemetry?.accounts ?? [];

  function openAdd() {
    setEditAccount(null);
    setModalOpen(true);
  }

  function openEdit(account: AccountTelemetry) {
    setEditAccount(account);
    setModalOpen(true);
  }

  async function remove(account: AccountTelemetry) {
    const confirmed = window.confirm(
      `Delete "${account.label}"?\n\nThis removes its buckets, request logs, snapshots and alert events.`,
    );
    if (!confirmed) return;
    try {
      await del(`/api/accounts/${account.id}`);
      addToast({ kind: 'info', severity: 'INFO', title: `Deleted ${account.label}` });
      await refreshTelemetry();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Delete failed', body: String(err?.message || err) });
    }
  }

  async function toggle(account: AccountTelemetry) {
    try {
      await patch(`/api/accounts/${account.id}`, { isEnabled: !account.isEnabled });
      await refreshTelemetry();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Update failed', body: String(err?.message || err) });
    }
  }

  async function resetPresets(account: AccountTelemetry) {
    const confirmed = window.confirm(
      `Reset buckets for "${account.label}" to the adapter presets?\n\nExisting bucket values (and any captured header buckets) for this provider will be replaced.`,
    );
    if (!confirmed) return;
    try {
      await fetch(`/api/accounts/${account.id}/reset-presets`, { method: 'POST', credentials: 'same-origin' });
      addToast({ kind: 'info', severity: 'INFO', title: `Buckets reset for ${account.label}` });
      await refreshTelemetry();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Reset failed', body: String(err?.message || err) });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-medium">Providers</h1>
          <div className="text-[12px] text-muted">
            19 pre-built adapters plus a custom wizard. Every bucket states where its numbers come from.
          </div>
        </div>
        <button className="btn btn-primary" onClick={openAdd}>
          + Add Provider
        </button>
      </div>

      {accounts.length === 0 ? (
        <div className="card p-8 text-center">
          <div className="text-[14px] font-medium">No providers yet</div>
          <div className="text-[12px] text-muted mt-1">
            Use the Add Provider wizard to connect an API key, an admin key, or a manual subscription.
          </div>
          <button className="btn btn-primary mt-4" onClick={openAdd}>
            + Add Provider
          </button>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto thin-scroll">
            <table className="w-full border-collapse text-[12px]">
              <thead>
                <tr>
                  <th className="th">Provider</th>
                  <th className="th">Adapter / slug</th>
                  <th className="th">Mode / key</th>
                  <th className="th">Bucket sources</th>
                  <th className="th">Status</th>
                  <th className="th">Last poll</th>
                  <th className="th">Actions</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => {
                  const tag = keyTag(account);
                  const secretEntries = Object.entries(account.maskedSecrets);
                  const isOpen = expandedId === account.id;
                  return (
                    <tr key={account.id} className="hover:bg-panel-2 align-top">
                      <td className="td">
                        <Link to={`/providers/${account.id}`} className="font-medium hover:text-accent">
                          {account.label}
                        </Link>
                        <div className="flex items-center gap-1 mt-1 flex-wrap">
                          {account.demo && <DemoBadge />}
                          {!account.isEnabled && <span className="badge border-line text-muted">PAUSED</span>}
                          {tag && <span className="badge border-line text-muted">{tag}</span>}
                        </div>
                      </td>
                      <td className="td">
                        <div>{account.adapterName}</div>
                        <div className="mono text-[10px] text-muted mt-0.5">/proxy/{account.slug}/…</div>
                      </td>
                      <td className="td">
                        <div className="flex flex-wrap gap-1">
                          {account.telemetrySources.map((mode) => (
                            <TelemetryBadge key={mode} mode={mode} />
                          ))}
                        </div>
                        {secretEntries.length > 0 && (
                          <div className="mono text-[10px] text-muted mt-1.5 space-y-0.5">
                            {secretEntries.map(([key, value]) => (
                              <div key={key}>
                                {key}: {value}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="td">
                        <div className="mono">{account.buckets.length} bucket{account.buckets.length === 1 ? '' : 's'}</div>
                        {account.poller.lastError && (
                          <div className="text-warn text-[10px] mt-1 max-w-[260px] truncate" title={account.poller.lastError}>
                            {account.poller.lastError}
                          </div>
                        )}
                      </td>
                      <td className="td">
                        <RiskBadge level={account.riskLevel} />
                      </td>
                      <td className="td mono text-[11px] text-muted">
                        {account.demo ? 'static demo' : account.poller.lastSuccessAt ? fmtAgo(account.poller.lastSuccessAt) : 'not yet'}
                        {account.poller.nextPollAt && !account.demo ? (
                          <div>next in {fmtDuration(Math.max(0, (account.poller.nextPollAt - Date.now()) / 1000))}</div>
                        ) : null}
                      </td>
                      <td className="td">
                        <div className="flex flex-wrap gap-1">
                          <Link to={`/providers/${account.id}`} className="btn btn-sm">
                            Open
                          </Link>
                          <button className="btn btn-sm" onClick={() => openEdit(account)}>
                            Edit
                          </button>
                          <button className="btn btn-sm" onClick={() => toggle(account)}>
                            {account.isEnabled ? 'Pause' : 'Resume'}
                          </button>
                          <button className="btn btn-sm" onClick={() => setExpandedId(isOpen ? null : account.id)}>
                            {isOpen ? 'Hide config' : 'Config'}
                          </button>
                          <button className="btn btn-sm" onClick={() => resetPresets(account)} title="Delete buckets and recreate them from presets">
                            Reset buckets
                          </button>
                          <button className="btn btn-sm btn-danger" onClick={() => remove(account)}>
                            Delete
                          </button>
                        </div>
                        {isOpen && (
                          <pre className="mt-2 max-w-[420px] max-h-[180px] overflow-auto thin-scroll bg-canvas border border-line rounded-[4px] p-2 mono text-[10px] text-muted whitespace-pre-wrap">
                            {JSON.stringify(account.config, null, 2)}
                          </pre>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <AddProviderModal
        open={modalOpen}
        account={editAccount}
        onClose={() => setModalOpen(false)}
        onSaved={async (account) => {
          addToast({ kind: 'info', severity: 'INFO', title: editAccount ? `Updated ${account.label}` : `Added ${account.label}` });
          await refreshTelemetry();
        }}
      />
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { get, patch, post } from '../lib/api';
import { useApp } from '../lib/store';

export default function Settings() {
  const { auth, telemetry, refreshTelemetry, refreshAuth, addToast } = useApp();
  const [settings, setSettings] = useState<any>(null);
  const [authStatus, setAuthStatus] = useState<any>(null);
  const [form, setForm] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [pw, setPw] = useState({ username: 'admin', current: '', next: '', confirm: '' });
  const [pwMsg, setPwMsg] = useState('');
  const [exportPassword, setExportPassword] = useState('');
  const [importText, setImportText] = useState('');
  const [importMsg, setImportMsg] = useState('');
  const [backupBusy, setBackupBusy] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    try {
      const [sres, ares] = await Promise.all([get<any>('/api/settings'), get<any>('/api/auth/status')]);
      setSettings(sres.settings);
      setAuthStatus(ares);
      setForm({
        timezone: sres.settings.timezone || 'Asia/Kolkata',
        cooldownMinutes: sres.settings.cooldownMinutes ?? 30,
        retentionDays: sres.settings.retentionDays ?? 30,
        devBypass: !!sres.settings.devBypass,
        quietHours: { ...sres.settings.quietHours },
        digest: { ...sres.settings.digest },
      });
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Failed to load settings', body: String(err?.message || err) });
    }
  }, [addToast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveGeneral() {
    if (!form) return;
    setSaving(true);
    try {
      const res = await patch<any>('/api/settings', { settings: form });
      setSettings(res.settings);
      addToast({ kind: 'info', severity: 'INFO', title: 'Settings saved' });
      await refreshTelemetry();
      await refreshAuth();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Save failed', body: String(err?.message || err) });
    } finally {
      setSaving(false);
    }
  }

  async function setupOwner() {
    setPwMsg('');
    if (pw.next !== pw.confirm) {
      setPwMsg('Passwords do not match.');
      return;
    }
    if (pw.next.length < 8) {
      setPwMsg('Password must be at least 8 characters.');
      return;
    }
    try {
      await post('/api/auth/setup', { username: pw.username || 'admin', password: pw.next });
      setPw({ username: 'admin', current: '', next: '', confirm: '' });
      setPwMsg('Owner account created and signed in.');
      await refreshAuth();
      await load();
    } catch (err: any) {
      setPwMsg(String(err?.message || err));
    }
  }

  async function changePassword() {
    setPwMsg('');
    if (pw.next !== pw.confirm) {
      setPwMsg('New passwords do not match.');
      return;
    }
    if (pw.next.length < 8) {
      setPwMsg('New password must be at least 8 characters.');
      return;
    }
    try {
      await post('/api/auth/password', { currentPassword: pw.current, newPassword: pw.next });
      setPw({ username: pw.username, current: '', next: '', confirm: '' });
      setPwMsg('Password updated.');
    } catch (err: any) {
      setPwMsg(String(err?.message || err));
    }
  }

  async function demoAction(action: 'seed' | 'clear') {
    if (action === 'clear' && !window.confirm('Delete all DEMO accounts, their buckets, logs, snapshots and alert events?')) return;
    if (action === 'seed' && !window.confirm('Seed clearly badged DEMO sample accounts? They are for preview only and are tagged DEMO.')) return;
    setBackupBusy(`demo-${action}`);
    try {
      const res = await post<any>('/api/settings/demo', { action });
      addToast({
        kind: 'info',
        severity: 'INFO',
        title: action === 'seed' ? `Seeded ${res.accounts} DEMO account(s)` : `Cleared ${res.removedAccounts} DEMO account(s)`,
        body: action === 'seed' ? `${res.buckets} buckets, ${res.logs} request logs. All tagged DEMO.` : undefined,
      });
      await refreshTelemetry();
      await load();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Demo action failed', body: String(err?.message || err) });
    } finally {
      setBackupBusy('');
    }
  }

  function downloadBlob(filename: string, text: string, type = 'application/json') {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function exportRedacted() {
    setBackupBusy('export-redacted');
    try {
      const data = await get<any>('/api/config/export?mode=redacted');
      downloadBlob(`quotawatch-redacted-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2));
      setImportMsg('Redacted export downloaded (secrets masked).');
    } catch (err: any) {
      setImportMsg(`Export failed: ${String(err?.message || err)}`);
    } finally {
      setBackupBusy('');
    }
  }

  async function exportEncrypted() {
    if (!exportPassword) {
      setImportMsg('Enter your account password to export an encrypted copy with secrets.');
      return;
    }
    setBackupBusy('export-encrypted');
    try {
      const res = await post<any>('/api/config/export', { mode: 'encrypted', password: exportPassword });
      downloadBlob(
        `quotawatch-encrypted-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify({ app: 'quotawatch', mode: 'encrypted', envelope: res.envelope }, null, 2),
      );
      setExportPassword('');
      setImportMsg('Encrypted export downloaded. Keep it safe — it contains API keys encrypted with your master key.');
    } catch (err: any) {
      setImportMsg(`Encrypted export failed: ${String(err?.message || err)}`);
    } finally {
      setBackupBusy('');
    }
  }

  async function importConfig() {
    if (!importText.trim()) {
      setImportMsg('Paste an exported JSON payload, or choose a file first.');
      return;
    }
    if (!window.confirm('Importing replaces all current accounts, buckets, alert rules, request logs, snapshots and alert events. Continue?')) {
      return;
    }
    setBackupBusy('import');
    setImportMsg('');
    try {
      const res = await post<any>('/api/config/import', { payload: importText.trim() });
      setImportText('');
      setImportMsg(`Import complete: ${res.accounts} account(s), ${res.rules} alert rule(s).`);
      await refreshTelemetry();
      await load();
    } catch (err: any) {
      setImportMsg(`Import failed: ${String(err?.message || err)}`);
    } finally {
      setBackupBusy('');
    }
  }

  function onFileChosen(file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setImportText(String(reader.result || ''));
    reader.readAsText(file);
  }

  if (!form || !settings) {
    return <div className="text-[13px] text-muted">Loading settings…</div>;
  }

  const demoCount = telemetry?.summary.demoAccounts ?? 0;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[18px] font-medium">Settings & Backup</h1>
        <div className="text-[12px] text-muted">
          Local owner auth, retention, quiet hours, digest, demo data and encrypted config export/import.
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* General */}
        <section className="card p-4 space-y-3">
          <div className="text-[13px] font-medium">General</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="label">Display timezone</label>
              <input className="input" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} placeholder="Asia/Kolkata" />
            </div>
            <div>
              <label className="label">Alert cooldown (minutes)</label>
              <input className="input mono" type="number" min={1} max={1440} value={form.cooldownMinutes} onChange={(e) => setForm({ ...form, cooldownMinutes: Number(e.target.value) })} />
            </div>
            <div>
              <label className="label">Log retention (days)</label>
              <input className="input mono" type="number" min={1} max={3650} value={form.retentionDays} onChange={(e) => setForm({ ...form, retentionDays: Number(e.target.value) })} />
            </div>
          </div>
          <label className="flex items-start gap-2 text-[12px] cursor-pointer">
            <input type="checkbox" className="accent-[#1f6feb] mt-0.5" checked={!!form.devBypass} onChange={(e) => setForm({ ...form, devBypass: e.target.checked })} />
            <span>
              Local dev bypass (auto-sign-in from 127.0.0.1 / ::1 only)
              <span className="block text-[11px] text-muted">
                Remote requests always need the owner session cookie. Env <span className="mono">QUOTAWATCH_DEV_BYPASS=true</span> also enables this on loopback.
              </span>
            </span>
          </label>
          <button className="btn btn-primary" onClick={() => void saveGeneral()} disabled={saving}>
            {saving ? 'Saving…' : 'Save general settings'}
          </button>
        </section>

        {/* Owner auth */}
        <section className="card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-[13px] font-medium">Owner Password</div>
            <span className="text-[11px] text-muted mono">
              {authStatus?.hasUser ? `user: ${authStatus.username || 'owner'}` : 'no owner account yet'}
              {authStatus?.via === 'bypass' ? ' · bypass session' : ''}
            </span>
          </div>
          {!authStatus?.hasUser ? (
            <>
              <div className="text-[11px] text-muted">
                No local owner account exists yet. Create one now (you are currently in loopback bypass mode).
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="label">Username</label>
                  <input className="input" value={pw.username} onChange={(e) => setPw({ ...pw, username: e.target.value })} autoComplete="username" />
                </div>
                <div />
                <div>
                  <label className="label">New password (min 8 chars)</label>
                  <input className="input" type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" />
                </div>
                <div>
                  <label className="label">Confirm password</label>
                  <input className="input" type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} autoComplete="new-password" />
                </div>
              </div>
              <button className="btn btn-primary" onClick={() => void setupOwner()}>
                Create owner account
              </button>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="label">Current password</label>
                  <input className="input" type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" />
                </div>
                <div>
                  <label className="label">New password (min 8 chars)</label>
                  <input className="input" type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" />
                </div>
                <div>
                  <label className="label">Confirm new password</label>
                  <input className="input" type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} autoComplete="new-password" />
                </div>
              </div>
              <button className="btn btn-primary" onClick={() => void changePassword()}>
                Change password
              </button>
              <div className="text-[11px] text-muted">
                Sessions are HMAC-signed cookies tied to your master key. Passwords are stored as scrypt hashes.
              </div>
            </>
          )}
          {pwMsg && <div className={`text-[12px] ${/created|updated/i.test(pwMsg) ? 'text-ok' : 'text-crit'}`}>{pwMsg}</div>}
        </section>

        {/* Quiet hours + digest */}
        <section className="card p-4 space-y-3">
          <div className="text-[13px] font-medium">Quiet Hours & Daily Digest</div>
          <label className="flex items-center gap-2 text-[12px] cursor-pointer">
            <input type="checkbox" className="accent-[#1f6feb]" checked={!!form.quietHours.enabled} onChange={(e) => setForm({ ...form, quietHours: { ...form.quietHours, enabled: e.target.checked } })} />
            Queue non-CRITICAL alerts silently during quiet hours (CRITICAL always sends)
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="label">Start (HH:MM)</label>
              <input className="input mono" value={form.quietHours.start} onChange={(e) => setForm({ ...form, quietHours: { ...form.quietHours, start: e.target.value } })} placeholder="22:00" />
            </div>
            <div>
              <label className="label">End (HH:MM)</label>
              <input className="input mono" value={form.quietHours.end} onChange={(e) => setForm({ ...form, quietHours: { ...form.quietHours, end: e.target.value } })} placeholder="07:00" />
            </div>
            <div>
              <label className="label">Quiet hours timezone</label>
              <input className="input" value={form.quietHours.timezone} onChange={(e) => setForm({ ...form, quietHours: { ...form.quietHours, timezone: e.target.value } })} placeholder="Asia/Kolkata" />
            </div>
          </div>
          <div className="border-t border-line pt-3 space-y-2.5">
            <label className="flex items-center gap-2 text-[12px] cursor-pointer">
              <input type="checkbox" className="accent-[#1f6feb]" checked={!!form.digest.enabled} onChange={(e) => setForm({ ...form, digest: { ...form.digest, enabled: e.target.checked } })} />
              Send daily digest email (top 5 tightest quotas, 24h spend/tokens, resets today)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="label">Send hour (0–23)</label>
                <input className="input mono" type="number" min={0} max={23} value={form.digest.hour} onChange={(e) => setForm({ ...form, digest: { ...form.digest, hour: Number(e.target.value) } })} />
              </div>
              <div>
                <label className="label">Digest timezone</label>
                <input className="input" value={form.digest.timezone} onChange={(e) => setForm({ ...form, digest: { ...form.digest, timezone: e.target.value } })} placeholder="Asia/Kolkata" />
              </div>
              <div>
                <label className="label">Digest recipient (optional)</label>
                <input className="input" value={form.digest.to || ''} onChange={(e) => setForm({ ...form, digest: { ...form.digest, to: e.target.value } })} placeholder="defaults to email alerts recipient" />
              </div>
            </div>
            <div className="text-[11px] text-muted">
              Digest uses the email driver configured on the Alerts → Channels tab.
            </div>
          </div>
          <button className="btn btn-primary" onClick={() => void saveGeneral()} disabled={saving}>
            {saving ? 'Saving…' : 'Save quiet hours & digest'}
          </button>
        </section>

        {/* Demo data */}
        <section className="card p-4 space-y-3">
          <div className="text-[13px] font-medium">Demo Data</div>
          <div className="text-[12px] text-muted">
            Production startup is clean with zero fake numbers. Demo accounts are clearly badged <span className="text-warn">DEMO</span>,
            are never polled, and can be removed at any time.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn" onClick={() => void demoAction('seed')} disabled={!!backupBusy}>
              {backupBusy === 'demo-seed' ? 'Seeding…' : 'Seed DEMO data'}
            </button>
            <button className="btn btn-danger" onClick={() => void demoAction('clear')} disabled={!!backupBusy || demoCount === 0}>
              {backupBusy === 'demo-clear' ? 'Clearing…' : `Clear DEMO data${demoCount > 0 ? ` (${demoCount})` : ''}`}
            </button>
            <span className="text-[11px] text-muted">Current demo accounts: {demoCount}</span>
          </div>
        </section>

        {/* Backup */}
        <section className="card p-4 space-y-3 xl:col-span-2">
          <div className="text-[13px] font-medium">Export / Import Config</div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2.5">
              <div className="text-[11px] text-muted">
                Redacted export masks API keys. Encrypted export contains replenishable secrets inside an AES-256-GCM
                envelope and requires re-entering your owner password.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button className="btn" onClick={() => void exportRedacted()} disabled={!!backupBusy}>
                  {backupBusy === 'export-redacted' ? 'Exporting…' : 'Export redacted JSON'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className="input max-w-[240px]"
                  type="password"
                  placeholder="Owner password (re-auth)"
                  value={exportPassword}
                  onChange={(e) => setExportPassword(e.target.value)}
                  autoComplete="current-password"
                />
                <button className="btn" onClick={() => void exportEncrypted()} disabled={!!backupBusy}>
                  {backupBusy === 'export-encrypted' ? 'Encrypting…' : 'Export encrypted JSON'}
                </button>
              </div>
              {!authStatus?.hasUser && (
                <div className="text-[11px] text-warn">Create an owner password first to enable encrypted export.</div>
              )}
            </div>
            <div className="space-y-2.5">
              <div className="text-[11px] text-muted">
                Import replaces all accounts, buckets, alert rules, logs, snapshots and alert events. Redacted imports have
                masked secrets; add keys again after importing.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.txt,application/json,text/plain"
                  className="hidden"
                  onChange={(e) => onFileChosen(e.target.files?.[0] || null)}
                />
                <button className="btn" onClick={() => fileInputRef.current?.click()}>
                  Choose file…
                </button>
                <button className="btn btn-danger" onClick={() => void importConfig()} disabled={!!backupBusy || !importText.trim()}>
                  {backupBusy === 'import' ? 'Importing…' : 'Import config'}
                </button>
              </div>
              <textarea
                className="input mono text-[11px] h-[110px] thin-scroll"
                placeholder="Paste exported JSON (redacted) or encrypted export JSON here…"
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                spellCheck={false}
              />
            </div>
          </div>
          {importMsg && <div className="text-[12px] text-muted">{importMsg}</div>}
        </section>
      </div>

      <div className="card p-4 text-[11px] text-muted space-y-1.5">
        <div className="text-[12px] text-fg font-medium">Notes</div>
        <div>
          <span className="text-fg">Local Ollama is intentionally excluded.</span> QuotaWatch tracks Ollama Cloud only.
          Local Ollama at <span className="mono">http://localhost:11434</span> runs on your own hardware and has no rate-limited quota.
        </div>
        <div>
          API keys and admin tokens are encrypted with <span className="mono">QUOTAWATCH_MASTER_KEY</span> (AES-256-GCM).
          Generate a production key with <span className="mono">openssl rand -hex 32</span> and store it in <span className="mono">.env</span>.
          Never commit the key. Without the env var a development key file is created at <span className="mono">data/.master_key</span>.
        </div>
        <div>
          Telemetry honesty rule: every bucket shows LIVE_API, LIVE_HEADER, PROXY_METER, LOCAL_DAEMON or MANUAL.
          An estimate (chars/4 fallback, neuron approximations, editable presets) is never presented as an exact vendor counter.
        </div>
        <div>
          Data location: SQLite in WAL mode at <span className="mono">QUOTAWATCH_DB_PATH</span> (default <span className="mono">./data/quotawatch.db</span>).
        </div>
      </div>
    </div>
  );
}

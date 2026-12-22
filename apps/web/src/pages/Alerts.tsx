import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../lib/store';
import { del, get, patch, post } from '../lib/api';
import { SeverityBadge } from '../components/LimitBadge';
import { fmtDateTime, fmtDuration } from '../lib/format';
import { notificationPermission, requestNotificationPermission } from '../lib/notifications';

const RULE_TYPES = [
  { value: 'threshold', label: 'Threshold crossing (%)' },
  { value: 'projected_exhaustion', label: 'Projected exhaustion warning' },
  { value: 'rate_limit_spike', label: 'Sudden 429 spike' },
  { value: 'account_action_required', label: 'Account action required (billing/402)' },
  { value: 'stale_poller', label: 'Stale poller' },
  { value: 'auth_error', label: 'Poll auth error (401/403)' },
  { value: 'cache_hit_drop', label: 'Cache hit-rate drop' },
];

const SEVERITIES = ['WATCH', 'WARNING', 'CRITICAL'];

interface RuleFormState {
  scope: string;
  accountId: string;
  bucketId: string;
  ruleType: string;
  threshold: string;
  severity: string;
  configText: string;
}

const EMPTY_RULE: RuleFormState = {
  scope: 'global',
  accountId: '',
  bucketId: '',
  ruleType: 'threshold',
  threshold: '80',
  severity: 'WARNING',
  configText: '{}',
};

export default function Alerts() {
  const { telemetry, addToast, refreshTelemetry } = useApp();
  const [tab, setTab] = useState<'events' | 'rules' | 'channels'>('events');
  const [events, setEvents] = useState<any[]>([]);
  const [rules, setRules] = useState<any[]>([]);
  const [stateFilter, setStateFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [ruleForm, setRuleForm] = useState<RuleFormState>(EMPTY_RULE);
  const [ruleError, setRuleError] = useState('');
  const [settings, setSettings] = useState<any>(null);
  const [secretsMasked, setSecretsMasked] = useState<Record<string, string>>({});
  const [emailForm, setEmailForm] = useState<any>({});
  const [webhookForm, setWebhookForm] = useState<any>({});
  const [secretInputs, setSecretInputs] = useState<Record<string, string>>({});
  const [channelMsg, setChannelMsg] = useState<Record<string, string>>({});
  const [notifPermission, setNotifPermission] = useState<string>(notificationPermission());
  const [busy, setBusy] = useState('');

  const loadEvents = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (stateFilter !== 'all') params.set('state', stateFilter);
      if (severityFilter !== 'all') params.set('severity', severityFilter);
      const res = await get<{ events: any[] }>(`/api/alerts/events?${params.toString()}`);
      setEvents(res.events || []);
    } catch {
      /* ignore */
    }
  }, [stateFilter, severityFilter]);

  const loadRules = useCallback(async () => {
    try {
      const res = await get<{ rules: any[] }>('/api/alerts/rules');
      setRules(res.rules || []);
    } catch {
      /* ignore */
    }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const res = await get<any>('/api/settings');
      setSettings(res.settings);
      setSecretsMasked(res.secretsMasked || {});
      setEmailForm({ ...res.settings.email });
      setWebhookForm({ ...res.settings.webhook });
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents, telemetry?.serverTime]);

  useEffect(() => {
    void loadRules();
    void loadSettings();
  }, [loadRules, loadSettings]);

  const accounts = telemetry?.accounts ?? [];
  const selectedAccount = accounts.find((a) => a.id === ruleForm.accountId);

  async function eventAction(id: string, action: 'ack' | 'resolve' | 'silence') {
    setBusy(`${action}-${id}`);
    try {
      if (action === 'silence') await post(`/api/alerts/events/${id}/silence`, { minutes: 60 });
      else await post(`/api/alerts/events/${id}/${action}`);
      await loadEvents();
      await refreshTelemetry();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Action failed', body: String(err?.message || err) });
    } finally {
      setBusy('');
    }
  }

  async function addRule() {
    setRuleError('');
    let config: any = {};
    try {
      config = ruleForm.configText.trim() ? JSON.parse(ruleForm.configText) : {};
    } catch {
      setRuleError('Config must be valid JSON.');
      return;
    }
    if (ruleForm.scope !== 'global' && !ruleForm.accountId) {
      setRuleError('Pick an account for account/bucket scoped rules.');
      return;
    }
    if (ruleForm.scope === 'bucket' && !ruleForm.bucketId) {
      setRuleError('Pick a bucket for bucket scoped rules.');
      return;
    }
    setBusy('add-rule');
    try {
      await post('/api/alerts/rules', {
        scope: ruleForm.scope,
        accountId: ruleForm.scope === 'global' ? null : ruleForm.accountId,
        bucketId: ruleForm.scope === 'bucket' ? ruleForm.bucketId : null,
        ruleType: ruleForm.ruleType,
        threshold: ruleForm.ruleType === 'threshold' ? Number(ruleForm.threshold) : null,
        severity: ruleForm.severity,
        config,
      });
      setRuleForm(EMPTY_RULE);
      await loadRules();
      addToast({ kind: 'info', severity: 'INFO', title: 'Rule added' });
    } catch (err: any) {
      setRuleError(String(err?.message || err));
    } finally {
      setBusy('');
    }
  }

  async function toggleRule(rule: any) {
    try {
      await patch(`/api/alerts/rules/${rule.id}`, { enabled: !rule.enabled });
      await loadRules();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Update failed', body: String(err?.message || err) });
    }
  }

  async function deleteRule(rule: any) {
    if (!window.confirm('Delete this alert rule?')) return;
    try {
      await del(`/api/alerts/rules/${rule.id}`);
      await loadRules();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Delete failed', body: String(err?.message || err) });
    }
  }

  async function saveChannels() {
    setBusy('save-channels');
    setChannelMsg({});
    try {
      const secrets: Record<string, string> = {};
      for (const key of ['smtpPass', 'resendApiKey', 'webhookSecret']) {
        if (secretInputs[key]?.trim()) secrets[key] = secretInputs[key].trim();
      }
      const res = await get<any>('/api/settings');
      const mergedEmail = { ...res.settings.email, ...emailForm };
      const mergedWebhook = { ...res.settings.webhook, ...webhookForm };
      const saved = await patch('/api/settings', {
        settings: { email: mergedEmail, webhook: mergedWebhook },
        secrets,
      });
      setSettings(saved.settings);
      setSecretsMasked(saved.secretsMasked || {});
      setEmailForm({ ...saved.settings.email });
      setWebhookForm({ ...saved.settings.webhook });
      setSecretInputs({});
      setChannelMsg({ save: 'Saved.' });
      addToast({ kind: 'info', severity: 'INFO', title: 'Alert channels saved' });
    } catch (err: any) {
      setChannelMsg({ save: `Failed: ${String(err?.message || err)}` });
    } finally {
      setBusy('');
    }
  }

  async function testChannel(channel: 'email' | 'webhook') {
    setBusy(`test-${channel}`);
    setChannelMsg((prev) => ({ ...prev, [channel]: '' }));
    try {
      const result = await post<any>('/api/alerts/test', {
        channel,
        email: emailForm,
        webhook: webhookForm,
      });
      setChannelMsg((prev) => ({
        ...prev,
        [channel]: result.ok ? 'Test sent successfully.' : `Test failed: ${result.error || 'unknown error'}`,
      }));
    } catch (err: any) {
      setChannelMsg((prev) => ({ ...prev, [channel]: `Test failed: ${String(err?.message || err)}` }));
    } finally {
      setBusy('');
    }
  }

  async function enableBrowser() {
    const result = await requestNotificationPermission();
    setNotifPermission(result);
    addToast({
      kind: result === 'granted' ? 'info' : 'error',
      severity: result === 'granted' ? 'INFO' : 'WARNING',
      title: result === 'granted' ? 'Browser notifications enabled' : 'Browser notifications not granted',
      body: result === 'granted' ? 'Alerts will also appear as desktop notifications while this browser allows them.' : `Permission state: ${result}`,
    });
  }

  const emailSet = secretsMasked.smtpPass ? 'saved' : 'not set';
  const resendSet = secretsMasked.resendApiKey ? 'saved' : 'not set';
  const webhookSet = secretsMasked.webhookSecret ? 'saved' : 'not set';

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[18px] font-medium">Alerts & Channels</h1>
        <div className="text-[12px] text-muted">
          Rule evaluator runs every 15 seconds and immediately on any 429/402/header update. Cooldown:{' '}
          {settings?.cooldownMinutes ?? 30} min per (account, bucket, rule, severity).
        </div>
      </div>

      <div className="flex items-center gap-1 border-b border-line">
        {(['events', 'rules', 'channels'] as const).map((item) => (
          <button
            key={item}
            className={`px-3 py-2 text-[12px] border-b-2 -mb-px ${
              tab === item ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg'
            }`}
            onClick={() => setTab(item)}
          >
            {item === 'events' ? 'Alert Timeline' : item === 'rules' ? 'Rules' : 'Channels'}
          </button>
        ))}
      </div>

      {tab === 'events' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select className="input w-auto" value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
              <option value="all">All states</option>
              <option value="FIRING">Firing</option>
              <option value="RESOLVED">Resolved</option>
            </select>
            <select className="input w-auto" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)}>
              <option value="all">All severities</option>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button className="btn btn-sm" onClick={() => void loadEvents()}>
              Refresh
            </button>
            <span className="text-[11px] text-muted">{events.length} event(s)</span>
          </div>
          <div className="card overflow-hidden">
            {events.length === 0 ? (
              <div className="px-4 py-6 text-[12px] text-muted">No alert events match the filter.</div>
            ) : (
              <div className="overflow-x-auto thin-scroll">
                <table className="w-full border-collapse text-[12px]">
                  <thead>
                    <tr>
                      <th className="th">Severity</th>
                      <th className="th">State</th>
                      <th className="th">Alert</th>
                      <th className="th">Provider</th>
                      <th className="th">Created</th>
                      <th className="th">Channels</th>
                      <th className="th">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((event) => {
                      const account = accounts.find((a) => a.id === event.accountId);
                      const channels = event.channelsSent || {};
                      const firing = event.state === 'FIRING';
                      return (
                        <tr key={event.id} className="hover:bg-panel-2 align-top">
                          <td className="td">
                            <SeverityBadge severity={event.severity} />
                          </td>
                          <td className="td">
                            <span className={`badge border ${firing ? 'border-crit/60 text-crit' : 'border-line text-muted'}`}>
                              {event.state}
                            </span>
                            {event.silenced && (
                              <div className="text-[10px] text-warn mt-1">silenced until {fmtDateTime(event.silencedUntil)}</div>
                            )}
                          </td>
                          <td className="td max-w-[460px]">
                            <div className="font-medium">{event.title}</div>
                            <div className="text-[11px] text-muted mt-1 whitespace-pre-line break-words">{event.body}</div>
                            <div className="text-[10px] text-muted mt-1 mono">{event.ruleType}</div>
                          </td>
                          <td className="td">
                            {event.accountId ? (
                              <Link to={`/providers/${event.accountId}`} className="hover:text-accent">
                                {account?.label || event.accountId.slice(0, 8)}
                              </Link>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="td mono text-[11px] text-muted whitespace-nowrap">
                            {fmtDateTime(event.createdAt, telemetry?.timezone)}
                            {event.resolvedAt ? (
                              <div className="text-[10px]">resolved {fmtDateTime(event.resolvedAt, telemetry?.timezone)}</div>
                            ) : null}
                          </td>
                          <td className="td text-[10px] mono text-muted">
                            {channels.queued ? (
                              <div>queued (quiet hours)</div>
                            ) : (
                              <>
                                {channels.browser ? <div>browser: {channels.browser}</div> : null}
                                {channels.email ? <div>email: {channels.email}</div> : null}
                                {channels.webhook ? <div>webhook: {channels.webhook}</div> : null}
                                {!channels.browser && !channels.email && !channels.webhook && <div>—</div>}
                              </>
                            )}
                          </td>
                          <td className="td">
                            {firing ? (
                              <div className="flex flex-wrap gap-1">
                                <button className="btn btn-sm" onClick={() => void eventAction(event.id, 'ack')} disabled={!!busy || event.acked}>
                                  {event.acked ? 'Acked' : 'Ack'}
                                </button>
                                <button className="btn btn-sm" onClick={() => void eventAction(event.id, 'silence')} disabled={!!busy}>
                                  Silence 1h
                                </button>
                                <button className="btn btn-sm" onClick={() => void eventAction(event.id, 'resolve')} disabled={!!busy}>
                                  Resolve
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-muted">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'rules' && (
        <div className="space-y-3">
          <div className="card p-4 space-y-3">
            <div className="text-[13px] font-medium">Add rule</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <div>
                <label className="label">Scope</label>
                <select className="input" value={ruleForm.scope} onChange={(e) => setRuleForm({ ...ruleForm, scope: e.target.value, accountId: '', bucketId: '' })}>
                  <option value="global">Global</option>
                  <option value="account">Account</option>
                  <option value="bucket">Bucket</option>
                </select>
              </div>
              {ruleForm.scope !== 'global' && (
                <div>
                  <label className="label">Account</label>
                  <select className="input" value={ruleForm.accountId} onChange={(e) => setRuleForm({ ...ruleForm, accountId: e.target.value, bucketId: '' })}>
                    <option value="">Select…</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {ruleForm.scope === 'bucket' && (
                <div>
                  <label className="label">Bucket</label>
                  <select className="input" value={ruleForm.bucketId} onChange={(e) => setRuleForm({ ...ruleForm, bucketId: e.target.value })}>
                    <option value="">Select…</option>
                    {(selectedAccount?.buckets || []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="label">Rule type</label>
                <select className="input" value={ruleForm.ruleType} onChange={(e) => setRuleForm({ ...ruleForm, ruleType: e.target.value })}>
                  {RULE_TYPES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              {ruleForm.ruleType === 'threshold' && (
                <div>
                  <label className="label">Threshold %</label>
                  <input className="input mono" type="number" min={1} max={100} value={ruleForm.threshold} onChange={(e) => setRuleForm({ ...ruleForm, threshold: e.target.value })} />
                </div>
              )}
              <div>
                <label className="label">Severity</label>
                <select className="input" value={ruleForm.severity} onChange={(e) => setRuleForm({ ...ruleForm, severity: e.target.value })}>
                  {SEVERITIES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="label">Config JSON (minCount, minShare, minTokens…)</label>
                <input className="input mono" value={ruleForm.configText} onChange={(e) => setRuleForm({ ...ruleForm, configText: e.target.value })} />
              </div>
            </div>
            {ruleError && <div className="text-[12px] text-crit">{ruleError}</div>}
            <div className="flex items-center gap-2">
              <button className="btn btn-primary" onClick={() => void addRule()} disabled={busy === 'add-rule'}>
                Add rule
              </button>
              <span className="text-[11px] text-muted">
                Scoped rules override global rules of the same rule type and severity. Threshold alerts auto-resolve with 10-point hysteresis.
              </span>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="overflow-x-auto thin-scroll">
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr>
                    <th className="th">Scope</th>
                    <th className="th">Rule type</th>
                    <th className="th">Threshold</th>
                    <th className="th">Severity</th>
                    <th className="th">Config</th>
                    <th className="th">Enabled</th>
                    <th className="th">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((rule) => {
                    const account = accounts.find((a) => a.id === rule.accountId);
                    const bucket = account?.buckets.find((b) => b.id === rule.bucketId);
                    return (
                      <tr key={rule.id} className="hover:bg-panel-2 align-top">
                        <td className="td">
                          <div className="uppercase text-[10px] tracking-wider text-muted">{rule.scope}</div>
                          {rule.scope !== 'global' && (
                            <div className="text-[11px] mt-0.5">
                              {account?.label || rule.accountId}
                              {rule.bucketId ? ` · ${bucket?.label || rule.bucketId}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="td mono text-[11px]">{rule.ruleType}</td>
                        <td className="td mono">{rule.threshold != null ? `${rule.threshold}%` : '—'}</td>
                        <td className="td">
                          <SeverityBadge severity={rule.severity} />
                        </td>
                        <td className="td mono text-[10px] text-muted max-w-[220px] break-words">{JSON.stringify(rule.config)}</td>
                        <td className="td">{rule.enabled ? <span className="text-ok">on</span> : <span className="text-muted">off</span>}</td>
                        <td className="td">
                          <div className="flex gap-1">
                            <button className="btn btn-sm" onClick={() => void toggleRule(rule)}>
                              {rule.enabled ? 'Disable' : 'Enable'}
                            </button>
                            <button className="btn btn-sm btn-danger" onClick={() => void deleteRule(rule)}>
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {rules.length === 0 && (
                    <tr>
                      <td className="td text-muted" colSpan={7}>
                        No rules yet. Run <span className="mono">npm run seed</span> or restart the server to install defaults.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'channels' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-[13px] font-medium">Email Alerts</div>
              <span className="text-[11px] text-muted">Nodemailer SMTP or Resend HTTP</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="label">Driver</label>
                <select
                  className="input"
                  value={emailForm.driver || 'smtp'}
                  onChange={(e) => setEmailForm({ ...emailForm, driver: e.target.value })}
                >
                  <option value="smtp">SMTP (Nodemailer)</option>
                  <option value="resend">Resend (HTTP API)</option>
                </select>
              </div>
              <div>
                <label className="label">Send alerts to (comma separated)</label>
                <input className="input" value={emailForm.to || ''} onChange={(e) => setEmailForm({ ...emailForm, to: e.target.value })} placeholder="you@example.com" />
              </div>
              {emailForm.driver === 'resend' ? (
                <>
                  <div>
                    <label className="label">Resend API key ({resendSet})</label>
                    <input className="input" type="password" value={secretInputs.resendApiKey || ''} onChange={(e) => setSecretInputs({ ...secretInputs, resendApiKey: e.target.value })} placeholder={secretsMasked.resendApiKey || 're_...'} />
                  </div>
                  <div>
                    <label className="label">Resend from address</label>
                    <input className="input" value={emailForm.resendFrom || ''} onChange={(e) => setEmailForm({ ...emailForm, resendFrom: e.target.value })} placeholder="QuotaWatch <alerts@yourdomain>" />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="label">SMTP host</label>
                    <input className="input" value={emailForm.host || ''} onChange={(e) => setEmailForm({ ...emailForm, host: e.target.value })} placeholder="smtp.gmail.com" />
                  </div>
                  <div>
                    <label className="label">Port</label>
                    <input className="input mono" type="number" value={emailForm.port ?? 587} onChange={(e) => setEmailForm({ ...emailForm, port: Number(e.target.value) })} />
                  </div>
                  <div>
                    <label className="label">SMTP user</label>
                    <input className="input" value={emailForm.user || ''} onChange={(e) => setEmailForm({ ...emailForm, user: e.target.value })} placeholder="you@example.com" />
                  </div>
                  <div>
                    <label className="label">SMTP password / app password ({emailSet})</label>
                    <input className="input" type="password" value={secretInputs.smtpPass || ''} onChange={(e) => setSecretInputs({ ...secretInputs, smtpPass: e.target.value })} placeholder={secretsMasked.smtpPass || 'app password'} />
                  </div>
                  <label className="flex items-center gap-2 text-[12px] cursor-pointer">
                    <input type="checkbox" className="accent-[#1f6feb]" checked={!!emailForm.secure} onChange={(e) => setEmailForm({ ...emailForm, secure: e.target.checked })} />
                    Implicit TLS (port 465)
                  </label>
                </>
              )}
              <div className="sm:col-span-2">
                <label className="label">From address</label>
                <input className="input" value={emailForm.from || ''} onChange={(e) => setEmailForm({ ...emailForm, from: e.target.value })} placeholder="QuotaWatch <alerts@example.com>" />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn btn-primary" onClick={() => void saveChannels()} disabled={busy === 'save-channels'}>
                Save channels
              </button>
              <button className="btn" onClick={() => void testChannel('email')} disabled={busy === 'test-email'}>
                {busy === 'test-email' ? 'Sending…' : 'Send Test Email'}
              </button>
            </div>
            {channelMsg.save && <div className="text-[11px] text-ok">{channelMsg.save}</div>}
            {channelMsg.email && <div className={`text-[11px] ${channelMsg.email.includes('success') ? 'text-ok' : 'text-crit'}`}>{channelMsg.email}</div>}
          </section>

          <div className="space-y-4">
            <section className="card p-4 space-y-3">
              <div className="text-[13px] font-medium">Webhook</div>
              <label className="flex items-center gap-2 text-[12px] cursor-pointer">
                <input type="checkbox" className="accent-[#1f6feb]" checked={!!webhookForm.enabled} onChange={(e) => setWebhookForm({ ...webhookForm, enabled: e.target.checked })} />
                Enable webhook delivery (works even when the browser tab is closed)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="label">Webhook URL</label>
                  <input className="input mono" value={webhookForm.url || ''} onChange={(e) => setWebhookForm({ ...webhookForm, url: e.target.value })} placeholder="https://discord.com/api/webhooks/… or https://hooks.slack.com/…" />
                </div>
                <div>
                  <label className="label">Payload type</label>
                  <select className="input" value={webhookForm.type || 'generic'} onChange={(e) => setWebhookForm({ ...webhookForm, type: e.target.value })}>
                    <option value="generic">Generic JSON</option>
                    <option value="discord">Discord</option>
                    <option value="slack">Slack</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="label">Secret header ({webhookSet}) — sent as X-QuotaWatch-Secret</label>
                  <input className="input" type="password" value={secretInputs.webhookSecret || ''} onChange={(e) => setSecretInputs({ ...secretInputs, webhookSecret: e.target.value })} placeholder={secretsMasked.webhookSecret || 'optional shared secret'} />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button className="btn" onClick={() => void testChannel('webhook')} disabled={busy === 'test-webhook'}>
                  {busy === 'test-webhook' ? 'Sending…' : 'Send Test Webhook'}
                </button>
              </div>
              {channelMsg.webhook && <div className={`text-[11px] ${channelMsg.webhook.includes('success') ? 'text-ok' : 'text-crit'}`}>{channelMsg.webhook}</div>}
            </section>

            <section className="card p-4 space-y-3">
              <div className="text-[13px] font-medium">Browser Notifications</div>
              <div className="text-[12px] text-muted">
                In-app toasts and the alert timeline always work through SSE. Enable desktop notifications to get alerts
                even when the dashboard is in the background (the tab must still be open).
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button className="btn" onClick={() => void enableBrowser()} disabled={notifPermission === 'granted' || notifPermission === 'unsupported'}>
                  {notifPermission === 'granted' ? 'Permission granted' : notifPermission === 'denied' ? 'Blocked in browser' : notifPermission === 'unsupported' ? 'Unsupported' : 'Enable browser notifications'}
                </button>
                <span className="text-[11px] text-muted mono">permission: {notifPermission}</span>
              </div>
              <div className="text-[11px] text-muted border-t border-line pt-2.5">
                Quiet hours: {settings?.quietHours?.enabled ? `${settings.quietHours.start}–${settings.quietHours.end} ${settings.quietHours.timezone}` : 'disabled'}.
                Non-CRITICAL alerts queue silently during quiet hours. Configure quiet hours and the daily digest in Settings.
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { get, patch, post } from '../lib/api';
import type { AccountTelemetry, AdapterCatalogEntry, TelemetryMode } from '../lib/types';
import { TelemetryBadge } from './LimitBadge';

interface Props {
  open: boolean;
  account?: AccountTelemetry | null;
  onClose: () => void;
  onSaved: (account: any) => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  api: 'API providers',
  gateway: 'Gateways & coding CLIs',
  coding_plan: 'Coding plans & subscriptions',
  cloud_subscription: 'Cloud subscriptions',
  manual: 'Manual / informational',
};

function defaultForField(field: { type: string; default?: unknown; options?: { value: string }[] }, isCredential = false): any {
  if (field.default !== undefined) return field.default;
  if (field.type === 'boolean') return false;
  if (field.type === 'select') {
    return isCredential ? field.options?.[0]?.value ?? '' : field.options?.[0]?.value ?? '';
  }
  if (field.type === 'json') return '';
  return '';
}

function jsonPreview(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return '';
  }
}

export default function AddProviderModal({ open, account, onClose, onSaved }: Props) {
  const isEdit = !!account;
  const [adapters, setAdapters] = useState<AdapterCatalogEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [step, setStep] = useState<'pick' | 'form'>('pick');
  const [label, setLabel] = useState('');
  const [slug, setSlug] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [pollIntervalSec, setPollIntervalSec] = useState('300');
  const [credValues, setCredValues] = useState<Record<string, any>>({});
  const [configValues, setConfigValues] = useState<Record<string, any>>({});
  const [secretValues, setSecretValues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<any>(null);
  const [extractResult, setExtractResult] = useState<any>(null);

  useEffect(() => {
    if (!open) return;
    setError('');
    setTestResult(null);
    setExtractResult(null);
    get<{ adapters: AdapterCatalogEntry[] }>('/api/adapters')
      .then((res) => setAdapters(res.adapters))
      .catch((err) => setError(String(err?.message || err)));
  }, [open]);

  // Initialise the form when the modal opens (or when adapters arrive for edit mode).
  useEffect(() => {
    if (!open) return;
    if (account) {
      const adapter = adapters.find((a) => a.id === account.adapterId);
      setSelectedId(account.adapterId);
      setStep('form');
      setLabel(account.label);
      setSlug(account.slug);
      setBaseUrl(account.baseUrl || '');
      setPollIntervalSec(String(account.pollIntervalSec || 300));
      const creds: Record<string, any> = {};
      const config: Record<string, any> = {};
      const secrets: Record<string, string> = {};
      if (adapter) {
        for (const field of adapter.credentialFields) {
          if (field.key.startsWith('config.')) {
            const key = field.key.slice(7);
            creds[field.key] = account.config?.[key] ?? defaultForField(field, true);
          } else if (field.type === 'select') {
            creds[field.key] = account.config?.[field.key] ?? defaultForField(field, true);
          } else {
            secrets[field.key] = '';
            creds[field.key] = '';
          }
        }
        for (const field of adapter.configFields) {
          const value = account.config?.[field.key];
          if (field.type === 'json') {
            config[field.key] = value !== undefined ? jsonPreview(value) : '';
          } else if (field.type === 'boolean') {
            config[field.key] = value !== undefined ? !!value : defaultForField(field);
          } else {
            config[field.key] = value !== undefined ? value : defaultForField(field);
          }
        }
      }
      setCredValues(creds);
      setSecretValues(secrets);
      setConfigValues(config);
    }
  }, [open, account, adapters]);

  const selected = useMemo(() => adapters.find((a) => a.id === selectedId) || null, [adapters, selectedId]);

  function pickAdapter(adapter: AdapterCatalogEntry) {
    setSelectedId(adapter.id);
    setStep('form');
    setError('');
    setTestResult(null);
    setLabel(adapter.displayName);
    setSlug('');
    setBaseUrl(adapter.defaultBaseUrl || '');
    setPollIntervalSec(String(adapter.defaultPollIntervalSec || 300));
    const creds: Record<string, any> = {};
    const secrets: Record<string, string> = {};
    for (const field of adapter.credentialFields) {
      creds[field.key] = defaultForField(field, true);
      if (!field.key.startsWith('config.')) secrets[field.key] = '';
    }
    setCredValues(creds);
    setSecretValues(secrets);
    const config: Record<string, any> = {};
    for (const field of adapter.configFields) {
      config[field.key] = defaultForField(field);
    }
    setConfigValues(config);
  }

  function buildPayload(): { payload: any; error?: string } | null {
    if (!selected) return null;
    const config: Record<string, any> = {};
    for (const field of selected.configFields) {
      const raw = configValues[field.key];
      if (field.type === 'json') {
        const text = typeof raw === 'string' ? raw.trim() : '';
        if (!text) {
          continue;
        }
        try {
          config[field.key] = JSON.parse(text);
        } catch {
          return { payload: null, error: `Invalid JSON in "${field.label}".` };
        }
      } else if (field.type === 'number') {
        if (raw === '' || raw == null) continue;
        const n = Number(raw);
        if (!Number.isFinite(n)) return { payload: null, error: `"${field.label}" must be a number.` };
        config[field.key] = n;
      } else if (field.type === 'boolean') {
        config[field.key] = !!raw;
      } else if (raw !== '' && raw != null) {
        config[field.key] = raw;
      }
    }
    const secrets: Record<string, string> = {};
    for (const field of selected.credentialFields) {
      const raw = credValues[field.key];
      if (field.key.startsWith('config.')) {
        const key = field.key.slice(7);
        if (field.type === 'boolean') config[key] = !!raw;
        else if (field.type === 'number') {
          if (raw !== '' && raw != null) config[key] = Number(raw);
        } else if (raw !== '' && raw != null) config[key] = raw;
        continue;
      }
      if (field.type === 'select') {
        if (raw !== '' && raw != null) config[field.key] = raw;
      } else if (field.type === 'boolean') {
        config[field.key] = !!raw;
      } else if (field.type === 'number') {
        if (raw !== '' && raw != null) {
          const n = Number(raw);
          if (!Number.isFinite(n)) return { payload: null, error: `"${field.label}" must be a number.` };
          config[field.key] = n;
        }
      } else {
        const value = String(raw || '').trim();
        if (value && !value.startsWith('••••')) secrets[field.key] = value;
      }
    }
    // Non-config secret fields that only appear in configFields (none by default).
    for (const [key, value] of Object.entries(secretValues)) {
      if (value.trim() && !value.startsWith('••••')) secrets[key] = value.trim();
    }
    const payload: any = {
      adapterId: selected.id,
      label: label.trim() || selected.displayName,
      baseUrl: baseUrl.trim() || null,
      pollIntervalSec: Number(pollIntervalSec) || selected.defaultPollIntervalSec || 300,
      config,
      secrets,
    };
    if (!isEdit) payload.slug = slug.trim() || undefined;
    return { payload };
  }

  async function verify() {
    if (!selected) return;
    const built = buildPayload();
    if (!built) return;
    if (built.error) {
      setError(built.error);
      return;
    }
    setError('');
    setTesting(true);
    setTestResult(null);
    try {
      if (isEdit && account) {
        const res = await post(`/api/accounts/${account.id}/test`);
        setTestResult(res);
      } else {
        const res = await post('/api/adapters/test', built.payload);
        setTestResult(res);
      }
    } catch (err: any) {
      setTestResult({ ok: false, error: String(err?.message || err), snapshots: [] });
    } finally {
      setTesting(false);
    }
  }

  async function extractBalance() {
    if (!selected) return;
    const url = configValues.balanceUrl;
    if (!url) {
      setExtractResult({ ok: false, error: 'Set the Balance JSON endpoint first.' });
      return;
    }
    setExtractResult(null);
    try {
      const key = String(secretValues.apiKey || credValues.apiKey || '').trim();
      const res = await post('/api/custom/test-extract', {
        url,
        apiKey: key,
        authType: selected.authType,
        jsonPath: configValues.balanceJsonPath || '$',
      });
      setExtractResult(res);
    } catch (err: any) {
      setExtractResult({ ok: false, error: String(err?.message || err) });
    }
  }

  async function save() {
    if (!selected) return;
    const built = buildPayload();
    if (!built) return;
    if (built.error) {
      setError(built.error);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = isEdit && account
        ? await patch(`/api/accounts/${account.id}`, built.payload)
        : await post('/api/accounts', built.payload);
      onSaved(res.account);
      onClose();
    } catch (err: any) {
      setError(String(err?.message || err));
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  const grouped = adapters.reduce<Record<string, AdapterCatalogEntry[]>>((acc, adapter) => {
    const key = adapter.id.startsWith('custom_') ? 'custom' : adapter.id === 'manual_bucket' ? 'custom' : adapter.id === 'freebuff' ? 'manual' : adapter.category;
    (acc[key] ||= []).push(adapter);
    return acc;
  }, {});
  const orderedGroups = ['api', 'gateway', 'coding_plan', 'cloud_subscription', 'manual', 'custom'];
  const groupTitle: Record<string, string> = { ...CATEGORY_LABELS, custom: 'Custom provider wizard' };

  return (
    <div className="fixed inset-0 z-40 bg-[rgba(1,4,9,0.78)] flex items-start justify-center p-4 overflow-y-auto thin-scroll">
      <div className="card w-full max-w-[860px] my-6">
        <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-3">
          <div>
            <div className="text-[14px] font-medium">{isEdit ? `Edit ${account?.label}` : 'Add Provider'}</div>
            <div className="text-[11px] text-muted">
              {isEdit ? 'Leave secret fields blank to keep the saved values.' : 'Pick an adapter, enter credentials, then Verify & Discover before saving.'}
            </div>
          </div>
          <button className="btn btn-sm btn-ghost text-muted hover:text-fg" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="p-4 space-y-4">
          {error && <div className="border border-crit/60 text-crit text-[12px] px-3 py-2 rounded-[4px]">{error}</div>}

          {step === 'pick' && !isEdit ? (
            <div className="space-y-4">
              {orderedGroups.map((group) =>
                (grouped[group] || []).length > 0 ? (
                  <div key={group}>
                    <div className="panel-title mb-2">{groupTitle[group] || group}</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(grouped[group] || []).map((adapter) => (
                        <button
                          key={adapter.id}
                          className="text-left border border-line rounded-[4px] bg-panel-2 hover:border-accent px-3 py-2.5 cursor-pointer"
                          onClick={() => pickAdapter(adapter)}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] font-medium">{adapter.displayName}</span>
                            {!adapter.prebuilt && <span className="badge border-accent/50 text-accent">CUSTOM</span>}
                          </div>
                          <div className="text-[11px] text-muted mt-1 line-clamp-2">{adapter.description}</div>
                          <div className="flex flex-wrap gap-1 mt-2">
                            {adapter.telemetryModes.map((mode) => (
                              <span key={mode} className="badge border-line text-muted">
                                {mode}
                              </span>
                            ))}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null,
              )}
            </div>
          ) : selected ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3 border border-line rounded-[4px] bg-panel-2 px-3 py-2.5">
                <div>
                  <div className="text-[13px] font-medium">{selected.displayName}</div>
                  <div className="text-[11px] text-muted mt-0.5">{selected.description}</div>
                  <div className="text-[11px] text-muted mt-1.5">{selected.docsHint}</div>
                  <div className="text-[11px] text-muted mt-1.5">{selected.telemetryModes.includes('LIVE_API')
                    ? 'Direct reports are available with the required credentials and permissions. Reports may be delayed.'
                    : selected.telemetryModes.includes('LOCAL_DAEMON') ? 'Use the local snapshot connector or enter values manually.'
                    : 'No direct poller: use manual tracking, SDK/CLI telemetry, or the optional proxy.'}</div>
                </div>
                {!isEdit && (
                  <button className="btn btn-sm shrink-0" onClick={() => setStep('pick')}>
                    Change adapter
                  </button>
                )}
              </div>

              {/* Adapter credential + config fields */}
              {selected.credentialFields.length > 0 && (
                <div>
                  <div className="panel-title mb-2">Credentials & mode</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {selected.credentialFields.map((field) => {
                      const isConfig = field.key.startsWith('config.');
                      const key = isConfig ? field.key.slice(7) : field.key;
                      const savedMask = !isConfig && account ? account.maskedSecrets[field.key] : '';
                      const value = isConfig || field.type === 'select' || field.type === 'boolean' || field.type === 'number'
                        ? credValues[field.key] ?? ''
                        : secretValues[field.key] ?? '';
                      const setValue = (v: any) => {
                        if (!isConfig && field.type !== 'select' && field.type !== 'boolean' && field.type !== 'number') {
                          setSecretValues((prev) => ({ ...prev, [field.key]: String(v) }));
                          setCredValues((prev) => ({ ...prev, [field.key]: String(v) }));
                        } else {
                          setCredValues((prev) => ({ ...prev, [field.key]: v }));
                          if (!isConfig && (field.type === 'select' || field.type === 'boolean' || field.type === 'number')) {
                            setConfigValues((prev) => ({ ...prev, [key]: v }));
                          }
                        }
                      };
                      const commonLabel = (
                        <>
                          <label className="label">
                            {field.label}
                            {field.required ? ' *' : ''}
                          </label>
                        </>
                      );
                      if (field.type === 'select') {
                        return (
                          <div key={field.key}>
                            {commonLabel}
                            <select className="input" value={String(value)} onChange={(e) => setValue(e.target.value)}>
                              {(field.options || []).map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            {field.help && <div className="text-[10px] text-muted mt-1">{field.help}</div>}
                          </div>
                        );
                      }
                      if (field.type === 'boolean') {
                        return (
                          <div key={field.key}>
                            <label className="flex items-center gap-2 text-[12px] mt-5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={!!value}
                                onChange={(e) => setValue(e.target.checked)}
                                className="accent-[#1f6feb]"
                              />
                              {field.label}
                            </label>
                            {field.help && <div className="text-[10px] text-muted mt-1">{field.help}</div>}
                          </div>
                        );
                      }
                      return (
                        <div key={field.key}>
                          {commonLabel}
                          <input
                            className={`input ${field.type === 'number' ? 'mono' : ''}`}
                            type={field.type === 'number' ? 'number' : field.type === 'password' ? 'password' : 'text'}
                            value={String(value ?? '')}
                            placeholder={savedMask ? `saved: ${savedMask}` : field.placeholder}
                            onChange={(e) => setValue(e.target.value)}
                            autoComplete="off"
                          />
                          {field.help && <div className="text-[10px] text-muted mt-1">{field.help}</div>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <details className="border border-line p-3">
                <summary className="cursor-pointer text-[12px]">Identity and optional proxy settings</summary>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label">Label</label>
                  <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={selected.displayName} />
                </div>
                <div>
                  <label className="label">Proxy slug {isEdit ? '(fixed)' : ''}</label>
                  <input
                    className="input mono"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    disabled={isEdit}
                    placeholder="auto from label"
                  />
                  <div className="text-[10px] text-muted mt-1">
                    Proxy URL: <span className="mono">/proxy/{slug || '<slug>'}/…</span>
                  </div>
                </div>
                <div>
                  <label className="label">Base URL override (optional)</label>
                  <input
                    className="input mono"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder={selected.defaultBaseUrl || '(manual / no base URL)'}
                  />
                </div>
                <div>
                  <label className="label">Poll interval (seconds)</label>
                  <input
                    className="input mono"
                    type="number"
                    min={30}
                    value={pollIntervalSec}
                    onChange={(e) => setPollIntervalSec(e.target.value)}
                  />
                </div>
              </div>

              </details>

              {selected.configFields.length > 0 && (
                <div>
                  <div className="panel-title mb-2">Configuration</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {selected.configFields.map((field) => {
                      const value = configValues[field.key] ?? '';
                      const setValue = (v: any) => setConfigValues((prev) => ({ ...prev, [field.key]: v }));
                      if (field.type === 'boolean') {
                        return (
                          <div key={field.key}>
                            <label className="flex items-center gap-2 text-[12px] mt-5 cursor-pointer">
                              <input type="checkbox" checked={!!value} onChange={(e) => setValue(e.target.checked)} className="accent-[#1f6feb]" />
                              {field.label}
                            </label>
                            {field.help && <div className="text-[10px] text-muted mt-1">{field.help}</div>}
                          </div>
                        );
                      }
                      if (field.type === 'select') {
                        return (
                          <div key={field.key}>
                            <label className="label">{field.label}</label>
                            <select className="input" value={String(value ?? '')} onChange={(e) => setValue(e.target.value)}>
                              {(field.options || []).map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            {field.help && <div className="text-[10px] text-muted mt-1">{field.help}</div>}
                          </div>
                        );
                      }
                      if (field.type === 'json' || field.type === 'textarea') {
                        return (
                          <div key={field.key} className="sm:col-span-2">
                            <label className="label">{field.label}</label>
                            <textarea
                              className="input mono text-[11px] h-[84px] thin-scroll"
                              value={typeof value === 'string' ? value : jsonPreview(value)}
                              onChange={(e) => setValue(e.target.value)}
                              placeholder={field.placeholder || '{}'}
                            />
                            {field.help && <div className="text-[10px] text-muted mt-1">{field.help}</div>}
                          </div>
                        );
                      }
                      return (
                        <div key={field.key}>
                          <label className="label">{field.label}</label>
                          <input
                            className={`input ${field.type === 'number' ? 'mono' : ''}`}
                            type={field.type === 'number' ? 'number' : 'text'}
                            value={String(value ?? '')}
                            onChange={(e) => setValue(e.target.value)}
                            placeholder={field.placeholder}
                          />
                          {field.help && <div className="text-[10px] text-muted mt-1">{field.help}</div>}
                        </div>
                      );
                    })}
                  </div>
                  {selected.id.startsWith('custom_') && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button className="btn btn-sm" type="button" onClick={extractBalance}>
                        Test Extraction
                      </button>
                      {extractResult && (
                        <span className={`text-[11px] mono ${extractResult.found ? 'text-ok' : 'text-crit'}`}>
                          {extractResult.found
                            ? `HTTP ${extractResult.status} · ${configValues.balanceJsonPath || '$'} = ${JSON.stringify(extractResult.extracted)}`
                            : `Not found${extractResult.error ? ` (${extractResult.error})` : ''}`}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Verify result */}
              <div className="border-t border-line pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button className="btn" type="button" onClick={verify} disabled={testing}>
                    {testing ? 'Verifying…' : 'Verify & Discover'}
                  </button>
                  {selected.telemetryModes.map((mode: TelemetryMode) => (
                    <TelemetryBadge key={mode} mode={mode} />
                  ))}
                </div>
                {testResult && (
                  <div className="mt-2 border border-line rounded-[4px] bg-canvas p-3 text-[11px]">
                    <div className={`font-mono ${testResult.ok ? 'text-ok' : 'text-crit'}`}>
                      {testResult.ok ? 'CONNECTION OK' : 'CONNECTION FAILED'}
                      {testResult.durationMs != null ? ` · ${testResult.durationMs} ms` : ''}
                      {testResult.snapshotCount != null ? ` · ${testResult.snapshotCount} parsed snapshot(s)` : ''}
                    </div>
                    {testResult.error && <div className="text-crit mono mt-1 break-words">{String(testResult.error)}</div>}
                    {testResult.message && <div className="text-muted mt-1">{String(testResult.message)}</div>}
                    {Array.isArray(testResult.snapshots) && testResult.snapshots.length > 0 && (
                      <div className="mt-2 overflow-x-auto thin-scroll">
                        <table className="w-full border-collapse">
                          <thead>
                            <tr>
                              <th className="th">Model</th>
                              <th className="th">Kind</th>
                              <th className="th">Window</th>
                              <th className="th">Limit</th>
                              <th className="th">Used</th>
                              <th className="th">Remaining</th>
                              <th className="th">Source</th>
                            </tr>
                          </thead>
                          <tbody>
                            {testResult.snapshots.map((snap: any, idx: number) => (
                              <tr key={idx}>
                                <td className="td mono">{snap.modelPattern}</td>
                                <td className="td mono">{snap.bucketKind}</td>
                                <td className="td mono">{snap.windowKind}</td>
                                <td className="td mono">{snap.limit ?? '—'}</td>
                                <td className="td mono">{snap.used ?? '—'}</td>
                                <td className="td mono">{snap.remaining ?? '—'}</td>
                                <td className="td">{snap.telemetrySource}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="text-[12px] text-muted">Loading adapter catalog…</div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-line flex items-center justify-between gap-2">
          <div className="text-[11px] text-muted">
            Keys are encrypted with AES-256-GCM. The frontend only ever sees masked suffixes.
          </div>
          <div className="flex items-center gap-2">
            <button className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={save} disabled={saving || !selected}>
              {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Save provider'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

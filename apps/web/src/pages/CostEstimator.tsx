import { useEffect, useMemo, useState } from 'react';
import { get, patch } from '../lib/api';
import { useApp } from '../lib/store';
import { fmtNumber, fmtUsd } from '../lib/format';

interface PriceEntry {
  input: number;
  output: number;
  cachedInput?: number;
  cacheWrite?: number;
}

function findPrice(table: Record<string, PriceEntry>, model: string): PriceEntry {
  const key = model.trim().toLowerCase();
  const fallback = table.default || { input: 1, output: 3 };
  if (table[key]) return { ...fallback, ...table[key] };
  const slash = key.indexOf('/');
  if (slash >= 0 && table[key.slice(slash + 1)]) return { ...fallback, ...table[key.slice(slash + 1)] };
  let best: string | null = null;
  for (const candidate of Object.keys(table)) {
    if (candidate === 'default') continue;
    if (key.includes(candidate) && (!best || candidate.length > best.length)) best = candidate;
  }
  return best ? { ...fallback, ...table[best] } : fallback;
}

export default function CostEstimator() {
  const { addToast } = useApp();
  const [defaultTable, setDefaultTable] = useState<Record<string, PriceEntry>>({});
  const [savedTable, setSavedTable] = useState<Record<string, PriceEntry>>({});
  const [tableText, setTableText] = useState('{}');
  const [model, setModel] = useState('gpt-5');
  const [requestsPerDay, setRequestsPerDay] = useState('100');
  const [inputTokens, setInputTokens] = useState('2500');
  const [outputTokens, setOutputTokens] = useState('600');
  const [cachedTokens, setCachedTokens] = useState('0');
  const [cacheWriteTokens, setCacheWriteTokens] = useState('0');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    get<any>('/api/settings')
      .then((res) => {
        const defaults: Record<string, PriceEntry> = res.defaultPriceTable || {};
        const saved: Record<string, PriceEntry> = res.settings?.priceTable || {};
        setDefaultTable(defaults);
        setSavedTable(saved);
        const merged = { ...defaults, ...saved };
        setTableText(JSON.stringify(merged, null, 2));
      })
      .catch(() => undefined);
  }, []);

  const mergedTable = useMemo(() => ({ ...defaultTable, ...savedTable }), [defaultTable, savedTable]);
  const modelKeys = useMemo(() => Object.keys(mergedTable).filter((k) => k !== 'default').sort(), [mergedTable]);
  const price = useMemo(() => findPrice(mergedTable, model), [mergedTable, model]);

  const numbers = {
    requestsPerDay: Math.max(0, Number(requestsPerDay) || 0),
    inputTokens: Math.max(0, Number(inputTokens) || 0),
    outputTokens: Math.max(0, Number(outputTokens) || 0),
    cachedTokens: Math.max(0, Number(cachedTokens) || 0),
    cacheWriteTokens: Math.max(0, Number(cacheWriteTokens) || 0),
  };
  const nonCachedInput = Math.max(0, numbers.inputTokens - numbers.cachedTokens);
  const cachedPrice = price.cachedInput ?? price.input;
  const writePrice = price.cacheWrite ?? price.input;
  const inputCost = (nonCachedInput * price.input) / 1_000_000;
  const cachedCost = (numbers.cachedTokens * cachedPrice) / 1_000_000;
  const writeCost = (numbers.cacheWriteTokens * writePrice) / 1_000_000;
  const outputCost = (numbers.outputTokens * price.output) / 1_000_000;
  const perRequest = inputCost + cachedCost + writeCost + outputCost;
  const perDay = perRequest * numbers.requestsPerDay;
  const perMonth = perDay * 30;

  async function saveTable() {
    let parsed: any;
    try {
      parsed = JSON.parse(tableText);
    } catch {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Invalid JSON', body: 'The price table must be valid JSON.' });
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Invalid price table', body: 'Expected an object keyed by model name.' });
      return;
    }
    for (const [key, value] of Object.entries(parsed as Record<string, any>)) {
      if (!value || typeof value !== 'object' || typeof value.input !== 'number' || typeof value.output !== 'number') {
        addToast({ kind: 'error', severity: 'ERROR', title: `Invalid entry "${key}"`, body: 'Each entry needs numeric input and output prices (USD per 1M tokens).' });
        return;
      }
    }
    setSaving(true);
    try {
      const res = await patch<any>('/api/settings', { settings: { priceTable: parsed } });
      setSavedTable(res.settings?.priceTable || {});
      addToast({ kind: 'info', severity: 'INFO', title: 'Price table saved', body: 'Proxy cost estimates now use this table.' });
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Save failed', body: String(err?.message || err) });
    } finally {
      setSaving(false);
    }
  }

  function resetTable() {
    setTableText(JSON.stringify({ ...defaultTable, ...savedTable }, null, 2));
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[18px] font-medium">Cost Estimator</h1>
        <div className="text-[12px] text-muted">
          Estimate request and monthly cost from token counts. Editable price table in USD per 1M tokens; values are
          estimates, not vendor invoices.
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-4">
        <section className="card p-4 space-y-3">
          <div className="text-[13px] font-medium">Per-request inputs</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="sm:col-span-2">
              <label className="label">Model (from price table or any model id)</label>
              <input className="input mono" list="price-models" value={model} onChange={(e) => setModel(e.target.value)} />
              <datalist id="price-models">
                {modelKeys.map((key) => (
                  <option key={key} value={key} />
                ))}
              </datalist>
              <div className="text-[10px] text-muted mt-1">
                Matched price: input ${price.input} / output ${price.output} / cached input ${price.cachedInput ?? price.input}
                {price.cacheWrite != null ? ` / cache write $${price.cacheWrite}` : ''} per 1M tokens
              </div>
            </div>
            <div>
              <label className="label">Requests / day</label>
              <input className="input mono" type="number" min={0} value={requestsPerDay} onChange={(e) => setRequestsPerDay(e.target.value)} />
            </div>
            <div>
              <label className="label">Input tokens / request</label>
              <input className="input mono" type="number" min={0} value={inputTokens} onChange={(e) => setInputTokens(e.target.value)} />
            </div>
            <div>
              <label className="label">Output tokens / request</label>
              <input className="input mono" type="number" min={0} value={outputTokens} onChange={(e) => setOutputTokens(e.target.value)} />
            </div>
            <div>
              <label className="label">Cached input tokens / request</label>
              <input className="input mono" type="number" min={0} value={cachedTokens} onChange={(e) => setCachedTokens(e.target.value)} />
            </div>
            <div>
              <label className="label">Cache-write tokens / request</label>
              <input className="input mono" type="number" min={0} value={cacheWriteTokens} onChange={(e) => setCacheWriteTokens(e.target.value)} />
            </div>
          </div>
        </section>

        <section className="card p-4 space-y-3">
          <div className="text-[13px] font-medium">Result</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="border border-line rounded-[4px] p-3">
              <div className="panel-title">Per request</div>
              <div className="mono text-[20px] mt-1">{fmtUsd(perRequest, true)}</div>
            </div>
            <div className="border border-line rounded-[4px] p-3">
              <div className="panel-title">Per day</div>
              <div className="mono text-[20px] mt-1">{fmtUsd(perDay)}</div>
            </div>
            <div className="border border-line rounded-[4px] p-3">
              <div className="panel-title">Per 30 days</div>
              <div className="mono text-[20px] mt-1">{fmtUsd(perMonth)}</div>
            </div>
          </div>
          <table className="w-full text-[12px] border-collapse">
            <tbody>
              <tr>
                <td className="td text-muted">Non-cached input ({fmtNumber(nonCachedInput)} tokens)</td>
                <td className="td mono text-right">{fmtUsd(inputCost, true)}</td>
              </tr>
              <tr>
                <td className="td text-muted">Cached input ({fmtNumber(numbers.cachedTokens)} tokens)</td>
                <td className="td mono text-right">{fmtUsd(cachedCost, true)}</td>
              </tr>
              <tr>
                <td className="td text-muted">Cache write ({fmtNumber(numbers.cacheWriteTokens)} tokens)</td>
                <td className="td mono text-right">{fmtUsd(writeCost, true)}</td>
              </tr>
              <tr>
                <td className="td text-muted">Output ({fmtNumber(numbers.outputTokens)} tokens)</td>
                <td className="td mono text-right">{fmtUsd(outputCost, true)}</td>
              </tr>
              <tr>
                <td className="td font-medium">Total / request</td>
                <td className="td mono text-right font-medium">{fmtUsd(perRequest, true)}</td>
              </tr>
            </tbody>
          </table>
          <div className="text-[11px] text-muted">
            Tokens/day: {fmtNumber((numbers.inputTokens + numbers.outputTokens) * numbers.requestsPerDay)}. This calculator is
            a planning aid. Actual charges depend on the provider's current price sheet and off-peak rules.
          </div>
        </section>
      </div>

      <section className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[13px] font-medium">Editable price table</div>
            <div className="text-[11px] text-muted">
              Shape: {'{'}&quot;model-substring&quot;: {'{'}&quot;input&quot;: 1, &quot;output&quot;: 3, &quot;cachedInput&quot;: 0.25{'}'}{'}'} — USD per 1M tokens.
              Saved values also drive proxy cost estimates (Ollama Cloud has its own per-account table and off-peak discount).
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button className="btn btn-sm" onClick={resetTable}>
              Revert edits
            </button>
            <button className="btn btn-sm btn-primary" onClick={() => void saveTable()} disabled={saving}>
              {saving ? 'Saving…' : 'Save price table'}
            </button>
          </div>
        </div>
        <textarea
          className="input mono text-[11px] h-[280px] thin-scroll"
          value={tableText}
          onChange={(e) => setTableText(e.target.value)}
          spellCheck={false}
        />
        {Object.keys(savedTable).length > 0 && (
          <div className="text-[11px] text-muted">Overrides saved: {Object.keys(savedTable).length} model entries.</div>
        )}
      </section>
    </div>
  );
}

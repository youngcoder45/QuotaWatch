import { useState } from 'react';
import { NavLink, Outlet, Link } from 'react-router-dom';
import { post } from '../lib/api';
import { useApp } from '../lib/store';
import { severityStyle } from '../lib/format';

const NAV = [
  { to: '/', label: 'Overview', end: true },
  { to: '/providers', label: 'Providers' },
  { to: '/alerts', label: 'Alerts' },
  { to: '/logs', label: 'Proxy Logs' },
  { to: '/cost', label: 'Cost Estimator' },
  { to: '/settings', label: 'Settings' },
];

export default function Layout() {
  const { auth, telemetry, streamState, toasts, dismissToast, refreshAuth, refreshTelemetry, addToast } = useApp();
  const [refreshing, setRefreshing] = useState(false);
  const alertsFiring = telemetry?.summary.alertsFiring ?? 0;
  const demoAccounts = telemetry?.summary.demoAccounts ?? 0;

  async function refreshAll() {
    setRefreshing(true);
    try {
      const result = await post<{ ok: boolean; count: number }>('/api/poll-all');
      addToast({ kind: 'info', severity: 'INFO', title: `Polled ${result.count} provider(s)`, body: 'Results will appear as live snapshots arrive.' });
      await refreshTelemetry();
    } catch (err: any) {
      addToast({ kind: 'error', severity: 'ERROR', title: 'Refresh failed', body: String(err?.message || err) });
    } finally {
      setRefreshing(false);
    }
  }

  async function logout() {
    try {
      await post('/api/auth/logout');
    } catch {
      /* ignore */
    }
    await refreshAuth();
  }

  return (
    <div className="min-h-screen bg-canvas text-fg">
      <header className="sticky top-0 z-30 bg-canvas border-b border-line">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 h-[52px] flex items-center gap-4">
          <Link to="/" className="font-mono text-[15px] font-semibold tracking-tight shrink-0">
            quota<span className="text-accent">watch</span>
          </Link>
          <nav className="flex items-center gap-1 overflow-x-auto thin-scroll flex-1 min-w-0">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `px-2.5 py-1.5 text-[12px] rounded-[4px] whitespace-nowrap ${
                    isActive ? 'bg-panel-2 text-fg border border-line' : 'text-muted hover:text-fg border border-transparent'
                  }`
                }
              >
                {item.label}
                {item.to === '/alerts' && alertsFiring > 0 && (
                  <span className="ml-1.5 inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 bg-crit text-white text-[10px] font-mono rounded-[2px]">
                    {alertsFiring}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2 shrink-0">
            <span
              className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-muted"
              title={streamState === 'open' ? 'SSE stream connected' : 'SSE stream reconnecting'}
            >
              <span className={`inline-block w-2 h-2 rounded-full ${streamState === 'open' ? 'bg-ok' : 'bg-crit'}`} />
              SSE
            </span>
            <button className="btn btn-sm" onClick={refreshAll} disabled={refreshing}>
              {refreshing ? 'Refreshing…' : 'Refresh All'}
            </button>
            {auth?.via === 'cookie' && (
              <button className="btn btn-sm btn-ghost" onClick={logout} title={`Signed in as ${auth.username}`}>
                Log out
              </button>
            )}
          </div>
        </div>
        {demoAccounts > 0 && (
          <div className="border-t border-warn/40 bg-[#211a0d] px-4 sm:px-6 py-1.5 text-[11px] text-warn flex items-center justify-between gap-3">
            <span>
              DEMO DATA ACTIVE — {demoAccounts} demo account{demoAccounts === 1 ? '' : 's'} clearly badged DEMO. These numbers are sample data, not live telemetry.
            </span>
            <Link to="/settings" className="underline whitespace-nowrap">
              Clear in Settings
            </Link>
          </div>
        )}
      </header>

      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 py-5">
        <Outlet />
      </main>

      {/* In-app toast stack (flat, solid). */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-[min(380px,calc(100vw-2rem))]">
        {toasts.map((toast) => {
          const style = severityStyle(toast.severity);
          return (
            <div
              key={toast.id}
              className={`card border ${style.border} p-3 shadow-none bg-panel`}
              role="status"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className={`text-[11px] font-mono uppercase tracking-wider ${style.text}`}>
                    {toast.kind === 'alert' ? `${toast.severity} ALERT` : toast.kind === 'error' ? 'ERROR' : toast.severity || 'INFO'}
                  </div>
                  <div className="text-[13px] font-medium mt-0.5 break-words">{toast.title}</div>
                  {toast.body && (
                    <div className="text-[12px] text-muted mt-1 whitespace-pre-line break-words line-clamp-4">
                      {toast.body}
                    </div>
                  )}
                </div>
                <button
                  className="text-muted hover:text-fg text-[16px] leading-none px-1"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss"
                >
                  ×
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

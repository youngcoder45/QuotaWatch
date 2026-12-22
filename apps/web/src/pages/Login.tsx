import { useState, type FormEvent } from 'react';
import { post } from '../lib/api';
import { useApp } from '../lib/store';

export default function Login() {
  const { auth, refreshAuth } = useApp();
  const isSetup = !auth?.hasUser;
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (isSetup && password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    if (isSetup && password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      if (isSetup) {
        await post('/api/auth/setup', { username, password });
      } else {
        await post('/api/auth/login', { username, password });
      }
      await refreshAuth();
    } catch (err: any) {
      setError(String(err?.message || 'Login failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
      <div className="w-full max-w-[380px]">
        <div className="mb-6">
          <div className="font-mono text-[20px] font-semibold tracking-tight text-fg">
            quota<span className="text-accent">watch</span>
          </div>
          <div className="text-[12px] text-muted mt-1">
            Multi-provider AI rate-limit, quota and usage monitor
          </div>
        </div>

        <form onSubmit={submit} className="card p-5 space-y-4">
          <div>
            <div className="text-[14px] font-medium">{isSetup ? 'Create owner account' : 'Owner login'}</div>
            <div className="text-[12px] text-muted mt-1">
              {isSetup
                ? 'Set the local owner password. It is stored as a scrypt hash and used for the session cookie.'
                : 'Enter your owner password to open the dashboard.'}
            </div>
          </div>

          <div>
            <label className="label" htmlFor="username">
              Username
            </label>
            <input
              id="username"
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
            />
          </div>

          <div>
            <label className="label" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={isSetup ? 'new-password' : 'current-password'}
              required
            />
          </div>

          {isSetup && (
            <div>
              <label className="label" htmlFor="confirm">
                Confirm password
              </label>
              <input
                id="confirm"
                className="input"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                required
              />
            </div>
          )}

          {error && (
            <div className="border border-crit/60 text-crit text-[12px] px-3 py-2 rounded-[4px]">{error}</div>
          )}

          <button className="btn btn-primary w-full" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : isSetup ? 'Create account & sign in' : 'Sign in'}
          </button>

          {auth?.bypassEnabled && (
            <div className="text-[11px] text-muted border-t border-line pt-3">
              Local bypass is enabled for 127.0.0.1 only. If you open the dashboard from this machine on
              127.0.0.1 you are signed in automatically.
            </div>
          )}
        </form>

        <div className="text-[11px] text-muted mt-4">
          Single-owner local login. Session cookies are signed with your QuotaWatch master key.
        </div>
      </div>
    </div>
  );
}

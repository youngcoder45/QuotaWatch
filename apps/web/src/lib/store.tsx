import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { get } from './api';
import { openStream } from './sse';
import { showBrowserNotification } from './notifications';
import type { AlertEvent, AuthStatus, RequestEvent, TelemetrySnapshot } from './types';

export interface ToastItem {
  id: string;
  severity: string;
  title: string;
  body?: string;
  kind: 'alert' | 'info' | 'error';
}

interface AppContextValue {
  auth: AuthStatus | null;
  authLoading: boolean;
  telemetry: TelemetrySnapshot | null;
  streamState: 'open' | 'closed';
  toasts: ToastItem[];
  recentRequests: RequestEvent[];
  refreshTelemetry: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  addToast: (toast: Omit<ToastItem, 'id'> & { id?: string }) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

let toastSeq = 1;

export function AppProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);
  const [streamState, setStreamState] = useState<'open' | 'closed'>('closed');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [recentRequests, setRecentRequests] = useState<RequestEvent[]>([]);
  const toastTimers = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = toastTimers.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimers.current.delete(id);
    }
  }, []);

  const addToast = useCallback(
    (toast: Omit<ToastItem, 'id'> & { id?: string }) => {
      const id = toast.id || `toast-${Date.now()}-${toastSeq++}`;
      setToasts((prev) => {
        if (prev.some((t) => t.id === id)) return prev;
        return [...prev.slice(-4), { ...toast, id }];
      });
      if (!toastTimers.current.has(id)) {
        const ttl = toast.kind === 'alert' ? 12_000 : 5000;
        const timer = window.setTimeout(() => {
          toastTimers.current.delete(id);
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, ttl);
        toastTimers.current.set(id, timer);
      }
    },
    [],
  );

  const refreshAuth = useCallback(async () => {
    try {
      const status = await get<AuthStatus>('/api/auth/status');
      setAuth(status);
    } catch {
      setAuth({
        authenticated: false,
        via: null,
        username: null,
        hasUser: false,
        bypassEnabled: false,
        isLocal: false,
      });
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const refreshTelemetry = useCallback(async () => {
    try {
      const snapshot = await get<TelemetrySnapshot>('/api/telemetry');
      setTelemetry(snapshot);
    } catch {
      /* 401 is handled by the api helper */
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
    const onUnauthorized = () => void refreshAuth();
    window.addEventListener('qw-unauthorized', onUnauthorized);
    return () => window.removeEventListener('qw-unauthorized', onUnauthorized);
  }, [refreshAuth]);

  const authenticated = !!auth?.authenticated;

  useEffect(() => {
    if (!authenticated) {
      setTelemetry(null);
      setStreamState('closed');
      setRecentRequests([]);
      return;
    }
    void refreshTelemetry();
    const close = openStream({
      onTelemetry: (snapshot) => setTelemetry(snapshot),
      onAlert: (alert: AlertEvent) => {
        addToast({
          id: `alert-${alert.id}`,
          severity: alert.severity,
          title: alert.title,
          body: alert.body,
          kind: 'alert',
        });
        showBrowserNotification(alert.title, alert.body, alert.severity);
      },
      onRequest: (request) => {
        setRecentRequests((prev) => [request, ...prev].slice(0, 150));
      },
      onStateChange: (state) => setStreamState(state),
    });
    return () => close();
  }, [authenticated, refreshTelemetry, addToast]);

  return (
    <AppContext.Provider
      value={{
        auth,
        authLoading,
        telemetry,
        streamState,
        toasts,
        recentRequests,
        refreshTelemetry,
        refreshAuth,
        addToast,
        dismissToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

import type { AlertEvent, RequestEvent, TelemetrySnapshot } from './types';

export interface StreamHandlers {
  onTelemetry?: (snapshot: TelemetrySnapshot) => void;
  onAlert?: (alert: AlertEvent) => void;
  onAlertResolved?: (data: { id: string }) => void;
  onRequest?: (req: RequestEvent) => void;
  onStateChange?: (state: 'open' | 'closed') => void;
}

/** Open the single shared SSE connection. EventSource reconnects automatically. */
export function openStream(handlers: StreamHandlers): () => void {
  const source = new EventSource('/api/stream', { withCredentials: true });
  const parse = (event: MessageEvent): any => {
    try {
      return JSON.parse(event.data);
    } catch {
      return null;
    }
  };
  source.onopen = () => handlers.onStateChange?.('open');
  source.onerror = () => handlers.onStateChange?.('closed');
  source.addEventListener('telemetry', (event) => {
    const data = parse(event as MessageEvent);
    if (data) handlers.onTelemetry?.(data as TelemetrySnapshot);
  });
  source.addEventListener('alert', (event) => {
    const data = parse(event as MessageEvent);
    if (data) handlers.onAlert?.(data as AlertEvent);
  });
  source.addEventListener('alert_resolved', (event) => {
    const data = parse(event as MessageEvent);
    if (data) handlers.onAlertResolved?.(data);
  });
  source.addEventListener('request', (event) => {
    const data = parse(event as MessageEvent);
    if (data) handlers.onRequest?.(data as RequestEvent);
  });
  return () => {
    source.close();
    handlers.onStateChange?.('closed');
  };
}

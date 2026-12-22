export interface PollerAccountState {
  accountId: string;
  lastPollAt: number | null;
  nextPollAt: number | null;
  lastError: string | null;
  failures: number;
  stale: boolean;
  lastSuccessAt: number | null;
}

/** Global polling pause switch (does not disable the proxy or manual polls). */
export const pollingControl = { paused: false };

/** In-memory poller state shared by the poller, monitor and API routes. */
export const pollerState = new Map<string, PollerAccountState>();

export function getPollerState(accountId: string): PollerAccountState {
  let state = pollerState.get(accountId);
  if (!state) {
    state = {
      accountId,
      lastPollAt: null,
      nextPollAt: null,
      lastError: null,
      failures: 0,
      stale: false,
      lastSuccessAt: null,
    };
    pollerState.set(accountId, state);
  }
  return state;
}

export function resetPollerState(accountId: string): void {
  pollerState.delete(accountId);
}

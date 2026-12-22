interface Attempt {
  count: number;
  firstAt: number;
}

const WINDOW_MS = 5 * 60_000;
const MAX_ATTEMPTS = 10;
const attempts = new Map<string, Attempt>();

function prune(now: number): void {
  if (attempts.size < 500 && now - lastPrune < 60_000) return;
  lastPrune = now;
  for (const [key, entry] of attempts) {
    if (now - entry.firstAt > WINDOW_MS) attempts.delete(key);
  }
}
let lastPrune = 0;

export function isThrottled(key: string, now = Date.now()): boolean {
  prune(now);
  const entry = attempts.get(key);
  if (!entry) return false;
  if (now - entry.firstAt > WINDOW_MS) {
    attempts.delete(key);
    return false;
  }
  return entry.count >= MAX_ATTEMPTS;
}

export function recordFailure(key: string, now = Date.now()): void {
  prune(now);
  const entry = attempts.get(key);
  if (!entry || now - entry.firstAt > WINDOW_MS) attempts.set(key, { count: 1, firstAt: now });
  else entry.count += 1;
}

export function clearThrottle(key: string): void {
  attempts.delete(key);
}

/** Test helper. */
export function resetThrottle(): void {
  attempts.clear();
}

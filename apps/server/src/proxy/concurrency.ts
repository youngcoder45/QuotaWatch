import { modelMatches } from '../lib/models';

/** In-memory in-flight request tracker (per account and per account+model). */
export class ConcurrencyTracker {
  private perModel = new Map<string, number>();
  private lastActivity = new Map<string, number>();

  private modelKey(accountId: string, model: string): string {
    return `${accountId}\u0000${model || '*'}`;
  }

  increment(accountId: string, model: string): void {
    const key = this.modelKey(accountId, model);
    this.perModel.set(key, (this.perModel.get(key) ?? 0) + 1);
    this.lastActivity.set(accountId, Date.now());
  }

  decrement(accountId: string, model: string): void {
    const key = this.modelKey(accountId, model);
    const next = (this.perModel.get(key) ?? 1) - 1;
    if (next <= 0) this.perModel.delete(key);
    else this.perModel.set(key, next);
    this.lastActivity.set(accountId, Date.now());
  }

  /** Total in-flight for an account. */
  get(accountId: string): number {
    let total = 0;
    const prefix = `${accountId}\u0000`;
    for (const [key, value] of this.perModel) {
      if (key.startsWith(prefix)) total += value;
    }
    return total;
  }

  /** In-flight for an account filtered by model pattern (used by CONCURRENCY buckets). */
  getForPattern(accountId: string, pattern: string): number {
    let total = 0;
    const prefix = `${accountId}\u0000`;
    for (const [key, value] of this.perModel) {
      if (!key.startsWith(prefix)) continue;
      const model = key.slice(prefix.length);
      if (modelMatches(pattern, model)) total += value;
    }
    return total;
  }

  total(): number {
    let total = 0;
    for (const value of this.perModel.values()) total += value;
    return total;
  }

  snapshot(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const key of this.perModel.keys()) {
      const accountId = key.split('\u0000')[0];
      out[accountId] = (out[accountId] ?? 0) + (this.perModel.get(key) ?? 0);
    }
    return out;
  }

  clear(): void {
    this.perModel.clear();
    this.lastActivity.clear();
  }
}

export const concurrency = new ConcurrencyTracker();

import { randomUUID } from 'node:crypto';
import type { Db } from '../db';
import { schema } from '../db';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './settings';

export interface DefaultRule {
  ruleType: string;
  threshold: number | null;
  severity: string;
  config: Record<string, unknown>;
}

/** Global default alert rules (editable in the Alerts page). */
export const DEFAULT_ALERT_RULES: DefaultRule[] = [
  { ruleType: 'threshold', threshold: 75, severity: 'WATCH', config: {} },
  { ruleType: 'threshold', threshold: 90, severity: 'WARNING', config: {} },
  { ruleType: 'threshold', threshold: 98, severity: 'CRITICAL', config: {} },
  { ruleType: 'projected_exhaustion', threshold: null, severity: 'WARNING', config: {} },
  { ruleType: 'rate_limit_spike', threshold: null, severity: 'WARNING', config: { minCount: 3, minShare: 0.1 } },
  { ruleType: 'account_action_required', threshold: null, severity: 'CRITICAL', config: {} },
  { ruleType: 'stale_poller', threshold: null, severity: 'WARNING', config: {} },
  { ruleType: 'auth_error', threshold: null, severity: 'CRITICAL', config: {} },
  { ruleType: 'cache_hit_drop', threshold: null, severity: 'WARNING', config: { minTokens: 1000, minBaselineTokens: 5000 } },
];

/** Ensure the default settings row and global alert rules exist. Safe to call on every boot. */
export function ensureDefaults(db: Db): void {
  const existing = db.select().from(schema.settings).all();
  const hasApp = existing.some((row) => row.key === 'app');
  if (!hasApp) {
    saveSettings(db, { ...DEFAULT_SETTINGS });
  } else {
    // Backfill new default fields without overriding stored values.
    const { settings } = loadSettings(db);
    const merged = {
      ...DEFAULT_SETTINGS,
      ...settings,
      quietHours: { ...DEFAULT_SETTINGS.quietHours, ...settings.quietHours },
      digest: { ...DEFAULT_SETTINGS.digest, ...settings.digest },
      email: { ...DEFAULT_SETTINGS.email, ...settings.email },
      webhook: { ...DEFAULT_SETTINGS.webhook, ...settings.webhook },
    };
    saveSettings(db, merged);
  }

  const rules = db.select().from(schema.alertRules).all();
  if (rules.length === 0) {
    const now = Date.now();
    for (const rule of DEFAULT_ALERT_RULES) {
      db.insert(schema.alertRules)
        .values({
          id: randomUUID(),
          scope: 'global',
          accountId: null,
          bucketId: null,
          ruleType: rule.ruleType,
          threshold: rule.threshold,
          severity: rule.severity,
          enabled: 1,
          configJson: JSON.stringify(rule.config),
          createdAt: now,
          updatedAt: now,
        })
        .run();
    }
  }
}

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { closeDb, getDb, initDb, schema } from '../src/db';
import { ensureDefaults } from '../src/lib/defaults';
import { evaluateAlerts, raiseAlert, resolveAlert } from '../src/engine/monitor';
import { cooldownKey } from '../src/engine/evaluator';

describe('Alert dedup, cooldown and resolution in the database', () => {
  beforeEach(() => {
    initDb(':memory:');
    ensureDefaults(getDb());
  });
  afterEach(() => {
    closeDb();
  });

  it('creates one event per active dedup key and honours cooldown after resolve', async () => {
    const db = getDb();
    const now = Date.now();
    const input = {
      dedupKey: 'acc-1:bucket-1:threshold:90:WARNING',
      accountId: 'acc-1',
      bucketId: 'bucket-1',
      severity: 'WARNING',
      ruleType: 'threshold',
      title: 'Test alert',
      body: 'Body',
      now,
    };
    const first = await raiseAlert(db, input);
    const second = await raiseAlert(db, input);
    expect(first).toBeTruthy();
    expect(second).toBe(first); // deduplicated while FIRING
    expect(db.select().from(schema.alertEvents).all()).toHaveLength(1);

    // Resolve, then try again inside the 30-minute cooldown: no new event.
    expect(resolveAlert(db, input.dedupKey, now + 1000)).toBe(true);
    const third = await raiseAlert(db, { ...input, now: now + 60_000 });
    expect(third).toBeNull();
    expect(db.select().from(schema.alertEvents).all()).toHaveLength(1);

    // After the cooldown a fresh event is allowed.
    const fourth = await raiseAlert(db, { ...input, now: now + 31 * 60_000 });
    expect(fourth).toBeTruthy();
    expect(db.select().from(schema.alertEvents).all()).toHaveLength(2);
  });

  it('fires threshold alerts and auto-resolves with 10-point hysteresis', async () => {
    const db = getDb();
    const now = Date.now();
    const accountId = randomUUID();
    const bucketId = randomUUID();
    db.insert(schema.providerAccounts)
      .values({
        id: accountId,
        slug: 'test-provider',
        adapterId: 'openai',
        label: 'Test OpenAI',
        baseUrl: null,
        region: null,
        currency: null,
        tierPreset: null,
        keyType: null,
        projectGroupId: null,
        pollIntervalSec: 300,
        isEnabled: 1,
        authMode: null,
        encryptedSecretsJson: null,
        configJson: '{}',
        demo: 0,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    db.insert(schema.quotaBuckets)
      .values({
        id: bucketId,
        accountId,
        modelPattern: '*',
        bucketKind: 'TOKENS',
        windowKind: 'fixed_daily_utc',
        limitValue: 1000,
        usedValue: 910,
        remainingValue: 90,
        resetAt: now + 3600_000,
        resetRuleJson: JSON.stringify({ type: 'fixed_daily_utc' }),
        unit: 'tokens',
        telemetrySource: 'PROXY_METER',
        confidence: 'high',
        manualOverride: 0,
        rawMetadataJson: JSON.stringify({ label: 'Daily tokens' }),
        updatedAt: now,
      })
      .run();

    await evaluateAlerts(db, now);
    const events = db.select().from(schema.alertEvents).all();
    const thresholdKeys = events.map((e) => e.dedupKey);
    // 91% crosses the 75 (WATCH) and 90 (WARNING) threshold rules.
    expect(thresholdKeys).toContain(cooldownKey(accountId, bucketId, 'threshold:90', 'WARNING'));
    expect(thresholdKeys).toContain(cooldownKey(accountId, bucketId, 'threshold:75', 'WATCH'));

    // Drop to 85%: above threshold - 10 (80), so the 90% alert must stay FIRING.
    db.update(schema.quotaBuckets)
      .set({ usedValue: 850, remainingValue: 150 })
      .where((await import('drizzle-orm')).eq(schema.quotaBuckets.id, bucketId))
      .run();
    await evaluateAlerts(db, now + 1000);
    const stillFiring = db.select().from(schema.alertEvents).all().filter((e) => e.state === 'FIRING');
    expect(stillFiring.some((e) => e.dedupKey === cooldownKey(accountId, bucketId, 'threshold:90', 'WARNING'))).toBe(true);

    // Drop to 79%: now below 80 (90 - 10), so the 90% alert auto-resolves. 75% stays (needs <= 65).
    db.update(schema.quotaBuckets)
      .set({ usedValue: 790, remainingValue: 210 })
      .where((await import('drizzle-orm')).eq(schema.quotaBuckets.id, bucketId))
      .run();
    await evaluateAlerts(db, now + 2000);
    const after = db.select().from(schema.alertEvents).all();
    const threshold90 = after.find((e) => e.dedupKey === cooldownKey(accountId, bucketId, 'threshold:90', 'WARNING'));
    const threshold75 = after.find((e) => e.dedupKey === cooldownKey(accountId, bucketId, 'threshold:75', 'WATCH'));
    expect(threshold90?.state).toBe('RESOLVED');
    expect(threshold90?.resolvedAt).toBe(now + 2000);
    expect(threshold75?.state).toBe('FIRING');
  });
});

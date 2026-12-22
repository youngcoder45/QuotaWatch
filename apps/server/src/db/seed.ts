import { loadEnv } from '../lib/env';

loadEnv();

const { initDb, getDb, closeDb } = await import('./index');
const { ensureDefaults } = await import('../lib/defaults');
const { seedDemo, clearDemo } = await import('./demo');

const args = process.argv.slice(2);
const demo = args.includes('--demo') || process.env.SEED_DEMO === 'true';
const clear = args.includes('--clear-demo');

initDb();
const db = getDb();
ensureDefaults(db);

if (clear) {
  const result = clearDemo(db);
  console.log(`[seed] cleared ${result.removedAccounts} demo account(s).`);
} else if (demo) {
  const result = await seedDemo(db);
  console.log(
    `[seed] demo data ready: ${result.accounts} DEMO accounts, ${result.buckets} buckets, ${result.logs} request logs. Every demo record is tagged DEMO.`,
  );
} else {
  console.log('[seed] defaults ready (settings + global alert rules). Start clean with zero fake data. Use "npm run seed:demo" to preview with clearly badged demo data.');
}
closeDb();

import { expect, it } from 'vitest';
import { createTestContext, createOwner, sessionCookieFor } from './helpers';
import { registerIngestRoutes } from '../src/routes/ingest';
import { schema } from '../src/db';
it('isolates collector authority, acknowledges replays, rolls back bad batches and revokes tokens', async () => {
  const ctx = await createTestContext(registerIngestRoutes);
  try {
    const owner = createOwner(ctx.db);
    ctx.db.insert(schema.providerAccounts).values({ id: 'a', slug: 'a', adapterId: 'openai', label: 'A', createdAt: 1, updatedAt: 1 }).run();
    const minted = await ctx.app.inject({ method: 'POST', url: '/api/accounts/a/collector-tokens', headers: { cookie: sessionCookieFor(owner) }, payload: {} });
    expect(minted.statusCode).toBe(200);
    const { token, id } = minted.json();
    const headers = { authorization: 'Bearer ' + token };
    const events = [{ source: 'sdk', eventId: 'one', occurredAt: 1000, tokens: 10 }];
    expect((await ctx.app.inject({ method: 'POST', url: '/api/ingest/events', headers, payload: { version: 1, events } })).json().accepted).toEqual(['one']);
    expect((await ctx.app.inject({ method: 'POST', url: '/api/ingest/events', headers, payload: { version: 1, events } })).json().duplicates).toEqual(['one']);
    expect((await ctx.app.inject({ url: '/api/accounts/a/accounting', headers })).statusCode).toBe(401);
    const bad = await ctx.app.inject({ method: 'POST', url: '/api/ingest/events', headers, payload: { version: 1, events: [{ ...events[0], eventId: 'two' }, { ...events[0], eventId: 'bad', tokens: -1 }] } });
    expect(bad.statusCode).toBe(400);
    expect((await ctx.app.inject({ method: 'POST', url: '/api/ingest/events', headers, payload: { version: 1, events: [{ ...events[0], eventId: 'two' }] } })).json().accepted).toEqual(['two']);
    await ctx.app.inject({ method: 'DELETE', url: '/api/accounts/a/collector-tokens/' + id, headers: { cookie: sessionCookieFor(owner) } });
    expect((await ctx.app.inject({ method: 'POST', url: '/api/ingest/events', headers, payload: { version: 1, events } })).statusCode).toBe(401);
  } finally { await ctx.close(); }
});

it('merges an initialized billing identity while preserving evidence', async () => {
  const ctx = await createTestContext(registerIngestRoutes);
  try {
    const owner = createOwner(ctx.db);
    ctx.db.insert(schema.providerAccounts).values({ id: 'a', slug: 'a', adapterId: 'openai', label: 'A', createdAt: 1, updatedAt: 1 }).run();
    const headers = { cookie: sessionCookieFor(owner) };
    await ctx.app.inject({ url: '/api/accounts/a/accounting', headers });
    const result = await ctx.app.inject({ method: 'POST', url: '/api/accounts/a/billing-scope', headers, payload: { billingScope: 'org-shared' } });
    expect(result.statusCode).toBe(200);
    const current = await ctx.app.inject({ url: '/api/accounts/a/accounting', headers });
    expect(current.json().scopeId).toBe(result.json().scopeId);
  } finally { await ctx.close(); }
});

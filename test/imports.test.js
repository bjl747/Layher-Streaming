// Tests for the one-time subscription imports.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyImports } from '../public/imports.js';

const fakeStore = () => {
  const saved = {};
  return { saved, async saveSubscription(id, rec) { saved[id] = rec; } };
};

test('imports the Amazon channels onto BJ’s Prime account', async () => {
  const store = fakeStore();
  const names = await applyImports(store, {}, '2026-12-01');
  assert.deepEqual(Object.keys(store.saved).sort(), ['apple-tv', 'hbo-max', 'paramount-plus', 'pbs-kids']);
  assert.ok(!('pure-flix' in store.saved), 'cancelled service stays off the list');
  for (const rec of Object.values(store.saved)) {
    assert.equal(rec.owned, true);
    assert.equal(rec.owner, 'BJ');
    assert.equal(rec.payer, 'BJ & Tabitha');
    assert.equal(rec.billedVia, 'prime-channel');
  }
  assert.equal(store.saved['apple-tv'].customPrice, 14.99);
  assert.equal(store.saved['hbo-max'].tierId, 'premium');
  assert.equal(store.saved['hbo-max'].renewalDate, '2026-12-22');
  assert.equal(names.length, 4);
});

test('keeps logins and watchers already saved, and runs only once', async () => {
  const store = fakeStore();
  const existing = {
    'hbo-max': {
      owned: true, tierId: 'standard', owner: 'Jerry', payer: 'Jerry', billedVia: 'direct',
      login: { user: 'me@example.com', pass: 'secret', pin: '1234' }, watchers: ['BJ'], notes: 'keep me',
      updatedAt: 'x', updatedBy: 'y',
    },
  };
  await applyImports(store, existing, '2026-12-01');
  const hbo = store.saved['hbo-max'];
  assert.equal(hbo.login.pass, 'secret');
  assert.deepEqual(hbo.watchers, ['BJ']);
  assert.equal(hbo.notes, 'keep me');
  assert.equal(hbo.tierId, 'premium');
  assert.ok(!('updatedAt' in hbo));

  const again = fakeStore();
  await applyImports(again, store.saved, '2026-12-02');
  assert.deepEqual(again.saved, {});
});

test('stops running after its end date', async () => {
  const store = fakeStore();
  await applyImports(store, {}, '2027-02-01');
  assert.deepEqual(store.saved, {});
});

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
  const amazon = Object.fromEntries(Object.entries(store.saved)
    .filter(([, r]) => r.importTag === 'amazon-channels-2026-12'));
  assert.deepEqual(Object.keys(amazon).sort(), ['apple-tv', 'hbo-max', 'paramount-plus', 'pbs-kids']);
  assert.ok(!('pure-flix' in store.saved), 'cancelled service stays off the list');
  for (const rec of Object.values(amazon)) {
    assert.equal(rec.owned, true);
    assert.equal(rec.owner, 'BJ');
    assert.equal(rec.billedVia, 'prime-channel');
  }
  assert.equal(store.saved['apple-tv'].customPrice, 14.99);
  assert.equal(store.saved['hbo-max'].tierId, 'premium');
  assert.equal(store.saved['hbo-max'].renewalDate, '2026-12-22');
  assert.equal(names.length, 25);
});

test('adds Danny’s Fandango at Home (old Vudu) library', async () => {
  const store = fakeStore();
  await applyImports(store, {}, '2026-12-01');
  const f = store.saved['fandango-at-home'];
  assert.equal(f.owned, true);
  assert.equal(f.owner, 'Danny');
  assert.equal(f.tierId, 'free');
  assert.equal(f.priceSnapshot, 0);
});

test('never touches an account the home already has, and runs only once', async () => {
  const store = fakeStore();
  const existing = {
    'hbo-max': {
      owned: true, tierId: 'standard', owner: 'Tabitha', billedVia: 'direct',
      login: { user: 'me@example.com', pass: 'secret', pin: '1234' }, notes: 'keep me',
    },
  };
  await applyImports(store, existing, '2026-12-01');
  assert.ok(!('hbo-max' in store.saved), 'Tabitha’s HBO Max is left exactly as saved');
  assert.ok(!('hbo-max~bj-tabitha' in store.saved), 'and no duplicate is made for their home');
  assert.ok('hbo-max~matt-payton' in store.saved, 'Matt & Payton’s own HBO Max still goes in');

  const again = fakeStore();
  await applyImports(again, { ...existing, ...store.saved }, '2026-12-02');
  assert.deepEqual(again.saved, {});
});

test('another home’s account of the same service is never overwritten', async () => {
  const store = fakeStore();
  const existing = { 'hbo-max': { owned: true, tierId: 'standard', owner: 'Jerry', billedVia: 'direct' } };
  await applyImports(store, existing, '2026-12-01');
  assert.ok(!('hbo-max' in store.saved), 'Jerry’s HBO Max left alone');
  assert.equal(store.saved['hbo-max~bj-tabitha'].owner, 'BJ');
});

test('stops running after its end date', async () => {
  const store = fakeStore();
  await applyImports(store, {}, '2027-02-01');
  assert.deepEqual(store.saved, {});
});

test('Danny & Nicki’s services land as their own accounts, not over BJ’s', async () => {
  const store = fakeStore();
  await applyImports(store, {}, '2026-12-01');
  const s = store.saved;
  // BJ's Apple TV (Prime channel) is untouched; theirs is a second account.
  assert.equal(s['apple-tv'].owner, 'BJ');
  assert.equal(s['apple-tv'].billedVia, 'prime-channel');
  assert.equal(s['apple-tv~danny-nicki'].owner, 'Danny & Nicki');
  assert.equal(s['apple-tv~danny-nicki'].billedVia, 'apple');
  // Nothing else of theirs collided, so those use the plain ids.
  assert.equal(s['disney-plus'].customPrice, 21.99);
  assert.equal(s['disney-plus'].billedVia, 'bundle');
  assert.equal(s['hulu'].customPrice, 0);
  assert.equal(s['youtube-tv'].rotating, true);
  assert.equal(s['netflix'].owner, 'Danny & Nicki');
});

test('an existing Netflix from another home gets a second account', async () => {
  const store = fakeStore();
  const existing = { netflix: { owned: true, tierId: 'premium', owner: 'BJ', login: { user: 'bj', pass: 'x', pin: '' } } };
  await applyImports(store, existing, '2026-12-01');
  assert.ok(!('netflix' in store.saved), 'BJ’s Netflix is left alone');
  assert.equal(store.saved['netflix~danny-nicki'].owner, 'Danny & Nicki');
});

test('a service they already typed in themselves is left alone', async () => {
  const store = fakeStore();
  const existing = {
    'netflix~mx5jcc': { owned: true, tierId: 'ads', owner: 'Nicki', notes: 'kids profile' },
    'netflix': { owned: true, tierId: 'premium', owner: 'BJ' },
  };
  await applyImports(store, existing, '2026-12-01');
  assert.ok(!('netflix' in store.saved) && !('netflix~mx5jcc' in store.saved), 'neither Netflix is touched');
  assert.ok(!('netflix~danny-nicki' in store.saved), 'and Danny & Nicki get no duplicate');
  assert.equal(store.saved['netflix~matt-payton'].owner, 'Payton');
});

test('a second run adds nothing', async () => {
  const first = fakeStore();
  await applyImports(first, {}, '2026-12-01');
  const again = fakeStore();
  await applyImports(again, first.saved, '2026-12-02');
  assert.deepEqual(again.saved, {});
});

test('three Walmart+ memberships, one per home, none overwriting another', async () => {
  const store = fakeStore();
  await applyImports(store, {}, '2026-12-01');
  const w = Object.entries(store.saved).filter(([id]) => id.startsWith('walmart-plus'));
  assert.deepEqual(w.map(([, r]) => r.owner).sort(), ['BJ', 'Danny', 'Patty']);
  assert.equal(new Set(w.map(([id]) => id)).size, 3);
  for (const [, r] of w) assert.equal(r.perk, '');
});

test('BJ’s Prime goes in as its own account next to Amanda’s', async () => {
  const store = fakeStore();
  await applyImports(store, {}, '2026-12-01');
  const primes = Object.entries(store.saved).filter(([id]) => id.startsWith('prime-video'));
  assert.deepEqual(primes.map(([, r]) => r.owner).sort(), ['Amanda', 'BJ']);
});

test('BJ’s YouTube TV with Sunday Ticket goes in for his home', async () => {
  const store = fakeStore();
  await applyImports(store, {}, '2026-12-01');
  const yt = Object.entries(store.saved).find(([id, r]) => id.startsWith('youtube-tv') && r.owner === 'BJ');
  assert.ok(yt, 'BJ has a YouTube TV account');
  assert.equal(yt[0], 'youtube-tv~bj-tabitha', 'separate from Danny & Nicki’s');
  assert.deepEqual(yt[1].addOns, [{ name: 'NFL Sunday Ticket', monthly: 30, months: 8 }]);
});

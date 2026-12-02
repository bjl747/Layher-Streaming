// Tests for the Save tab's analysis (public/savings.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SERVICES } from '../public/data.js';
import { serviceIdOf, newRecordId, monthlyCost } from '../public/lib.js';
import { findSavings, householdOf, sharingFor } from '../public/savings.js';

const svc = (id) => SERVICES.find((s) => s.id === id);
const acct = (rid, fields) => ({
  rid, svc: svc(serviceIdOf(rid)),
  sub: { owned: true, cycle: 'monthly', customPrice: null, billedVia: 'direct', ...fields },
});

test('record ids carry their service', () => {
  assert.equal(serviceIdOf('netflix'), 'netflix');
  assert.equal(serviceIdOf(newRecordId('netflix', 1000)), 'netflix');
  assert.notEqual(newRecordId('netflix', 1000), 'netflix');
});

test('households: Amanda lives at Jerry & Patty’s, couples map to one home', () => {
  assert.equal(householdOf('Amanda').id, 'jerry-patty');
  assert.equal(householdOf('Matt & Payton').id, 'matt-payton');
  assert.equal(householdOf('Shared'), null);
});

test('a Prime channel shares freely even when the service blocks homes direct', () => {
  assert.equal(sharingFor(svc('hbo-max')).level, 'home');
  assert.equal(sharingFor(svc('hbo-max'), { owned: true, billedVia: 'prime-channel' }).level, 'open');
  assert.equal(sharingFor(svc('paramount-plus')).level, 'open');
});

test('same shareable service twice: keep the Prime one, cancel the direct one', () => {
  const r = findSavings([
    acct('hbo-max', { tierId: 'standard', owner: 'BJ', billedVia: 'prime-channel' }),
    acct('hbo-max~x', { tierId: 'premium', owner: 'Danny' }),
  ]);
  const d = r.doubles.find((x) => x.kind === 'same');
  assert.equal(d.keep.rid, 'hbo-max');
  assert.deepEqual(d.drop.map((x) => x.rid), ['hbo-max~x']);
  assert.equal(d.save, 22.99);
});

test('Netflix in two homes is not a double — each home needs its own', () => {
  const r = findSavings([
    acct('netflix', { tierId: 'standard', owner: 'BJ' }),
    acct('netflix~x', { tierId: 'ads', owner: 'Danny & Nicki' }),
  ]);
  assert.equal(r.doubles.length, 0);
  const n = r.needsOwn.find((x) => x.svc.id === 'netflix');
  assert.equal(n.level, 'home');
  assert.equal(n.homes.filter((h) => h.accounts.length).length, 2);
  assert.ok(n.extra.length, 'offers the Extra Member add-on');
});

test('Netflix twice in the same home is a double', () => {
  const r = findSavings([
    acct('netflix', { tierId: 'standard', owner: 'BJ' }),
    acct('netflix~x', { tierId: 'ads', owner: 'Tabitha' }),
  ]);
  assert.equal(r.doubles.length, 1);
  assert.equal(r.doubles[0].save, 19.99, 'up to: everything but the cheapest one');
});

test('a plan already inside Hulu + Live TV in the same home is flagged', () => {
  const r = findSavings([
    acct('hulu-live', { tierId: 'ads', owner: 'Jerry & Patty' }),
    acct('disney-plus', { tierId: 'basic', owner: 'Amanda' }),
    acct('espn', { tierId: 'select', owner: 'BJ' }),   // different home — not covered
  ]);
  const inc = r.doubles.filter((d) => d.kind === 'included');
  assert.deepEqual(inc.map((d) => d.svc.id), ['disney-plus']);
});

test('Disney+ and Hulu in one home price against the Duo', () => {
  const r = findSavings([
    acct('disney-plus', { tierId: 'basic', owner: 'Tabitha' }),
    acct('hulu', { tierId: 'ads', owner: 'BJ' }),
  ]);
  const b = r.doubles.find((d) => d.kind === 'bundle');
  assert.equal(b.bundle.name, 'Disney+ & Hulu Duo (with ads)');
  assert.equal(b.save, 11.99);
});

test('Disney bundles never combine two different homes', () => {
  const r = findSavings([
    acct('disney-plus', { tierId: 'basic', owner: 'Tabitha' }),
    acct('hulu', { tierId: 'ads', owner: 'Matt' }),
  ]);
  assert.equal(r.doubles.length, 0);
});

test('direct services sold on Prime show up as moves; rotating promos do not', () => {
  const r = findSavings([
    acct('peacock', { tierId: 'premium-plus', owner: 'Matt' }),
    acct('hbo-max', { tierId: 'standard', owner: 'BJ' }),
    acct('starz', { tierId: 'monthly', owner: 'Patty', customPrice: 2.99, rotating: true }),
  ]);
  const ids = r.moves.map((m) => m.svc.id);
  assert.deepEqual(ids, ['hbo-max', 'peacock'], 'the one that unlocks other homes comes first');
  assert.equal(r.moves[0].unlocks, true);
  assert.equal(r.moves[1].delta, 0);
});

test('total adds doubles and cheaper Prime moves', () => {
  const owned = [
    acct('hbo-max', { tierId: 'standard', owner: 'BJ', billedVia: 'prime-channel' }),
    acct('hbo-max~x', { tierId: 'standard', owner: 'Danny' }),
  ];
  const r = findSavings(owned);
  assert.equal(r.total, monthlyCost(owned[1].svc, owned[1].sub));
  assert.deepEqual(r.shareable.map((x) => x.rid), ['hbo-max']);
});

test('Fandango at Home is a shareable library, never a saving', () => {
  const r = findSavings([acct('fandango-at-home', { tierId: 'free', owner: 'Danny' })]);
  assert.equal(r.total, 0);
  assert.deepEqual(r.shareable.map((x) => x.svc.id), ['fandango-at-home']);
  assert.equal(householdOf('Danny').id, 'danny-nicki');
});

test('whole-family view of what BJ entered: every service, strongest finding first', async () => {
  const { applyImports } = await import('../public/imports.js');
  const { familyGrid } = await import('../public/savings.js');
  const saved = {};
  await applyImports({ async saveSubscription(id, r) { saved[id] = r; } }, {}, '2026-12-02');
  const entries = Object.entries(saved).map(([rid, sub]) => ({ rid, sub, svc: svc(serviceIdOf(rid)) }));
  const { rows, total } = familyGrid(entries);
  const by = Object.fromEntries(rows.map((r) => [r.svc.id, r]));
  assert.equal(rows.length, new Set(entries.map((e) => e.svc.id)).size, 'one row per service');
  assert.equal(by['apple-tv'].verdict.kind, 'double');
  assert.equal(by['apple-tv'].verdict.save, 29.98, 'two of three Apple TVs go');
  assert.equal(by['apple-tv'].verdict.double.keep.rid, 'apple-tv', 'BJ’s, on Prime, is the keeper');
  assert.equal(by['hbo-max'].verdict.kind, 'double');
  assert.notEqual(by['youtube-tv'].verdict.double.keep.rid, 'youtube-tv', 'never builds around the one being cancelled after football');
  assert.equal(by['youtube-tv'].accounts.length, 3, 'Danny & Nicki, Matt & Payton and BJ');
  assert.equal(by['hulu'].verdict.double.keep.rid, 'hulu', 'keeps the Hulu inside Danny & Nicki’s Disney bundle');
  assert.equal(by['netflix'].verdict.kind, 'own');
  assert.deepEqual(by['netflix'].homes.filter((h) => h.accounts.length).map((h) => h.home.id), ['danny-nicki', 'matt-payton']);
  assert.equal(by['fandango-at-home'].verdict.kind, 'shared');
  assert.equal(rows[0].verdict.kind, 'double');
  assert.ok(total > 150, `total ${total}`);
});

test('stream rules: per plan, through Prime, and honest when unconfirmed', async () => {
  const { streamRule } = await import('../public/savings.js');
  assert.equal(streamRule(svc('netflix'), { tierId: 'standard' }).count, 2);
  assert.equal(streamRule(svc('netflix'), { tierId: 'premium' }).count, 4);
  assert.equal(streamRule(svc('youtube-tv'), { tierId: 'base' }).count, 3);
  assert.match(streamRule(svc('hbo-max'), { tierId: 'standard', billedVia: 'prime-channel' }).text, /Prime’s 4/);
  assert.match(streamRule(svc('amc-plus'), { tierId: 'ad-free' }).text, /^Not confirmed by AMC\+/);
  assert.equal(streamRule(svc('tubi'), { tierId: 'free' }), null, 'unknown services say nothing');
});

test('homes are labeled by who lives there, and BJ’s moves apply everywhere', async () => {
  const D = await import('../public/data.js');
  const before = D.HOUSEHOLDS.map((h) => ({ id: h.id, members: [...h.members] }));
  assert.equal(D.HOUSEHOLDS.find((h) => h.id === 'jerry-patty').name, 'Jerry, Patty & Amanda’s');
  D.applyHomes({ homes: [{ id: 'jerry-patty', members: ['Jerry', 'Patty'] }, { id: 'bj-tabitha', members: ['BJ', 'Tabitha', 'Amanda'] }] });
  assert.equal(householdOf('Amanda').id, 'bj-tabitha');
  assert.equal(D.HOUSEHOLDS.find((h) => h.id === 'bj-tabitha').short, 'BJ, Tabitha & Amanda');
  assert.ok(D.FAMILY.includes('Amanda'));
  assert.equal(D.applyHomes({ nonsense: true }), false, 'a bad save changes nothing');
  D.applyHomes({ homes: before });
  assert.equal(householdOf('Amanda').id, 'jerry-patty');
});

test('Walmart+: a set pick covers paid accounts; unset picks are offered, exact matches first', () => {
  const picked = findSavings([
    acct('walmart-plus', { tierId: 'member', owner: 'Danny', cycle: 'annual', perk: 'peacock' }),
    acct('peacock', { tierId: 'premium', owner: 'Matt & Payton' }),
  ]);
  const p = picked.doubles.find((d) => d.kind === 'perk');
  assert.equal(p.picked, true);
  assert.equal(p.save, 12.99);
  assert.equal(p.stepDown.length, 0);

  const unset = findSavings([
    acct('walmart-plus', { tierId: 'member', owner: 'Patty', cycle: 'annual', perk: '' }),
    acct('paramount-plus', { tierId: 'premium', owner: 'BJ', billedVia: 'prime-channel' }),
    acct('peacock', { tierId: 'premium', owner: 'Matt & Payton' }),
  ]);
  const offers = unset.doubles.filter((d) => d.kind === 'perk');
  assert.equal(offers.length, 1, 'one membership, one pick');
  assert.equal(offers[0].svc.id, 'peacock', 'exact match beats a step down');

  const two = findSavings([
    acct('walmart-plus', { tierId: 'member', owner: 'Patty', cycle: 'annual' }),
    acct('walmart-plus~bj-tabitha', { tierId: 'member', owner: 'BJ', cycle: 'annual' }),
    acct('paramount-plus', { tierId: 'premium', owner: 'BJ', billedVia: 'prime-channel' }),
  ]);
  const para = two.doubles.find((d) => d.kind === 'perk');
  assert.equal(para.stepDown.length, 1, 'Premium → Essential is flagged as a step down');
  assert.ok(!two.doubles.some((d) => d.kind === 'same'), 'Walmart+ itself is never a double');
});

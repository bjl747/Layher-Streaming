// Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  todayISO, parseISO, nextCharge, daysUntil, relativeDay, fmtDate, settleUp, priceDrift, payersOf,
} from '../public/lib.js';

const T = '2026-08-23';

test('parseISO rejects junk, accepts real dates', () => {
  assert.equal(parseISO('nope'), null);
  assert.equal(parseISO('2026-13-01'), null);
  assert.deepEqual(parseISO('2026-08-23'), { y: 2026, m: 8, d: 23 });
});

test('todayISO pads month and day', () => {
  assert.equal(todayISO(new Date(2026, 0, 5)), '2026-01-05');
});

test('nextCharge rolls a monthly anchor forward', () => {
  assert.equal(nextCharge('2026-03-05', 'monthly', T), '2026-09-05');
  assert.equal(nextCharge('2026-08-23', 'monthly', T), '2026-08-23', 'today still counts');
  assert.equal(nextCharge('2026-09-10', 'monthly', T), '2026-09-10', 'future anchor is kept');
});

test('nextCharge clamps a 31st anchor into short months', () => {
  assert.equal(nextCharge('2026-01-31', 'monthly', '2026-02-01'), '2026-02-28');
  assert.equal(nextCharge('2026-01-31', 'monthly', '2026-03-01'), '2026-03-31', 'and springs back');
});

test('nextCharge handles annual cycles and leap days', () => {
  assert.equal(nextCharge('2024-11-02', 'annual', T), '2026-11-02');
  assert.equal(nextCharge('2024-02-29', 'annual', '2027-01-01'), '2027-02-28');
});

test('nextCharge returns null on bad input', () => {
  assert.equal(nextCharge('', 'monthly', T), null);
  assert.equal(nextCharge('2026-08-01', 'monthly', 'garbage'), null);
});

test('daysUntil and relativeDay read naturally', () => {
  assert.equal(daysUntil('2026-08-30', T), 7);
  assert.equal(daysUntil('2026-08-20', T), -3);
  assert.equal(relativeDay('2026-08-23', T), 'today');
  assert.equal(relativeDay('2026-08-24', T), 'tomorrow');
  assert.equal(relativeDay('2026-08-28', T), 'in 5 days');
  assert.equal(relativeDay('2026-08-21', T), '2 days ago');
  assert.equal(fmtDate('2026-08-23'), 'Aug 23');
});

test('settleUp splits each service among its watchers', () => {
  const { balances, transfers } = settleUp([
    { service: 'Netflix', payer: 'BJ', cost: 30, watchers: ['BJ', 'Patty', 'Jerry'] },
  ]);
  const bj = balances.find((b) => b.name === 'BJ');
  assert.equal(bj.paid, 30);
  assert.equal(Math.round(bj.share * 100) / 100, 10);
  assert.equal(Math.round(bj.net * 100) / 100, 20);
  assert.equal(transfers.length, 2);
  assert.ok(transfers.every((t) => t.to === 'BJ' && Math.round(t.amount * 100) / 100 === 10));
});

test('settleUp nets opposing debts into fewer payments', () => {
  const { transfers } = settleUp([
    { service: 'A', payer: 'BJ', cost: 20, watchers: ['BJ', 'Patty'] },
    { service: 'B', payer: 'Patty', cost: 20, watchers: ['BJ', 'Patty'] },
  ]);
  assert.equal(transfers.length, 0, 'even trade needs no payment');
});

test('settleUp sets aside services with no watchers', () => {
  const { unsplit, counted, transfers } = settleUp([
    { service: 'Hulu', payer: 'BJ', cost: 12, watchers: [] },
    { service: 'Max', payer: 'BJ', cost: 10, watchers: ['Patty'] },
  ]);
  assert.deepEqual(unsplit.map((u) => u.service), ['Hulu']);
  assert.deepEqual(counted.map((c) => c.service), ['Max']);
  assert.deepEqual(transfers, [{ from: 'Patty', to: 'BJ', amount: 10 }]);
});

test('settleUp ignores free services and missing payers', () => {
  const { balances } = settleUp([
    { service: 'Tubi', payer: 'BJ', cost: 0, watchers: ['BJ'] },
    { service: 'Peacock', payer: '', cost: 10, watchers: ['BJ'] },
  ]);
  assert.deepEqual(balances, []);
});

test('priceDrift only fires on a real change', () => {
  assert.equal(priceDrift(9.99, 9.99), null);
  assert.equal(priceDrift(9.99, null), null, 'no snapshot means nothing to compare');
  assert.equal(priceDrift(null, 9.99), null);
  assert.deepEqual(priceDrift(19.99, 17.99), { was: 17.99, now: 19.99, diff: 2, up: true });
  assert.equal(priceDrift(5.99, 7.99).up, false);
});

test('payersOf splits a couple into two people', () => {
  assert.deepEqual(payersOf('BJ & Tabitha'), ['BJ', 'Tabitha']);
  assert.deepEqual(payersOf('Jerry'), ['Jerry']);
  assert.deepEqual(payersOf(''), []);
});

test('settleUp credits a couple-paid bill half to each', () => {
  const { balances } = settleUp([
    { service: 'HBO Max', payer: 'BJ & Tabitha', cost: 20, watchers: ['BJ', 'Tabitha'] },
  ]);
  const bj = balances.find((b) => b.name === 'BJ');
  const tab = balances.find((b) => b.name === 'Tabitha');
  assert.equal(bj.paid, 10);
  assert.equal(tab.paid, 10);
  assert.equal(Math.round(bj.net * 100), 0);
  assert.ok(!balances.some((b) => b.name === 'BJ & Tabitha'));
});

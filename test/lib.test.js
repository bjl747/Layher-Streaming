// Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  todayISO, parseISO, nextCharge, daysUntil, relativeDay, fmtDate, priceDrift, payersOf,
  PRIMARY_ADMIN, normalizeEmail, isPrimaryAdmin,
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


test('old spelling Peyton still maps to Payton', async () => {
  const { fixNames } = await import('../public/lib.js');
  assert.equal(fixNames('Matt & Peyton'), 'Matt & Payton');
  assert.equal(fixNames('Peyton'), 'Payton');
  assert.equal(fixNames('BJ & Tabitha'), 'BJ & Tabitha');
});

test('normalizeEmail trims and lowercases', () => {
  assert.equal(normalizeEmail('  BJ@Gmail.COM '), 'bj@gmail.com');
  assert.equal(normalizeEmail(null), '');
});

test('isPrimaryAdmin matches only the admin, regardless of case', () => {
  assert.equal(isPrimaryAdmin(PRIMARY_ADMIN), true);
  assert.equal(isPrimaryAdmin(' Ben.Layher@Gmail.com '), true);
  assert.equal(isPrimaryAdmin('tabitha@gmail.com'), false);
  assert.equal(isPrimaryAdmin(''), false);
  assert.equal(isPrimaryAdmin(null), false);
});

test('the primary admin is the address BJ bootstrapped', () => {
  assert.equal(PRIMARY_ADMIN, 'ben.layher@gmail.com');
});

test('add-ons count toward the cost, seasonal ones spread over the year', async () => {
  const { monthlyCost, addOnsMonthly } = await import('../public/lib.js');
  const { SERVICES } = await import('../public/data.js');
  const yt = SERVICES.find((s) => s.id === 'youtube-tv');
  const sub = { owned: true, tierId: 'base', cycle: 'monthly', addOns: [{ name: 'NFL Sunday Ticket', monthly: 30, months: 8 }] };
  assert.equal(addOnsMonthly(sub), 20, '$30 × 8 months = $240 a year = $20/mo');
  assert.equal(Math.round(monthlyCost(yt, sub) * 100) / 100, 102.99);
  assert.equal(monthlyCost(yt, { ...sub, owned: false }), 0);
  assert.equal(addOnsMonthly({ addOns: [{ name: 'x', monthly: 9.99 }] }), 9.99, 'no months = every month');
});

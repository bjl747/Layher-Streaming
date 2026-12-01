// Pure helpers for Layher Streaming: dates, billing cycles, settle-up math,
// and price drift. No DOM, no Firebase — so they're easy to reason about
// (and to test with `node --test`).

/* ─────────────────────────────── Dates ─────────────────────────────── */
// Dates are plain "YYYY-MM-DD" strings so a renewal date means the same day
// for everyone, no matter what timezone the phone is in.

export function todayISO(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function parseISO(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, m: mo, d };
}

export const toISO = ({ y, m, d }) =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

const daysInMonth = (y, m) => new Date(y, m, 0).getDate();

// Keeps a day-of-month valid in a shorter month (a 31st anchor bills Feb 28).
const clamp = (y, m, d) => ({ y, m, d: Math.min(d, daysInMonth(y, m)) });

const cmp = (a, b) => (a.y - b.y) || (a.m - b.m) || (a.d - b.d);

// Roll a billing anchor forward to the next charge on or after `from`.
export function nextCharge(anchorISO, cycle, from = todayISO()) {
  const a = parseISO(anchorISO);
  const t = parseISO(from);
  if (!a || !t) return null;
  if (cycle === 'annual') {
    let y = a.y;
    let guard = 0;
    while (cmp(clamp(y, a.m, a.d), t) < 0 && guard++ < 200) y++;
    return toISO(clamp(y, a.m, a.d));
  }
  let y = a.y, m = a.m, guard = 0;
  while (cmp(clamp(y, m, a.d), t) < 0 && guard++ < 2400) {
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return toISO(clamp(y, m, a.d));
}

// Whole days between two ISO dates (negative when `iso` is in the past).
export function daysUntil(iso, from = todayISO()) {
  const a = parseISO(iso), b = parseISO(from);
  if (!a || !b) return null;
  const ms = Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d);
  return Math.round(ms / 86400000);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtDate(iso) {
  const p = parseISO(iso);
  return p ? `${MONTHS[p.m - 1]} ${p.d}` : '';
}

// "today" / "tomorrow" / "in 5 days" / "3 days ago"
export function relativeDay(iso, from = todayISO()) {
  const n = daysUntil(iso, from);
  if (n == null) return '';
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

/* ───────────────────────────── Settle up ───────────────────────────── */

// A bill can be paid by a couple, written "BJ & Tabitha". Returns the people
// behind a payer label, so each can be credited an even share.
export function payersOf(payer) {
  return String(payer || '').split('&').map((p) => p.trim()).filter(Boolean);
}

// Given [{ service, payer, cost, watchers }], work out who is up and who is
// down each month, then the fewest payments that square everyone away.
export function settleUp(items) {
  const paid = new Map();
  const owed = new Map();
  const add = (map, name, amt) => map.set(name, (map.get(name) || 0) + amt);

  const counted = [];
  const unsplit = [];

  for (const it of items) {
    const watchers = (it.watchers || []).filter(Boolean);
    if (!it.payer || !(it.cost > 0)) continue;
    if (!watchers.length) { unsplit.push(it); continue; }
    counted.push(it);
    const payers = payersOf(it.payer);
    for (const p of payers) add(paid, p, it.cost / payers.length);
    const share = it.cost / watchers.length;
    for (const w of watchers) add(owed, w, share);
  }

  const names = new Set([...paid.keys(), ...owed.keys()]);
  const balances = [...names].map((name) => ({
    name,
    paid: paid.get(name) || 0,
    share: owed.get(name) || 0,
    net: (paid.get(name) || 0) - (owed.get(name) || 0),
  })).sort((a, b) => b.net - a.net);

  return { balances, transfers: transfersFrom(balances), counted, unsplit };
}

// Greedy largest-creditor / largest-debtor matching: for household-sized
// groups this always lands on the minimum number of payments.
function transfersFrom(balances) {
  const EPS = 0.005;
  const creditors = balances.filter((b) => b.net > EPS)
    .map((b) => ({ name: b.name, amt: b.net })).sort((a, b) => b.amt - a.amt);
  const debtors = balances.filter((b) => b.net < -EPS)
    .map((b) => ({ name: b.name, amt: -b.net })).sort((a, b) => b.amt - a.amt);

  const out = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amt = Math.min(debtors[i].amt, creditors[j].amt);
    if (amt > EPS) out.push({ from: debtors[i].name, to: creditors[j].name, amount: amt });
    debtors[i].amt -= amt;
    creditors[j].amt -= amt;
    if (debtors[i].amt <= EPS) i++;
    if (creditors[j].amt <= EPS) j++;
  }
  return out;
}

/* ────────────────────────── Price drift watch ────────────────────────── */

// Compares the catalog's price for the saved plan against what it was when
// the family last confirmed it, so a mid-year hike doesn't slip by unnoticed.
export function priceDrift(stickerNow, snapshot) {
  if (snapshot == null || stickerNow == null) return null;
  const was = Number(snapshot), now = Number(stickerNow);
  if (!isFinite(was) || !isFinite(now)) return null;
  if (Math.abs(now - was) < 0.005) return null;
  return { was, now, diff: now - was, up: now > was };
}

/* ──────────────────────────── Access roles ──────────────────────────── */

// The family's primary admin. Their allowlist entry can't be removed or
// edited by anyone else, they're the only one who can remove members, and
// they can add themselves on first sign-in so the list never needs a trip to
// the Firebase console. Mirrored in firestore.rules — change both together.
export const PRIMARY_ADMIN = 'ben.layher@gmail.com';

export const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

export const isPrimaryAdmin = (email) => normalizeEmail(email) === PRIMARY_ADMIN;

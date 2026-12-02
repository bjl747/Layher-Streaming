// Pure helpers for Layher Streaming: dates, billing cycles, costs, owners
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

/* ─────────────────────────────── People ─────────────────────────────── */

// An account can belong to a couple, written "BJ & Tabitha". Returns the
// people behind a label like that.
// Names saved before a spelling fix still count as the right person.
const NAME_FIXES = { Peyton: 'Payton' };
export const fixNames = (label) =>
  String(label || '').replace(/\b[A-Z][a-z]+\b/g, (w) => NAME_FIXES[w] || w);

export function payersOf(payer) {
  return String(payer || '').split(/[&,]/).map((p) => p.trim()).filter(Boolean);
}

/* ─────────────────────────────── Costs ─────────────────────────────── */

export const tierOf = (svc, tierId) =>
  svc.tiers.find((t) => t.id === tierId) || svc.tiers[0] || null;

// Monthly-equivalent cost of what the family actually pays for one account.
export function monthlyCost(svc, sub) {
  if (!sub || !sub.owned) return 0;
  return planMonthly(svc, sub) + addOnsMonthly(sub);
}

// The plan alone (no add-ons), per month.
function planMonthly(svc, sub) {
  if (!sub) return 0;
  const custom = sub.customPrice;
  if (custom != null && custom !== '' && !isNaN(Number(custom))) {
    const p = Number(custom);
    return sub.cycle === 'annual' ? p / 12 : p;
  }
  const t = tierOf(svc, sub.tierId);
  if (!t) return 0;
  if (sub.cycle === 'annual' && t.annual != null) return t.annual / 12;
  if (t.monthly != null) return t.monthly;
  if (t.annual != null) return t.annual / 12;
  return 0;
}

// Paid add-ons on an account, averaged per month over the year. A seasonal
// one (Sunday Ticket: $30 × 8 months) counts as 30 × 8 / 12.
export function addOnsMonthly(sub) {
  const list = sub && Array.isArray(sub.addOns) ? sub.addOns : [];
  return list.reduce((sum, a) => {
    const m = Number(a && a.monthly);
    if (!isFinite(m) || m <= 0) return sum;
    const months = Number(a.months) > 0 && Number(a.months) <= 12 ? Number(a.months) : 12;
    return sum + (m * months) / 12;
  }, 0);
}

/* ─────────────────────────── Record ids ─────────────────────────── */
// Each saved account is one Firestore doc. The first account for a service
// uses the service id ("netflix"); another home's account of the same
// service gets a suffix ("netflix~lq3x9a").

export const serviceIdOf = (recordId) => String(recordId || '').split('~')[0];

export const newRecordId = (serviceId, now = Date.now()) => `${serviceId}~${now.toString(36)}`;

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

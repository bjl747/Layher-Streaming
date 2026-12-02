// ─────────────────────────────────────────────────────────────────────────────
// One-time imports: subscriptions typed up outside the app (e.g. from an
// Amazon statement) that get written into the family's list the next time
// someone opens the app.
//
// Imports never overwrite an account that's already saved. If the home
// already has that service, it's skipped. If a different home has it (BJ's
// Apple TV vs. Danny & Nicki's), the import adds a separate account
// ("apple-tv~danny-nicki").
// An account is stamped with the import's tag once applied, so it never runs
// twice, and imports stop running after `until` so old ones can't resurface
// if an account is later deleted.
// ─────────────────────────────────────────────────────────────────────────────

import { SERVICES } from './data.js';
import { todayISO, serviceIdOf, fixNames } from './lib.js';
import { householdOf } from './savings.js';

const IMPORTS = [
  {
    tag: 'amazon-channels-2026-12',
    until: '2027-01-31',
    // From BJ's Amazon "Prime Video Channels" page, Dec 1 2026. All four ride
    // on BJ's Prime account.
    // (Great American Pure Flix was on the statement but has been cancelled.)
    services: {
      'pbs-kids':       { tierId: 'monthly', renewalDate: '2026-12-18', customPrice: null },
      'hbo-max':        { tierId: 'premium', renewalDate: '2026-12-22', customPrice: null },
      'paramount-plus': { tierId: 'premium', renewalDate: '2026-12-25', customPrice: null },
      'apple-tv':       { tierId: 'monthly', renewalDate: '2026-12-29', customPrice: 14.99 },
    },
    common: {
      owned: true,
      cycle: 'monthly',
      owner: 'BJ',
      payer: 'BJ & Tabitha',
      billedVia: 'prime-channel',
    },
  },
  {
    tag: 'fandango-2026-12',
    until: '2027-01-31',
    // Danny's old Vudu account (now Fandango at Home) holds a big library of
    // bought movies — BJ, Dec 1 2026. Free account, so no price.
    services: {
      'fandango-at-home': { tierId: 'free', customPrice: null },
    },
    common: {
      owned: true,
      cycle: 'monthly',
      owner: 'Danny',
      billedVia: 'direct',
    },
  },
  {
    tag: 'danny-nicki-2026-12',
    until: '2027-01-31',
    // What Danny & Nicki pay for — BJ, Dec 1 2026. Plans and billing dates
    // weren't given beyond this; they can correct them in the app.
    services: {
      // "Disney+ with Hulu, no ads" = the Disney+ & Hulu Duo Premium bundle.
      'disney-plus': { tierId: 'premium', customPrice: 21.99, billedVia: 'bundle',
        notes: 'Disney+ & Hulu Duo Premium — Hulu comes with it, no ads.' },
      'hulu':        { tierId: 'no-ads', customPrice: 0, billedVia: 'bundle',
        notes: 'Comes with the Disney+ Duo Premium bundle — billed there.' },
      'apple-tv':    { tierId: 'monthly', customPrice: null, billedVia: 'apple' },
      'youtube-tv':  { tierId: 'base', customPrice: null, billedVia: 'google', rotating: true,
        notes: 'Probably cancelling after football season.' },
      'netflix':     { tierId: 'standard', customPrice: null,
        notes: 'Plan not confirmed — set it to what we actually have.' },
    },
    common: {
      owned: true,
      cycle: 'monthly',
      owner: 'Danny & Nicki',
      billedVia: 'direct',
    },
  },
  {
    tag: 'matt-payton-2026-12',
    until: '2027-01-31',
    // What Matt & Payton pay for — BJ, Dec 1 2026. Plans weren't given, so
    // these are best guesses; they can correct them in the app.
    services: {
      'hbo-max':        { tierId: 'standard', notes: 'Plan not confirmed — set it to what we actually have.' },
      'apple-tv':       { tierId: 'monthly', billedVia: 'apple' },
      'peacock':        { tierId: 'premium', notes: 'Plan not confirmed — set it to what we actually have.' },
      'paramount-plus': { tierId: 'premium', billedVia: 'prime-channel',
        notes: 'Through their own Amazon Prime. Plan not confirmed (Essential $8.99 or Premium $13.99).' },
      'netflix':        { tierId: 'standard', owner: 'Payton', notes: 'Plan not confirmed — set it to what we actually have.' },
      'hulu':           { tierId: 'ads', owner: 'Payton', notes: 'Plan not confirmed — with ads or no ads?' },
      'youtube-tv':     { tierId: 'base', billedVia: 'google' },
      'crunchyroll':    { tierId: 'fan', notes: 'Plan not confirmed (Fan, Mega Fan or Ultimate).' },
    },
    common: {
      owned: true,
      cycle: 'monthly',
      customPrice: null,
      owner: 'Matt & Payton',
      billedVia: 'direct',
    },
  },
  {
    tag: 'amanda-2026-12',
    until: '2027-01-31',
    // Amanda's own accounts (she lives at Jerry & Patty's) — BJ, Dec 1 2026.
    services: {
      'prime-video': { tierId: 'prime-monthly',
        notes: 'Plan not confirmed — monthly ($14.99) or annual ($139)?' },
      'hulu':        { tierId: 'no-ads' },
    },
    common: {
      owned: true,
      cycle: 'monthly',
      customPrice: null,
      owner: 'Amanda',
      billedVia: 'direct',
    },
  },
  {
    tag: 'walmart-danny-2026-12',
    until: '2027-01-31',
    // Danny, BJ and Mom (Patty) each have Walmart+ — BJ, Dec 1 2026.
    // Annual vs monthly and which free streaming pick weren't given.
    services: {
      'walmart-plus': { tierId: 'member', perk: '',
        notes: 'Annual ($98) or monthly ($12.95)? And which free pick — Peacock or Paramount+? Not confirmed.' },
    },
    common: { owned: true, cycle: 'annual', customPrice: null, owner: 'Danny', billedVia: 'direct' },
  },
  {
    tag: 'walmart-bj-2026-12',
    until: '2027-01-31',
    // Danny, BJ and Mom (Patty) each have Walmart+ — BJ, Dec 1 2026.
    // Annual vs monthly and which free streaming pick weren't given.
    services: {
      'walmart-plus': { tierId: 'member', perk: '',
        notes: 'Annual ($98) or monthly ($12.95)? And which free pick — Peacock or Paramount+? Not confirmed.' },
    },
    common: { owned: true, cycle: 'annual', customPrice: null, owner: 'BJ', billedVia: 'direct' },
  },
  {
    tag: 'walmart-patty-2026-12',
    until: '2027-01-31',
    // Danny, BJ and Mom (Patty) each have Walmart+ — BJ, Dec 1 2026.
    // Annual vs monthly and which free streaming pick weren't given.
    services: {
      'walmart-plus': { tierId: 'member', perk: '',
        notes: 'Annual ($98) or monthly ($12.95)? And which free pick — Peacock or Paramount+? Not confirmed.' },
    },
    common: { owned: true, cycle: 'annual', customPrice: null, owner: 'Patty', billedVia: 'direct' },
  },
  {
    tag: 'bj-prime-2026-12',
    until: '2027-01-31',
    // BJ's own Amazon Prime — the channels from the Dec 2026 statement ride on
    // it, so its login is the one those channels use. Plan not given.
    services: {
      'prime-video': { tierId: 'prime-annual',
        notes: 'BJ’s Amazon login — HBO Max, Paramount+, Apple TV and PBS KIDS are watched through it. Annual ($139) or monthly? Not confirmed.' },
    },
    common: { owned: true, cycle: 'annual', customPrice: null, owner: 'BJ', billedVia: 'direct' },
  },
  {
    tag: 'bj-youtube-tv-2026-12',
    until: '2027-01-31',
    // BJ's own YouTube TV with NFL Sunday Ticket, paid monthly for the
    // season ($30/mo × 8) — BJ, Dec 1 2026. Base plan assumed.
    services: {
      'youtube-tv': { tierId: 'base', billedVia: 'google',
        addOns: [{ name: 'NFL Sunday Ticket', monthly: 30, months: 8 }],
        notes: 'Base plan assumed ($82.99) — change it if yours is different. Sunday Ticket: $30/mo for 8 months.' },
    },
    common: { owned: true, cycle: 'monthly', customPrice: null, owner: 'BJ', billedVia: 'direct' },
  },
];

const BLANK = {
  owned: false, tierId: null, cycle: 'monthly', customPrice: null,
  owner: '', payer: '', billedVia: 'direct', renewalDate: '',
  rotating: false, cancelBy: '', watchers: [], priceSnapshot: null,
  login: { user: '', pass: '', pin: '' }, twofa: '', notes: '', addOns: [],
};

function listPrice(svc, tierId, cycle) {
  const t = svc.tiers.find((x) => x.id === tierId) || svc.tiers[0];
  if (!t) return null;
  if (cycle === 'annual' && t.annual != null) return t.annual;
  return t.monthly != null ? t.monthly : t.annual;
}

const slug = (label) => String(label).toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');

// Which record an import should write to — or null to leave it alone.
// Imports never touch an account that's already saved: if this home already
// has the service (typed in by hand, any record id), skip it. If another home
// has it, add a separate account for this home.
function targetId(id, owner, subs) {
  const mine = householdOf(owner);
  const sameHome = Object.entries(subs).some(([rid, r]) => {
    if (serviceIdOf(rid) !== id || !r || !r.owned) return false;
    const theirs = householdOf(fixNames(r.owner));
    return mine && theirs ? mine.id === theirs.id : fixNames(r.owner) === owner;
  });
  if (sameHome) return null;
  const base = subs[id];
  if (!base || (!base.owned && !String(base.owner || '').trim())) return id;
  const rid = `${id}~${slug(mine ? mine.id : owner)}`;
  return subs[rid] ? null : rid;
}

// Returns the names of the services it wrote.
export async function applyImports(store, subs, today = todayISO()) {
  const written = [];
  const seen = { ...subs };   // includes what earlier imports in this run wrote
  for (const imp of IMPORTS) {
    if (today > imp.until) continue;
    for (const [id, fields] of Object.entries(imp.services)) {
      const svc = SERVICES.find((s) => s.id === id);
      if (!svc) continue;
      const done = Object.entries(seen).some(([rid, r]) =>
        serviceIdOf(rid) === id && r && r.importTag === imp.tag);
      if (done) continue;
      const rid = targetId(id, fields.owner || imp.common.owner, seen);
      if (!rid) continue;
      const existing = seen[rid];
      const { updatedAt, updatedBy, ...kept } = existing || {};
      const record = {
        ...BLANK,
        ...kept,
        ...imp.common,
        ...fields,
        importTag: imp.tag,
      };
      // Never overwrite notes someone already typed.
      if (kept.notes) record.notes = kept.notes;
      record.priceSnapshot = listPrice(svc, record.tierId, record.cycle);
      await store.saveSubscription(rid, record);
      seen[rid] = record;
      written.push(svc.name);
    }
  }
  return written;
}

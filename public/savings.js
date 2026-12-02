// ─────────────────────────────────────────────────────────────────────────────
// The Save tab's brain: looks at every account the family pays for and finds
//   • doubles     — the same service paid twice, a service a bigger plan
//                   already includes, or pieces cheaper as a bundle
//   • moves       — services billed direct that could ride on the Prime account
//   • needsOwn    — services that block other homes, so each home pays its own
//   • shareable   — what every home can use off one login
// Pure functions (no DOM), so `node --test` covers them.
// ─────────────────────────────────────────────────────────────────────────────

import {
  HOUSEHOLDS, SHARING, SHARING_DEFAULT, INCLUDES, BUNDLES, STREAMS, PRIME_CHANNEL_STREAMS,
} from './data.js';
import { payersOf, monthlyCost } from './lib.js';

export function householdOf(owner, households = HOUSEHOLDS) {
  for (const name of payersOf(owner)) {
    const h = households.find((x) => x.members.includes(name));
    if (h) return h;
  }
  return null;
}

// How a service shares between homes. A Prime Video Channel follows Amazon's
// rules (no home check), whatever the service does on its own.
export function sharingFor(svc, sub) {
  if (sub && sub.owned && sub.billedVia === 'prime-channel') {
    return { level: 'open', viaPrime: true,
      note: 'Billed through Prime, so Amazon’s rules apply: no home check, just Prime’s stream limit.' };
  }
  return SHARING[svc.id] || SHARING_DEFAULT;
}

// How many screens can play at once on one account of this service, for the
// plan it's on. Through Prime Video Channels, Amazon's channel rules apply.
// Returns { count, text } or null when we don't know.
export function streamRule(svc, sub = {}) {
  if (sub.billedVia === 'prime-channel') {
    const pc = PRIME_CHANNEL_STREAMS[svc.id] || PRIME_CHANNEL_STREAMS.default;
    return pc ? { count: pc.count ?? null, text: pc.text } : null;
  }
  const s = STREAMS[svc.id];
  if (!s) return null;
  const count = (s.by && sub.tierId && s.by[sub.tierId] != null) ? s.by[sub.tierId] : s.count;
  const label = count == null ? '' : count === Infinity ? 'Unlimited' : `${count}`;
  const unconfirmed = s.unconfirmed || (s.unconfirmedTiers || []).includes(sub.tierId);
  const main = !label ? '' : unconfirmed
    ? `Not confirmed by ${svc.name} — reviews say ${label}`
    : `${label} at once`;
  const tierNote = s.tierNotes && sub.tierId ? s.tierNotes[sub.tierId] : '';
  const parts = [main, tierNote || s.note].filter(Boolean);
  return parts.length ? { count: count ?? null, text: parts.map((p) => p.replace(/\.$/, '')).join('. ').replace(/\.?$/, '.') } : null;
}

const tierOk = (tiers, tierId) => !tiers || tiers.includes(tierId);
const sameHome = (a, b) => !a.home || !b.home || a.home.id === b.home.id;
const cents = (n) => Math.round(n * 100) / 100;

// entries: [{ rid, svc, sub }] — owned accounts only.
export function findSavings(entries, households = HOUSEHOLDS) {
  const items = entries
    .filter((e) => e.sub && e.sub.owned)
    .map((e) => ({
      ...e,
      cost: monthlyCost(e.svc, e.sub),
      home: householdOf(e.sub.owner, households),
      share: sharingFor(e.svc, e.sub),
    }));
  const cancelled = new Set();   // rids we already suggest dropping
  const bundled = new Set();     // rids we suggest rolling into a bundle
  const doubles = [];

  // 1 ── Same service, more than one account.
  const bySvc = new Map();
  for (const it of items) {
    if (!bySvc.has(it.svc.id)) bySvc.set(it.svc.id, []);
    bySvc.get(it.svc.id).push(it);
  }
  for (const [svcId, group] of bySvc) {
    if (group.length < 2) continue;
    // Memberships like Walmart+ are each home's own shopping perks, not a
    // double — what matters is their free streaming pick (step 2b).
    if (group[0].svc.perks) continue;
    if (svcId === 'prime-video') {
      // Extra Prime memberships can be about shipping, not video.
      doubles.push({ kind: 'prime', svc: group[0].svc, keep: group[0], drop: group.slice(1), save: 0 });
      continue;
    }
    const anyShareable = group.some((g) => g.share.level !== 'home');
    const clusters = anyShareable
      ? [group]
      : [...group.reduce((m, g) => {
          const k = g.home ? g.home.id : '?';
          if (!m.has(k)) m.set(k, []);
          m.get(k).push(g);
          return m;
        }, new Map()).values()];
    for (const cl of clusters) {
      if (cl.length < 2) continue;
      // Keep the one that shares best (Prime channel first), then one that's
      // part of a bundle (it can't be cancelled on its own anyway), then one
      // nobody plans to drop, then the best plan.
      const keep = [...cl].sort((a, b) =>
        (Number(!!b.share.viaPrime) - Number(!!a.share.viaPrime))
        || (Number(b.share.level !== 'home') - Number(a.share.level !== 'home'))
        || (Number(b.sub.billedVia === 'bundle') - Number(a.sub.billedVia === 'bundle'))
        || (Number(!b.sub.rotating) - Number(!a.sub.rotating))
        || (b.cost - a.cost))[0];
      const drop = cl.filter((g) => g !== keep);
      // "Up to": what goes away if the family ends up on just one of these.
      // Which one stays is the family's call — the app doesn't pick.
      const save = cents(cl.reduce((s, g) => s + g.cost, 0) - Math.min(...cl.map((g) => g.cost)));
      if (save <= 0) continue;
      drop.forEach((g) => cancelled.add(g.rid));
      doubles.push({ kind: 'same', svc: keep.svc, keep, drop, save });
    }
  }

  // 2 ── A bigger plan in the same home already includes it.
  for (const rule of INCLUDES) {
    for (const big of items) {
      if (big.svc.id !== rule.by || !tierOk(rule.byTiers, big.sub.tierId) || cancelled.has(big.rid)) continue;
      for (const cover of rule.covers) {
        for (const small of items) {
          if (small.svc.id !== cover.id || !tierOk(cover.tiers, small.sub.tierId)) continue;
          if (cancelled.has(small.rid) || small.cost <= 0 || small.share.viaPrime) continue;
          if (!sameHome(big, small)) continue;
          cancelled.add(small.rid);
          doubles.push({ kind: 'included', svc: small.svc, keep: big, drop: [small], save: cents(small.cost), note: rule.note });
        }
      }
    }
  }

  // 2b ── A membership's free streaming pick (Walmart+ → Peacock Premium or
  // Paramount+ Essential). A pick already set covers every paid account of
  // that service — the pick is its own login, shareable to every home. Picks
  // not set yet are offered for the services the family pays for, biggest
  // saving first, one service per unused membership.
  const holders = items.filter((it) => it.svc.perks);
  const offers2 = [];
  for (const holderSvc of [...new Set(holders.map((h) => h.svc))]) {
    for (const choice of holderSvc.perks.choices) {
      const paid = items.filter((it) => it.svc.id === choice.id && !cancelled.has(it.rid) && it.cost > 0);
      if (!paid.length) continue;
      const mine = holders.filter((h) => h.svc === holderSvc);
      offers2.push({
        holderSvc, choice, paid,
        using: mine.filter((h) => h.sub.perk === choice.id),
        spare: mine.filter((h) => !h.sub.perk),
        save: cents(paid.reduce((s, p) => s + p.cost, 0)),
      });
    }
  }
  const exact = (o) => o.paid.every((p) => o.choice.covers.includes(p.sub.tierId));
  offers2.sort((a, b) => (Number(b.using.length > 0) - Number(a.using.length > 0))
    || (Number(exact(b)) - Number(exact(a))) || (b.save - a.save));
  const spareUsed = new Set();
  for (const o of offers2) {
    let by = o.using;
    if (!by.length) {
      const free = o.spare.filter((h) => !spareUsed.has(h.rid));
      if (!free.length) continue;
      spareUsed.add(free[0].rid);
      by = free;
    }
    o.paid.forEach((p) => cancelled.add(p.rid));
    doubles.push({
      kind: 'perk', svc: o.paid[0].svc, keep: by[0], holders: by, picked: o.using.length > 0,
      choice: o.choice, holderSvc: o.holderSvc, drop: o.paid, save: o.save,
      stepDown: o.paid.filter((p) => !o.choice.covers.includes(p.sub.tierId)),
    });
  }

  // 3 ── Cheaper as a bundle (best saving first, no account used twice).
  const offers = [];
  for (const b of BUNDLES) {
    const pool = items.filter((it) => !cancelled.has(it.rid) && it.cost > 0 && !it.sub.rotating
      && it.sub.billedVia !== 'bundle'
      && (b.anyBilling
        || (b.via === 'prime' ? it.sub.billedVia === 'prime-channel' : it.sub.billedVia !== 'prime-channel')));
    const groups = b.scope === 'home'
      ? [...pool.reduce((m, it) => {
          const k = it.home ? it.home.id : '?';
          if (!m.has(k)) m.set(k, []);
          m.get(k).push(it);
          return m;
        }, new Map()).values()]
      : [pool];
    for (const g of groups) {
      const picked = [];
      for (const need of b.needs) {
        const hit = g.filter((it) => it.svc.id === need.id && tierOk(need.tiers, it.sub.tierId) && !picked.includes(it))
          .sort((x, y) => y.cost - x.cost)[0];
        if (hit) picked.push(hit);
      }
      if (picked.length < (b.min || b.needs.length)) continue;
      const separate = picked.reduce((s, it) => s + it.cost, 0);
      const save = cents(separate - b.monthly);
      if (save >= 1) offers.push({ kind: 'bundle', bundle: b, drop: picked, separate: cents(separate), save });
    }
  }
  offers.sort((a, b) => b.save - a.save);
  for (const o of offers) {
    if (o.drop.some((it) => bundled.has(it.rid))) continue;
    o.drop.forEach((it) => bundled.add(it.rid));
    doubles.push(o);
  }

  // 4 ── Billed direct, but sold as a Prime Video Channel.
  const moves = items
    .filter((it) => it.svc.primeChannel && it.sub.billedVia !== 'prime-channel'
      && it.sub.billedVia !== 'bundle' && !it.sub.rotating
      && !cancelled.has(it.rid) && !bundled.has(it.rid))
    .map((it) => {
      const prime = it.svc.primeChannel.monthly;
      return {
        ...it,
        prime,
        delta: cents(prime - it.cost),
        save: it.cost > prime ? cents(it.cost - prime) : 0,
        unlocks: it.share.level !== 'open',
      };
    })
    .sort((a, b) => Number(b.unlocks) - Number(a.unlocks) || b.save - a.save);

  // 5 ── Services that block other homes: which homes have their own.
  const needsOwn = [];
  for (const [, group] of bySvc) {
    const live = group.filter((g) => !cancelled.has(g.rid));
    if (!live.length || live.some((g) => g.share.level === 'open')) continue;
    const level = live.some((g) => g.share.level === 'home') ? 'home' : 'hassle';
    const homes = households.map((h) => ({ home: h, accounts: live.filter((g) => g.home && g.home.id === h.id) }));
    const extra = (group[0].svc.addOns || []).filter((a) => /extra member/i.test(a.name) && a.monthly);
    needsOwn.push({ svc: group[0].svc, level, note: live[0].share.note, homes, extra });
  }
  needsOwn.sort((a, b) => Number(b.level === 'home') - Number(a.level === 'home'));

  // 6 ── What every home can use off one login.
  const shareable = items.filter((it) => !cancelled.has(it.rid) && it.share.level === 'open');

  const total = cents(doubles.reduce((s, d) => s + d.save, 0) + moves.reduce((s, m) => s + m.save, 0));
  return { doubles, moves, needsOwn, shareable, total };
}

/* ───────────────────────── The whole-family view ───────────────────────── */
// One row per service anyone in the family pays for (or has, like a free
// movie library): which homes have it, and what to do about it.
//
// verdict.kind, most actionable first:
//   'double'   paid on more than one account — keep one, cancel the rest
//   'included' a bigger plan in the same home already includes it
//   'bundle'   cheaper rolled into a bundle with other services
//   'move'     billed direct, but Amazon sells it as a Prime channel
//   'prime'    more than one Prime membership (fine for shipping)
//   'own'      blocks other homes, so each home that wants it pays
//   'hassle'   can be shared, with a catch
//   'shared'   one account already covers every home
export const VERDICT_ORDER = ['double', 'included', 'perk', 'bundle', 'move', 'prime', 'own', 'hassle', 'member', 'shared'];

export function familyGrid(entries, households = HOUSEHOLDS) {
  const result = findSavings(entries, households);
  const dropOf = new Map();   // rid → every finding that touches it (strongest wins below)
  const note = (rid, d) => {
    if (!dropOf.has(rid)) dropOf.set(rid, []);
    if (!dropOf.get(rid).includes(d)) dropOf.get(rid).push(d);
  };
  for (const d of result.doubles) for (const it of d.drop) note(it.rid, d);
  for (const d of result.doubles) if (d.kind === 'same' || d.kind === 'prime') note(d.keep.rid, d);
  const moveOf = new Map(result.moves.map((m) => [m.rid, m]));

  const groups = new Map();
  for (const e of entries) {
    if (!e.sub || !e.sub.owned) continue;
    const it = {
      ...e,
      cost: monthlyCost(e.svc, e.sub),
      home: householdOf(e.sub.owner, households),
      share: sharingFor(e.svc, e.sub),
    };
    if (!groups.has(e.svc.id)) groups.set(e.svc.id, []);
    groups.get(e.svc.id).push(it);
  }

  const rows = [...groups.values()].map((accounts) => {
    const svc = accounts[0].svc;
    const homes = households.map((h) => ({ home: h, accounts: accounts.filter((a) => a.home && a.home.id === h.id) }));
    const unassigned = accounts.filter((a) => !a.home);
    const cost = cents(accounts.reduce((s, a) => s + a.cost, 0));

    let verdict = null;
    const found = [...new Set(accounts.flatMap((a) => dropOf.get(a.rid) || []))];
    const rank = { same: 0, included: 1, perk: 2, bundle: 3, prime: 4 };
    const dbl = found.sort((x, y) => rank[x.kind] - rank[y.kind])[0];
    // A Walmart+ pick can apply on top of a "paid twice" finding.
    const perkToo = dbl && dbl.kind !== 'perk' ? found.find((f) => f.kind === 'perk') : null;
    const moves = accounts.map((a) => moveOf.get(a.rid)).filter(Boolean);
    if (dbl && dbl.kind === 'same') verdict = { kind: 'double', save: cents(dbl.save + (perkToo ? perkToo.save : 0)), double: dbl, perk: perkToo, act: dbl.drop[0] };
    else if (dbl && dbl.kind === 'included') verdict = { kind: 'included', save: dbl.save, double: dbl, act: dbl.drop[0] };
    else if (dbl && dbl.kind === 'perk') verdict = { kind: 'perk', save: dbl.save, double: dbl, act: dbl.drop[0] };
    else if (dbl && dbl.kind === 'bundle') verdict = { kind: 'bundle', save: dbl.save, double: dbl, act: accounts[0] };
    else if (dbl && dbl.kind === 'prime') verdict = { kind: 'prime', save: 0, double: dbl, act: accounts[0] };
    else if (moves.length) verdict = { kind: 'move', save: cents(moves.reduce((s, m) => s + m.save, 0)), move: moves[0], act: moves[0] };
    else if (svc.perks) verdict = { kind: 'member', save: 0, act: accounts.find((a) => !a.sub.perk) || accounts[0] };
    else {
      const levels = accounts.map((a) => a.share.level);
      const kind = levels.includes('open') ? 'shared' : levels.includes('home') ? 'own' : 'hassle';
      verdict = { kind, save: 0, act: accounts.find((a) => a.share.level === 'open') || accounts[0] };
    }
    return { svc, accounts, homes, unassigned, cost, verdict };
  });

  rows.sort((a, b) => (VERDICT_ORDER.indexOf(a.verdict.kind) - VERDICT_ORDER.indexOf(b.verdict.kind))
    || (b.verdict.save - a.verdict.save) || (b.cost - a.cost));
  return { rows, total: result.total, result };
}

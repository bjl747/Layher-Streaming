// ─────────────────────────────────────────────────────────────────────────────
// One-time imports: subscriptions typed up outside the app (e.g. from an
// Amazon statement) that get written into the family's list the next time
// someone opens the app.
//
// Each import only touches the plan / payment fields it lists. Logins,
// watchers, notes and rotation settings already saved for that service are
// kept. A service is stamped with the import's tag once applied, so it never
// runs twice, and imports stop running after `until` so old ones can't
// resurface if a service is later deleted.
// ─────────────────────────────────────────────────────────────────────────────

import { SERVICES } from './data.js';
import { todayISO } from './lib.js';

const IMPORTS = [
  {
    tag: 'amazon-channels-2026-12',
    until: '2027-01-31',
    // From BJ's Amazon "Prime Video Channels" page, Dec 1 2026. All four ride
    // on BJ's Prime account; BJ & Tabitha split the cost.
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
];

const BLANK = {
  owned: false, tierId: null, cycle: 'monthly', customPrice: null,
  owner: '', payer: '', billedVia: 'direct', renewalDate: '',
  rotating: false, cancelBy: '', watchers: [], priceSnapshot: null,
  login: { user: '', pass: '', pin: '' }, twofa: '', notes: '',
};

function listPrice(svc, tierId, cycle) {
  const t = svc.tiers.find((x) => x.id === tierId) || svc.tiers[0];
  if (!t) return null;
  if (cycle === 'annual' && t.annual != null) return t.annual;
  return t.monthly != null ? t.monthly : t.annual;
}

// Returns the names of the services it wrote.
export async function applyImports(store, subs, today = todayISO()) {
  const written = [];
  for (const imp of IMPORTS) {
    if (today > imp.until) continue;
    for (const [id, fields] of Object.entries(imp.services)) {
      const svc = SERVICES.find((s) => s.id === id);
      if (!svc) continue;
      const existing = subs[id];
      if (existing && existing.importTag === imp.tag) continue;
      const { updatedAt, updatedBy, ...kept } = existing || {};
      const record = {
        ...BLANK,
        ...kept,
        ...imp.common,
        ...fields,
        importTag: imp.tag,
      };
      record.priceSnapshot = listPrice(svc, record.tierId, record.cycle);
      await store.saveSubscription(id, record);
      written.push(svc.name);
    }
  }
  return written;
}

// Layher Streaming — main app.
// Vanilla JS, no build step. Data catalog lives in data.js, persistence in store.js.

import {
  SERVICES, CATEGORIES, FAMILY, COUPLES, PRICES_VERIFIED, BUNDLE_NOTES,
} from './data.js';
import { createStore } from './store.js';
import {
  todayISO, nextCharge, daysUntil, relativeDay, fmtDate, settleUp, priceDrift,
  isPrimaryAdmin, payersOf,
} from './lib.js';
import { applyImports } from './imports.js';

/* ─────────────────────────────── State ─────────────────────────────── */

const state = {
  store: null,
  mode: 'local',       // 'local' (preview) | 'firebase'
  user: null,          // { name, email, photo } | null
  access: 'loading',   // loading | signedout | pending | ok | error
  subs: {},            // serviceId -> subscription record
  allowlist: [],       // [{ email, name, addedBy }]
  tab: 'ours',         // ours | all | family
  query: '',
  sheetId: null,       // open service id, or null
  draft: null,         // editable copy of the open subscription
  menuOpen: false,
  demo: false,         // ?demo=1 — sample data layered under anything saved
};

const BILLING_ROUTES = [
  ['direct', 'Directly with the service'],
  ['prime-channel', 'Amazon Prime Video Channel'],
  ['apple', 'Through Apple (App Store)'],
  ['google', 'Through Google / YouTube'],
  ['roku', 'Through Roku Pay'],
  ['bundle', 'Part of a bundle'],
  ['carrier', 'Free with phone / internet plan'],
  ['gift', 'Gift cards'],
  ['other', 'Other'],
];

const COUPLE_LABELS = COUPLES.map((c) => c.join(' & '));
const OWNER_OPTIONS = [...FAMILY, ...COUPLE_LABELS, 'Shared', 'Other'];

const MEMBER_COLORS = [
  '#8b7bff', '#5ac8fa', '#34d399', '#fbbf24', '#f87171',
  '#f472b6', '#a3e635', '#38bdf8', '#fb923c', '#c084fc',
];

/* ───────────────────────────── Utilities ───────────────────────────── */

const $ = (sel, root = document) => root.querySelector(sel);

const esc = (s) => String(s ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const svcById = (id) => SERVICES.find((s) => s.id === id);
const catById = (id) => CATEGORIES.find((c) => c.id === id);
const tierOf = (svc, tierId) => svc.tiers.find((t) => t.id === tierId) || svc.tiers[0] || null;

function fmtMoney(n) {
  if (n == null || isNaN(n)) return '—';
  const rounded = Math.round(n * 100) / 100;
  const s = rounded % 1 === 0 ? String(rounded) : rounded.toFixed(2);
  return '$' + s;
}

function memberColor(name) {
  const i = OWNER_OPTIONS.indexOf(name);
  return MEMBER_COLORS[(i >= 0 ? i : name.length) % MEMBER_COLORS.length];
}

function initialsFor(name) {
  return String(name).split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
}

// Monthly-equivalent cost of what the family actually pays for a service.
function monthlyCost(svc, sub) {
  if (!sub || !sub.owned) return 0;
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

// Default sticker price for the currently selected tier + cycle.
function defaultPrice(svc, sub) {
  const t = tierOf(svc, sub.tierId);
  if (!t) return null;
  if (sub.cycle === 'annual' && t.annual != null) return t.annual;
  return t.monthly != null ? t.monthly : t.annual;
}

// "from $X" label for the catalog list.
function priceSummary(svc) {
  const paid = svc.tiers
    .filter((t) => !t.student)
    .map((t) => t.monthly ?? (t.annual != null ? t.annual / 12 : null))
    .filter((p) => p != null && p > 0);
  const min = paid.length ? Math.min(...paid) : null;
  if (svc.free && min == null) return { label: 'FREE', cls: 'free' };
  if (svc.free && min != null) return { label: `Free · ${fmtMoney(min)}+`, cls: 'free' };
  if (min == null) return { label: '—', cls: '' };
  return { label: `${fmtMoney(min)}+`, cls: '' };
}

function fmtWhen(ts) {
  try {
    let d = null;
    if (!ts) return null;
    if (typeof ts === 'number') d = new Date(ts);
    else if (typeof ts.toDate === 'function') d = ts.toDate();
    else if (ts.seconds) d = new Date(ts.seconds * 1000);
    if (!d || isNaN(d)) return null;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch { return null; }
}

let toastTimer = null;
function toast(msg) {
  const root = $('#toast-root');
  root.innerHTML = `<div class="toast">${esc(msg)}</div>`;
  requestAnimationFrame(() => $('.toast', root)?.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('.toast', root)?.classList.remove('show'), 2400);
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${label} copied`);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast(`${label} copied`); }
    catch { toast('Could not copy — long-press the text instead'); }
    ta.remove();
  }
}

// Logo <img> that gracefully falls back to a colored monogram tile.
window.__logoFail = (img) => {
  const tile = img.closest('.logo-tile');
  if (!tile) return;
  tile.classList.add('mono');
  tile.style.background = img.dataset.color || '#334';
  tile.innerHTML = esc(img.dataset.initial || '?');
};

function logoTile(svc, cls = '') {
  if (!svc.logo) {
    return `<span class="logo-tile mono ${cls}" style="background:${esc(svc.color || '#334')}">${esc(initialsFor(svc.name))}</span>`;
  }
  const dark = svc.logoBg === 'dark';
  const bg = dark ? ` style="background:${esc(svc.color || '#222')}"` : '';
  return `
    <span class="logo-tile ${cls}"${bg}>
      <img src="${esc(svc.logo)}" alt="" loading="lazy"
        data-color="${esc(svc.color || '#334')}" data-initial="${esc(initialsFor(svc.name))}"
        onerror="window.__logoFail(this)">
    </span>`;
}

/* ─────────────────────────────── Icons ─────────────────────────────── */

const icon = (name, size = 24) => {
  const paths = {
    tv: '<rect x="2" y="7" width="20" height="15" rx="2" ry="2"/><polyline points="17 2 12 7 7 2"/>',
    grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
};

const brandMarkSvg = (size = 24) => `
  <svg width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
    <path d="M18 14h8v28h12v8H18z" fill="#f2f5fa"/>
    <path d="M40 18l12 8-12 8z" fill="#8b7bff"/>
  </svg>`;

const googleG = `
  <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
  </svg>`;

/* ───────────────────────────── Screens ───────────────────────────── */

function render() {
  const root = $('#screen-root');

  if (state.access === 'loading') {
    root.innerHTML = `
      <div class="hero-screen">
        <div class="hero-mark">${brandMarkSvg(48)}</div>
        <h1>Layher Streaming</h1>
        <p class="tagline">Loading the family lineup…</p>
        <div class="spinner"></div>
      </div>`;
    return;
  }

  if (state.access === 'signedout') {
    root.innerHTML = `
      <div class="hero-screen">
        <div class="hero-mark">${brandMarkSvg(48)}</div>
        <h1>Layher Streaming</h1>
        <p class="tagline">Who owns what, what it costs, and how to log in — the whole family lineup in one place.</p>
        <button class="btn google" data-action="signin">${googleG} Sign in with Google</button>
        <p class="fineprint">Family members only. Use the Google account a family member added for you.</p>
      </div>`;
    return;
  }

  if (state.access === 'pending') {
    const email = state.user?.email || 'your email';
    root.innerHTML = `
      <div class="hero-screen">
        <div class="hero-mark">${brandMarkSvg(48)}</div>
        <h1>Almost in!</h1>
        <p class="tagline">You're signed in as <b>${esc(email)}</b>, but this app is family-only.
          Ask someone who's already in to add your email on the Family tab — then tap below.</p>
        <button class="btn primary" data-action="recheck">${icon('refresh', 18)} I've been added — check again</button>
        <div class="spacer"></div>
        <button class="btn ghost" data-action="signout">Sign out</button>
        ${state.store?.projectId ? `
          <details class="setup-help">
            <summary>Setting this up for the first time?</summary>
            <p>Nobody's on the list yet, so add yourself once in the Firebase console:</p>
            <ol>
              <li>Open <a href="https://console.firebase.google.com/project/${esc(state.store.projectId)}/firestore/data" target="_blank" rel="noopener">Firestore → Data</a>.</li>
              <li>Start a collection called <code>allowlist</code>.</li>
              <li>Give the document the ID <code>${esc((state.user?.email || 'your email').toLowerCase())}</code> and add a field <code>name</code>.</li>
              <li>Come back here and tap <b>check again</b>.</li>
            </ol>
            <p>After that, everyone else gets added from the app's Family tab.</p>
          </details>` : ''}
      </div>`;
    return;
  }

  if (state.access === 'error') {
    root.innerHTML = `
      <div class="hero-screen">
        <div class="hero-mark">${brandMarkSvg(48)}</div>
        <h1>Hmm, that didn't work</h1>
        <p class="tagline">Couldn't reach the family database. Check your connection and try again.</p>
        <button class="btn primary" data-action="recheck">${icon('refresh', 18)} Try again</button>
        <div class="spacer"></div>
        <button class="btn ghost" data-action="signout">Sign out</button>
      </div>`;
    return;
  }

  // access === 'ok' → main app
  root.innerHTML = `
    <div class="app-shell">
      ${renderTopbar()}
      ${state.mode === 'local' ? `
        <div class="preview-banner">
          <span>⚡</span>
          <span><b>${state.demo ? 'Demo mode.' : 'Preview mode.'}</b> ${state.demo
            ? 'Sample data — nothing here touches the family’s real list.'
            : 'Changes save only on this device, not to the family’s list.'}</span>
        </div>` : ''}
      <div class="content" id="tab-content">${renderTab()}</div>
      ${renderBottomNav()}
    </div>`;
  attachTabHandlers();
}

function renderTopbar() {
  const u = state.user || {};
  const avatar = u.photo
    ? `<img src="${esc(u.photo)}" alt="" referrerpolicy="no-referrer">`
    : esc(initialsFor(u.name || 'L S'));
  return `
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark">${brandMarkSvg(24)}</span>
        <span>
          <div class="brand-name">Layher Streaming</div>
          <div class="brand-sub">the family plan, literally</div>
        </span>
      </div>
      <button class="avatar-btn" data-action="toggle-menu" aria-label="Account menu">${avatar}</button>
      ${state.menuOpen ? `
        <div class="user-menu" id="user-menu">
          <div class="who">
            <div class="name">${esc(u.name || 'Preview')}</div>
            <div class="email">${esc(u.email || 'Not signed in — preview mode')}</div>
          </div>
          ${state.mode === 'firebase'
            ? `<button class="menu-item" data-action="signout">${icon('logout', 16)} Sign out</button>`
            : `<div class="menu-item muted" style="font-size:0.8rem">Set up Firebase to turn on Google sign-in (see README).</div>`}
        </div>` : ''}
    </header>`;
}

function renderBottomNav() {
  const btn = (tab, label, ic) => `
    <button class="nav-btn ${state.tab === tab ? 'active' : ''}" data-action="tab" data-tab="${tab}">
      ${icon(ic)}<span>${label}</span>
    </button>`;
  return `
    <nav class="bottom-nav">
      <div class="nav-inner">
        ${btn('ours', 'Ours', 'tv')}
        ${btn('all', 'All Services', 'grid')}
        ${btn('family', 'Family', 'users')}
      </div>
    </nav>`;
}

function renderTab() {
  if (state.tab === 'all') return renderAllTab();
  if (state.tab === 'family') return renderFamilyTab();
  return renderOursTab();
}

/* ── Ours tab ── */

function ownedEntries() {
  return SERVICES
    .map((svc) => ({ svc, sub: state.subs[svc.id] }))
    .filter((e) => e.sub && e.sub.owned);
}

// The amount that actually hits the card on a billing date (not the
// monthly-equivalent) — annual plans charge the whole year at once.
function billedAmount(svc, sub) {
  const custom = sub.customPrice;
  if (custom != null && custom !== '' && !isNaN(Number(custom))) return Number(custom);
  return defaultPrice(svc, sub);
}

function upcomingCharges(owned, withinDays = 14) {
  const today = todayISO();
  return owned
    .map((e) => {
      if (!e.sub.renewalDate) return null;
      const when = nextCharge(e.sub.renewalDate, e.sub.cycle, today);
      if (!when) return null;
      const inDays = daysUntil(when, today);
      if (inDays == null || inDays > withinDays) return null;
      return { ...e, when, inDays, amount: billedAmount(e.svc, e.sub) };
    })
    .filter(Boolean)
    .sort((a, b) => a.inDays - b.inDays);
}

// Services whose catalog price no longer matches what we last confirmed.
function priceAlerts(owned) {
  return owned
    .map((e) => {
      const drift = priceDrift(defaultPrice(e.svc, e.sub), e.sub.priceSnapshot);
      return drift ? { ...e, drift } : null;
    })
    .filter(Boolean);
}

function rotationWatch(owned) {
  const today = todayISO();
  return owned
    .filter((e) => e.sub.rotating)
    .map((e) => ({ ...e, inDays: e.sub.cancelBy ? daysUntil(e.sub.cancelBy, today) : null }))
    .sort((a, b) => (a.inDays == null ? 1e6 : a.inDays) - (b.inDays == null ? 1e6 : b.inDays));
}

function renewalHint(d) {
  if (!d.renewalDate) return 'Add the day it charges and it shows up under “Charging soon”.';
  const when = nextCharge(d.renewalDate, d.cycle);
  if (!when) return 'That date doesn’t look right.';
  return `Next charge ${fmtDate(when)} — ${relativeDay(when)}.`;
}

function settleItemsFor(owned) {
  return owned.map((e) => ({
    service: e.svc.name,
    payer: e.sub.payer || e.sub.owner || '',
    cost: monthlyCost(e.svc, e.sub),
    watchers: (e.sub.watchers || []).filter((w) => FAMILY.includes(w)),
  }));
}

function renderOursTab() {
  const owned = ownedEntries();
  const total = owned.reduce((sum, e) => sum + monthlyCost(e.svc, e.sub), 0);

  const byPayer = {};
  for (const e of owned) {
    const payer = e.sub.payer || e.sub.owner || 'Unassigned';
    byPayer[payer] = (byPayer[payer] || 0) + monthlyCost(e.svc, e.sub);
  }
  const payerChips = Object.entries(byPayer)
    .sort((a, b) => b[1] - a[1])
    .map(([name, amt]) => `
      <span class="chip"><span class="dot" style="background:${esc(memberColor(name))}"></span>${esc(name)} · ${fmtMoney(amt)}</span>`)
    .join('');

  const consolidation = owned.filter((e) => e.svc.primeChannel && e.sub.billedVia !== 'prime-channel');
  const upcoming = upcomingCharges(owned);
  const upcomingTotal = upcoming.reduce((sum, u) => sum + (u.amount || 0), 0);
  const alerts = priceAlerts(owned);
  const rotations = rotationWatch(owned);
  const undated = owned.filter((e) => !e.sub.renewalDate).length;

  const byCost = (a, b) => monthlyCost(b.svc, b.sub) - monthlyCost(a.svc, a.sub);
  const isChannel = (e) => e.sub.billedVia === 'prime-channel';
  const primeGroups = primeChannelGroups(owned.filter(isChannel).sort(byCost), owned);
  const hub = new Set(primeGroups.map((g) => g.hub).filter(Boolean));
  const rows = owned
    .filter((e) => !isChannel(e) && !hub.has(e))
    .sort(byCost)
    .map((e) => renderOwnedRow(e.svc, e.sub))
    .join('');

  return `
    <div class="card summary-card">
      <div class="summary-label">Family streaming total</div>
      <div class="summary-total">${fmtMoney(total)}<small>/mo</small></div>
      <div class="summary-meta">${owned.length} service${owned.length === 1 ? '' : 's'} · about ${fmtMoney(Math.round(total * 12))} a year</div>
      ${payerChips ? `<div class="payer-chips">${payerChips}</div>` : ''}
    </div>

    ${alerts.length ? `
      <div class="card alert-card">
        <div class="tip-head"><span>⚠️</span><span>Price changed since we checked</span></div>
        <ul class="tip-list">
          ${alerts.map((a) => `
            <li>
              <span>${esc(a.svc.name)}</span>
              <span class="drift ${a.drift.up ? 'up' : 'down'}">${fmtMoney(a.drift.was)} → <b>${fmtMoney(a.drift.now)}</b></span>
            </li>`).join('')}
        </ul>
        <p>The published price moved${alerts.some((a) => a.drift.up) ? ' — worth a look before the next bill' : ''}. Tap a service to update our plan, or mark these as current.</p>
        <button class="btn sm" data-action="ack-prices">Mark as current</button>
      </div>` : ''}

    ${upcoming.length ? `
      <div class="card charge-card">
        <div class="tip-head"><span>📅</span><span>Charging in the next 2 weeks</span></div>
        <ul class="charge-list">
          ${upcoming.map((u) => `
            <li>
              <span class="ch-when ${u.inDays <= 2 ? 'soon' : ''}">${esc(fmtDate(u.when))}</span>
              <span class="ch-main">
                <b>${esc(u.svc.name)}</b>
                <small>${esc(relativeDay(u.when))}${u.sub.payer ? ` · ${esc(u.sub.payer)} pays` : ''}</small>
              </span>
              <span class="ch-amt">${fmtMoney(u.amount)}</span>
            </li>`).join('')}
        </ul>
        <div class="charge-total"><span>Hitting cards</span><b>${fmtMoney(upcomingTotal)}</b></div>
      </div>` : ''}

    ${rotations.length ? `
      <div class="card rotate-card">
        <div class="tip-head"><span>🔄</span><span>Rotation watch</span></div>
        <ul class="tip-list">
          ${rotations.map((r) => {
            const overdue = r.inDays != null && r.inDays < 0;
            const label = r.sub.cancelBy
              ? `${overdue ? 'was due ' : 'cancel '}${relativeDay(r.sub.cancelBy)}`
              : 'no cancel date set';
            return `<li><span>${esc(r.svc.name)}</span><span class="${overdue ? 'overdue' : ''}">${esc(label)}</span></li>`;
          }).join('')}
        </ul>
        <p>Binge it, then cancel before it renews.</p>
      </div>` : ''}

    ${consolidation.length ? `
      <div class="card tip-card">
        <div class="tip-head"><span>💡</span><span>Amazon consolidation play</span></div>
        <p>These could run through the Amazon Prime account as Prime Video Channels — one Amazon login for everything, one bill:</p>
        <ul class="tip-list">
          ${consolidation.map((e) => `
            <li><span>${esc(e.svc.name)}</span><span>${fmtMoney(e.svc.primeChannel.monthly)}/mo via Prime</span></li>`).join('')}
        </ul>
      </div>` : ''}

    <div class="section-title"><span>What we have</span><span class="count">${owned.length}</span></div>
    ${rows ? `<div class="svc-list">${rows}</div>` : ''}
    ${primeGroups.map(renderPrimeGroup).join('')}
    ${owned.length ? '' : `<div class="empty"><span class="big">📺</span>Nothing marked yet.<br>Head to <b>All Services</b> and tap what the family already has.</div>`}
    ${owned.length && undated ? `
      <p class="verified-note">${undated} service${undated === 1 ? ' has no' : 's have no'} billing date yet — add one and it shows up under “Charging soon”.</p>` : ''}
    <p class="verified-note">Prices last verified ${esc(PRICES_VERIFIED)}. Tap any service to record what we actually pay.</p>`;
}

// Channels billed through Amazon, grouped by whose Prime account they live in.
// The family's Prime Video subscription with the same owner sits at the top
// of its group as the "hub".
function primeChannelGroups(channels, owned) {
  const groups = new Map();
  for (const e of channels) {
    const owner = e.sub.owner || '';
    if (!groups.has(owner)) groups.set(owner, []);
    groups.get(owner).push(e);
  }
  return [...groups.entries()].map(([owner, items]) => ({
    owner,
    items,
    hub: owned.find((e) => e.svc.id === 'prime-video' && (e.sub.owner || '') === owner) || null,
    total: items.reduce((sum, e) => sum + monthlyCost(e.svc, e.sub), 0),
  }));
}

const primeAccountName = (owner) => (owner ? `${owner}’s Prime Video` : 'Prime Video');

function renderPrimeGroup(g) {
  const payers = [...new Set(g.items.map((e) => e.sub.payer || e.sub.owner).filter(Boolean))];
  return `
    <div class="prime-group">
      <div class="prime-group-head">
        <span class="pg-ic">📦</span>
        <span class="pg-main">
          <b>Inside ${esc(primeAccountName(g.owner))}</b>
          <small>${g.items.length} channel${g.items.length === 1 ? '' : 's'} · billed by Amazon${payers.length ? ` · ${esc(payers.join(', '))} pay${payers.length === 1 && !payers[0].includes('&') ? 's' : ''}` : ''}</small>
        </span>
        <span class="pg-total">+${fmtMoney(g.total)}<small>/mo</small></span>
      </div>
      <div class="svc-list">
        ${g.hub ? renderOwnedRow(g.hub.svc, g.hub.sub) : ''}
        ${g.items.map((e) => renderOwnedRow(e.svc, e.sub, { channel: true })).join('')}
      </div>
      <p class="pg-note">Watch these in the Prime Video app${g.owner ? ` signed in as ${esc(g.owner)}` : ''} — no separate logins.</p>
    </div>`;
}

function renderOwnedRow(svc, sub, { channel = false } = {}) {
  const tier = tierOf(svc, sub.tierId);
  const cost = monthlyCost(svc, sub);
  const owner = sub.owner || '';
  const badges = [
    sub.billedVia === 'prime-channel' && !channel ? '<span class="badge prime">via Prime</span>' : '',
    sub.cycle === 'annual' ? '<span class="badge annual">annual</span>' : '',
    sub.rotating ? '<span class="badge rotate">rotating</span>' : '',
  ].join('');
  const nextDate = sub.renewalDate ? nextCharge(sub.renewalDate, sub.cycle) : null;
  const payer = sub.payer || owner;
  const who = channel
    ? (payer ? ` · ${payer} pay${payersOf(payer).length > 1 ? '' : 's'}` : '')
    : (owner ? ` · ${owner}’s account` : '');
  return `
    <button class="svc-row" data-action="open" data-id="${esc(svc.id)}">
      ${logoTile(svc)}
      <span class="svc-main">
        <span class="svc-name"><span class="nm">${esc(svc.name)}</span>${badges}</span>
        <span class="svc-sub">${esc(tier ? tier.name : '')}${esc(who)}</span>
      </span>
      <span class="svc-right">
        <span class="svc-price">${cost > 0 ? `${fmtMoney(cost)}<small>/mo</small>` : '<span class="svc-price free">FREE</span>'}</span>
        ${nextDate
          ? `<div class="svc-tag">${esc(fmtDate(nextDate))}</div>`
          : (sub.payer && sub.payer !== owner ? `<div class="svc-tag">${esc(sub.payer)} pays</div>` : '')}
      </span>
    </button>`;
}

/* ── All services tab ── */

function renderAllTab() {
  return `
    <div class="search-wrap">
      <div class="search-box">
        <span class="search-ic">${icon('search', 18)}</span>
        <input type="search" id="search-input" placeholder="Search ${SERVICES.length} streaming services…"
          value="${esc(state.query)}" autocomplete="off">
      </div>
    </div>
    <div id="all-results">${renderAllResults()}</div>
    <p class="verified-note">All U.S. streaming services with current plans &amp; prices, verified ${esc(PRICES_VERIFIED)}.</p>`;
}

function renderAllResults() {
  const q = state.query.trim().toLowerCase();
  const match = (svc) => !q
    || svc.name.toLowerCase().includes(q)
    || (svc.blurb || '').toLowerCase().includes(q)
    || (catById(svc.category)?.name || '').toLowerCase().includes(q);

  let out = '';
  for (const cat of CATEGORIES) {
    const list = SERVICES.filter((s) => s.category === cat.id && match(s));
    if (!list.length) continue;
    out += `<div class="section-title"><span>${esc(cat.name)}</span><span class="count">${list.length}</span></div>`;
    out += `<div class="svc-list">${list.map(renderCatalogRow).join('')}</div>`;
  }
  return out || `<div class="empty"><span class="big">🔍</span>No service matches “${esc(state.query)}”.</div>`;
}

function renderCatalogRow(svc) {
  const sub = state.subs[svc.id];
  const owned = sub && sub.owned;
  const price = priceSummary(svc);
  return `
    <button class="svc-row" data-action="open" data-id="${esc(svc.id)}">
      ${logoTile(svc)}
      <span class="svc-main">
        <span class="svc-name"><span class="nm">${esc(svc.name)}</span>${owned ? '<span class="badge owned">ours</span>' : ''}</span>
        <span class="svc-sub">${esc(svc.blurb || '')}</span>
      </span>
      <span class="svc-right">
        <span class="svc-price ${price.cls}">${esc(price.label)}</span>
        ${svc.primeChannel ? '<div class="svc-tag">📦 Prime add-on</div>' : ''}
      </span>
    </button>`;
}

/* ── Family tab ── */

function renderFamilyTab() {
  const owned = ownedEntries();

  const memberCards = FAMILY.map((name) => {
    const payersFor = (e) => payersOf(e.sub.payer || e.sub.owner);
    const pays = owned.filter((e) => payersFor(e).includes(name));
    const owns = owned.filter((e) => payersOf(e.sub.owner).includes(name));
    const total = pays.reduce((s, e) => s + monthlyCost(e.svc, e.sub) / payersFor(e).length, 0);
    const chips = pays.map((e) => {
      const split = payersFor(e).length > 1;
      return `<span class="chip subtle">${esc(e.svc.name)}${split ? ' <small class="muted">½</small>' : ''}</span>`;
    }).join('');
    return `
      <div class="card member-card-wrap">
        <div class="member-card">
          <span class="member-avatar" style="background:${esc(memberColor(name))}">${esc(initialsFor(name))}</span>
          <span class="member-main">
            <div class="member-name">${esc(name)} Layher</div>
            <div class="member-meta">${owns.length ? `owns ${owns.length} account${owns.length === 1 ? '' : 's'}` : 'no accounts yet'}${pays.length ? ` · pays for ${pays.length}` : ''}</div>
          </span>
          <span class="member-total">${total > 0 ? `${fmtMoney(total)}<small class="muted" style="font-size:0.7rem">/mo</small>` : ''}</span>
        </div>
        ${chips ? `<div class="member-services">${chips}</div>` : ''}
      </div>`;
  }).join('');

  const { balances, transfers, unsplit } = settleUp(settleItemsFor(owned));
  const settleSection = `
    <div class="section-title"><span>Settle up</span><span class="count">per month</span></div>
    <div class="card">
      ${transfers.length ? `
        <ul class="settle-list">
          ${transfers.map((t) => `
            <li class="settle-row">
              <span class="member-avatar sm" style="background:${esc(memberColor(t.from))}">${esc(initialsFor(t.from))}</span>
              <span class="settle-mid"><b>${esc(t.from)}</b> pays <b>${esc(t.to)}</b></span>
              <span class="settle-amt">${fmtMoney(t.amount)}</span>
            </li>`).join('')}
        </ul>` : ''}
      ${!transfers.length && balances.length
        ? '<p class="muted mt-0" style="font-size:0.88rem">Everyone’s square this month. 🎉</p>' : ''}
      ${!balances.length
        ? '<p class="muted mt-0" style="font-size:0.88rem">Open a service, tap who actually watches it, and this works out who owes whom.</p>' : ''}
      ${balances.length ? `
        <div class="settle-balances">
          ${balances.map((b) => `
            <div class="bal-row">
              <span class="bal-name">${esc(b.name)}</span>
              <span class="bal-detail">pays ${fmtMoney(b.paid)} · uses ${fmtMoney(b.share)}</span>
              <span class="bal-net ${b.net >= 0 ? 'pos' : 'neg'}">${b.net >= 0 ? '+' : '−'}${fmtMoney(Math.abs(b.net))}</span>
            </div>`).join('')}
        </div>` : ''}
      ${unsplit.length ? `
        <p class="hint" style="margin-top:0.7rem">Not split — nobody marked as watching: ${unsplit.map((u) => esc(u.service)).join(', ')}.</p>` : ''}
    </div>`;

  const viewerIsAdmin = isPrimaryAdmin(state.user && state.user.email);

  const accessSection = state.mode === 'firebase' ? `
    <div class="section-title"><span>Who can open this app</span><span class="count">${state.allowlist.length}</span></div>
    <div class="card">
      ${state.allowlist.length
        ? state.allowlist.map((a) => {
          const admin = isPrimaryAdmin(a.email);
          return `
          <div class="access-row">
            <span class="em">${esc(a.email)}${a.name ? `<small>${esc(a.name)}</small>` : ''}</span>
            ${admin ? '<span class="badge admin">Admin</span>' : ''}
            ${viewerIsAdmin && !admin
              ? `<button class="icon-btn danger" data-action="remove-email" data-email="${esc(a.email)}" aria-label="Remove ${esc(a.email)}">${icon('x', 16)}</button>`
              : ''}
          </div>`;
        }).join('')
        : '<p class="muted" style="margin:0;font-size:0.87rem">No emails yet — add the family below.</p>'}
      <form class="add-email-form" id="add-email-form">
        <input type="email" id="new-email" placeholder="family@gmail.com" required>
        <input type="text" id="new-email-name" placeholder="Name (optional)">
        <button class="btn primary sm" type="submit">Add</button>
      </form>
      <p class="field-hint muted" style="font-size:0.75rem;margin:0.6rem 0 0">Anyone listed here can sign in with that Google account and see everything — including logins.
        ${viewerIsAdmin
          ? 'You\u2019re the primary admin, so you\u2019re the only one who can remove people.'
          : 'Anyone can add a member; only the primary admin can remove one.'}</p>
    </div>` : `
    <div class="section-title"><span>Who can open this app</span></div>
    <div class="card">
      <p class="muted" style="margin:0;font-size:0.88rem">
        Once Firebase is connected (see the README), each family member signs in with their own
        Google account and you manage the guest list right here.</p>
    </div>`;

  return `
    <div class="section-title mt-0" style="margin-top:0.9rem"><span>The Layher crew</span><span class="count">${FAMILY.length}</span></div>
    ${memberCards}
    ${settleSection}
    ${accessSection}
    ${BUNDLE_NOTES && BUNDLE_NOTES.length ? `
      <div class="section-title"><span>Bundle cheat sheet</span></div>
      <div class="card">
        <ul class="price-table">
          ${BUNDLE_NOTES.map((b) => `
            <li>
              <span class="t-name">${esc(b.name)}<span class="t-notes">${esc(b.notes || '')}</span></span>
              <span class="t-price">${fmtMoney(b.monthly)}<small>/mo</small></span>
            </li>`).join('')}
        </ul>
      </div>` : ''}`;
}

/* ───────────────────────────── Bottom sheet ───────────────────────────── */

function defaultDraft(svc) {
  return {
    owned: false,
    tierId: svc.tiers[0]?.id || null,
    cycle: 'monthly',
    customPrice: null,
    owner: '',
    payer: '',
    billedVia: 'direct',
    renewalDate: '',
    rotating: false,
    cancelBy: '',
    watchers: [],
    priceSnapshot: null,
    login: { user: '', pass: '', pin: '' },
    twofa: '',
    notes: '',
  };
}

function openSheet(id) {
  const svc = svcById(id);
  if (!svc) return;
  state.sheetId = id;
  const existing = state.subs[id];
  state.draft = existing
    ? {
        ...defaultDraft(svc),
        ...existing,
        login: { user: '', pass: '', pin: '', ...(existing.login || {}) },
        watchers: Array.isArray(existing.watchers) ? [...existing.watchers] : [],
      }
    : defaultDraft(svc);
  state.showPass = false;
  renderSheet();
  requestAnimationFrame(() => document.body.classList.add('sheet-open'));
}

function closeSheet() {
  document.body.classList.remove('sheet-open');
  setTimeout(() => {
    state.sheetId = null;
    state.draft = null;
    $('#sheet-root').innerHTML = '';
    render(); // catch up on anything saved while the sheet was covering the list
  }, 260);
}

// Pull current input values into the draft before any structural re-render.
function captureSheetInputs() {
  const root = $('#sheet-root');
  if (!root || !state.draft) return;
  const val = (sel) => $(sel, root)?.value;
  const d = state.draft;
  if ($('#f-custom-price', root) !== null) {
    const raw = val('#f-custom-price');
    d.customPrice = raw === '' || raw == null ? null : Number(raw);
  }
  if (val('#f-owner') != null) d.owner = val('#f-owner');
  if (val('#f-payer') != null) d.payer = val('#f-payer');
  if (val('#f-billed') != null) d.billedVia = val('#f-billed');
  if (val('#f-login-user') != null) d.login.user = val('#f-login-user');
  if (val('#f-login-pass') != null) d.login.pass = val('#f-login-pass');
  if (val('#f-login-pin') != null) d.login.pin = val('#f-login-pin');
  if (val('#f-twofa') != null) d.twofa = val('#f-twofa');
  if (val('#f-notes') != null) d.notes = val('#f-notes');
  if (val('#f-renewal') != null) d.renewalDate = val('#f-renewal');
  if (val('#f-cancel-by') != null) d.cancelBy = val('#f-cancel-by');
}

function renderSheet() {
  const svc = svcById(state.sheetId);
  const d = state.draft;
  if (!svc || !d) return;
  const cat = catById(svc.category);
  const existing = state.subs[svc.id];
  const prevScroll = $('#sheet-root .sheet-body')?.scrollTop || 0;

  $('#sheet-root').innerHTML = `
    <div class="sheet-backdrop" data-action="close-sheet"></div>
    <div class="sheet" role="dialog" aria-label="${esc(svc.name)}">
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        ${logoTile(svc, 'lg')}
        <span class="svc-main">
          <span class="svc-name">${esc(svc.name)}</span>
          <span class="cat">${esc(cat?.name || '')}${svc.free ? ' · has a free tier' : ''}</span>
        </span>
        <button class="icon-btn" data-action="close-sheet" aria-label="Close">${icon('x', 18)}</button>
      </div>
      <div class="sheet-body">
        <div class="card mt-0">
          <div class="switch-row">
            <span>
              <div class="sw-label">We subscribe to this</div>
              <div class="sw-sub">${d.owned ? 'Tap a plan below to keep details current' : 'Flip this on to track plan, cost & login'}</div>
            </span>
            <label class="switch">
              <input type="checkbox" id="f-owned" ${d.owned ? 'checked' : ''}>
              <span class="track"></span><span class="thumb"></span>
            </label>
          </div>
        </div>
        ${svc.id === 'prime-video' ? renderPrimeChannelsCard(d) : ''}
        ${d.owned ? renderOwnedForm(svc, d) : renderCatalogInfo(svc)}
        ${renderPrimeCallout(svc, state.subs[svc.id])}
        ${svc.notes ? `<p class="addon-note">${esc(svc.notes)}</p>` : ''}
        ${existing?.updatedAt && fmtWhen(existing.updatedAt) ? `
          <p class="meta-note">Last updated ${esc(fmtWhen(existing.updatedAt))}${existing.updatedBy ? ` by ${esc(existing.updatedBy)}` : ''}</p>` : ''}
        <p class="meta-note">Prices verified ${esc(PRICES_VERIFIED)}</p>
      </div>
      ${d.owned || existing ? `
        <div class="sheet-foot">
          ${existing && !d.owned ? `
            <button class="btn danger-ghost" style="width:auto" data-action="delete-sub" aria-label="Delete saved info">${icon('trash', 16)}</button>` : ''}
          <button class="btn primary" data-action="save-sub">Save</button>
        </div>` : ''}
    </div>`;

  attachSheetHandlers(svc);
  const body = $('#sheet-root .sheet-body');
  if (body && prevScroll) body.scrollTop = prevScroll;
}

function renderOwnedForm(svc, d) {
  const selTier = tierOf(svc, d.tierId);
  const showCycle = selTier && selTier.annual != null && selTier.monthly != null;
  const stickerPrice = defaultPrice(svc, d);
  const cycleSuffix = d.cycle === 'annual' ? '/yr' : '/mo';

  const tierRows = svc.tiers.map((t) => `
    <button class="tier-row ${t.id === (selTier && selTier.id) ? 'selected' : ''}" data-action="pick-tier" data-tier="${esc(t.id)}">
      <span class="tier-radio"></span>
      <span class="tier-main">
        <div class="tier-name">${esc(t.name)}</div>
        ${t.notes ? `<div class="tier-notes">${esc(t.notes)}</div>` : ''}
      </span>
      <span class="tier-price">
        ${t.monthly != null ? `${fmtMoney(t.monthly)}<small>/mo</small>` : ''}
        ${t.annual != null ? `<small>${t.monthly != null ? 'or ' : ''}${fmtMoney(t.annual)}/yr</small>` : ''}
        ${t.monthly === 0 && t.annual == null ? '<span style="color:var(--good)">FREE</span>' : ''}
      </span>
    </button>`).join('');

  const memberOpts = (sel) => ['', ...OWNER_OPTIONS].map((m) =>
    `<option value="${esc(m)}" ${m === sel ? 'selected' : ''}>${m === '' ? '— pick —' : esc(m)}</option>`).join('');

  return `
    <div class="card">
      <div class="section-title mt-0" style="margin:0 0 0.6rem">Our plan</div>
      <div class="tier-list">${tierRows}</div>
      ${showCycle ? `
        <div class="field">
          <label>Billing cycle</label>
          <div class="segmented">
            <button data-action="pick-cycle" data-cycle="monthly" class="${d.cycle !== 'annual' ? 'on' : ''}">Monthly</button>
            <button data-action="pick-cycle" data-cycle="annual" class="${d.cycle === 'annual' ? 'on' : ''}">Annual</button>
          </div>
        </div>` : ''}
      <div class="field">
        <label>What we actually pay (${cycleSuffix.slice(1)})</label>
        <input type="number" inputmode="decimal" step="0.01" min="0" id="f-custom-price"
          placeholder="${stickerPrice != null ? stickerPrice : '0.00'}"
          value="${d.customPrice != null ? esc(d.customPrice) : ''}">
        <div class="hint">Leave blank to use the listed price${stickerPrice != null ? ` (${fmtMoney(stickerPrice)}${cycleSuffix})` : ''}. Fill it in if we have a grandfathered or bundle rate.</div>
      </div>
    </div>

    <div class="card">
      <div class="section-title mt-0" style="margin:0 0 0.2rem">Whose is it</div>
      <div class="field-row">
        <div class="field">
          <label>Account owner</label>
          <select id="f-owner">${memberOpts(d.owner)}</select>
        </div>
        <div class="field">
          <label>Who pays</label>
          <select id="f-payer">${memberOpts(d.payer)}</select>
        </div>
      </div>
      <div class="field">
        <label>Billed through</label>
        <select id="f-billed">
          ${BILLING_ROUTES.map(([v, l]) => `<option value="${v}" ${v === d.billedVia ? 'selected' : ''}>${esc(l)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label>Who actually watches it</label>
        <div class="watcher-chips">
          ${FAMILY.map((n) => `
            <button type="button" class="wchip ${d.watchers.includes(n) ? 'on' : ''}"
              data-action="toggle-watcher" data-name="${esc(n)}">${esc(n)}</button>`).join('')}
        </div>
        <div class="hint">${d.watchers.length
          ? `Split ${d.watchers.length} ways — see who owes what on the Family tab.`
          : 'Tap everyone who uses it and the Family tab will split the bill.'}</div>
      </div>
    </div>

    <div class="card">
      <div class="section-title mt-0" style="margin:0 0 0.2rem">Renewal &amp; rotation</div>
      <div class="field">
        <label>Billing date</label>
        <input type="date" id="f-renewal" value="${esc(d.renewalDate || '')}">
        <div class="hint">${renewalHint(d)}</div>
      </div>
      <div class="switch-row" style="margin-top:1rem">
        <span>
          <div class="sw-label">We rotate this one</div>
          <div class="sw-sub">Subscribe, binge, cancel — we'll remind you</div>
        </span>
        <label class="switch">
          <input type="checkbox" id="f-rotating" ${d.rotating ? 'checked' : ''}>
          <span class="track"></span><span class="thumb"></span>
        </label>
      </div>
      ${d.rotating ? `
        <div class="field">
          <label>Cancel by</label>
          <input type="date" id="f-cancel-by" value="${esc(d.cancelBy || '')}">
          <div class="hint">${d.cancelBy
            ? `That's ${esc(relativeDay(d.cancelBy))} — it shows up on the home tab.`
            : 'Set the date to stop paying and it lands on the home tab.'}</div>
        </div>` : ''}
    </div>

    <div class="card">
      <div class="section-title mt-0" style="margin:0 0 0.2rem">Login info</div>
      <div class="field">
        <label>Email / username</label>
        <div class="login-row">
          <input type="text" id="f-login-user" autocomplete="off" autocapitalize="off" value="${esc(d.login.user)}">
          <span class="login-actions">
            <button class="icon-btn" data-action="copy-field" data-field="f-login-user" data-label="Username" aria-label="Copy username">${icon('copy', 15)}</button>
          </span>
        </div>
      </div>
      <div class="field">
        <label>Password</label>
        <div class="login-row">
          <input type="${state.showPass ? 'text' : 'password'}" id="f-login-pass" autocomplete="off" value="${esc(d.login.pass)}">
          <span class="login-actions">
            <button class="icon-btn" data-action="toggle-pass" aria-label="Show password">${icon(state.showPass ? 'eyeOff' : 'eye', 15)}</button>
            <button class="icon-btn" data-action="copy-field" data-field="f-login-pass" data-label="Password" aria-label="Copy password">${icon('copy', 15)}</button>
          </span>
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label>Profile PIN (if any)</label>
          <input type="text" id="f-login-pin" inputmode="numeric" autocomplete="off" value="${esc(d.login.pin)}">
        </div>
      </div>
      <div class="field">
        <label>2-step codes go to…</label>
        <input type="text" id="f-twofa" placeholder="e.g. BJ’s phone — text him for the code" value="${esc(d.twofa)}">
      </div>
      <div class="field">
        <label>Notes</label>
        <textarea id="f-notes" placeholder="Which profile to use, quirks, etc.">${esc(d.notes)}</textarea>
      </div>
    </div>`;
}

function renderCatalogInfo(svc) {
  const tierList = svc.tiers.map((t) => `
    <li>
      <span class="t-name">${esc(t.name)}${t.notes ? `<span class="t-notes">${esc(t.notes)}</span>` : ''}</span>
      <span class="t-price">
        ${t.monthly === 0 && t.annual == null ? '<span style="color:var(--good)">FREE</span>'
          : `${t.monthly != null ? `${fmtMoney(t.monthly)}<small>/mo</small>` : ''}
             ${t.annual != null ? `<small>${t.monthly != null ? ' · ' : ''}${fmtMoney(t.annual)}/yr</small>` : ''}`}
      </span>
    </li>`).join('');

  const addOns = (svc.addOns || []).map((a) => `
    <li>
      <span class="t-name">${esc(a.name)}<span class="t-notes">${esc(a.notes || 'add-on')}</span></span>
      <span class="t-price">${a.monthly ? `+${fmtMoney(a.monthly)}<small>/mo</small>` : ''}</span>
    </li>`).join('');

  return `
    <div class="card">
      <div class="section-title mt-0" style="margin:0 0 0.2rem">Plans &amp; prices</div>
      <ul class="price-table">${tierList}</ul>
      ${addOns ? `
        <div class="section-title" style="margin:0.9rem 0 0.2rem">Add-ons</div>
        <ul class="price-table">${addOns}</ul>` : ''}
    </div>`;
}

// On the Prime Video sheet: every channel riding on this Amazon account.
function renderPrimeChannelsCard(d) {
  const owner = d.owner || '';
  const channels = ownedEntries().filter((e) =>
    e.sub.billedVia === 'prime-channel' && (!owner || (e.sub.owner || '') === owner));
  if (!channels.length) return '';
  const total = channels.reduce((sum, e) => sum + monthlyCost(e.svc, e.sub), 0);
  return `
    <div class="card">
      <div class="section-title mt-0" style="margin:0 0 0.2rem">📦 Channels on this account</div>
      <ul class="price-table">
        ${channels.map((e) => `
          <li>
            <span class="t-name">${esc(e.svc.name)}<span class="t-notes">${esc(e.sub.payer || e.sub.owner || '')}${e.sub.renewalDate ? ` · renews ${esc(fmtDate(nextCharge(e.sub.renewalDate, e.sub.cycle)))}` : ''}</span></span>
            <span class="t-price">${fmtMoney(monthlyCost(e.svc, e.sub))}<small>/mo</small></span>
          </li>`).join('')}
      </ul>
      <p class="hint" style="margin:0.5rem 0 0">Channels add ${fmtMoney(total)}/mo on top of Prime itself.</p>
    </div>`;
}

function renderPrimeCallout(svc, sub) {
  if (!svc.primeChannel) return '';
  if (sub && sub.owned && sub.billedVia === 'prime-channel') {
    return `
    <div class="prime-callout">
      <span class="pc-ic">📦</span>
      <span><b>Lives inside ${esc(primeAccountName(sub.owner))}.</b> Billed by Amazon — open the Prime Video
        app${sub.owner ? ` signed in as ${esc(sub.owner)}` : ''} to watch. To cancel, go to Amazon → Your Prime Video Channels.</span>
    </div>`;
  }
  const pc = svc.primeChannel;
  return `
    <div class="prime-callout">
      <span class="pc-ic">📦</span>
      <span><b>Prime Video Channel:</b> add ${esc(svc.name)} to the family Amazon Prime account for
        <b>${fmtMoney(pc.monthly)}/mo</b> — one Amazon login, one bill, works on any TV.
        ${pc.notes ? esc(pc.notes) : ''}</span>
    </div>`;
}

/* ───────────────────────── Save / delete actions ───────────────────────── */

async function saveSheet() {
  const svc = svcById(state.sheetId);
  if (!svc || !state.draft) return;
  captureSheetInputs();
  const d = state.draft;

  if (d.customPrice != null && (isNaN(Number(d.customPrice)) || Number(d.customPrice) < 0)) {
    toast('That price doesn’t look right');
    return;
  }
  if (d.owned && !d.payer && d.owner) d.payer = d.owner;

  const record = {
    owned: !!d.owned,
    tierId: d.tierId || (svc.tiers[0]?.id ?? null),
    cycle: d.cycle === 'annual' ? 'annual' : 'monthly',
    customPrice: d.customPrice == null || d.customPrice === '' ? null : Number(d.customPrice),
    owner: d.owner || '',
    payer: d.payer || '',
    billedVia: d.billedVia || 'direct',
    renewalDate: d.renewalDate || '',
    rotating: !!d.rotating,
    cancelBy: d.rotating ? (d.cancelBy || '') : '',
    watchers: Array.isArray(d.watchers) ? d.watchers.filter((w) => FAMILY.includes(w)) : [],
    // What the catalog said this plan cost when we confirmed it — the price
    // watcher compares against this later.
    priceSnapshot: defaultPrice(svc, d),
    login: {
      user: d.login.user || '',
      pass: d.login.pass || '',
      pin: d.login.pin || '',
    },
    twofa: d.twofa || '',
    notes: d.notes || '',
    // Keep the importTag stamp so a one-time catch-up never overwrites this edit.
    ...(d.importTag ? { importTag: d.importTag } : {}),
  };

  try {
    await state.store.saveSubscription(svc.id, record);
    toast(record.owned ? `${svc.name} saved` : `${svc.name} marked as not ours`);
    closeSheet();
  } catch (err) {
    console.error(err);
    toast('Save failed — check your connection');
  }
}

async function deleteSheetRecord() {
  const svc = svcById(state.sheetId);
  if (!svc) return;
  if (!confirm(`Delete everything saved for ${svc.name} (including login info)?`)) return;
  try {
    await state.store.deleteSubscription(svc.id);
    toast(`${svc.name} info deleted`);
    closeSheet();
  } catch (err) {
    console.error(err);
    toast('Delete failed — check your connection');
  }
}

/* ───────────────────────────── Event wiring ───────────────────────────── */

function attachTabHandlers() {
  const search = $('#search-input');
  if (search) {
    search.addEventListener('input', () => {
      state.query = search.value;
      const results = $('#all-results');
      if (results) results.innerHTML = renderAllResults();
    });
  }
  const form = $('#add-email-form');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('#new-email')?.value?.trim();
      const name = $('#new-email-name')?.value?.trim();
      if (!email) return;
      try {
        await state.store.addFamilyEmail(email, name);
        toast(`${email} can now sign in`);
        form.reset();
      } catch (err) {
        console.error(err);
        toast(err.message || 'Could not add that email');
      }
    });
  }
}

function attachSheetHandlers(svc) {
  const rotating = $('#f-rotating');
  if (rotating) {
    rotating.addEventListener('change', () => {
      captureSheetInputs();
      state.draft.rotating = rotating.checked;
      renderSheet();
    });
  }
  const owned = $('#f-owned');
  if (owned) {
    owned.addEventListener('change', () => {
      captureSheetInputs();
      state.draft.owned = owned.checked;
      if (owned.checked && !state.draft.tierId) state.draft.tierId = svc.tiers[0]?.id || null;
      renderSheet();
    });
  }
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-action]');

  // Close the avatar menu on any outside tap.
  if (state.menuOpen && !e.target.closest('#user-menu') && btn?.dataset.action !== 'toggle-menu') {
    state.menuOpen = false;
    const menu = $('#user-menu');
    if (menu) menu.remove();
  }

  if (!btn) return;
  const action = btn.dataset.action;

  switch (action) {
    case 'signin':
      btn.disabled = true;
      try { await state.store.signIn(); }
      catch (err) { console.error(err); toast(err.message || 'Sign-in failed — try again'); }
      btn.disabled = false;
      break;

    case 'signout':
      await state.store.signOutUser();
      state.menuOpen = false;
      break;

    case 'recheck':
      await state.store.recheckAccess();
      break;

    case 'toggle-menu':
      state.menuOpen = !state.menuOpen;
      render();
      break;

    case 'tab':
      state.tab = btn.dataset.tab;
      state.menuOpen = false;
      render();
      window.scrollTo({ top: 0 });
      break;

    case 'open':
      openSheet(btn.dataset.id);
      break;

    case 'close-sheet':
      closeSheet();
      break;

    case 'pick-tier': {
      captureSheetInputs();
      state.draft.tierId = btn.dataset.tier;
      const svc = svcById(state.sheetId);
      const t = tierOf(svc, state.draft.tierId);
      if (state.draft.cycle === 'annual' && (!t || t.annual == null)) state.draft.cycle = 'monthly';
      renderSheet();
      break;
    }

    case 'pick-cycle':
      captureSheetInputs();
      state.draft.cycle = btn.dataset.cycle;
      renderSheet();
      break;

    case 'toggle-watcher': {
      captureSheetInputs();
      const name = btn.dataset.name;
      const list = state.draft.watchers || [];
      state.draft.watchers = list.includes(name)
        ? list.filter((n) => n !== name)
        : [...list, name];
      renderSheet();
      break;
    }

    case 'ack-prices': {
      const drifted = priceAlerts(ownedEntries());
      btn.disabled = true;
      try {
        for (const a of drifted) {
          await state.store.saveSubscription(a.svc.id, {
            ...a.sub,
            priceSnapshot: defaultPrice(a.svc, a.sub),
          });
        }
        toast(`Updated ${drifted.length} price${drifted.length === 1 ? '' : 's'}`);
      } catch (err) {
        console.error(err);
        toast('Could not update — check your connection');
      }
      btn.disabled = false;
      break;
    }

    case 'toggle-pass': {
      captureSheetInputs();
      state.showPass = !state.showPass;
      renderSheet();
      break;
    }

    case 'copy-field': {
      const input = $('#' + btn.dataset.field);
      if (input && input.value) copyText(input.value, btn.dataset.label || 'Text');
      else toast('Nothing to copy yet');
      break;
    }

    case 'save-sub':
      saveSheet();
      break;

    case 'delete-sub':
      deleteSheetRecord();
      break;

    case 'remove-email': {
      const email = btn.dataset.email;
      if (confirm(`Remove ${email}? They won't be able to open the app.`)) {
        try { await state.store.removeFamilyEmail(email); toast(`${email} removed`); }
        catch (err) { console.error(err); toast(err.message || 'Could not remove that email'); }
      }
      break;
    }
  }
});

/* ───────────────────────────── Boot ───────────────────────────── */

// Example data for `?demo=1` (preview mode only, never persisted) — lets you
// see the app populated before the family fills in the real thing.
// Relative to today so the demo always looks live.
const demoDay = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return todayISO(d);
};

const DEMO_SUBS = {
  'netflix': {
    owned: true, tierId: 'standard', cycle: 'monthly', customPrice: null,
    owner: 'BJ', payer: 'BJ', billedVia: 'direct',
    renewalDate: demoDay(3), rotating: false, cancelBy: '',
    watchers: ['BJ', 'Patty', 'Jerry', 'Peyton'],
    priceSnapshot: 17.99, // deliberately stale so the price watcher has something to say
    login: { user: 'layherfam@gmail.com', pass: 'example123', pin: '' }, twofa: '', notes: '',
  },
  'prime-video': {
    owned: true, tierId: 'prime-annual', cycle: 'annual', customPrice: null,
    owner: 'BJ', payer: 'BJ', billedVia: 'direct',
    renewalDate: demoDay(52), rotating: false, cancelBy: '',
    watchers: ['Jerry', 'Patty', 'BJ', 'Tabitha', 'Danny', 'Nicki', 'Amanda', 'Matt', 'Peyton'],
    priceSnapshot: 139,
    login: { user: 'jerry@example.com', pass: 'example123', pin: '' },
    twofa: 'Codes text to Jerry’s phone', notes: 'The consolidation hub',
  },
  'hbo-max': {
    owned: true, tierId: 'standard', cycle: 'monthly', customPrice: 18.49,
    owner: 'BJ', payer: 'BJ & Tabitha', billedVia: 'prime-channel',
    renewalDate: demoDay(6), rotating: false, cancelBy: '',
    watchers: ['Danny', 'Nicki', 'Jerry'],
    priceSnapshot: 18.49,
    login: { user: 'jerry@example.com', pass: '(same as Prime)', pin: '' },
    twofa: '', notes: 'Watch through the Prime Video app',
  },
  'disney-plus': {
    owned: true, tierId: 'basic', cycle: 'monthly', customPrice: null,
    owner: 'Tabitha', payer: 'Tabitha', billedVia: 'direct',
    renewalDate: demoDay(11), rotating: false, cancelBy: '',
    watchers: ['Tabitha', 'Matt', 'Peyton'],
    priceSnapshot: 11.99,
    login: { user: 'tabby@example.com', pass: 'example123', pin: '' }, twofa: '', notes: '',
  },
  'youtube-tv': {
    owned: true, tierId: 'base', cycle: 'monthly', customPrice: null,
    owner: 'Matt', payer: 'Matt', billedVia: 'google',
    renewalDate: demoDay(1), rotating: false, cancelBy: '',
    watchers: ['Matt', 'Amanda', 'Jerry', 'Patty'],
    priceSnapshot: 82.99,
    login: { user: 'matt@example.com', pass: 'example123', pin: '' }, twofa: '', notes: '',
  },
  'paramount-plus': {
    owned: true, tierId: 'essential', cycle: 'monthly', customPrice: null,
    owner: 'BJ', payer: 'Amanda', billedVia: 'prime-channel',
    renewalDate: demoDay(9), rotating: false, cancelBy: '',
    watchers: ['Amanda', 'Jerry'],
    priceSnapshot: 8.99,
    login: { user: 'jerry@example.com', pass: '(same as Prime)', pin: '' }, twofa: '', notes: '',
  },
  'starz': {
    owned: true, tierId: 'monthly', cycle: 'monthly', customPrice: 2.99,
    owner: 'Patty', payer: 'Patty', billedVia: 'direct',
    renewalDate: demoDay(20), rotating: true, cancelBy: demoDay(4),
    watchers: ['Patty', 'Nicki'],
    priceSnapshot: 11.99,
    login: { user: 'patty@example.com', pass: 'example123', pin: '' },
    twofa: '', notes: 'On a promo rate — cancel before it jumps to full price',
  },
};

async function main() {
  const params = new URLSearchParams(location.search);
  const wantedTab = params.get('tab');
  if (['ours', 'all', 'family'].includes(wantedTab)) state.tab = wantedTab;
  // Set before the store starts pushing updates so onSubs honors it.
  state.demo = params.get('demo') === '1';
  // ?preview=1 (and ?demo=1) stay in the local sandbox: no sign-in, no reads or
  // writes against the family's Firestore data. Handy for a demo or a poke-around.
  const preview = state.demo || params.get('preview') === '1';
  state.store = await createStore({
    onAuth(user) { state.user = user; },
    onAccess(access) {
      state.access = access;
      render();
    },
    onSubs(subs) {
      state.subs = state.demo ? { ...DEMO_SUBS, ...subs } : subs;
      if (!state.importsChecked && state.store && state.store.mode === 'firebase') {
        state.importsChecked = true;
        applyImports(state.store, subs)
          .then((added) => { if (added.length) toast(`Added ${added.join(', ')}`); })
          .catch((err) => console.error('catch-up failed', err));
      }
      // Never clobber an open editor — the list behind it updates on close.
      if (!state.sheetId) render();
    },
    onAllowlist(list) {
      state.allowlist = list;
      if (state.tab === 'family' && !state.sheetId) render();
    },
  }, { preview });
  state.mode = state.store.mode;
  if (state.mode !== 'local') state.demo = false;   // real data always wins
  if (state.demo) state.subs = { ...DEMO_SUBS, ...state.subs };
  if (state.store.warning) toast(state.store.warning);
  render();

  // Deep link straight to one service's sheet, e.g. ...?svc=netflix
  const deepLink = params.get('svc');
  if (deepLink && svcById(deepLink)) setTimeout(() => openSheet(deepLink), 50);
}

main();

// Offline shell + add-to-home-screen support (skipped during local dev).
if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW registration failed', err));
  });
}

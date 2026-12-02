// Layher Streaming — main app.
// Vanilla JS, no build step. Data catalog lives in data.js, persistence in store.js.

import {
  SERVICES, CATEGORIES, FAMILY, HOUSEHOLDS, PRIME_STREAMS, PRICES_VERIFIED, BUNDLE_NOTES, SHARING, applyHomes, homeLabel,
} from './data.js';
import { createStore } from './store.js';
import {
  todayISO, nextCharge, daysUntil, relativeDay, fmtDate, priceDrift,
  isPrimaryAdmin, payersOf, tierOf, monthlyCost, serviceIdOf, newRecordId, fixNames,
} from './lib.js';
import { findSavings, familyGrid, householdOf, sharingFor, streamRule } from './savings.js';
import { applyImports } from './imports.js';

/* ─────────────────────────────── State ─────────────────────────────── */

const state = {
  store: null,
  mode: 'local',       // 'local' (preview) | 'firebase'
  user: null,          // { name, email, photo } | null
  access: 'loading',   // loading | signedout | pending | ok | error
  subs: {},            // recordId -> subscription record (recordId = serviceId, or serviceId~xyz for another home's account)
  allowlist: [],       // [{ email, name, addedBy }] — BJ only
  requests: [],        // access requests waiting on BJ — BJ only
  requestStatus: null, // a waiting person's own request: 'pending' | 'denied' | null
  me: null,            // this login's allowlist entry — { person } says who BJ says they are
  homeChoice: null,    // a home this device picked by hand (overrides the guess)
  homePickerOpen: false,
  revealed: new Set(), // record ids whose password is showing in the logins card
  tab: 'ours',         // ours | save | all | family
  query: '',
  sheetId: null,       // open record id, or null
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

// "Account owner" choices: each person, each home with more than one person,
// plus whatever was already saved (so an old value is never silently lost).
function ownerOptions(current = '') {
  const homes = HOUSEHOLDS.filter((h) => h.members.length > 1).map((h) => h.short);
  const list = [...new Set([...FAMILY, ...homes, 'Shared', 'Other'])];
  if (current && !list.includes(current)) list.push(current);
  return list;
}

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

function fmtMoney(n) {
  if (n == null || isNaN(n)) return '—';
  const rounded = Math.round(n * 100) / 100;
  const whole = rounded % 1 === 0;
  return '$' + rounded.toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
}

function memberColor(name) {
  const i = FAMILY.indexOf(name);
  return MEMBER_COLORS[(i >= 0 ? i : name.length) % MEMBER_COLORS.length];
}

function initialsFor(name) {
  return String(name).split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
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
    save: '<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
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
        <p class="fineprint">Family only. Sign in with your Google account — BJ approves each new person.</p>
      </div>`;
    return;
  }

  if (state.access === 'pending') {
    const email = state.user?.email || 'your email';
    const denied = state.requestStatus === 'denied';
    root.innerHTML = `
      <div class="hero-screen">
        <div class="hero-mark">${brandMarkSvg(48)}</div>
        <h1>${denied ? 'Not approved' : 'Waiting for BJ'}</h1>
        <p class="tagline">${denied
          ? `BJ didn’t approve <b>${esc(email)}</b>. If that’s a mistake, ask him — he can still let you in.`
          : `You’re signed in as <b>${esc(email)}</b>. This app is family-only, so BJ has to approve you first.
             He’s been sent your request — this screen opens the app on its own once he does.`}</p>
        <button class="btn primary" data-action="recheck">${icon('refresh', 18)} Check again</button>
        <div class="spacer"></div>
        <button class="btn ghost" data-action="signout">Use a different Google account</button>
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

// The Admin tab is BJ's alone. The database rules enforce it too; this just
// keeps the tab out of everyone else's way.
const viewerIsAdmin = () => (state.mode === 'firebase' && isPrimaryAdmin(state.user && state.user.email))
  || state.adminPreview;

function renderBottomNav() {
  const pending = state.requests.filter((r) => r.status !== 'denied').length;
  const btn = (tab, label, ic, dot = 0) => `
    <button class="nav-btn ${state.tab === tab ? 'active' : ''}" data-action="tab" data-tab="${tab}">
      <span class="nav-ic">${icon(ic)}${dot ? `<span class="nav-dot">${dot}</span>` : ''}</span><span>${label}</span>
    </button>`;
  return `
    <nav class="bottom-nav">
      <div class="nav-inner">
        ${btn('ours', 'Ours', 'tv')}
        ${btn('save', 'Save', 'save')}
        ${btn('all', 'All Services', 'grid')}
        ${btn('family', 'Family', 'users')}
        ${viewerIsAdmin() ? btn('admin', 'Admin', 'shield', pending) : ''}
      </div>
    </nav>`;
}

function renderTab() {
  if (state.tab === 'all') return renderAllTab();
  if (state.tab === 'family') return renderFamilyTab();
  if (state.tab === 'save') return renderSaveTab();
  if (state.tab === 'admin') return viewerIsAdmin() ? renderAdminTab() : renderOursTab();
  return renderOursTab();
}

/* ── Whose home is this? ── */

const HOME_KEY = 'layher-streaming/home';

// Who's using the app: who BJ said this login is, else a match on the Google
// name ("Tabitha Layher" → Tabitha), else BJ for the admin account.
function viewerPerson() {
  const set = state.me && state.me.person;
  if (set && FAMILY.includes(set)) return set;
  const first = String((state.user && state.user.name) || '').trim().split(/\s+/)[0].toLowerCase();
  const byName = FAMILY.find((n) => n.toLowerCase() === first);
  if (byName) return byName;
  if (isPrimaryAdmin(state.user && state.user.email) || state.demo) return 'BJ';
  return null;
}

// The home the Ours tab shows: one picked on this device, else the person's.
function viewerHome() {
  const picked = HOUSEHOLDS.find((h) => h.id === state.homeChoice);
  if (picked) return picked;
  const person = viewerPerson();
  return person ? householdOf(person) : null;
}

function renderHomePicker(current) {
  return `
    <div class="card home-picker">
      <div class="tip-head"><span>🏠</span><span>${current ? 'Show a different home' : 'Which home is yours?'}</span></div>
      <p class="muted-line" style="margin:0.3rem 0 0.6rem">This tab shows just your home’s services. The Family tab shows everyone’s.</p>
      <div class="home-picker-btns">
        ${HOUSEHOLDS.map((h) => `
          <button class="btn ${current && current.id === h.id ? 'primary' : 'ghost'} sm" data-action="set-home" data-home="${esc(h.id)}">${esc(h.short)}</button>`).join('')}
      </div>
    </div>`;
}

/* ── Ours tab ── */

const SVC_ORDER = new Map(SERVICES.map((s, i) => [s.id, i]));

// Every saved account, in catalog order: [{ rid, svc, sub }].
function allEntries() {
  return Object.entries(state.subs)
    .map(([rid, sub]) => ({ rid, svc: svcById(serviceIdOf(rid)), sub }))
    .filter((e) => e.svc && e.sub)
    .sort((a, b) => (SVC_ORDER.get(a.svc.id) - SVC_ORDER.get(b.svc.id)) || a.rid.localeCompare(b.rid));
}

function ownedEntries() {
  return allEntries().filter((e) => e.sub.owned);
}

const recordsFor = (svcId) => allEntries().filter((e) => e.svc.id === svcId);

const accountName = (owner) => (owner ? `${owner}’s account` : '');

const SHARE_LABEL = { open: 'Shares easily', hassle: 'Hassle', home: 'One home' };

function shareBadge(share, { all = false } = {}) {
  if (!share || (!all && share.level === 'open')) return '';
  return `<span class="badge share-${share.level}">${SHARE_LABEL[share.level]}</span>`;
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

function renderOursTab() {
  const home = viewerHome();
  if (!home) return renderHomePicker(null);
  const everyone = ownedEntries();
  const owned = everyone.filter((e) => householdOf(e.sub.owner)?.id === home.id);
  const noOwner = everyone.filter((e) => !householdOf(e.sub.owner));
  const total = owned.reduce((sum, e) => sum + monthlyCost(e.svc, e.sub), 0);

  const savings = findSavings(everyone);   // the Save tab looks across every home
  const savingsCount = savings.doubles.filter((d) => d.save > 0).length + savings.moves.length;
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
    .map((e) => renderOwnedRow(e))
    .join('');

  return `
    <div class="card summary-card">
      <div class="summary-label home-label">${esc(home.name)} streaming
        <button class="link-btn" data-action="toggle-home-picker">${state.homePickerOpen ? 'close' : 'change'}</button></div>
      <div class="summary-total">${fmtMoney(total)}<small>/mo</small></div>
      <div class="summary-meta">${owned.length} service${owned.length === 1 ? '' : 's'} · about ${fmtMoney(Math.round(total * 12))} a year</div>
    </div>
    ${state.homePickerOpen ? renderHomePicker(home) : ''}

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
                <small>${esc(relativeDay(u.when))}${u.sub.owner ? ` · ${esc(accountName(u.sub.owner))}` : ''}</small>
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

    ${savingsCount ? `
      <button class="card tip-card save-teaser" data-action="tab" data-tab="save">
        <div class="tip-head"><span>💡</span><span>${savings.total > 0 ? `Could save up to ${fmtMoney(Math.round(savings.total))}/mo` : 'Ways to simplify'}</span></div>
        <p>${savingsCount} thing${savingsCount === 1 ? '' : 's'} overlap or could run through Prime. See the Save tab →</p>
      </button>` : ''}

    <div class="section-title"><span>What we have</span><span class="count">${owned.length}</span></div>
    ${rows ? `<div class="svc-list">${rows}</div>` : ''}
    ${primeGroups.map(renderPrimeGroup).join('')}
    ${owned.length ? '' : `<div class="empty"><span class="big">📺</span>Nothing saved for ${esc(home.name)} home yet.
      <button class="btn primary sm add-first" data-action="open-picker">${icon('plus', 16)} Add a service</button></div>`}
    ${noOwner.length ? `
      <div class="section-title"><span>No owner set</span><span class="count">${noOwner.length}</span></div>
      <p class="verified-note left">These don’t belong to a home yet, so they show for everyone. Tap one and set the owner.</p>
      <div class="svc-list">${noOwner.map((e) => renderOwnedRow(e)).join('')}</div>` : ''}
    ${owned.length && undated ? `
      <p class="verified-note">${undated} service${undated === 1 ? ' has no' : 's have no'} billing date yet — add one and it shows up under “Charging soon”.</p>` : ''}
    <p class="verified-note">Prices last verified ${esc(PRICES_VERIFIED)}. Tap any service to record what we actually pay.</p>
    <div class="fab-spacer"></div>
    <button class="fab" data-action="open-picker" aria-label="Add a service">${icon('plus', 26)}</button>`;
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
  return `
    <div class="prime-group">
      <div class="prime-group-head">
        <span class="pg-ic">📦</span>
        <span class="pg-main">
          <b>Inside ${esc(primeAccountName(g.owner))}</b>
          <small>${g.items.length} channel${g.items.length === 1 ? '' : 's'} · billed by Amazon · every home can watch</small>
        </span>
        <span class="pg-total">+${fmtMoney(g.total)}<small>/mo</small></span>
      </div>
      <div class="svc-list">
        ${g.hub ? renderOwnedRow(g.hub) : ''}
        ${g.items.map((e) => renderOwnedRow(e, { channel: true })).join('')}
      </div>
      <p class="pg-note">Watch these in the Prime Video app${g.owner ? ` signed in as ${esc(g.owner)}` : ''} — no separate logins.</p>
    </div>`;
}

function renderOwnedRow({ rid, svc, sub }, { channel = false } = {}) {
  const tier = tierOf(svc, sub.tierId);
  const cost = monthlyCost(svc, sub);
  const owner = sub.owner || '';
  const badges = [
    sub.billedVia === 'prime-channel' && !channel ? '<span class="badge prime">via Prime</span>' : '',
    sub.cycle === 'annual' ? '<span class="badge annual">annual</span>' : '',
    sub.rotating ? '<span class="badge rotate">rotating</span>' : '',
    shareBadge(sharingFor(svc, sub)),
  ].join('');
  const nextDate = sub.renewalDate ? nextCharge(sub.renewalDate, sub.cycle) : null;
  const who = owner ? ` · ${accountName(owner)}` : '';
  const extras = (sub.addOns || []).map((a) => a.name).filter(Boolean);
  return `
    <button class="svc-row" data-action="open" data-id="${esc(rid)}">
      ${logoTile(svc)}
      <span class="svc-main">
        <span class="svc-name"><span class="nm">${esc(svc.name)}</span>${badges}</span>
        <span class="svc-sub">${esc(tier ? tier.name : '')}${extras.length ? esc(` + ${extras.join(', ')}`) : ''}${esc(who)}</span>
      </span>
      <span class="svc-right">
        <span class="svc-price">${cost > 0 ? `${fmtMoney(cost)}<small>/mo</small>` : '<span class="svc-price free">FREE</span>'}</span>
        ${nextDate ? `<div class="svc-tag">${esc(fmtDate(nextDate))}</div>` : ''}
      </span>
    </button>`;
}

/* ── Save tab ── */

const who = (it) => (it.sub.owner ? accountName(it.sub.owner) : 'no owner set');
const names = (list) => (list.length < 3 ? list.join(' and ') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

const GROUPS = [
  { title: 'Consolidate', kinds: ['double', 'included', 'perk', 'bundle', 'prime'] },
  { title: 'Move to Prime', kinds: ['move'] },
  { title: 'Each home needs its own', kinds: ['own', 'hassle'] },
  { title: 'Memberships with a free streaming pick', kinds: ['member'] },
  { title: 'Already shared', kinds: ['shared'] },
];

// A Walmart+-style free streaming pick that covers (or could cover) this.
function perkText(d, row) {
  const person = (it) => it.sub.owner || 'someone (no owner set)';
  const who = [...new Set(d.holders.map(person))];
  const payers = names([...new Set(d.drop.map(person))]);
  const tierName = (p) => tierOf(p.svc, p.sub.tierId)?.name || 'a higher plan';
  let t = d.picked
    ? `${names(who)}’s ${d.holderSvc.name} already includes ${d.choice.label}, and ${row.svc.name} is also paid for separately (${payers}).`
    : `${names(who)} ${who.length > 1 ? 'each have' : 'has'} ${d.holderSvc.name} with the free streaming pick not set. Picking ${d.choice.label} could cover ${row.svc.name} (${payers}).`;
  if (d.stepDown.length) {
    t += ` Heads up: the free one is ${d.choice.label}, a step down from ${names(d.stepDown.map((p) => `${person(p)}’s ${tierName(p)}`))}.`;
  }
  return `${t} The pick is its own login, so every home can use it.`;
}

// What overlaps, in plain words. Identifies only — it never says whose
// account to keep; that's the family's call.
function verdictText(row) {
  const v = row.verdict;
  const d = v.double;
  const person = (it) => it.sub.owner || 'someone (no owner set)';
  if (v.kind === 'double') {
    const all = [d.keep, ...d.drop];
    const owners = [...new Set(all.map(person))];
    const homes = new Set(all.map((it) => (it.home ? it.home.id : it.rid))).size;
    let t = owners.length > 1
      ? `${all.length} separate accounts: ${names(owners)}.`
      : `${all.length} accounts, all ${person(d.keep)}’s.`;
    t += homes > 1 ? ` One account could cover ${homes === HOUSEHOLDS.length ? 'every home' : homes === 2 ? 'both homes' : `all ${homes} homes`}, if the streams below are enough.` : ' One account could cover it.';
    if (all.some((it) => it.share.viaPrime)) t += ' At least one is already on Prime, where every home can watch it.';
    if (d.keep.share.level === 'hassle') t += ` Catch: ${d.keep.share.note}`;
    if (v.perk) t += ` Also: ${perkText(v.perk, row)}`;
    return t;
  }
  if (v.kind === 'included') return `${d.note} The separate ${d.svc.name} (${person(d.drop[0])}) overlaps it.`;
  if (v.kind === 'perk') return perkText(d, row);
  if (v.kind === 'member') {
    return row.accounts.map((a) => {
      const pick = a.svc.perks.choices.find((c) => c.id === a.sub.perk);
      return `${person(a)}: ${pick ? pick.label : 'free pick not set — tap to choose'}`;
    }).join(' · ') + '.';
  }
  if (v.kind === 'bundle') {
    const others = d.drop.filter((it) => it.svc.id !== row.svc.id).map((it) => it.svc.name);
    const label = /bundle|duo|trio/i.test(d.bundle.name) ? d.bundle.name : `${d.bundle.name} bundle`;
    const offPrime = d.drop.filter((it) => it.share.viaPrime && d.bundle.via !== 'prime')
      .map((it) => `${it.sub.owner ? `${it.sub.owner}’s ` : ''}${it.svc.name} would come off Prime for this.`).join(' ');
    return `Together with ${names(others)}, it could be one ${label}: ${fmtMoney(d.separate)}/mo separately vs ${fmtMoney(d.bundle.monthly)}/mo.${d.bundle.note ? ` ${d.bundle.note}` : ''}${offPrime ? ` ${offPrime}` : ''}`;
  }
  if (v.kind === 'prime') {
    return `${[d.keep, ...d.drop].length} Prime memberships. One login covers Prime Video and every channel for all ${HOUSEHOLDS.length} homes; extra memberships only matter for shipping (Amazon Household lets 2 adults share that).`;
  }
  if (v.kind === 'move') {
    const m = v.move;
    const change = m.delta < 0 ? `${fmtMoney(-m.delta)}/mo less` : m.delta > 0 ? `${fmtMoney(m.delta)}/mo more` : 'same price';
    return `Could run through the family Prime as a channel: ${fmtMoney(m.cost)}/mo direct vs ${fmtMoney(m.prime)}/mo on Prime (${change}). ${m.unlocks
      ? 'On Prime there’s no home check, so every home could use it.'
      : 'One Amazon login and one bill with the rest.'}${m.svc.primeChannel.notes ? ` ${m.svc.primeChannel.notes}` : ''}`;
  }
  const a = v.act;
  if (v.kind === 'shared') {
    return a.share.viaPrime
      ? `On ${a.sub.owner ? `${a.sub.owner}’s` : 'the'} Prime — every home can watch it in Prime Video.`
      : `One account can be used in every home with ${a.sub.owner ? `${a.sub.owner}’s` : 'the'} login.`;
  }
  return a.share.note;
}

// The simultaneous-stream rule for this service, plus how many homes would
// be sharing those streams.
function streamsLine(row) {
  const v = row.verdict;
  const homesWith = row.homes.filter((h) => h.accounts.length).length + row.unassigned.length;
  const onPrime = row.accounts.filter((a) => a.share.viaPrime);
  const direct = row.accounts.filter((a) => !a.share.viaPrime);
  const asPrime = (sub) => streamRule(row.svc, { ...sub, billedVia: 'prime-channel' });
  const parts = [];
  if (direct.length) {
    const r = streamRule(row.svc, direct[0].sub);
    if (r) parts.push(`${onPrime.length || v.kind === 'move' ? 'Bought direct: ' : ''}${r.text}`);
  }
  if (onPrime.length || v.kind === 'move') {
    const r = asPrime((onPrime[0] || direct[0]).sub);
    if (r) parts.push(`${direct.length ? 'Through Prime: ' : ''}${r.text}`);
  }
  if (!parts.length) return '';
  let share = '';
  if (['double', 'prime'].includes(v.kind) && homesWith > 1) share = `If merged, ${homesWith} homes would share them.`;
  else if (v.kind === 'move') share = `On Prime, all ${HOUSEHOLDS.length} homes would share them.`;
  return `<p class="stream-rule"><b>Streams at once:</b> ${esc(parts.join(' '))}${share ? ` ${esc(share)}` : ''}</p>`;
}

function verdictTag(row) {
  const v = row.verdict;
  if (v.save > 0) return `<span class="save-amt">up to ${fmtMoney(v.save)}/mo</span>`;
  if (v.kind === 'move') return '<span class="badge prime">Prime</span>';
  if (v.kind === 'own') return shareBadge({ level: 'home' });
  if (v.kind === 'hassle') return shareBadge({ level: 'hassle' });
  if (v.kind === 'shared') return shareBadge({ level: 'open' }, { all: true });
  return '';
}

function renderGridRow(row) {
  const chips = row.homes.map((h) => `
    <span class="home-chip ${h.accounts.length ? 'has' : ''}">${h.accounts.length ? '✓ ' : ''}${esc(h.home.short)}${h.accounts.length > 1 ? ` ×${h.accounts.length}` : ''}</span>`).join('')
    + row.unassigned.map(() => '<span class="home-chip unknown">? no owner set</span>').join('');
  return `
    <button class="card save-item" data-action="open" data-id="${esc(row.verdict.act.rid)}">
      <div class="save-head">
        <span class="grid-name">${logoTile(row.svc, 'sm')}<b>${esc(row.svc.name)}</b></span>
        ${verdictTag(row)}
      </div>
      <div class="home-checks">${chips}</div>
      <p>${esc(verdictText(row))}</p>
      ${streamsLine(row)}
    </button>`;
}

function renderSaveTab() {
  const owned = ownedEntries();
  if (!owned.length) {
    return `<div class="empty"><span class="big">💸</span>Nothing to check yet.<br>Mark what each home has under <b>All Services</b> and this tab lines everyone’s up.</div>`;
  }
  const { rows, total } = familyGrid(owned);
  const familyCost = owned.reduce((sum, e) => sum + monthlyCost(e.svc, e.sub), 0);
  const fixable = rows.filter((r) => GROUPS[0].kinds.includes(r.verdict.kind) || r.verdict.kind === 'move').length;
  const channels = owned.filter((e) => e.sub.billedVia === 'prime-channel' && householdOf(e.sub.owner)?.id === 'bj-tabitha').length;
  const P = PRIME_STREAMS;
  const homes = HOUSEHOLDS.length;
  const segs = Array.from({ length: Math.max(P.ultra, homes) }, (_, i) =>
    `<span class="seg ${i < P.standard ? 'on' : ''}"></span>`).join('');

  const sections = GROUPS.map((g) => {
    const list = rows.filter((r) => g.kinds.includes(r.verdict.kind));
    if (!list.length) return '';
    return `
      <div class="section-title"><span>${esc(g.title)}</span><span class="count">${list.length}</span></div>
      ${list.map(renderGridRow).join('')}`;
  }).join('');

  return `
    <div class="card summary-card">
      <div class="summary-label">Family streaming total</div>
      <div class="summary-total">${fmtMoney(familyCost)}<small>/mo</small></div>
      <div class="summary-meta">${owned.length} account${owned.length === 1 ? '' : 's'} · ${rows.length} services across ${homes} homes · about ${fmtMoney(Math.round(familyCost * 12))} a year</div>
      <div class="save-line ${total > 0 ? '' : 'clear'}">
        ${total > 0
          ? `<span>Could save up to</span><b>${fmtMoney(Math.round(total))}<small>/mo</small></b><span class="save-year">about ${fmtMoney(Math.round(total * 12))} a year${fixable ? ` · ${fixable} to look at` : ''}</span>`
          : '<span>Nothing overlaps right now</span>'}
      </div>
    </div>

    ${sections}

    <div class="section-title"><span>Prime streams</span></div>
    <div class="card">
      <div class="stream-bar">${segs}</div>
      <p class="stream-note"><b>${P.standard} at once</b> on plain Prime for ${homes} homes — one each.
        No more than ${P.sameTitle} can watch the same show at the same time. A ${P.standard + 1}th stream gets “too many streams”;
        Ultra (${fmtMoney(P.ultraPrice)}/mo) makes it ${P.ultra} and drops the ads.</p>
      ${channels ? `<p class="stream-note muted-line">Every channel on the family Prime shares those same ${P.standard} streams.</p>` : ''}
    </div>

    <p class="verified-note">Tap any service to open the account to change. Sharing behavior researched ${esc(PRICES_VERIFIED)} from help pages and user reports.</p>`;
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

  // Everything anyone in the family has, at the top; the catalog below skips them.
  const hasIt = (svc) => recordsFor(svc.id).some((e) => e.sub.owned);
  const family = SERVICES.filter((s) => hasIt(s) && match(s));
  let out = '';
  if (family.length) {
    out += `<div class="section-title"><span>The family has these</span><span class="count">${family.length}</span></div>`;
    out += `<p class="verified-note left">Tap one for everyone’s logins.</p>`;
    out += `<div class="svc-list">${family.map((svc) => renderCatalogRow(svc, { family: true })).join('')}</div>`;
  }
  for (const cat of CATEGORIES) {
    const list = SERVICES.filter((s) => s.category === cat.id && match(s) && !hasIt(s));
    if (!list.length) continue;
    out += `<div class="section-title"><span>${esc(cat.name)}</span><span class="count">${list.length}</span></div>`;
    out += `<div class="svc-list">${list.map(renderCatalogRow).join('')}</div>`;
  }
  return out || `<div class="empty"><span class="big">🔍</span>No service matches “${esc(state.query)}”.</div>`;
}

function renderCatalogRow(svc, { family = false } = {}) {
  const records = recordsFor(svc.id);
  const owned = records.filter((e) => e.sub.owned);
  const ownedCount = owned.length;
  const first = records.find((e) => e.sub.owned) || records[0];
  const price = priceSummary(svc);
  const homes = [...new Set(owned.map((e) => householdOf(e.sub.owner)?.short || 'no owner set'))];
  return `
    <button class="svc-row" data-action="open" data-id="${esc(first ? first.rid : svc.id)}">
      ${logoTile(svc)}
      <span class="svc-main">
        <span class="svc-name"><span class="nm">${esc(svc.name)}</span>${ownedCount && !family ? `<span class="badge owned">ours${ownedCount > 1 ? ` ×${ownedCount}` : ''}</span>` : ''}${svc.free && !SHARING[svc.id] ? '' : shareBadge(sharingFor(svc))}</span>
        <span class="svc-sub">${esc(family ? homes.join(' · ') : (svc.blurb || ''))}</span>
      </span>
      <span class="svc-right">
        <span class="svc-price ${price.cls}">${family ? `${ownedCount} account${ownedCount === 1 ? '' : 's'}` : esc(price.label)}</span>
        ${svc.primeChannel && !family ? '<div class="svc-tag">📦 Prime add-on</div>' : ''}
      </span>
    </button>`;
}

/* ── Admin tab (BJ only) ── */

function fmtRequested(ts) {
  const when = fmtWhen(ts);
  return when ? `asked ${when}` : 'just asked';
}

function renderAdminTab() {
  const pending = state.requests.filter((r) => r.status !== 'denied');
  const denied = state.requests.filter((r) => r.status === 'denied');
  const people = state.allowlist;
  const reqRow = (r, isDenied) => `
    <div class="access-row req-row">
      ${r.photo ? `<img class="req-photo" src="${esc(r.photo)}" alt="" referrerpolicy="no-referrer">` : `<span class="member-avatar req-photo" style="background:${esc(memberColor(r.name || r.id))}">${esc(initialsFor(r.name || r.id.split('@')[0]))}</span>`}
      <span class="em">${esc(r.name || r.id)}<small>${esc(r.id)} · ${esc(fmtRequested(r.requestedAt))}</small></span>
      <span class="req-actions">
        <button class="btn primary sm" data-action="approve-request" data-email="${esc(r.id)}" data-name="${esc(r.name || '')}"
          data-person="${esc(FAMILY.find((n) => n.toLowerCase() === String(r.name || '').trim().split(/\s+/)[0].toLowerCase()) || '')}">Approve</button>
        ${isDenied
          ? `<button class="btn ghost sm" data-action="clear-request" data-email="${esc(r.id)}">Clear</button>`
          : `<button class="btn ghost sm" data-action="deny-request" data-email="${esc(r.id)}">Deny</button>`}
      </span>
    </div>`;

  return `
    <div class="section-title mt-0" style="margin-top:0.9rem"><span>Waiting for you</span><span class="count">${pending.length}</span></div>
    <div class="card">
      ${pending.length ? pending.map((r) => reqRow(r, false)).join('')
        : '<p class="muted" style="margin:0;font-size:0.87rem">Nobody’s waiting. When someone signs in with a Google account you haven’t approved, they show up here.</p>'}
    </div>

    ${denied.length ? `
      <div class="section-title"><span>Turned down</span><span class="count">${denied.length}</span></div>
      <div class="card">${denied.map((r) => reqRow(r, true)).join('')}</div>` : ''}

    <div class="section-title"><span>Who can open the app</span><span class="count">${people.length}</span></div>
    <div class="card">
      ${people.map((a) => {
        const admin = isPrimaryAdmin(a.email);
        const person = a.person || '';
        return `
        <div class="access-row person-row">
          <span class="em">${esc(a.name || a.email)}${a.name ? `<small>${esc(a.email)}</small>` : ''}</span>
          <select class="sm-select" data-person-for="${esc(a.email)}" aria-label="Who is ${esc(a.email)}">
            <option value="" ${person ? '' : 'selected'}>Who is this?</option>
            ${FAMILY.map((n) => `<option value="${esc(n)}" ${n === person ? 'selected' : ''}>${esc(n)}</option>`).join('')}
          </select>
          ${admin ? '<span class="badge admin">You</span>'
            : `<button class="icon-btn danger" data-action="remove-email" data-email="${esc(a.email)}" aria-label="Remove ${esc(a.email)}">${icon('x', 16)}</button>`}
        </div>`;
      }).join('')}
      <p class="field-hint muted" style="font-size:0.75rem;margin:0.6rem 0 0">“Who is this?” decides which home their Ours tab shows.</p>
    </div>

    <div class="section-title"><span>Who lives where</span><span class="count">${HOUSEHOLDS.length} homes</span></div>
    <div class="card">
      ${FAMILY.map((n) => {
        const h = householdOf(n);
        return `
        <div class="access-row">
          <span class="em">${esc(n)}</span>
          <select class="sm-select home-select" data-home-for="${esc(n)}" aria-label="${esc(n)}’s home">
            ${HOUSEHOLDS.map((x) => `<option value="${esc(x.id)}" ${h && h.id === x.id ? 'selected' : ''}>${esc(x.short)}</option>`).join('')}
          </select>
        </div>`;
      }).join('')}
      <form class="add-email-form" id="add-person-form">
        <input type="text" id="new-person" placeholder="Add someone (first name)" maxlength="30" required>
        <select id="new-person-home" aria-label="Their home">
          ${HOUSEHOLDS.map((x) => `<option value="${esc(x.id)}">${esc(x.short)}</option>`).join('')}
        </select>
        <button class="btn primary sm" type="submit">Add</button>
      </form>
      <p class="field-hint muted" style="font-size:0.75rem;margin:0.6rem 0 0">Moving someone changes their home everywhere — Ours, Save and Family — for the whole family.</p>
    </div>

    <div class="section-title"><span>Approve someone ahead of time</span></div>
    <div class="card">
      <form class="add-email-form" id="add-email-form">
        <input type="email" id="new-email" placeholder="their Gmail address" required>
        <input type="text" id="new-email-name" placeholder="Name">
        <button class="btn primary sm" type="submit">Approve</button>
      </form>
      <p class="field-hint muted" style="font-size:0.75rem;margin:0.6rem 0 0">They sign in with that Google account and go straight in.
        Everyone approved sees everything, including logins. Only you can see this tab, approve or remove people — the database itself enforces that.</p>
    </div>`;
}

/* ── Family tab ── */

function renderFamilyTab() {
  const owned = ownedEntries();

  const homeCards = HOUSEHOLDS.map((h) => {
    const accounts = owned.filter((e) => householdOf(e.sub.owner)?.id === h.id);
    const chips = accounts.map((e) => `<span class="chip subtle">${esc(e.svc.name)}</span>`).join('');
    return `
      <div class="card member-card-wrap">
        <div class="member-card">
          <span class="home-avatars">${h.members.map((name) => `
            <span class="member-avatar" style="background:${esc(memberColor(name))}" title="${esc(name)}">${esc(initialsFor(name))}</span>`).join('')}</span>
          <span class="member-main">
            <div class="member-name">${esc(h.name)}</div>
            <div class="member-meta">${esc(names(h.members))} · ${accounts.length ? `${accounts.length} account${accounts.length === 1 ? '' : 's'} on their logins` : 'no accounts of their own'}</div>
          </span>
        </div>
        ${chips ? `<div class="member-services">${chips}</div>` : ''}
      </div>`;
  }).join('');

  return `
    <div class="section-title mt-0" style="margin-top:0.9rem"><span>The Layher homes</span><span class="count">${HOUSEHOLDS.length}</span></div>
    ${homeCards}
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

/* ─────────────────────── Add a service (picker) ─────────────────────── */

function pickerRows(query) {
  const q = query.trim().toLowerCase();
  const match = (svc) => !q || svc.name.toLowerCase().includes(q) || (svc.blurb || '').toLowerCase().includes(q);
  const home = viewerHome();
  const ours = (svc) => recordsFor(svc.id).some((e) => e.sub.owned && home && householdOf(e.sub.owner)?.id === home.id);
  let out = '';
  for (const cat of CATEGORIES) {
    const list = SERVICES.filter((svc) => svc.category === cat.id && match(svc));
    if (!list.length) continue;
    out += `<div class="section-title"><span>${esc(cat.name)}</span></div><div class="svc-list">`;
    out += list.map((svc) => {
      const price = priceSummary(svc);
      return `
        <button class="svc-row" data-action="pick-service" data-svc="${esc(svc.id)}">
          ${logoTile(svc)}
          <span class="svc-main">
            <span class="svc-name"><span class="nm">${esc(svc.name)}</span>${ours(svc) ? '<span class="badge owned">yours</span>' : ''}</span>
            <span class="svc-sub">${esc(svc.blurb || '')}</span>
          </span>
          <span class="svc-right">
            <span class="svc-price ${price.cls}">${esc(price.label)}</span>
            ${svc.primeChannel ? '<div class="svc-tag">📦 Prime add-on</div>' : ''}
          </span>
        </button>`;
    }).join('');
    out += '</div>';
  }
  return out || `<div class="empty"><span class="big">🔍</span>No service matches “${esc(query)}”.</div>`;
}

function openPicker() {
  state.sheetId = null;
  state.draft = null;
  state.pickerQuery = '';
  $('#sheet-root').innerHTML = `
    <div class="sheet-backdrop" data-action="close-sheet"></div>
    <div class="sheet" role="dialog" aria-label="Add a service">
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <span class="svc-main">
          <span class="svc-name">Add a service</span>
          <span class="cat">Pick what ${esc(viewerHome() ? `${viewerHome().name} home` : 'you')} signed up for</span>
        </span>
        <button class="icon-btn" data-action="close-sheet" aria-label="Close">${icon('x', 18)}</button>
      </div>
      <div class="picker-search">
        <div class="search-box">
          <span class="search-ic">${icon('search', 18)}</span>
          <input type="search" id="picker-search" placeholder="Search ${SERVICES.length} services…" autocomplete="off">
        </div>
      </div>
      <div class="sheet-body" id="picker-list">${pickerRows('')}</div>
    </div>`;
  const input = $('#picker-search');
  input.addEventListener('input', () => { $('#picker-list').innerHTML = pickerRows(input.value); });
  requestAnimationFrame(() => document.body.classList.add('sheet-open'));
}

// Picking a service: open this home's account if it already has one,
// otherwise a new account switched on and set to whoever's adding it.
function pickService(svcId) {
  const svc = svcById(svcId);
  if (!svc) return;
  const home = viewerHome();
  const mine = recordsFor(svcId).find((e) => e.sub.owned && home && householdOf(e.sub.owner)?.id === home.id);
  if (mine) {
    toast(`${home.short} already has ${svc.name} — opening it`);
    openSheet(mine.rid);
    return;
  }
  const base = state.subs[svcId];
  const rid = !base ? svcId : newRecordId(svcId);
  openSheet(rid, { owned: true, owner: viewerPerson() || home?.short || '' });
}

/* ───────────────────────────── Bottom sheet ───────────────────────────── */

function defaultDraft(svc) {
  return {
    owned: false,
    tierId: svc.tiers[0]?.id || null,
    cycle: 'monthly',
    customPrice: null,
    owner: viewerPerson() || viewerHome()?.short || '',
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

// id is a record id ("netflix", "netflix~lq3x9a"). A record id that isn't
// saved yet opens a blank sheet for that service.
function openSheet(id, { owned = false, owner = null } = {}) {
  const svc = svcById(serviceIdOf(id));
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
    : { ...defaultDraft(svc), owned, ...(owner != null ? { owner } : {}) };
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
  if (val('#f-billed') != null) d.billedVia = val('#f-billed');
  if (val('#f-login-user') != null) d.login.user = val('#f-login-user');
  if (val('#f-login-pass') != null) d.login.pass = val('#f-login-pass');
  if (val('#f-login-pin') != null) d.login.pin = val('#f-login-pin');
  if (val('#f-twofa') != null) d.twofa = val('#f-twofa');
  if (val('#f-notes') != null) d.notes = val('#f-notes');
  if (val('#f-renewal') != null) d.renewalDate = val('#f-renewal');
  if (val('#f-cancel-by') != null) d.cancelBy = val('#f-cancel-by');
  if (val('#f-perk') != null) d.perk = val('#f-perk');
  const addonBoxes = [...root.querySelectorAll('[data-addon-name]')];
  if (addonBoxes.length) {
    const svcNow = svcById(serviceIdOf(state.sheetId));
    d.addOns = addonBoxes.filter((b) => b.checked).map((b) => {
      const i = b.id.replace('f-addon-', '');
      const cat = (svcNow.addOns || []).find((a) => a.name === b.dataset.addonName) || {};
      const prev = (d.addOns || []).find((a) => a.name === b.dataset.addonName) || {};
      const priceRaw = val(`#f-addon-price-${i}`);
      const monthsRaw = val(`#f-addon-months-${i}`);
      return {
        name: b.dataset.addonName,
        monthly: priceRaw != null && priceRaw !== '' ? Number(priceRaw) : (prev.monthly ?? cat.monthly ?? null),
        months: monthsRaw != null && monthsRaw !== '' ? Math.min(12, Math.max(1, Number(monthsRaw))) : (prev.months ?? cat.months ?? 12),
      };
    });
  }
}

function renderSheet() {
  const svc = svcById(serviceIdOf(state.sheetId));
  const d = state.draft;
  if (!svc || !d) return;
  const cat = catById(svc.category);
  const existing = state.subs[state.sheetId];
  const siblings = recordsFor(svc.id).filter((e) => e.sub.owned);
  const isCopy = state.sheetId !== svc.id;
  const prevScroll = $('#sheet-root .sheet-body')?.scrollTop || 0;

  $('#sheet-root').innerHTML = `
    <div class="sheet-backdrop" data-action="close-sheet"></div>
    <div class="sheet" role="dialog" aria-label="${esc(svc.name)}">
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        ${logoTile(svc, 'lg')}
        <span class="svc-main">
          <span class="svc-name">${esc(svc.name)}</span>
          <span class="cat">${esc(cat?.name || '')}${svc.free ? ' · has a free tier' : ''}${d.owner ? ` · ${esc(accountName(d.owner))}` : ''}</span>
        </span>
        <button class="icon-btn" data-action="close-sheet" aria-label="Close">${icon('x', 18)}</button>
      </div>
      <div class="sheet-body">
        ${renderLoginsCard(svc, state.sheetId)}
        <div class="card ${siblings.length ? '' : 'mt-0'}">
          <div class="switch-row">
            <span>
              <div class="sw-label">${isCopy || siblings.length > 1 ? 'This account is active' : 'We subscribe to this'}</div>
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
        ${svc.free && !SHARING[svc.id] ? '' : renderSharingCard(svc, d)}
        ${renderPrimeCallout(svc, existing)}
        ${svc.notes ? `<p class="addon-note">${esc(svc.notes)}</p>` : ''}
        ${existing?.updatedAt && fmtWhen(existing.updatedAt) ? `
          <p class="meta-note">Last updated ${esc(fmtWhen(existing.updatedAt))}${existing.updatedBy ? ` by ${esc(existing.updatedBy)}` : ''}</p>` : ''}
        <p class="meta-note">Prices verified ${esc(PRICES_VERIFIED)}</p>
        ${existing && existing.owned && (!svc.free || SHARING[svc.id]) ? `
          <button class="btn ghost add-another" data-action="add-account" data-svc="${esc(svc.id)}">+ Another home has its own ${esc(svc.name)}</button>` : ''}
      </div>
      ${d.owned || existing || isCopy ? `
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

// Everyone's logins for a service, so anyone in the family can sign in.
// Channels bought through Prime don't have their own login — they point to
// that home's Prime Video login instead.
function loginLines(rid, sub, { notes = true } = {}) {
  const L = sub.login || {};
  const shown = state.revealed.has(rid);
  const line = (label, field, value, secret = false) => !value ? '' : `
    <div class="login-line">
      <span class="ll-label">${label}</span>
      <span class="ll-value ${secret && !shown ? 'masked' : ''}">${secret && !shown ? '••••••••' : esc(value)}</span>
      <span class="login-actions">
        ${secret ? `<button class="icon-btn" data-action="reveal-login" data-rid="${esc(rid)}" aria-label="${shown ? 'Hide' : 'Show'} password">${icon(shown ? 'eyeOff' : 'eye', 15)}</button>` : ''}
        <button class="icon-btn" data-action="copy-login" data-rid="${esc(rid)}" data-field="${field}" aria-label="Copy ${label.toLowerCase()}">${icon('copy', 15)}</button>
      </span>
    </div>`;
  const lines = [
    line('Username', 'user', L.user),
    line('Password', 'pass', L.pass, true),
    line('PIN', 'pin', L.pin, true),
  ].join('');
  const extra = [
    sub.twofa ? `<p class="ll-note">2-step codes: ${esc(sub.twofa)}</p>` : '',
    notes && sub.notes ? `<p class="ll-note">${esc(sub.notes)}</p>` : '',
  ].join('');
  return (lines || '<p class="ll-note muted-line">No login saved yet — tap Edit to add it.</p>') + extra;
}

// The Prime Video membership a channel rides on: same owner, else same home.
function primeFor(sub) {
  const primes = ownedEntries().filter((e) => e.svc.id === 'prime-video');
  const home = householdOf(sub.owner);
  return primes.find((p) => p.sub.owner === sub.owner)
    || primes.find((p) => home && householdOf(p.sub.owner)?.id === home.id)
    || null;
}

// How to watch a service bought as a Prime Video Channel. People tend to open
// the service's own app and sign up again — this says where it really lives.
function primeWatchSteps(svc, sub) {
  const whose = sub.owner ? `${sub.owner}’s` : 'the family';
  return `
    <ol class="watch-steps">
      <li>Open the <b>Prime Video</b> app — not the ${esc(svc.name)} app.</li>
      <li>Sign in with ${esc(whose)} Amazon login (below).</li>
      <li>Search for the show, or find ${esc(svc.name)} under Subscriptions.</li>
    </ol>
    <p class="ll-note">Don’t sign up inside the ${esc(svc.name)} app — that starts a second, separate subscription.</p>`;
}

// Button that opens (or starts) the Prime Video entry for this channel's owner.
function primeLoginButton(sub, prime) {
  if (prime) return `<button class="link-btn" data-action="open" data-id="${esc(prime.rid)}">Edit the Amazon login</button>`;
  return `<button class="link-btn" data-action="add-prime" data-owner="${esc(sub.owner || '')}">Add ${esc(sub.owner ? `${sub.owner}’s` : 'the')} Amazon login</button>`;
}

function renderLoginsCard(svc, currentRid) {
  const accounts = recordsFor(svc.id).filter((e) => e.sub.owned);
  if (!accounts.length) return '';
  const blocks = accounts.map((e) => {
    const home = householdOf(e.sub.owner);
    const head = `
      <div class="la-head">
        <span><b>${esc(e.sub.owner ? accountName(e.sub.owner) : 'No owner set')}</b>${home ? `<small>${esc(home.short)}</small>` : ''}</span>
        ${e.rid === currentRid ? '<span class="badge annual">open below</span>'
          : `<button class="link-btn" data-action="open" data-id="${esc(e.rid)}">Edit</button>`}
      </div>`;
    if (e.sub.billedVia === 'prime-channel') {
      const prime = primeFor(e.sub);
      return `<div class="login-acct">${head}
        <p class="ll-note"><b>Part of ${esc(e.sub.owner ? `${e.sub.owner}’s` : 'the family')} Amazon Prime</b> — there’s no separate ${esc(svc.name)} login.</p>
        ${primeWatchSteps(svc, e.sub)}
        <div class="amazon-login">
          <div class="al-head">Amazon login${prime && prime.sub.owner ? ` · ${esc(prime.sub.owner)}` : ''}</div>
          ${prime ? loginLines(prime.rid, prime.sub, { notes: false }).replace('No login saved yet — tap Edit to add it.', 'Not saved yet.') : '<p class="ll-note muted-line">Not saved yet.</p>'}
          ${primeLoginButton(e.sub, prime)}
        </div>
      </div>`;
    }
    return `<div class="login-acct">${head}${loginLines(e.rid, e.sub)}</div>`;
  }).join('');
  return `
    <div class="card mt-0 logins-card">
      <div class="section-title mt-0" style="margin:0 0 0.3rem"><span>${accounts.length > 1 ? `Everyone’s logins · ${accounts.length}` : 'Login'}</span></div>
      ${blocks}
    </div>`;
}

// Paid add-ons on this account (e.g. Sunday Ticket on YouTube TV): tick the
// ones you pay for, with what you pay and how many months a year it charges.
function renderAddOnFields(svc, d) {
  const catalog = (svc.addOns || []).filter((a) => a.name);
  if (!catalog.length) return '';
  const mine = Array.isArray(d.addOns) ? d.addOns : [];
  return `
    <div class="field">
      <label>Add-ons we pay for</label>
      ${catalog.map((a, i) => {
        const have = mine.find((m) => m.name === a.name);
        return `
        <div class="addon-row">
          <label class="addon-check">
            <input type="checkbox" id="f-addon-${i}" data-addon-name="${esc(a.name)}" ${have ? 'checked' : ''}>
            <span>${esc(a.name)}${a.notes ? `<small>${esc(a.notes)}</small>` : ''}</span>
          </label>
          ${have ? `
            <div class="addon-price">
              <input type="number" inputmode="decimal" step="0.01" min="0" id="f-addon-price-${i}" value="${esc(have.monthly ?? a.monthly ?? '')}" placeholder="${esc(a.monthly ?? '0.00')}" aria-label="${esc(a.name)} per month">
              <span>/mo ×</span>
              <input type="number" inputmode="numeric" step="1" min="1" max="12" id="f-addon-months-${i}" value="${esc(have.months ?? a.months ?? 12)}" aria-label="months a year">
              <span>months a year</span>
            </div>` : ''}
        </div>`;
      }).join('')}
    </div>`;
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

  const memberOpts = (sel) => ['', ...ownerOptions(sel)].map((m) =>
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
      ${renderAddOnFields(svc, d)}
    </div>

    ${svc.perks ? `
      <div class="card">
        <div class="field mt-0">
          <label>${esc(svc.perks.label)}</label>
          <select id="f-perk">
            <option value="" ${d.perk ? '' : 'selected'}>Not set / don’t know</option>
            ${svc.perks.choices.map((c) => `<option value="${esc(c.id)}" ${d.perk === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
          </select>
          <div class="hint">${esc(svc.perks.note)} The Save tab uses this to spot what it already covers.</div>
        </div>
      </div>` : ''}

    <div class="card">
      <div class="section-title mt-0" style="margin:0 0 0.2rem">Whose is it</div>
      <div class="field">
        <label>Account owner</label>
        <select id="f-owner">${memberOpts(d.owner)}</select>
        <div class="hint">Whose login it is. The Save tab uses this to tell which home it’s in.</div>
      </div>
      <div class="field">
        <label>Billed through</label>
        <select id="f-billed">
          ${BILLING_ROUTES.map(([v, l]) => `<option value="${v}" ${v === d.billedVia ? 'selected' : ''}>${esc(l)}</option>`).join('')}
        </select>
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

    ${d.billedVia === 'prime-channel' ? `
    <div class="card">
      <div class="section-title mt-0" style="margin:0 0 0.2rem">Login info</div>
      <p class="ll-note" style="margin-top:0.3rem">No separate login — this is part of ${esc(d.owner ? `${d.owner}’s` : 'the family')} Amazon Prime.
        The Amazon login is kept once, on Prime Video. ${primeLoginButton(d, primeFor(d))}</p>
      <div class="field">
        <label>Notes</label>
        <textarea id="f-notes" placeholder="Which profile to use, quirks, etc.">${esc(d.notes)}</textarea>
      </div>
    </div>` : `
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
    </div>`}`;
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
            <span class="t-name">${esc(e.svc.name)}<span class="t-notes">${esc(e.sub.owner || '')}${e.sub.renewalDate ? ` · renews ${esc(fmtDate(nextCharge(e.sub.renewalDate, e.sub.cycle)))}` : ''}</span></span>
            <span class="t-price">${fmtMoney(monthlyCost(e.svc, e.sub))}<small>/mo</small></span>
          </li>`).join('')}
      </ul>
      <p class="hint" style="margin:0.5rem 0 0">Channels add ${fmtMoney(total)}/mo on top of Prime itself.</p>
    </div>`;
}

function renderSharingCard(svc, d) {
  const share = sharingFor(svc, d);
  const direct = sharingFor(svc);
  const primeFix = !share.viaPrime && svc.primeChannel && direct.level !== 'open';
  return `
    <div class="card share-card">
      <div class="save-head"><b>Sharing between homes</b>${shareBadge(share, { all: true })}</div>
      <p>${esc(share.note)}</p>
      ${share.viaPrime && direct.level !== 'open' ? `<p class="muted-line">Bought direct instead: ${esc(direct.note)}</p>` : ''}
      ${primeFix ? `<p class="muted-line">Through Prime Video Channels (${fmtMoney(svc.primeChannel.monthly)}/mo) there’s no home check.</p>` : ''}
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
  const svc = svcById(serviceIdOf(state.sheetId));
  if (!svc || !state.draft) return;
  captureSheetInputs();
  const d = state.draft;

  if (d.customPrice != null && (isNaN(Number(d.customPrice)) || Number(d.customPrice) < 0)) {
    toast('That price doesn’t look right');
    return;
  }
  // Another home's copy that's switched off has nothing to keep — remove it.
  if (!d.owned && state.sheetId !== svc.id) {
    try {
      if (state.subs[state.sheetId]) await state.store.deleteSubscription(state.sheetId);
      toast(`${svc.name} account removed`);
      closeSheet();
    } catch (err) {
      console.error(err);
      toast('Save failed — check your connection');
    }
    return;
  }

  const record = {
    owned: !!d.owned,
    tierId: d.tierId || (svc.tiers[0]?.id ?? null),
    cycle: d.cycle === 'annual' ? 'annual' : 'monthly',
    customPrice: d.customPrice == null || d.customPrice === '' ? null : Number(d.customPrice),
    owner: d.owner || '',
    payer: d.payer || '',   // legacy field, no longer shown — kept as saved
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
    ...(svc.perks ? { perk: d.perk || '' } : {}),
    addOns: Array.isArray(d.addOns) ? d.addOns.filter((a) => a && a.name) : [],
    // Keep the importTag stamp so a one-time catch-up never overwrites this edit.
    ...(d.importTag ? { importTag: d.importTag } : {}),
  };

  try {
    await state.store.saveSubscription(state.sheetId, record);
    toast(record.owned ? `${svc.name} saved` : `${svc.name} marked as not ours`);
    closeSheet();
  } catch (err) {
    console.error(err);
    toast('Save failed — check your connection');
  }
}

async function deleteSheetRecord() {
  const svc = svcById(serviceIdOf(state.sheetId));
  if (!svc) return;
  if (!confirm(`Delete everything saved for ${svc.name} (including login info)?`)) return;
  try {
    await state.store.deleteSubscription(state.sheetId);
    toast(`${svc.name} info deleted`);
    closeSheet();
  } catch (err) {
    console.error(err);
    toast('Delete failed — check your connection');
  }
}

/* ───────────────────────────── Event wiring ───────────────────────────── */

// BJ moves (or adds) someone to a home. Saves the whole home list.
async function moveToHome(name, homeId) {
  const target = HOUSEHOLDS.find((h) => h.id === homeId);
  if (!target || !name) return;
  const homes = HOUSEHOLDS.map((h) => ({
    id: h.id,
    members: h.id === homeId
      ? [...h.members.filter((m) => m !== name), name]
      : h.members.filter((m) => m !== name),
  }));
  try {
    await state.store.saveHomes(homes);
    toast(`${name} → ${homeLabel(homes.find((h) => h.id === homeId).members)}`);
  } catch (err) {
    console.error(err);
    toast(err.message || 'Could not save');
  }
}

function attachTabHandlers() {
  const search = $('#search-input');
  if (search) {
    search.addEventListener('input', () => {
      state.query = search.value;
      const results = $('#all-results');
      if (results) results.innerHTML = renderAllResults();
    });
  }
  document.querySelectorAll('[data-person-for]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      try { await state.store.setPerson(sel.dataset.personFor, sel.value); toast('Saved'); }
      catch (err) { console.error(err); toast(err.message || 'Could not save'); }
    });
  });
  document.querySelectorAll('[data-home-for]').forEach((sel) => {
    sel.addEventListener('change', () => moveToHome(sel.dataset.homeFor, sel.value));
  });
  const personForm = $('#add-person-form');
  if (personForm) {
    personForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = ($('#new-person')?.value || '').trim().replace(/\s+/g, ' ');
      const name = raw.charAt(0).toUpperCase() + raw.slice(1);
      if (!name) return;
      if (FAMILY.some((n) => n.toLowerCase() === name.toLowerCase())) { toast(`${name} is already in the family`); return; }
      moveToHome(name, $('#new-person-home')?.value);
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
        toast(`${email} is approved`);
        form.reset();
      } catch (err) {
        console.error(err);
        toast(err.message || 'Could not add that email');
      }
    });
  }
}

function attachSheetHandlers(svc) {
  document.querySelectorAll('#sheet-root [data-addon-name]').forEach((box) => {
    box.addEventListener('change', () => { captureSheetInputs(); renderSheet(); });
  });
  const billed = $('#f-billed');
  if (billed) {
    billed.addEventListener('change', () => {
      captureSheetInputs();
      renderSheet();
    });
  }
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

    case 'add-prime': {
      // Start the Prime Video entry for whoever's Prime this channel is on.
      const taken = state.subs['prime-video'];
      const id = taken && taken.owned ? newRecordId('prime-video') : 'prime-video';
      openSheet(id, { owned: true, owner: btn.dataset.owner || '' });
      break;
    }

    case 'add-account':
      openSheet(newRecordId(btn.dataset.svc), { owned: true });
      break;

    case 'open-picker':
      openPicker();
      break;

    case 'pick-service':
      pickService(btn.dataset.svc);
      break;

    case 'close-sheet':
      closeSheet();
      break;

    case 'pick-tier': {
      captureSheetInputs();
      state.draft.tierId = btn.dataset.tier;
      const svc = svcById(serviceIdOf(state.sheetId));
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


    case 'ack-prices': {
      const drifted = priceAlerts(ownedEntries());
      btn.disabled = true;
      try {
        for (const a of drifted) {
          await state.store.saveSubscription(a.rid, {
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

    case 'reveal-login': {
      captureSheetInputs();
      const rid = btn.dataset.rid;
      if (state.revealed.has(rid)) state.revealed.delete(rid); else state.revealed.add(rid);
      renderSheet();
      break;
    }

    case 'copy-login': {
      const sub = state.subs[btn.dataset.rid];
      const value = sub && sub.login ? sub.login[btn.dataset.field] : '';
      const label = { user: 'Username', pass: 'Password', pin: 'PIN' }[btn.dataset.field] || 'Text';
      if (value) copyText(value, label); else toast('Nothing to copy yet');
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

    case 'set-home':
      state.homeChoice = btn.dataset.home;
      state.homePickerOpen = false;
      try { localStorage.setItem(HOME_KEY, state.homeChoice); } catch {}
      render();
      break;

    case 'toggle-home-picker':
      state.homePickerOpen = !state.homePickerOpen;
      render();
      break;

    case 'approve-request': {
      btn.disabled = true;
      try { await state.store.approveRequest(btn.dataset.email, btn.dataset.name, btn.dataset.person); toast(`${btn.dataset.name || btn.dataset.email} can get in now`); }
      catch (err) { console.error(err); toast(err.message || 'Could not approve'); btn.disabled = false; }
      break;
    }

    case 'deny-request': {
      if (!confirm(`Turn down ${btn.dataset.email}? They won't get in unless you approve them later.`)) break;
      try { await state.store.denyRequest(btn.dataset.email); toast('Turned down'); }
      catch (err) { console.error(err); toast(err.message || 'Could not turn that down'); }
      break;
    }

    case 'clear-request': {
      try { await state.store.clearRequest(btn.dataset.email); }
      catch (err) { console.error(err); toast(err.message || 'Could not clear that'); }
      break;
    }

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

const demo = (fields) => ({
  owned: true, cycle: 'monthly', customPrice: null, billedVia: 'direct',
  renewalDate: '', rotating: false, cancelBy: '', priceSnapshot: null,
  login: { user: '', pass: '', pin: '' }, twofa: '', notes: '',
  ...fields,
});

const DEMO_SUBS = {
  'netflix': demo({
    tierId: 'standard', owner: 'BJ', renewalDate: demoDay(3),
    priceSnapshot: 17.99, // deliberately stale so the price watcher has something to say
    login: { user: 'layherfam@gmail.com', pass: 'example123', pin: '' },
  }),
  'netflix~demo2': demo({ tierId: 'ads', owner: 'Danny & Nicki', priceSnapshot: 8.99 }),
  'prime-video': demo({
    tierId: 'prime-annual', cycle: 'annual', owner: 'BJ', renewalDate: demoDay(52), priceSnapshot: 139,
    login: { user: 'bj@example.com', pass: 'example123', pin: '' },
    twofa: 'Codes text to BJ’s phone', notes: 'The family hub — every channel rides on this login',
  }),
  'hbo-max': demo({
    tierId: 'standard', owner: 'BJ', billedVia: 'prime-channel', renewalDate: demoDay(6), priceSnapshot: 18.49,
    notes: 'Watch through the Prime Video app',
  }),
  'hbo-max~demo2': demo({ tierId: 'standard', owner: 'Danny', renewalDate: demoDay(12), priceSnapshot: 18.49 }),
  'paramount-plus': demo({ tierId: 'premium', owner: 'BJ', billedVia: 'prime-channel', renewalDate: demoDay(9), priceSnapshot: 13.99 }),
  'apple-tv': demo({ tierId: 'monthly', owner: 'BJ', billedVia: 'prime-channel', customPrice: 14.99, priceSnapshot: 14.99 }),
  'peacock': demo({ tierId: 'premium-plus', owner: 'Matt', renewalDate: demoDay(15), priceSnapshot: 19.99 }),
  'disney-plus': demo({ tierId: 'basic', owner: 'Tabitha', renewalDate: demoDay(11), priceSnapshot: 12.49 }),
  'hulu': demo({ tierId: 'ads', owner: 'Tabitha', priceSnapshot: 12.49 }),
  'youtube-tv': demo({ tierId: 'base', owner: 'Matt', billedVia: 'google', renewalDate: demoDay(1), priceSnapshot: 82.99 }),
  'hulu-live': demo({ tierId: 'ads', owner: 'Jerry & Patty', priceSnapshot: 99.99 }),
  'espn': demo({ tierId: 'select', owner: 'Amanda', priceSnapshot: 13.99 }),
  'amc-plus': demo({ tierId: 'ad-free', owner: 'Nicki', renewalDate: demoDay(18), priceSnapshot: 10.99 }),
  'starz': demo({
    tierId: 'monthly', owner: 'Patty', customPrice: 2.99, renewalDate: demoDay(20),
    rotating: true, cancelBy: demoDay(4), priceSnapshot: 11.99,
    notes: 'On a promo rate — cancel before it jumps to full price',
  }),
};

async function main() {
  const params = new URLSearchParams(location.search);
  const wantedTab = params.get('tab');
  if (['ours', 'save', 'all', 'family', 'admin'].includes(wantedTab)) state.tab = wantedTab;
  // Set before the store starts pushing updates so onSubs honors it.
  state.demo = params.get('demo') === '1';
  // ?demo=1&admin=1 shows the Admin tab with sample people (sample data only).
  state.adminPreview = state.demo && params.get('admin') === '1';
  try { state.homeChoice = localStorage.getItem(HOME_KEY); } catch {}
  // ?preview=1 (and ?demo=1) stay in the local sandbox: no sign-in, no reads or
  // writes against the family's Firestore data. Handy for a demo or a poke-around.
  const preview = state.demo || params.get('preview') === '1';
  state.store = await createStore({
    onAuth(user) { state.user = user; },
    onMe(entry) { state.me = entry || null; },
    onHomes(saved) {
      if (applyHomes(saved) && !state.sheetId) render();
    },
    onAccess(access) {
      state.access = access;
      render();
    },
    onSubs(raw) {
      // Old spellings in saved owners map onto today's names (fixed on next save).
      const subs = Object.fromEntries(Object.entries(raw).map(([id, sub]) =>
        [id, sub && sub.owner ? { ...sub, owner: fixNames(sub.owner) } : sub]));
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
      if (state.tab === 'admin' && !state.sheetId) render();
    },
    onRequests(list) {
      state.requests = list;
      if (!state.sheetId) render();   // the Admin tab badge counts these
    },
    onRequestStatus(status) {
      state.requestStatus = status;
      if (state.access === 'pending') render();
    },
  }, { preview });
  state.mode = state.store.mode;
  if (state.mode !== 'local') state.demo = false;   // real data always wins
  if (state.demo) state.subs = { ...DEMO_SUBS, ...state.subs };
  if (state.adminPreview) {
    state.requests = [
      { id: 'cousin.eddie@example.com', name: 'Cousin Eddie', photo: '', status: 'pending', requestedAt: Date.now() - 3600e3 },
      { id: 'random.person@example.com', name: '', photo: '', status: 'denied', requestedAt: Date.now() - 86400e3 },
    ];
    state.allowlist = [
      { email: 'ben.layher@gmail.com', name: 'BJ' },
      { email: 'family.member@example.com', name: 'A family member' },
    ];
  }
  if (state.store.warning) toast(state.store.warning);
  render();

  // Deep link straight to one service's sheet, e.g. ...?svc=netflix
  const deepLink = params.get('svc');
  if (deepLink && svcById(serviceIdOf(deepLink))) setTimeout(() => openSheet(deepLink), 50);
}

main();

// Offline shell + add-to-home-screen support (skipped during local dev).
if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW registration failed', err));
  });
}

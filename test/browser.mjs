// End-to-end checks for the interactive bits: saving a service, renewal dates,
// rotation, the price watcher, the Save tab, another home's account, and the
// Family tab.
//
// These need a browser and the dev server:
//   npm install --no-save playwright-core
//   (cd public && python3 -m http.server 8899) &
//   node test/browser.mjs
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL || 'http://localhost:8899';
// Use a preinstalled Chromium when one is pinned, else whatever Playwright finds.
const executablePath = process.env.CHROMIUM_PATH || undefined;
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

let failures = 0;
const ok = (label, cond, extra = '') => {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  → ' + extra : ''}`);
};

// ── 1. Fresh state: mark a service as ours, set renewal, save ──
await page.goto(`${BASE}/?preview=1&svc=hulu`, { waitUntil: 'networkidle' });
await page.waitForSelector('.sheet');

await page.click('#f-owned');
await page.waitForSelector('#f-renewal');
ok('owned switch reveals the owned form', await page.isVisible('#f-renewal'));

await page.selectOption('#f-owner', 'Nicki');
ok('no who-pays field on the sheet', (await page.$('#f-payer')) === null);
ok('sheet explains sharing between homes', (await page.textContent('.share-card')).includes('Sharing between homes'));
await page.fill('#f-renewal', '2026-09-02');
ok('no watcher picker on the sheet', (await page.$('.wchip')) === null);

await page.fill('#f-login-user', 'nicki@example.com');
await page.click('[data-action="save-sub"]');
await page.waitForTimeout(500);

const saved = await page.evaluate(() =>
  JSON.parse(localStorage.getItem('layher-streaming/subscriptions'))?.hulu);
ok('save persists renewal date', saved?.renewalDate === '2026-09-02', saved?.renewalDate);
ok('save stamps priceSnapshot', saved?.priceSnapshot === 12.49, String(saved?.priceSnapshot));
ok('save keeps login', saved?.login?.user === 'nicki@example.com');

// ── 2. Home tab reflects the new sub ──
await page.click('[data-action="tab"][data-tab="ours"]');
await page.waitForTimeout(300);
ok('with no home known, Ours asks which home is yours', (await page.textContent('#tab-content')).includes('Which home is yours?'));
await page.click('[data-action="set-home"][data-home="danny-nicki"]');
await page.waitForTimeout(300);
ok('Ours is labeled with the chosen home', (await page.textContent('.summary-label')).includes('Danny & Nicki’s streaming'));
const chargeNames = await page.$$eval('.charge-list .ch-main b', (els) => els.map((e) => e.textContent));
ok('renewal shows under Charging soon', chargeNames.includes('Hulu'), chargeNames.join(','));

// ── 3. Rotation flow ──
await page.goto(`${BASE}/?preview=1&svc=hulu`, { waitUntil: 'networkidle' });
await page.waitForSelector('#f-rotating');
await page.click('#f-rotating');
await page.waitForSelector('#f-cancel-by');
ok('rotating switch reveals cancel-by', await page.isVisible('#f-cancel-by'));
await page.fill('#f-cancel-by', '2026-08-26');
await page.click('[data-action="save-sub"]');
await page.waitForTimeout(500);
const rotated = await page.evaluate(() =>
  JSON.parse(localStorage.getItem('layher-streaming/subscriptions'))?.hulu);
ok('rotation persists', rotated?.rotating === true && rotated?.cancelBy === '2026-08-26');
const rotateRows = await page.$$eval('.rotate-card .tip-list li', (els) => els.map((e) => e.textContent.trim()));
ok('rotation watch card lists it', rotateRows.some((r) => r.includes('Hulu')), rotateRows.join(' | '));

// ── 4. Sheet keeps its scroll position across re-renders ──
await page.goto(`${BASE}/?preview=1&svc=hulu`, { waitUntil: 'networkidle' });
await page.waitForSelector('.sheet-body');
await page.evaluate(() => { document.querySelector('.sheet-body').scrollTop = 300; });
await page.$eval('[data-action="pick-cycle"][data-cycle="annual"]', (el) => el.click());   // re-render without scrolling
await page.waitForTimeout(200);
const scrollTop = await page.evaluate(() => document.querySelector('.sheet-body').scrollTop);
ok('sheet holds scroll position', scrollTop > 100, 'scrollTop=' + scrollTop);

// ── 5. Price-drift alert + acknowledge ──
await page.goto(`${BASE}/?preview=1`, { waitUntil: 'domcontentloaded' });
await page.evaluate(() => localStorage.clear());
await page.goto(`${BASE}/?demo=1`, { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
const alertText = await page.$eval('.alert-card', (e) => e.textContent).catch(() => '');
ok('price alert fires on stale snapshot', alertText.includes('Netflix'), alertText.slice(0, 60).replace(/\s+/g, ' '));
await page.click('[data-action="ack-prices"]');
await page.waitForTimeout(600);
const alertGone = (await page.$('.alert-card')) === null;
ok('acknowledging clears the alert', alertGone);
const snap = await page.evaluate(() =>
  JSON.parse(localStorage.getItem('layher-streaming/subscriptions'))?.netflix?.priceSnapshot);
ok('acknowledge rewrites the snapshot', snap === 19.99, String(snap));

// ── 6. No fair-share leftovers on the home tab ──
await page.click('[data-action="tab"][data-tab="ours"]');
await page.waitForTimeout(300);
const oursText = await page.textContent('#tab-content');
ok('home tab never says who pays', !/\bpays\b|who pays/i.test(oursText), (oursText.match(/.{0,20}\bpays\b.{0,20}/) || [''])[0]);
const oursRows = await page.$$eval('#tab-content .svc-row', (els) => els.map((e) => e.querySelector('.svc-sub')?.textContent || ''));
ok('Ours shows only BJ & Tabitha’s accounts', oursRows.length > 0 && oursRows.every((t) => /BJ’s|Tabitha’s/.test(t) || t === ''), oursRows.join(' | '));
ok('Ours does not show other homes’ accounts', !/Danny’s|Matt’s|Patty’s|Jerry/.test(oursText));
await page.click('[data-action="toggle-home-picker"]');
await page.click('[data-action="set-home"][data-home="matt-payton"]');
await page.waitForTimeout(300);
const mattText = await page.textContent('#tab-content');
ok('switching homes shows that home instead', mattText.includes('Matt & Payton’s streaming') && mattText.includes('YouTube TV') && !mattText.includes('Prime Video'));
await page.evaluate(() => localStorage.removeItem('layher-streaming/home'));
await page.goto(`${BASE}/?demo=1`, { waitUntil: 'networkidle' });
ok('home tab links to the Save tab', (await page.$('.save-teaser')) !== null);

// ── 7. Save tab finds the demo's doubles ──
await page.click('[data-action="tab"][data-tab="save"]');
await page.waitForTimeout(300);
const saveText = (await page.textContent('#tab-content')).replace(/\s+/g, ' ');
ok('save total adds up', saveText.includes('$56'), saveText.slice(0, 120));
const heroText = (await page.textContent('.summary-card')).replace(/\s+/g, ' ');
ok('Save tab hero leads with the whole family’s total', /^ ?Family streaming total \$[\d,.]+\/mo/.test(heroText), heroText.slice(0, 80));
ok('…with what could be saved under it', /Could save up to ?\$56\/mo/.test(heroText));
const owned = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('layher-streaming/subscriptions')) || {}).length);
const gridRows = await page.$$eval('#tab-content .save-item .grid-name b', (els) => els.map((e) => e.textContent));
ok('every service the family has gets a row', gridRows.length >= 12 && new Set(gridRows).size === gridRows.length, gridRows.join(', '));
ok('HBO Max paid twice is flagged', /Consolidate.*HBO Max up to \$18\.49\/mo.*2 separate accounts: BJ and Danny/.test(saveText));
ok('the app never tells anyone whose account to keep or cancel', !/\bKeep\b|can cancel|\bCancel\b/.test(saveText), (saveText.match(/.{30}(Keep|[Cc]ancel).{30}/) || [''])[0]);
ok('ESPN inside Hulu + Live TV is flagged', saveText.includes('Hulu + Live TV already comes with Hulu, Disney+ and ESPN Select. The separate ESPN'));
ok('Disney+ and Hulu priced as the Duo', saveText.includes('Disney+ & Hulu Duo (with ads)'));
ok('Netflix listed under each home needs its own', /Each home needs its own.*Netflix/.test(saveText));
ok('rows show which homes have it', (await page.$$('#tab-content .home-chip.has')).length > 0);
void owned;
ok('Prime stream gauge shows 4 lit', (await page.$$('.stream-bar .seg.on')).length === 4);
ok('each card gives the stream rule', saveText.includes('Streams at once: 2 at once. Extra Members get their own 1 screen.'));
ok('merged accounts say how many homes would share the streams', /HBO Max.*If merged, 2 homes would share them/.test(saveText));
ok('no Admin tab for anyone but BJ', (await page.$('[data-action="tab"][data-tab="admin"]')) === null);

// ── 8. Family tab: one card per home ──
await page.click('[data-action="tab"][data-tab="family"]');
await page.waitForTimeout(300);
const cards = await page.$$eval('.member-card', (els) => els.length);
ok('family tab lists the 4 homes', cards === 4, 'cards=' + cards);
const famText = await page.textContent('#tab-content');
ok('Mom & Dad’s home is labeled with Amanda in it', famText.includes('Jerry, Patty & Amanda’s'));
ok('settle-up is gone', (await page.$('.settle-row')) === null && !famText.includes('Settle up'));
ok('family tab no longer manages who gets in', !famText.includes('Who can open') && (await page.$('#add-email-form')) === null);

// ── 8b. Admin tab (sample data) ──
await page.goto(`${BASE}/?demo=1&admin=1&tab=admin`, { waitUntil: 'networkidle' });
await page.waitForTimeout(300);
const adminText = (await page.textContent('#tab-content')).replace(/\s+/g, ' ');
ok('admin tab lists people waiting, with approve and deny', /Waiting for you ?1.*Cousin Eddie.*Approve.*Deny/.test(adminText), adminText.slice(0, 120));
ok('admin tab shows who can open the app', /Who can open the app ?2.*BJ.*You/.test(adminText));
ok('admin tab badge counts who is waiting', (await page.textContent('[data-tab="admin"] .nav-dot')) === '1');
ok('each approved login can be matched to a person', (await page.$$('[data-person-for]')).length === 2);
await page.selectOption('[data-home-for="Amanda"]', 'bj-tabitha');
await page.waitForTimeout(400);
const movedText = (await page.textContent('#tab-content')).replace(/\s+/g, ' ');
ok('BJ can move someone to another home, and labels follow', movedText.includes('BJ, Tabitha & Amanda') && movedText.includes('Jerry & Patty'));
await page.fill('#new-person', 'baby');
await page.selectOption('#new-person-home', 'matt-payton');
await page.click('#add-person-form button[type="submit"]');
await page.waitForTimeout(400);
ok('BJ can add someone to a home', (await page.textContent('#tab-content')).includes('Matt, Payton & Baby'));

// ── 9. A second home's account of the same service ──
await page.goto(`${BASE}/?preview=1`, { waitUntil: 'domcontentloaded' });
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('layher-streaming/home', 'bj-tabitha'); });
await page.goto(`${BASE}/?preview=1&svc=netflix`, { waitUntil: 'networkidle' });
await page.waitForSelector('#f-owned');
await page.click('#f-owned');
await page.selectOption('#f-owner', 'BJ');
await page.click('[data-action="save-sub"]');
await page.waitForTimeout(500);
await page.click('[data-action="tab"][data-tab="ours"]');
await page.click('[data-action="open"][data-id="netflix"]');
await page.waitForSelector('[data-action="add-account"]');
await page.click('[data-action="add-account"]');
await page.waitForSelector('#f-owner');
await page.selectOption('#f-owner', 'Danny & Nicki');
await page.click('[data-action="save-sub"]');
await page.waitForTimeout(500);
const keys = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('layher-streaming/subscriptions')) || {}));
ok('second account saves under its own id', keys.includes('netflix') && keys.some((k) => k.startsWith('netflix~')), keys.join(','));
const rows = await page.$$eval('.svc-row .nm', (els) => els.map((e) => e.textContent).filter((t) => t === 'Netflix'));
ok('Ours lists only this home’s Netflix', rows.length === 1, 'rows=' + rows.length);
await page.click('[data-action="tab"][data-tab="family"]');
await page.waitForTimeout(300);
const fam = (await page.textContent('#tab-content')).replace(/\s+/g, ' ');
ok('Family tab shows the other home’s Netflix', /Danny & Nicki’s.*Netflix/.test(fam));

// ── 10. All Services: the family's first; opening one shows everyone's logins ──
await page.evaluate(() => {
  const subs = JSON.parse(localStorage.getItem('layher-streaming/subscriptions'));
  const other = Object.keys(subs).find((k) => k.startsWith('netflix~'));
  subs.netflix.login = { user: 'bj@example.com', pass: 'bj-secret', pin: '' };
  subs[other].login = { user: 'danny@example.com', pass: 'dn-secret', pin: '1234' };
  localStorage.setItem('layher-streaming/subscriptions', JSON.stringify(subs));
});
await page.goto(`${BASE}/?preview=1&tab=all`, { waitUntil: 'networkidle' });
const firstSection = await page.textContent('#all-results .section-title');
ok('All Services starts with what the family has', firstSection.includes('The family has these'), firstSection);
const familyNames = await page.$$eval('#all-results .svc-list', (lists) => [...lists[0].querySelectorAll('.nm')].map((e) => e.textContent));
ok('the family section lists Netflix once', familyNames.filter((n) => n === 'Netflix').length === 1, familyNames.join(','));
const catalogNetflix = await page.$$eval('#all-results .svc-list', (lists) => lists.slice(1).flatMap((l) => [...l.querySelectorAll('.nm')]).filter((e) => e.textContent === 'Netflix').length);
ok('the catalog below doesn’t repeat it', catalogNetflix === 0);
await page.click('#all-results .svc-list [data-action="open"]');
await page.waitForSelector('.logins-card');
const loginsText = (await page.textContent('.logins-card')).replace(/\s+/g, ' ');
ok('opening it shows everyone’s logins', /Everyone’s logins · 2/.test(loginsText) && loginsText.includes('bj@example.com') && loginsText.includes('danny@example.com'), loginsText.slice(0, 160));
ok('passwords stay hidden until tapped', !loginsText.includes('bj-secret') && !loginsText.includes('dn-secret'));
await page.click('.logins-card [data-action="reveal-login"]');
await page.waitForTimeout(200);
ok('tapping the eye shows that password', (await page.textContent('.logins-card')).includes('bj-secret'));

// ── 11. A Prime channel explains how to watch it and shows the Amazon login ──
await page.goto(`${BASE}/?preview=1`, { waitUntil: 'networkidle' });
await page.evaluate(async () => {
  const I = await import('/imports.js');
  const saved = {};
  await I.applyImports({ async saveSubscription(id, r) { saved[id] = r; } }, {}, '2026-12-02');
  const bjPrime = Object.keys(saved).find((k) => k.startsWith('prime-video') && saved[k].owner === 'BJ');
  saved[bjPrime].login = { user: 'bj-amazon@example.com', pass: 'amz-secret', pin: '' };
  localStorage.clear();
  localStorage.setItem('layher-streaming/subscriptions', JSON.stringify(saved));
  localStorage.setItem('layher-streaming/home', 'bj-tabitha');
});
await page.goto(`${BASE}/?preview=1&svc=apple-tv`, { waitUntil: 'networkidle' });
await page.waitForSelector('.logins-card');
const chan = (await page.textContent('.logins-card')).replace(/\s+/g, ' ');
ok('Prime channel says to use the Prime Video app, not its own', chan.includes('Open the Prime Video app — not the Apple TV app'), chan.slice(0, 200));
ok('…warns against signing up again in the other app', chan.includes('starts a second, separate subscription'));
ok('…and shows BJ’s Amazon login instead of a separate one', chan.includes('bj-amazon@example.com') && !chan.includes('amz-secret'));
ok('the Prime channel’s own form asks for no username or password', (await page.$('#f-login-user')) === null && (await page.$('#f-login-pass')) === null);

// ── 12. The + on Ours adds a new service for this home ──
await page.goto(`${BASE}/?preview=1&tab=ours`, { waitUntil: 'networkidle' });
ok('Ours has a + button', (await page.$('.fab[data-action="open-picker"]')) !== null);
await page.click('.fab');
await page.waitForSelector('#picker-search');
await page.fill('#picker-search', 'shudder');
await page.waitForTimeout(200);
const pickNames = await page.$$eval('#picker-list .nm', (els) => els.map((e) => e.textContent));
ok('the picker searches every service', pickNames.length === 1 && pickNames[0] === 'Shudder', pickNames.join(','));
await page.click('[data-action="pick-service"][data-svc="shudder"]');
await page.waitForSelector('#f-owner');
ok('picking one opens its setup already switched on', await page.isChecked('#f-owned'));
ok('…and set to this home', (await page.$eval('#f-owner', (el) => el.value)) === 'BJ & Tabitha');
await page.click('[data-action="save-sub"]');
await page.waitForTimeout(600);
const oursNow = await page.textContent('#tab-content');
ok('the new service shows on Ours right away', oursNow.includes('Shudder'));
await page.click('.fab');
await page.waitForSelector('#picker-search');
await page.click('[data-action="pick-service"][data-svc="shudder"]');
await page.waitForSelector('.sheet .svc-name');
const reopened = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('layher-streaming/subscriptions'))).filter((k) => k.startsWith('shudder')).length);
ok('picking something this home already has opens it instead of a duplicate', reopened === 1, String(reopened));

// ── 13. Paid add-ons: Sunday Ticket on BJ's YouTube TV ──
await page.goto(`${BASE}/?preview=1&tab=ours`, { waitUntil: 'networkidle' });
const ytRow = await page.$$eval('#tab-content .svc-row', (rows) => rows.map((r) => r.textContent.replace(/\s+/g, ' ')).find((t) => t.includes('YouTube TV')) || '');
ok('Ours shows the add-on on the account', ytRow.includes('+ NFL Sunday Ticket'), ytRow);
ok('…and its cost spread over the year ($82.99 + $30 × 8 / 12)', ytRow.includes('$102.99'), ytRow);
await page.goto(`${BASE}/?preview=1&svc=youtube-tv~bj-tabitha`, { waitUntil: 'networkidle' });
await page.waitForSelector('[data-addon-name="NFL Sunday Ticket"]');
ok('the add-on is ticked on the account', await page.isChecked('[data-addon-name="NFL Sunday Ticket"]'));
const stIdx = await page.$eval('[data-addon-name="NFL Sunday Ticket"]', (el) => el.id.replace('f-addon-', ''));
ok('…with $30/mo for 8 months', (await page.$eval(`#f-addon-price-${stIdx}`, (el) => el.value)) === '30'
  && (await page.$eval(`#f-addon-months-${stIdx}`, (el) => el.value)) === '8');
await page.click('[data-addon-name="4K Plus"]');
await page.waitForSelector('#f-addon-price-0');
await page.click('[data-action="save-sub"]');
await page.waitForTimeout(500);
const savedYt = await page.evaluate(() => JSON.parse(localStorage.getItem('layher-streaming/subscriptions'))['youtube-tv~bj-tabitha'].addOns.map((a) => a.name).sort());
ok('ticking another add-on saves it alongside', savedYt.join(',') === '4K Plus,NFL Sunday Ticket', savedYt.join(','));

console.log(errors.length ? '\nJS ERRORS:\n' + errors.join('\n') : '\nNo JS errors.');
await browser.close();
if (failures || errors.length) {
  console.error(`\n${failures} check(s) failed, ${errors.length} JS error(s).`);
  process.exit(1);
}
console.log('All browser checks passed.');

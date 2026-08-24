// End-to-end checks for the interactive bits: watcher chips, renewal dates,
// rotation, the price watcher, and settle-up.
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

// ── 1. Fresh state: mark a service as ours, set watchers + renewal, save ──
await page.goto(`${BASE}/?preview=1&svc=hulu`, { waitUntil: 'networkidle' });
await page.waitForSelector('.sheet');

await page.click('#f-owned');
await page.waitForSelector('#f-renewal');
ok('owned switch reveals the owned form', await page.isVisible('#f-renewal'));

await page.selectOption('#f-owner', 'Nicki');
await page.selectOption('#f-payer', 'Nicki');
await page.fill('#f-renewal', '2026-09-02');
await page.click('.wchip:has-text("Nicki")');
await page.click('.wchip:has-text("Danny")');
const onChips = await page.$$eval('.wchip.on', (els) => els.map((e) => e.textContent.trim()));
ok('watcher chips toggle on', JSON.stringify([...onChips].sort()) === '["Danny","Nicki"]', onChips.join(','));

await page.click('.wchip:has-text("Danny")');                     // toggle back off
const afterOff = await page.$$eval('.wchip.on', (els) => els.map((e) => e.textContent.trim()));
ok('watcher chips toggle off', JSON.stringify(afterOff) === '["Nicki"]', afterOff.join(','));
await page.click('.wchip:has-text("Danny")');

await page.fill('#f-login-user', 'nicki@example.com');
await page.click('[data-action="save-sub"]');
await page.waitForTimeout(500);

const saved = await page.evaluate(() =>
  JSON.parse(localStorage.getItem('layher-streaming/subscriptions'))?.hulu);
ok('save persists watchers', JSON.stringify(saved?.watchers) === '["Nicki","Danny"]', JSON.stringify(saved?.watchers));
ok('save persists renewal date', saved?.renewalDate === '2026-09-02', saved?.renewalDate);
ok('save stamps priceSnapshot', saved?.priceSnapshot === 11.99, String(saved?.priceSnapshot));
ok('save keeps login', saved?.login?.user === 'nicki@example.com');

// ── 2. Home tab reflects the new sub ──
await page.click('[data-action="tab"][data-tab="ours"]');
await page.waitForTimeout(300);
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
await page.click('.wchip:has-text("Matt")');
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

// ── 6. Settle-up totals on the family tab ──
await page.click('[data-action="tab"][data-tab="family"]');
await page.waitForTimeout(300);
const transfers = await page.$$eval('.settle-row', (els) => els.length);
ok('settle-up lists transfers', transfers === 8, 'rows=' + transfers);
const nets = await page.$$eval('.bal-net', (els) => els.map((e) => e.textContent.trim()));
ok('settle-up shows every balance', nets.length === 9, 'balances=' + nets.length);

console.log(errors.length ? '\nJS ERRORS:\n' + errors.join('\n') : '\nNo JS errors.');
await browser.close();
if (failures || errors.length) {
  console.error(`\n${failures} check(s) failed, ${errors.length} JS error(s).`);
  process.exit(1);
}
console.log('All browser checks passed.');

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startServer, launchBrowser } from './helpers.mjs';
import { HOUSEHOLDS, openHousehold as openIn } from './households.mjs';

// An open shopping list is the list: its name, two things to do (shop it, see
// what it costs), the add box, quick adds, the items. Everything else waits in
// the "⋯" menu. Made-up households, the fake in-memory Supabase.
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

const openHousehold = (h, setup) => openIn(browser, server, h, setup);
const history = (d) => {
  for (const [k, day] of [[0, '2026-11-13'], [1, '2026-11-20']]) ['חלב', 'לחם', 'ביצים', 'במבה'].forEach((n, i) => d.tables.shopping_items.push({ id: 'h' + k + i, household_id: d.hid, name: n, qty: null, aisle: null, done: true, created_at: day + 'T08:00:00Z', done_at: day + 'T10:00:00Z', cleared_at: day + 'T11:00:00Z' }));
};

async function withItems(page) {
  await page.locator('.shop-add .input').fill('עגבניות, מלפפונים, 2 חלב, לחם, בצל, ביצים L 12, גבינה לבנה, טחינה');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.shop-item').length === 8);
}

test('on a phone the open list is short: no intro, no trial note, no big cards; the list starts on the first screen', async () => {
  const { page, errors } = await openHousehold(HOUSEHOLDS[12], history);
  await withItems(page);
  for (const sel of ['.shop-intro', '.shop-trial', '.adv-cta', '.shop-prices-cta', '.trips-card', '.shop-head']) {
    assert.equal(await page.locator(sel).count(), 0, sel + ' is not on the list');
  }
  // The two things to do, right under the name.
  assert.deepEqual((await page.locator('.shop-do .btn').allTextContents()).map((t) => t.trim()), ['מצב בחנות', 'כמה זה יעלה?']);
  assert.match(await page.locator('.shop-title small').textContent(), /8 מוצרים/);
  // The first item is on the first screen (375 x 860).
  const first = await page.locator('.shop-item').first().boundingBox();
  assert.ok(first.y + first.height < 860 - 80, 'first item at ' + Math.round(first.y));
  // Before: 2,197px tall at 390px; after: about 1,234 (a phone a little smaller here).
  const tall = await page.evaluate(() => document.documentElement.scrollHeight);
  assert.ok(tall < 1500, 'page height ' + tall);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'no sideways scroll');
  assert.deepEqual(errors, []);
  await page.close();
});

test('"⋯" holds the rest: share, the advisor, a receipt, past shopping, what the tab is, delete; Escape closes it', async () => {
  const { page, errors } = await openHousehold(HOUSEHOLDS[9], history);
  await withItems(page);
  await page.click('.shop-menu-btn');
  const menu = page.locator('.shop-menu-list');
  const names = (await menu.locator('a, button').allTextContents()).map((t) => t.trim());
  assert.deepEqual(names, ['לשלוח במייל', 'וואטסאפ', 'להעתיק', 'להדפיס', 'היועץ ממלא את הרשימה', 'לצלם קבלה מהסופר', 'מה הטאב הזה עושה?', 'למחוק את הרשימה']);
  assert.equal(await page.locator('.shop-menu-btn').getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.shop-menu-list'));
  // A receipt opens the receipts card above the list; its X closes it.
  await page.click('.shop-menu-btn');
  await page.click('.shop-menu-receipt');
  await page.waitForSelector('.shop-rcpt .rcpt-card');
  await page.click('.shop-rcpt-x');
  await page.waitForFunction(() => !document.querySelector('.rcpt-card'));
  // A tap outside closes the menu too.
  await page.click('.shop-menu-btn');
  await page.locator('.shop-title h2').click();
  await page.waitForFunction(() => !document.querySelector('.shop-menu-list'));
  assert.deepEqual(errors, []);
  await page.close();
});

test('quick adds in one row: "כמו בפעם הקודמת" brings last time back, a usual item adds one, and what is already on the list is not offered', async () => {
  const { page, errors } = await openHousehold(HOUSEHOLDS[6], history);
  const again = page.locator('.shop-again');
  assert.match(await again.textContent(), /כמו בפעם הקודמת \(4\)/);
  await page.locator('.shop-ideas .chip', { hasText: 'במבה' }).click();
  await page.waitForSelector('.shop-item >> text=במבה');
  assert.equal(await page.locator('.shop-ideas .chip', { hasText: '+ במבה' }).count(), 0, 'no longer offered once on the list');
  await again.click();
  await page.waitForFunction(() => document.querySelectorAll('.shop-item').length === 4);
  assert.deepEqual(errors, []);
  await page.close();
});

test('readable in light and dark: the list and the open menu pass the accessibility check', async () => {
  for (const scheme of ['light', 'dark']) {
    const { page, errors } = await openHousehold(HOUSEHOLDS[2], history);
    await page.emulateMedia({ colorScheme: scheme });
    await page.evaluate((s) => document.documentElement.setAttribute('data-theme', s), scheme);
    await withItems(page);
    await page.click('.shop-menu-btn');
    // After the menu's short fade-in, so colours are measured at full strength.
    await page.waitForFunction(() => document.querySelector('.shop-menu-list').getAnimations().every((a) => a.playState === 'finished'));
    await page.evaluate(AXE);
    const out = await page.evaluate(async () => (await window.axe.run(document.querySelector('.shop'), { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v) => v.id + ': ' + v.nodes.length));
    assert.deepEqual(out, [], scheme);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

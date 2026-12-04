import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser } from './helpers.mjs';
import { HOUSEHOLDS, openHousehold as openIn } from './households.mjs';

// The second Shabbat of testing rounds (2026-12-05): made-up households
// (households.mjs) going through the shopping tab, one test per finding.
let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });
const openHousehold = (h, setup) => openIn(browser, server, h, setup);
const ביטון = HOUSEHOLDS.find((h) => h.name === 'ביטון');
const bought = (db) => db.tables.shopping_items.filter((i) => i.done).map((i) => i.name).sort().join(',');
const tapAt = async (page, loc) => { const b = await loc.boundingBox(); await page.mouse.click(b.x + 20, b.y + b.height / 2); };

test('round 3 (second Shabbat): two quick taps on two rows mark those two, not the one that slid under the finger; the same in the store', async () => {
  const { page, db, errors } = await openHousehold({ ...ביטון, width: 360 });
  await page.fill('.shop-add input', 'לחם, חלב, ביצים, אורז, שמן, סוכר');
  await page.press('.shop-add input', 'Enter');
  await page.waitForSelector('.shop-check >> nth=5');
  await tapAt(page, page.locator('.shop-check').nth(0));
  await page.waitForTimeout(300);
  await tapAt(page, page.locator('.shop-check').nth(1));
  await page.waitForTimeout(300);
  assert.equal(bought(db), ['לחם', 'חלב'].sort().join(','), 'bread, then the milk that was beside it');
  // A moment later both are in "בעגלה".
  await page.waitForFunction(() => document.querySelectorAll('.shop-cart .shop-item').length === 2);
  await page.click('.store-go');
  await page.waitForSelector('.store-tile');
  const before = await page.locator('.store-tile').allInnerTexts();
  await tapAt(page, page.locator('.store-tile').nth(2));
  await page.waitForTimeout(300);
  assert.deepEqual(await page.locator('.store-tile').allInnerTexts().then((t) => t.map((x) => x.split('\n')[0])), before.map((x) => x.split('\n')[0]), 'the tiles keep their places');
  await tapAt(page, page.locator('.store-tile').nth(3));
  await page.waitForTimeout(300);
  assert.equal(bought(db).split(',').length, 4);
  assert.deepEqual(errors, []);
  await page.close();
});

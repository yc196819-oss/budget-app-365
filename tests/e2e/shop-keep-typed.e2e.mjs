import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser } from './helpers.mjs';
import { HOUSEHOLDS, openHousehold as openIn } from './households.mjs';

// No connection when adding: what was typed stays in the box (on the list
// screen and in the store), so "נסו שוב" is one press and not typing it all
// again. Made-up households, the fake in-memory Supabase.
let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

const openHousehold = (h, setup) => openIn(browser, server, h, setup);
// Adding fails while `down` is on (a dropped connection), everything else works.
async function flaky(page) {
  const net = { down: false };
  await page.route('**/rest/v1/shopping_items**', (r) => (net.down && r.request().method() === 'POST' ? r.abort('failed') : r.fallback()));
  return net;
}

test('a failed add keeps what was typed in the box, and pressing Enter again adds it', async () => {
  const { page, db, errors } = await openHousehold(HOUSEHOLDS[3]);
  const net = await flaky(page);
  net.down = true;
  await page.fill('.shop-add .input', 'חלב, לחם');
  await page.press('.shop-add .input', 'Enter');
  await page.waitForSelector('.toast:has-text("לא נוסף")');
  assert.equal(await page.inputValue('.shop-add .input'), 'חלב, לחם', 'still in the box');
  assert.equal(db.tables.shopping_items.length, 0);
  net.down = false;
  await page.press('.shop-add .input', 'Enter');
  await page.waitForFunction(() => document.querySelectorAll('.shop-item').length === 2);
  assert.equal(await page.inputValue('.shop-add .input'), '', 'added, the box is empty');
  assert.equal(db.tables.shopping_items.length, 2);
  assert.deepEqual(errors, []);
  await page.close();
});

test('in the store, what could not be added comes back to the box', async () => {
  const { page, db, errors } = await openHousehold(HOUSEHOLDS[4]);
  const net = await flaky(page);
  await page.fill('.shop-add .input', 'קמח, סוכר');
  await page.press('.shop-add .input', 'Enter');
  await page.waitForFunction(() => document.querySelectorAll('.shop-item').length === 2);
  await page.click('.store-go');
  await page.waitForSelector('.store-add input');
  net.down = true;
  await page.fill('.store-add input', 'שמרים');
  await page.press('.store-add input', 'Enter');
  await page.waitForSelector('.toast:has-text("לא נוסף")');
  await page.waitForFunction(() => document.querySelector('.store-add input').value === 'שמרים');
  net.down = false;
  await page.press('.store-add input', 'Enter');
  await page.waitForSelector('.store-tile:has-text("שמרים")');
  assert.equal(await page.inputValue('.store-add input'), '');
  assert.equal(db.tables.shopping_items.length, 3);
  assert.deepEqual(errors, []);
  await page.close();
});

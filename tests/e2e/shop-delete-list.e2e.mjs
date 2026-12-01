import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser } from './helpers.mjs';
import { HOUSEHOLDS, openHousehold as openIn } from './households.mjs';

// "למחוק את הרשימה": a list with things still on it can be deleted (after one
// question), the things already bought stay in the history, and "ביטול"
// brings it back. Made-up households, the fake in-memory Supabase.
let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

const openHousehold = (h, setup) => openIn(browser, server, h, setup);
const openLists = (db) => db.tables.shopping_lists.filter((l) => !l.archived_at);

async function twoLists(page) {
  await page.locator('.shop-add .input').fill('חלב, לחם');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.shop-item').length === 2);
  await page.click('.shop-listhead .back-btn');
  await page.click('.sl-new');
  await page.fill('#sl-name', 'לשבת');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.shop-listhead h2:has-text("לשבת")');
  await page.locator('.shop-add .input').fill('יין לקידוש, חלות, נרות');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.shop-item').length === 3);
}

test('a list with things on it is deleted after one question; the other list and the history stay', async () => {
  const { page, db, errors } = await openHousehold(HOUSEHOLDS[12], (d) => {
    // Bought last week and saved: history, not on any open list.
    d.tables.shopping_items.push({ id: 'old1', household_id: d.hid, name: 'יין לקידוש', qty: null, aisle: 'drinks', done: true, created_at: '2026-11-20T10:00:00Z', done_at: '2026-11-20T11:00:00Z', cleared_at: '2026-11-20T12:00:00Z' });
  });
  await twoLists(page);
  const shabbat = openLists(db).find((l) => l.name === 'לשבת');
  // Before: deleting a list with things on it was not possible ("הורידו אותם, ואז אפשר לסגור").
  await page.click('.shop-menu-btn'); await page.click('.shop-archive');
  await page.waitForSelector('.shop-dellist');
  assert.match(await page.locator('.shop-dellist').textContent(), /עוד 3 מוצרים/);
  // "ביטול" keeps it.
  await page.click('.shop-dellist .btn-ghost');
  await page.waitForFunction(() => !document.querySelector('.shop-dellist'));
  assert.equal(await page.locator('.shop-item').count(), 3);
  // Now delete.
  await page.click('.shop-menu-btn'); await page.click('.shop-archive');
  await page.click('.shop-dellist .btn-danger');
  await page.waitForSelector('.sl-main .sl-chat');
  assert.deepEqual(await page.locator('.sl-main .sl-chat b').allTextContents(), ['הרשימה שלי']);
  assert.ok(db.tables.shopping_lists.find((l) => l.id === shabbat.id).archived_at, 'the list is hidden');
  assert.equal(db.tables.shopping_items.filter((i) => i.list_id === shabbat.id).length, 0, 'what was on it is gone');
  assert.ok(db.tables.shopping_items.some((i) => i.id === 'old1'), 'the saved history stays');
  assert.equal(db.tables.shopping_items.filter((i) => !i.cleared_at).length, 2, 'the other list is untouched');
  assert.deepEqual(errors, []);
  await page.close();
});

test('"ביטול" right after deleting brings the list back with its things, bought ones still marked', async () => {
  const { page, db, errors } = await openHousehold(HOUSEHOLDS[1]);
  await twoLists(page);
  await page.locator('.shop-item', { hasText: 'חלות' }).locator('input[type=checkbox]').check();
  await page.click('.shop-menu-btn'); await page.click('.shop-archive');
  await page.click('.shop-dellist .btn-danger');
  await page.waitForSelector('.sl-main .sl-chat');
  await page.getByRole('button', { name: 'ביטול' }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.sl-main .sl-chat b')].some((b) => b.textContent === 'לשבת'));
  assert.equal(openLists(db).length, 2);
  await page.locator('.sl-main .sl-chat', { hasText: 'לשבת' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.shop-item').length === 3);
  assert.equal(await page.locator('.shop-item.done').count(), 1, 'the bought one is still marked');
  assert.deepEqual(errors, []);
  await page.close();
});

test('an empty list is deleted at once, without a question, on a small phone', async () => {
  const { page, db, errors } = await openHousehold(HOUSEHOLDS[4]);
  await page.click('.shop-listhead .back-btn');
  await page.click('.sl-new');
  await page.fill('#sl-name', 'פארם');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.shop-listhead h2:has-text("פארם")');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'the head fits at 320px');
  await page.click('.shop-menu-btn'); await page.click('.shop-archive');
  await page.waitForSelector('.sl-main .sl-chat');
  assert.equal(await page.locator('.shop-dellist').count(), 0);
  assert.equal(openLists(db).length, 1);
  assert.deepEqual(errors, []);
  await page.close();
});

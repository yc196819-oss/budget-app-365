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

test('round 4 (second Shabbat): a list gets a name of its own from the ⋯ menu ("הרשימה שלי" becomes "קנייה שבועית"), not one another list has', async () => {
  const כהן = HOUSEHOLDS.find((h) => h.name === 'כהן');
  const { page, db, errors } = await openHousehold({ ...כהן, width: 390 }, (d) => {
    d.tables.shopping_lists = [
      { id: 'L1', household_id: d.hid, name: 'הרשימה שלי', kind: null, created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-26T10:00:00Z', archived_at: null },
      { id: 'L2', household_id: d.hid, name: 'לשבת', kind: 'shabbat', created_at: '2026-11-21T10:00:00Z', updated_at: '2026-11-20T10:00:00Z', archived_at: null }
    ];
  });
  assert.equal(await page.locator('.shop-listhead h2').textContent(), 'הרשימה שלי');
  await page.click('.shop-menu-btn');
  await page.click('.shop-rename');
  const box = page.locator('.shop-rename-form input');
  // Ready to type (the focus comes once the name box is drawn).
  await page.waitForFunction(() => document.activeElement && document.activeElement.matches('.shop-rename-form input'));
  await box.fill('לשבת');
  assert.equal(await page.locator('.shop-rename-form .btn:not(.btn-ghost)').isDisabled(), true, 'not the name of the other list');
  assert.match(await page.locator('.shop-rename-dup').textContent(), /כבר יש רשימה/);
  await box.fill('  קנייה   שבועית ');
  await box.press('Enter');
  await page.waitForSelector('.shop-listhead h2');
  assert.equal(await page.locator('.shop-listhead h2').textContent(), 'קנייה שבועית');
  for (let i = 0; i < 20 && db.tables.shopping_lists[0].name !== 'קנייה שבועית'; i++) await page.waitForTimeout(100);
  assert.equal(db.tables.shopping_lists.find((l) => l.id === 'L1').name, 'קנייה שבועית');
  // Escape leaves the name as it was.
  await page.click('.shop-menu-btn');
  await page.click('.shop-rename');
  await page.locator('.shop-rename-form input').fill('משהו אחר');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.shop-listhead h2').textContent(), 'קנייה שבועית');
  // Back on "הרשימות שלי", the new name.
  await page.click('.shop-listhead .back-btn');
  assert.ok((await page.locator('.sl-chat').allInnerTexts()).some((t) => t.includes('קנייה שבועית')));
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 5 (second Shabbat): "ביצה" typed while "ביצים" is on the list is not added twice; the toast names what is there', async () => {
  const לוי = HOUSEHOLDS.find((h) => h.name === 'לוי');
  const { page, db, errors } = await openHousehold(לוי);
  await page.fill('.shop-add input', 'ביצים, 2 ק"ג עגבניות');
  await page.press('.shop-add input', 'Enter');
  await page.waitForSelector('.shop-check >> nth=1');
  await page.fill('.shop-add input', 'ביצה');
  await page.press('.shop-add input', 'Enter');
  await page.waitForSelector('.toast, [role=status]:has-text("כבר ברשימה")');
  assert.match(await page.locator('body').innerText(), /ביצים כבר ברשימה/);
  await page.fill('.shop-add input', 'עגבנייה, מלפפון');
  await page.press('.shop-add input', 'Enter');
  await page.waitForFunction(() => document.querySelectorAll('.shop-check').length === 3);
  assert.deepEqual(db.tables.shopping_items.map((i) => i.name).sort(), ['ביצים', 'מלפפון', 'עגבניות'].sort());
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 6 (second Shabbat): on a phone, the "+" in the middle of the bottom bar adds to the shopping list there (not an expense), also from "הרשימות שלי"', async () => {
  const מזרחי = HOUSEHOLDS.find((h) => h.name === 'מזרחי');
  const { page, errors } = await openHousehold(מזרחי, (d) => {
    d.tables.shopping_lists = [
      { id: 'L1', household_id: d.hid, name: 'קנייה שבועית', kind: null, created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-26T10:00:00Z', archived_at: null },
      { id: 'L2', household_id: d.hid, name: 'לשבת', kind: 'shabbat', created_at: '2026-11-21T10:00:00Z', updated_at: '2026-11-27T09:00:00Z', archived_at: null }
    ];
  });
  assert.equal(await page.locator('.nav-add').getAttribute('aria-label'), 'להוסיף לרשימת הקניות');
  await page.click('.shop-listhead .back-btn');
  await page.waitForSelector('.sl-chat');
  await page.click('.nav-add');
  await page.waitForFunction(() => document.activeElement && document.activeElement.closest('.shop-add'));
  assert.equal(await page.locator('.shop-listhead h2').textContent(), 'לשבת', 'the list touched last');
  assert.equal(await page.locator('.add-sheet, .sheet:has-text("הוצאה")').count(), 0, 'no expense sheet');
  await page.keyboard.type('פיתות');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.shop-check:has-text("פיתות")');
  // On another tab the "+" is an expense again.
  await page.click('.nav-item[href$="home"]');
  await page.waitForFunction(() => document.querySelector('.nav-add').getAttribute('aria-label') === 'הוספת הוצאה');
  assert.deepEqual(errors, []);
  await page.close();
});

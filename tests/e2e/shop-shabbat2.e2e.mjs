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
  // The finger stays where the second row was: its place is taken before the
  // first tap (looking it up again later could take longer than the wait on
  // a slow machine, and find the row that moved up after it).
  const first = await page.locator('.shop-check').nth(0).boundingBox();
  const second = await page.locator('.shop-check').nth(1).boundingBox();
  // Both taps are timed inside the page, on the clock that also ends the
  // row's wait: timed from here, a busy machine could bring the second tap
  // after the second and a half, when the row has rightly moved.
  await page.evaluate(([a, b]) => {
    const tap = ([x, y]) => document.elementFromPoint(x, y).click();
    tap(a);
    return new Promise((ok) => setTimeout(() => { tap(b); ok(); }, 300));
  }, [first, second].map((r) => [r.x + 20, r.y + r.height / 2]));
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

test('round 7 (second Shabbat): on the partner\'s link, a thing marked in the store while the list refreshes stays marked (not back for 8 seconds), and keeps its place', async () => {
  const { makeFakeDb, mockSupabase, collectErrors } = await import('./helpers.mjs');
  const TOKEN = 'zyxwvutsrqponmlkjihgfedcba543210';
  const page = await browser.newPage({ viewport: { width: 375, height: 800 } });
  const errors = collectErrors(page);
  await mockSupabase(page, makeFakeDb());
  let list = ['חלב', 'לחם', 'ביצים', 'קוטג׳'].map((name, n) => ({ id: '1111111' + n + '-1111-1111-1111-111111111111', name, qty: null, aisle: name === 'לחם' ? 'bakery' : 'dairy', done: false, created_at: '2026-12-04T08:0' + n + ':00Z', cleared_at: null, barcode: null }));
  let slow = false;
  await page.route('**/api/guest/shop/' + TOKEN, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"label":"הבית","home":true}' }));
  await page.route('**/api/guest/shop/' + TOKEN + '/items**', async (r) => {
    const m = r.request().method();
    if (m === 'GET') {
      const snap = JSON.stringify({ items: list });
      if (slow) await new Promise((ok) => setTimeout(ok, 1200));
      return r.fulfill({ status: 200, contentType: 'application/json', body: snap });
    }
    if (m === 'PATCH') { const id = r.request().url().split('/').pop(); list = list.map((x) => (x.id === id ? { ...x, ...JSON.parse(r.request().postData()) } : x)); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); }
    return r.continue();
  });
  await page.goto(server.base + '/app/#/guest/' + TOKEN);
  await page.locator('.shop-item', { hasText: 'ביצים' }).waitFor();
  const names = () => page.locator('.shop-name').allInnerTexts();
  const before = await names();
  slow = true;
  // The next refresh starts; while it is on its way, eggs are marked.
  await page.waitForRequest((q) => q.url().includes('/items') && q.method() === 'GET', { timeout: 12000 });
  await page.locator('.shop-item', { hasText: 'ביצים' }).locator('input[type=checkbox]').check();
  await page.waitForTimeout(1800);
  assert.equal(await page.locator('.shop-item', { hasText: 'ביצים' }).locator('input[type=checkbox]').isChecked(), true, 'still marked after the old refresh arrived');
  assert.deepEqual(await names(), before, 'every thing in its place');
  assert.equal(list.find((x) => x.name === 'ביצים').done, true);
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 9 (second Shabbat): a thing typed twice in one line ("חלב, ביצים, חלב, ביצה") is added once', async () => {
  const { page, db, errors } = await openHousehold(ביטון);
  await page.fill('.shop-add input', 'חלב, ביצים, חלב, ביצה, לחם');
  await page.press('.shop-add input', 'Enter');
  await page.waitForSelector('.shop-check >> nth=2');
  await page.waitForTimeout(300);
  assert.deepEqual(db.tables.shopping_items.map((i) => i.name), ['חלב', 'ביצים', 'לחם']);
  assert.equal(await page.locator('.shop-check').count(), 3);
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 11 (second Shabbat): a new home with no history gets suggestions while typing ("שמנ" offers the creams), one tap adds', async () => {
  const גולן = HOUSEHOLDS.find((h) => h.name === 'גולן');
  const { page, db, errors } = await openHousehold(גולן);
  await page.fill('.shop-add input', 'שמנ');
  await page.waitForSelector('.shop-sug');
  assert.deepEqual(await page.locator('.shop-sug').allInnerTexts(), ['+ שמנת חמוצה', '+ שמנת מתוקה', '+ שמנת לבישול']);
  await page.locator('.shop-sug', { hasText: 'שמנת מתוקה' }).click();
  await page.waitForSelector('.shop-check:has-text("שמנת מתוקה")');
  assert.equal(await page.inputValue('.shop-add input'), '', 'the box is ready for the next thing');
  assert.equal(db.tables.shopping_items[0].aisle, 'dairy');
  await page.fill('.shop-add input', 'שמנ');
  await page.waitForSelector('.shop-sug.on');
  assert.match(await page.locator('.shop-sug.on').textContent(), /שמנת מתוקה · כבר ברשימה/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 13 (second Shabbat): remembered in the aisle: added from the store screen without leaving it, and the store screen shows messages ("כבר ברשימה")', async () => {
  const נחום = HOUSEHOLDS.find((h) => h.name === 'נחום');
  const { page, db, errors } = await openHousehold(נחום);
  await page.fill('.shop-add input', 'קמח, סוכר, שמרים');
  await page.press('.shop-add input', 'Enter');
  await page.waitForSelector('.shop-check >> nth=2');
  await page.click('.store-go');
  await page.waitForSelector('.store-add input');
  await page.fill('.store-add input', 'וניל, 2 מרגרינה');
  await page.press('.store-add input', 'Enter');
  await page.waitForSelector('.store-tile:has-text("מרגרינה")');
  assert.equal(await page.locator('.store').count(), 1, 'still in the store');
  assert.match(await page.locator('.store-tile', { hasText: 'מרגרינה' }).textContent(), /×2/);
  assert.equal(db.tables.shopping_items.length, 5);
  await page.fill('.store-add input', 'סוכר');
  await page.press('.store-add input', 'Enter');
  const toast = page.locator('.toast', { hasText: 'כבר ברשימה' });
  await toast.waitFor();
  // Seen: on top of the store screen, not under it.
  assert.equal(await toast.evaluate((t) => { const r = t.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t.contains(top); }), true);
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 14 (second Shabbat): on the partner\'s link, a thing taken off by mistake comes back with "ביטול", still marked bought', async () => {
  const { makeFakeDb, mockSupabase, collectErrors } = await import('./helpers.mjs');
  const TOKEN = 'qwertyuiopasdfghjklzxcvbnm123456';
  const page = await browser.newPage({ viewport: { width: 375, height: 800 } });
  const errors = collectErrors(page);
  await mockSupabase(page, makeFakeDb());
  let list = [{ id: '33333333-3333-3333-3333-333333333333', name: 'חומוס', qty: '×2', aisle: 'deli', done: true, created_at: '2026-12-04T08:00:00Z', cleared_at: null, barcode: null },
    { id: '44444444-4444-4444-4444-444444444444', name: 'פיתות', qty: null, aisle: 'bakery', done: false, created_at: '2026-12-04T08:01:00Z', cleared_at: null, barcode: null }];
  await page.route('**/api/guest/shop/' + TOKEN, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"label":"הבית","home":true}' }));
  await page.route('**/api/guest/shop/' + TOKEN + '/items**', (r) => {
    const m = r.request().method();
    const id = r.request().url().split('/').pop();
    if (m === 'GET') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: list }) });
    if (m === 'POST') { const add = JSON.parse(r.request().postData()).items.map((x) => ({ ...x, id: '55555555-5555-5555-5555-555555555555', done: false, created_at: '2026-12-04T09:00:00Z', cleared_at: null, barcode: null })); list = [...list, ...add]; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: add }) }); }
    if (m === 'PATCH') { list = list.map((x) => (x.id === id ? { ...x, ...JSON.parse(r.request().postData()) } : x)); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); }
    if (m === 'DELETE') { list = list.filter((x) => x.id !== id); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); }
    return r.continue();
  });
  await page.goto(server.base + '/app/#/guest/' + TOKEN);
  await page.locator('.shop-item', { hasText: 'חומוס' }).waitFor();
  await page.click('button[aria-label="להוריד את חומוס מהרשימה"]');
  await page.locator('.toast', { hasText: 'הורד מהרשימה: חומוס' }).waitFor();
  for (let i = 0; i < 20 && list.some((x) => x.name === 'חומוס'); i++) await page.waitForTimeout(100);
  assert.equal(list.some((x) => x.name === 'חומוס'), false, 'gone from the home\'s list');
  await page.click('.toast button');
  await page.locator('.shop-item', { hasText: 'חומוס' }).waitFor();
  for (let i = 0; i < 20 && !list.find((x) => x.name === 'חומוס')?.done; i++) await page.waitForTimeout(100);
  const back = list.find((x) => x.name === 'חומוס');
  assert.equal(back.qty, '×2');
  assert.equal(back.done, true, 'still bought');
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 15 (second Shabbat): a thing renamed to one already on the list is not saved as a second copy; the toast says so', async () => {
  const שפירא = HOUSEHOLDS.find((h) => h.name === 'שפירא');
  const { page, db, errors } = await openHousehold(שפירא);
  await page.fill('.shop-add input', 'פסטה פנה, ספגטי');
  await page.press('.shop-add input', 'Enter');
  await page.waitForSelector('.shop-check >> nth=1');
  await page.click('button[aria-label^="לשנות את ספגטי"]');
  await page.fill('.shop-edit-name', 'פסטה פנה');
  await page.press('.shop-edit-name', 'Enter');
  await page.locator('.toast', { hasText: 'פסטה פנה כבר ברשימה' }).waitFor();
  assert.deepEqual(db.tables.shopping_items.map((i) => i.name).sort(), ['ספגטי', 'פסטה פנה'].sort(), 'not two "פסטה פנה"');
  // Another name is saved as usual.
  await page.click('button[aria-label^="לשנות את ספגטי"]');
  await page.fill('.shop-edit-name', 'ספגטי מלא');
  await page.press('.shop-edit-name', 'Enter');
  await page.waitForSelector('.shop-name:has-text("ספגטי מלא")');
  assert.deepEqual(errors, []);
  await page.close();
});

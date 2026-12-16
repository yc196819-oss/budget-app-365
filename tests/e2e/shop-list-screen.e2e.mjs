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
  // The things to do (the advisor's cart visible, not in ⋯), right under the name.
  assert.deepEqual((await page.locator('.shop-do .btn').allTextContents()).map((t) => t.trim()), ['מצב בחנות', 'כמה זה יעלה?', 'למלא עגלה עם היועץ']);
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
  assert.deepEqual(names, ['לשלוח במייל', 'וואטסאפ', 'להעתיק', 'להדפיס', 'לשאול את היועץ', 'לצלם קבלה מהסופר', 'לשנות את שם הרשימה', 'מה הטאב הזה עושה?', 'למחוק את הרשימה']);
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

test('the basics, like a glove: one list opens straight, a thing is corrected in place, typing offers what the home buys, "חלב" by "חלב 3%" is said, bought things go down to "בעגלה"', async () => {
  // A 360px phone (the smallest in the households).
  const { page, db, errors } = await openHousehold(HOUSEHOLDS[2], (d) => {
    history(d);
    d.tables.shopping_items.push({ id: 'p1', household_id: d.hid, name: 'חלב 3%', qty: null, aisle: 'dairy', done: true, created_at: '2026-11-20T08:00:00Z', cleared_at: '2026-11-20T11:00:00Z' });
  });
  // The household's only list was opened without a tap on "הרשימות שלי".
  assert.equal(await page.locator('.sl-chat').count(), 0);
  assert.equal(await page.locator('.shop-listhead .back-btn').count(), 1);
  // The add box says it all inside a small phone.
  assert.equal(await page.locator('.shop-add .input').evaluate((e) => { const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(e).font; return c.measureText(e.placeholder).width <= e.clientWidth - 24; }), true, 'placeholder fits');

  // Typing "חל": what this home bought before, one tap adds it.
  await page.locator('.shop-add .input').fill('לחם, חל');
  await page.waitForSelector('.shop-sug');
  // (What most homes write comes after what this home bought.)
  assert.deepEqual((await page.locator('.shop-sug').allTextContents()).slice(0, 2), ['+ חלב', '+ חלב 3%']);
  await page.locator('.shop-sug', { hasText: 'חלב 3%' }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.shop-name')].some((e) => e.textContent === 'חלב 3%'));
  assert.equal(await page.locator('.shop-add .input').inputValue(), 'לחם, ', 'what was typed before the comma stays');
  // "חלב" next to "חלב 3%": added, and said, with a way back.
  await page.locator('.shop-add .input').fill('חלב');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.toast');
  assert.match(await page.locator('.toast').textContent(), /כבר יש ברשימה חלב 3%/);
  await page.locator('.toast button', { hasText: 'ביטול' }).click();
  await page.waitForFunction(() => ![...document.querySelectorAll('.shop-name')].some((e) => e.textContent === 'חלב'));
  assert.equal(db.tables.shopping_items.filter((i) => i.name === 'חלב' && !i.cleared_at).length, 0);

  // Said once where to tap; gone after the first correction.
  assert.match(await page.locator('.shop-tip').textContent(), /נוגעים בעיפרון/);
  assert.equal(await page.locator('.shop-item', { hasText: 'חלב 3%' }).locator('.shop-qty svg').count(), 1, 'the pencil shows');
  // Corrected in place: the pencil opens it, + makes it 2, the name changes, Enter saves.
  const row = page.locator('.shop-item', { hasText: 'חלב 3%' });
  await row.locator('.shop-qty').click();
  await page.waitForSelector('.shop-edit');
  await page.locator('.shop-edit button[aria-label="עוד אחד"]').click();
  await page.locator('.shop-edit button[aria-label="עוד אחד"]').click();
  assert.equal(await page.locator('.shop-edit input[aria-label="כמות"]').inputValue(), '3');
  await page.locator('.shop-edit input[aria-label="שם המוצר"]').fill('חלב 1%');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => [...document.querySelectorAll('.shop-item')].some((e) => /חלב 1%/.test(e.textContent) && /3/.test(e.querySelector('.shop-qty').textContent)));
  // The list shows the change before the save returns: wait for the save itself.
  for (let t = 0; t < 50 && !db.tables.shopping_items.some((i) => i.name === 'חלב 1%' && i.qty === '3'); t++) await page.waitForTimeout(100);
  const saved = db.tables.shopping_items.find((i) => i.name === 'חלב 1%');
  assert.equal(await page.locator('.shop-tip').count(), 0);
  assert.equal(await page.locator('.shop-item', { hasText: 'חלב 1%' }).locator('.shop-qty svg').count(), 1, 'the pencil stays beside the amount');
  assert.equal(saved.qty, '3');
  assert.equal(saved.aisle, 'dairy');
  // Escape leaves without a change.
  await page.locator('.shop-item', { hasText: 'חלב 1%' }).locator('.shop-qty').click();
  await page.locator('.shop-edit input[aria-label="שם המוצר"]').fill('משהו אחר');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.shop-edit').count(), 0);
  assert.equal(db.tables.shopping_items.filter((i) => i.name === 'משהו אחר').length, 0);

  // Bought: down to "בעגלה", out of its department; a tap there brings it back.
  await page.locator('.shop-item', { hasText: 'חלב 1%' }).locator('input[type=checkbox]').click();
  await page.waitForSelector('.shop-cart .shop-item.done');
  assert.equal(await page.locator('.shop-groups .shop-item.done').count(), 0);
  assert.match(await page.locator('.shop-cart-h').textContent(), /בעגלה \(1\)/);
  await page.locator('.shop-cart .shop-item input[type=checkbox]').click();
  await page.waitForFunction(() => !document.querySelector('.shop-cart'));
  // Every button on a row is big enough for a finger.
  const small = await page.$$eval('.shop-item button', (bs) => bs.map((b) => b.getBoundingClientRect()).filter((r) => r.width < 44 || r.height < 44).length);
  assert.equal(small, 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'no sideways scroll');
  assert.deepEqual(errors, []);
  await page.close();
});

test('stage 2b: a new home starts from a tap, the advisor button does not cover the list on a phone (it is in "⋯"), and who added a thing shows when it is opened', async () => {
  const { page, db, errors } = await openHousehold(HOUSEHOLDS[12], (d) => {
    d.tables.memberships.push({ household_id: d.hid, user_id: 'u2', display_name: 'דנה לוי', role: 'member', created_at: '2026-01-02' });
  });
  // A new home: no past shopping, so the empty list offers what most homes buy.
  const starters = page.locator('.shop-starters .chip');
  assert.ok(await starters.count() >= 6);
  await page.locator('.shop-starters .chip', { hasText: 'חלב' }).first().click();
  await page.locator('.shop-item', { hasText: 'חלב' }).waitFor();
  assert.equal(db.tables.shopping_items.filter((i) => i.name === 'חלב').length, 1);
  assert.equal(await page.locator('.shop-starters').count(), 0, 'gone once the list has something');
  // The advisor's floating button is not over the list on a phone; "⋯" opens the advisor.
  assert.equal(await page.locator('.ask-fab').isVisible(), false);
  await page.click('.shop-menu-btn');
  await page.click('.shop-menu-ask');
  const sheet = page.locator('.sheet[aria-label="היועץ"]');
  await sheet.locator('[aria-label="שאלה ליועץ"]').waitFor();
  await sheet.locator('[aria-label="סגירה"]').click();
  await sheet.waitFor({ state: 'detached' });
  // Another tab still has it.
  await page.goto(page.url().replace('#/shop', '#/home'));
  await page.locator('.ask-fab').waitFor({ state: 'visible' });
  // Who added: not a name on every row; it is in the opened thing.
  db.tables.shopping_items.push({ id: 'd1', household_id: db.hid, name: 'במבה', qty: null, aisle: 'snacks', done: false, added_by: 'u2', created_at: '2026-11-20T08:00:00Z', cleared_at: null });
  await page.goto(page.url().replace('#/home', '#/shop'));
  const bamba = page.locator('.shop-item', { hasText: 'במבה' });
  await bamba.waitFor();
  assert.doesNotMatch(await bamba.textContent(), /דנה/);
  await bamba.locator('.shop-qty').click();
  assert.match(await page.locator('.shop-edit-who').textContent(), /נוסף על ידי דנה/);
  assert.deepEqual(errors, []);
  await page.close();
});

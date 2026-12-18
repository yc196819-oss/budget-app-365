// The long-term view as a portfolio (investments upgrade, stage 2).
// Made-up household: tests/fixtures/invest-household.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn, collectErrors } from './helpers.mjs';
import { investHousehold, INVEST_MARKET, investHistory } from '../fixtures/invest-household.mjs';

let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

async function open() {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  const db = investHousehold(makeFakeDb());
  const errors = collectErrors(page);
  await mockSupabase(page, db);
  await page.route('**/api/market/quotes**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(INVEST_MARKET) }));
  await page.route('**/api/market/history**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(investHistory()) }));
  await signIn(page, server.base);
  await page.goto(server.base + '/app/#/assets/long');
  await page.waitForSelector('.portfolio-card');
  return { page, db, errors };
}

test('the portfolio card: worth, gain, yearly return, after tax, parts and notes', async () => {
  const { page, errors } = await open();
  const card = await page.locator('.portfolio-card').textContent();
  assert.match(card, /שווה היום/);
  assert.match(card, /תשואה בשנה/);
  assert.match(card, /אחרי מס רווחי הון/);
  assert.match(card, /מניות וקרנות סל/);
  assert.match(card, /במטבע חוץ/);
  assert.match(card, /קרן מחקה בדויה<\/b>|קרן מחקה בדויה הוא/);
  assert.match(card, /לא עודכן/);
  // One brokerage with a new reference number each month is one row.
  assert.equal(await page.locator('.row', { hasText: 'העברה לבית השקעות בדוי' }).count(), 1);
  // A London fund in pence: 10 × 9,000p × 4.6 = 4,140, not 333,000.
  assert.match(await page.locator('.row', { hasText: 'לונדון בדוי' }).textContent(), /4,140/);
  assert.match(await page.locator('.hero').textContent(), /במחירים החיים/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('an investment sheet shows where it stands; delete asks first', async () => {
  const { page, db } = await open();
  await page.locator('.row', { hasText: 'S&P 500' }).click();
  const standing = await page.locator('.inv-standing').textContent();
  assert.match(standing, /הושקע/);
  assert.match(standing, /תשואה בשנה/);
  await page.click('.sheet >> text=למחוק');
  assert.equal(db.tables.investments.length, 6, 'nothing deleted yet');
  await page.click('.sheet >> text=ביטול');
  await page.click('.sheet >> text=למחוק');
  await page.click('.sheet >> text=כן, למחוק');
  await page.waitForSelector('.toast');
  assert.equal(db.tables.investments.some((i) => i.id === 'i2'), false);
  await page.close();
});

test('worth over time: a line from the nightly worth, a range to pick, and what the market added', async () => {
  const { page, errors } = await open();
  await page.waitForSelector('.pf-chart svg');
  const chart = await page.locator('.pf-chart').textContent();
  assert.match(chart, /מאז/);
  assert.match(chart, /הפקדות/);
  const label = await page.locator('.pf-chart svg').getAttribute('aria-label');
  assert.match(label, /שווי התיק מ-/);
  const yearPts = (await page.locator('.pf-value').getAttribute('points')).split(' ').length;
  await page.click('.pf-ranges >> text=3 חודשים');
  assert.equal(await page.locator('.pf-ranges button[aria-pressed="true"]').textContent(), '3 חודשים');
  assert.ok((await page.locator('.pf-value').getAttribute('points')).split(' ').length <= yearPts);
  assert.deepEqual(errors, []);
  await page.close();
});

test('buys and sells: the first one opens the position, a sale books its gain, units and cost follow', async () => {
  const { page, db, errors } = await open();
  await page.locator('.row', { hasText: 'S&P 500' }).click();
  await page.click('.sheet >> text=+ קנייה או מכירה');
  await page.click('.trade-form >> text=מכירה');
  const inputs = page.locator('.trade-form input[inputmode="decimal"]');
  await inputs.nth(0).fill('25');
  await page.waitForSelector('.trade-form [role="alert"]');
  assert.equal(await page.locator('.trade-form .btn').isDisabled(), true, 'cannot sell more than 20');
  await inputs.nth(0).fill('5');
  assert.equal(await inputs.nth(1).inputValue(), '600', 'the price starts at the live one');
  assert.equal(await inputs.nth(2).inputValue(), '3.7', 'and the rate at the live one');
  await page.click('.trade-form >> text=לרשום מכירה');
  await page.waitForSelector('.toast');
  assert.match(await page.locator('.toast').textContent(), /רווח שמומש: ₪1,600/);
  const trades = db.tables.investment_trades.filter((t) => t.investment_id === 'i2');
  assert.deepEqual(trades.map((t) => t.side), ['buy', 'sell']);
  assert.match(trades[0].note, /פתיחה/);
  const inv = db.tables.investments.find((i) => i.id === 'i2');
  assert.equal(inv.units, 15);
  assert.equal(inv.cost, 28500);
  assert.equal(await page.locator('.trade-list li').count(), 2);
  assert.match(await page.locator('.trades').textContent(), /מחזיקים 15 יחידות/);
  // The form no longer edits units or cost by hand.
  assert.match(await page.locator('.sheet').textContent(), /מתעדכנים לפי הקניות והמכירות/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a sale written late, dated before a later buy, counts what was held on its day', async () => {
  const { page, db, errors } = await open();
  await page.locator('.row', { hasText: 'S&P 500' }).click();
  // Today: 10 more at 700 (20 were bought on 10.1.2024 for 38,000).
  await page.click('.sheet >> text=+ קנייה או מכירה');
  let inputs = page.locator('.trade-form input[inputmode="decimal"]');
  await inputs.nth(0).fill('10');
  await inputs.nth(1).fill('700');
  await page.click('.trade-form >> text=לרשום קנייה');
  await page.waitForSelector('.trade-list li >> nth=1');
  // Then a sale from mid-2025, before that buy.
  await page.click('.sheet >> text=+ קנייה או מכירה');
  await page.click('.trade-form >> text=מכירה');
  await page.fill('.trade-form input[type="date"]', '2025-06-01');
  inputs = page.locator('.trade-form input[inputmode="decimal"]');
  await inputs.nth(0).fill('25');
  await page.waitForSelector('.trade-form [role="alert"]');
  assert.match(await page.locator('.trade-form [role="alert"]').textContent(), /ב-1\.6\.2025 היו רק 20 יחידות/);
  assert.equal(await page.locator('.trade-form .btn').isDisabled(), true, '30 today, but 20 on that day');
  await inputs.nth(0).fill('5');
  await inputs.nth(1).fill('600');
  await page.click('.trade-form >> text=לרשום מכירה');
  await page.waitForSelector('.toast >> text=המכירה נרשמה');
  // 5 × 600 × 3.7 = 11,100 less 5 at that day's 1,900 each; not today's average.
  assert.match(await page.locator('.toast', { hasText: 'המכירה נרשמה' }).textContent(), /רווח שמומש: ₪1,600/);
  const inv = db.tables.investments.find((i) => i.id === 'i2');
  assert.equal(inv.units, 25);
  assert.equal(inv.cost, 38000 - 9500 + 25900);
  // Deleting the opening buy would leave that sale with nothing to sell.
  await page.locator('.trade-del').last().click();
  await page.click('.trade-list >> text=למחוק?');
  await page.waitForSelector('.toast >> text=אי אפשר למחוק');
  assert.equal(db.tables.investment_trades.filter((t) => t.investment_id === 'i2').length, 3);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a trade is deleted only on a second tap, and units follow', async () => {
  const { page, db } = await open();
  await page.locator('.row', { hasText: 'S&P 500' }).click();
  await page.click('.sheet >> text=+ קנייה או מכירה');
  await page.locator('.trade-form input[inputmode="decimal"]').nth(0).fill('2');
  await page.click('.trade-form >> text=לרשום קנייה');
  await page.waitForSelector('.trade-list li >> nth=1');
  assert.equal(db.tables.investments.find((i) => i.id === 'i2').units, 22);
  await page.locator('.trade-del').first().click();
  assert.equal(db.tables.investment_trades.length, 2, 'not yet');
  await page.click('.trade-list >> text=למחוק?');
  await page.waitForFunction(() => document.querySelectorAll('.trade-list li').length === 1);
  assert.equal(db.tables.investments.find((i) => i.id === 'i2').units, 20);
  await page.close();
});

test('pension and study fund: what the fees cost, the default funds as a yardstick, and when the study fund is tax-free', async () => {
  const { page, db, errors } = await open();
  const pensionRow = page.locator('.row', { hasText: 'קרן פנסיה בדויה' });
  assert.match(await pensionRow.textContent(), /דמי ניהול ₪1,440 בשנה/, '240,000 × 0.3% + 36,000 × 2%');
  assert.match(await page.locator('.row', { hasText: 'קרן השתלמות בדויה' }).textContent(), /נזילה בעוד (8|9) חודשים/);
  await pensionRow.click();
  const facts = await page.locator('.fund-facts').textContent();
  assert.match(facts, /דמי הניהול עולים בערך ₪1,440 בשנה/);
  assert.match(facts, /קרנות ברירת המחדל/);
  // Lower the fees to the default funds' and the gap goes away.
  await page.fill('.sheet input[placeholder="למשל: 1"]', '1');
  await page.fill('.sheet input[placeholder="למשל: 0.22"]', '0.22');
  await page.click('.sheet button[type="submit"]');
  await page.waitForSelector('.toast');
  const p = db.tables.investments.find((i) => i.id === 'i5');
  assert.equal(p.fee_deposit, 1);
  assert.equal(p.fee_balance, 0.22);
  assert.equal(p.monthly_deposit, 3000);
  await pensionRow.click();
  assert.doesNotMatch(await page.locator('.fund-facts').textContent(), /קרנות ברירת המחדל/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('retirement year: the pension fund shows what it may hold then and the monthly pension', async () => {
  const { page, db, errors } = await open();
  const pensionRow = page.locator('.row', { hasText: 'קרן פנסיה בדויה' });
  assert.doesNotMatch(await pensionRow.textContent(), /קצבה/);
  await pensionRow.click();
  assert.equal(await page.locator('.sheet input[placeholder="למשל: 2050"]').count(), 1, 'asked for a pension');
  const year = new Date().getFullYear() + 20;
  await page.fill('.sheet input[placeholder="למשל: 2050"]', '19');
  assert.equal(await page.locator('.sheet button[type="submit"]').isDisabled(), true, 'not a year');
  await page.fill('.sheet input[placeholder="למשל: 2050"]', String(year));
  await page.click('.sheet button[type="submit"]');
  await page.waitForSelector('.toast');
  assert.equal(db.tables.investments.find((i) => i.id === 'i5').retire_year, year);
  assert.match(await pensionRow.textContent(), new RegExp('קצבה בערך ₪[\\d,]+ בחודש מ-' + year));
  await pensionRow.click();
  assert.match(await page.locator('.fund-facts').textContent(), new RegExp('בפרישה ב-' + year + ' יהיו בקרן בערך'));
  await page.keyboard.press('Escape');
  // A study fund is not a pension: no retirement year.
  await page.locator('.row', { hasText: 'קרן השתלמות בדויה' }).click();
  assert.equal(await page.locator('.sheet input[placeholder="למשל: 2050"]').count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('before the fees migration: no fee fields, and saving does not send them', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  const db = investHousehold(makeFakeDb());
  for (const i of db.tables.investments) { delete i.fee_deposit; delete i.fee_balance; delete i.monthly_deposit; delete i.retire_year; }
  await mockSupabase(page, db);
  await page.route('**/api/market/quotes**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(INVEST_MARKET) }));
  await signIn(page, server.base);
  await page.goto(server.base + '/app/#/assets/long');
  await page.locator('.row', { hasText: 'קרן פנסיה בדויה' }).click();
  assert.equal(await page.locator('.sheet input[placeholder="למשל: 1"]').count(), 0);
  assert.equal(await page.locator('.sheet input[placeholder="למשל: 2050"]').count(), 0);
  await page.click('.sheet button[type="submit"]');
  await page.waitForSelector('.toast');
  assert.equal('fee_deposit' in db.tables.investments.find((i) => i.id === 'i5'), false);
  await page.close();
});

test('the same deposits in an index: S&P 500 and TA-125 next to the portfolio', async () => {
  const { page, errors } = await open();
  await page.waitForSelector('.pf-bench');
  const rows = await page.locator('.pf-bench li').allTextContents();
  assert.equal(rows.length, 3);
  assert.match(rows[0], /התיק שלכם/);
  assert.match(rows[1], /S&P 500.*₪[\d,]+.*בשנה/);
  assert.match(rows[2], /ת״א 125/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 1 (Shabbat 3): renaming keeps the value date; "45 אלף ש״ח" is read; words stop the save', async () => {
  const { page, db } = await open();
  const before = db.tables.investments.find((i) => i.id === 'i1').value_updated_at;
  await page.locator('.row', { hasText: 'קרן מחקה בדויה' }).first().click();
  await page.fill('.sheet input[required]', 'קרן מחקה בדויה ב');
  await page.click('.sheet button[type="submit"]');
  await page.waitForSelector('.toast');
  let i1 = db.tables.investments.find((i) => i.id === 'i1');
  assert.equal(i1.name, 'קרן מחקה בדויה ב');
  assert.equal(i1.value_updated_at, before, 'a rename does not make an old value look fresh');
  assert.equal(i1.current_value, 130000);
  await page.waitForSelector('.sheet', { state: 'detached' });
  await page.locator('.row', { hasText: 'קרן מחקה בדויה ב' }).first().click();
  const box = page.locator('.sheet label.field', { hasText: 'שווי עכשיו' }).locator('input');
  await box.fill('בערך מאה');
  assert.match(await page.locator('.sheet .error').textContent(), /לא הבנתי את השווי/);
  assert.equal(await page.locator('.sheet button[type="submit"]').isDisabled(), true);
  await box.fill('145 אלף ש״ח');
  await page.click('.sheet button[type="submit"]');
  await page.waitForSelector('.toast');
  i1 = db.tables.investments.find((i) => i.id === 'i1');
  assert.equal(i1.current_value, 145000);
  assert.notEqual(i1.value_updated_at, before);
  await page.close();
});

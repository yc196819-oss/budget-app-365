// The long-term view as a portfolio (investments upgrade, stage 2).
// Made-up household: tests/fixtures/invest-household.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn, collectErrors } from './helpers.mjs';
import { investHousehold, INVEST_MARKET } from '../fixtures/invest-household.mjs';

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

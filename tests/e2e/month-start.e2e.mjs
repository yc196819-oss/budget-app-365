import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn, collectErrors } from './helpers.mjs';

// A made-up household whose month starts on the 10th; today is 1 December.
let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

const DEC1 = new Date(2026, 11, 1, 10);

async function open(hash, startDay) {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  await page.clock.setFixedTime(DEC1);
  const db = makeFakeDb(DEC1);
  db.tables.goals = [];
  db.tables.installments = [];
  db.tables.households = [{ id: 'h1', name: 'בית', people: 3, income_expectations: [], ...(startDay ? { month_start_day: startDay } : {}) }];
  const errors = collectErrors(page);
  await mockSupabase(page, db);
  await signIn(page, server.base);
  await page.goto(server.base + '/app/' + hash);
  await page.waitForSelector(hash.startsWith('#/plans') ? '.tabs' : hash.startsWith('#/money') ? '.month-nav' : '.hero');
  return { page, db, errors };
}

// The hero's number, signed (over the budget it shows "−").
const heroNumber = async (page) => {
  const t = await page.locator('.hero-num').first().innerText();
  return (/[−-]/.test(t) ? -1 : 1) * Number(t.replace(/[^\d]/g, ''));
};

test('home: with a month from the 10th, November\'s spending counts and the days run to 9.12', async () => {
  const cal = await open('#/home', null);
  await cal.page.waitForTimeout(900); // the number counts up
  const before = await heroNumber(cal.page);
  assert.match(await cal.page.locator('.hero').textContent(), /עוד 31 ימים/);
  await cal.page.close();

  const own = await open('#/home', 10);
  await own.page.waitForTimeout(900);
  const after = await heroNumber(own.page);
  const text = await own.page.locator('.hero').textContent();
  assert.match(text, /עוד 9 ימים, עד 9\.12/);
  assert.ok(after < before, 'less is left once 10.11–30.11 counts: ' + before + ' → ' + after);
  await own.page.click('.hero');
  await own.page.waitForSelector('.sheet');
  assert.match(await own.page.locator('.sheet').textContent(), /החודש שלכם מתחיל ב-10: מ-10\.11 עד 9\.12/);
  assert.deepEqual(own.errors, []);
  await own.page.close();
});

test('budget: choosing the day the month starts saves it for the household', async () => {
  const { page, db, errors } = await open('#/plans/budget', null);
  await page.click('button:has-text("1 לחודש")');
  await page.waitForSelector('.month-start-card');
  await page.selectOption('select[aria-label="יום תחילת החודש"]', '10');
  await page.waitForSelector('.toast');
  assert.equal(db.tables.households[0].month_start_day, 10);
  assert.match(await page.locator('.pace-card').textContent(), /החודש שלכם: מ-10\.11 עד 9\.12\./);
  assert.match(await page.locator('.pace-card').textContent(), /היום ה-22 בחודש/);
  assert.ok(await page.locator('button:has-text("10 לחודש")').count());
  assert.deepEqual(errors, []);
  await page.close();
});

test('money and the coming months: the household\'s months, from the 10th', async () => {
  const money = await open('#/money', 10);
  await money.page.waitForSelector('.month-nav');
  assert.match(await money.page.locator('.month-nav b').textContent(), /10\.11 עד 9\.12/);
  await money.page.click('button[aria-label="החודש הקודם"]');
  assert.match(await money.page.locator('.month-nav b').textContent(), /10\.10 עד 9\.11/);
  assert.deepEqual(money.errors, []);
  await money.page.close();

  const plans = await open('#/plans/months', 10);
  assert.match(await plans.page.locator('.fc-month').first().textContent(), /נובמבר \(10\.11 עד 9\.12\)/);
  assert.equal(await plans.page.locator('.fc-month').count(), 6);
  assert.deepEqual(plans.errors, []);
  await plans.page.close();
});

// The money rounds in the browser: made-up households from
// tests/fixtures/money-households.mjs, on the fake Supabase.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser } from './helpers.mjs';
import { openMoneyHousehold } from './money-shots.mjs';
import { HOUSEHOLDS } from '../fixtures/money-households.mjs';

let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

test('round 6: the income step comes filled in from the salary lines, one tap saves it', async () => {
  const { page, db, errors } = await openMoneyHousehold(browser, server, HOUSEHOLDS.shapira, '#/home');
  const input = page.locator('.next-step input[aria-label="הכנסה חודשית נטו"]');
  await input.waitFor();
  assert.equal(await input.inputValue(), '19,000');
  assert.match(await page.locator('.next-step .guide-income-note').innerText(), /3 החודשים האחרונים/);
  await page.locator('.next-step button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector('.next-step input[aria-label="הכנסה חודשית נטו"]'));
  assert.deepEqual(db.tables.households[0].income_expectations, [{ label: 'הכנסה חודשית נטו', amount: 19000 }]);
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 7: the budget suggestion keeps the rent whole', async () => {
  const { page, errors } = await openMoneyHousehold(browser, server, HOUSEHOLDS.shapira, '#/plans');
  await page.getByRole('button', { name: 'לראות את ההצעה ולשמור' }).click();
  const rent = page.locator('input[aria-label="תקציב לדיור"]');
  await rent.waitFor();
  assert.equal(await rent.inputValue(), '6500');
  assert.match(await page.locator('.suggest-line', { hasText: 'דיור' }).innerText(), /₪6,500 · קבוע/);
  assert.equal(await page.locator('input[aria-label="תקציב למזון"]').inputValue(), '3050');
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 8: November shows both salaries, the early one with a note; October is not double', async () => {
  const { page, errors } = await openMoneyHousehold(browser, server, HOUSEHOLDS.katz, '#/money');
  await page.waitForSelector('.month-nav');
  const row = page.locator('.row', { hasText: 'משכורת בית חולים מאיר' }).first();
  await row.waitFor();
  assert.match(await row.innerText(), /הגיע מוקדם, נספר בנובמבר/);
  assert.equal(await page.locator('.row', { hasText: 'משכורת' }).count(), 2);
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 9: two bank accounts: each balance in its own box, the other one is kept', async () => {
  const { page, db, errors } = await openMoneyHousehold(browser, server, HOUSEHOLDS.golan, '#/home');
  const card = page.locator('.cash');
  await card.waitFor();
  assert.match(await card.innerText(), /לאומי של אורי ₪14,200 \+ הפועלים של נועה ₪6,100/);
  await card.getByRole('button', { name: /לעדכן יתרות/ }).click();
  await page.fill('input[aria-label="יתרה בלאומי של אורי"]', '12,950');
  await page.click('.cash button[type="submit"]');
  await page.waitForSelector('text=כסף פנוי בחשבון');
  // Before: the one box wrote 12,950 into the first account as the total, and
  // the second account's 6,100 was added on top of it.
  assert.equal(db.tables.bank_accounts.find((a) => a.id === 'a1').balance, 12950);
  assert.equal(db.tables.bank_accounts.find((a) => a.id === 'a2').balance, 6100);
  assert.match(await page.locator('.cash').innerText(), /₪12,950 \+ הפועלים של נועה ₪6,100/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 10: the free cash counts what moved since the balance was typed', async () => {
  const { page, errors } = await openMoneyHousehold(browser, server, HOUSEHOLDS.ohana, '#/home');
  const card = page.locator('.cash');
  await card.waitFor();
  const text = await card.innerText();
  assert.match(text, /₪12,500/);
  assert.match(text, /עו״ש ₪9,000 ועוד ₪5,000 שזזו מאז העדכון פחות ₪1,500 באשראי שעוד לא ירד/);
  assert.match(text, /עודכן ב-1\.11/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 11: the 12-month report: empty months are empty, this month is marked', async () => {
  const { page, errors } = await openMoneyHousehold(browser, server, HOUSEHOLDS.katz, '#/money');
  await page.waitForSelector('.month-nav');
  await page.getByRole('button', { name: '12 החודשים האחרונים' }).click();
  await page.getByRole('button', { name: 'דוח' }).click();
  await page.waitForSelector('.yr-col');
  assert.equal(await page.locator('.yr-col.empty').count(), 6);
  assert.equal(await page.locator('.yr-col.now').count(), 1);
  assert.match(await page.locator('.card', { hasText: 'כמה נשאר בסוף כל חודש' }).innerText(), /0 מתוך 5 חודשים מלאים במינוס/);
  assert.equal(await page.locator('.yr-col.empty small.num').first().innerText(), '');
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 12: marking the rent as a fixed payment marks all its lines, and home shows it coming', async () => {
  const { page, db, errors } = await openMoneyHousehold(browser, server, HOUSEHOLDS.biton, '#/money');
  await page.waitForSelector('.month-nav');
  await page.locator('.row', { hasText: 'שכר דירה אבי מימון' }).first().click();
  const box = page.locator('.tx-fixed input');
  await box.waitFor();
  assert.equal(await box.isChecked(), false);
  assert.match(await page.locator('.tx-fixed').innerText(), /גם לשאר התנועות של שכר דירה אבי מימון/);
  await box.check();
  await page.waitForSelector('text=תשלום קבוע', { state: 'attached' });
  await page.waitForFunction(() => document.querySelector('.tx-fixed input').checked);
  const rent = db.tables.transactions.filter((t) => t.description === 'שכר דירה אבי מימון');
  assert.ok(rent.length >= 4);
  assert.ok(rent.every((t) => t.nature === 'fixed'));
  assert.ok(db.tables.transactions.filter((t) => t.description === 'שופרסל').every((t) => t.nature === 'variable'));
  await page.goto(page.url().replace('#/money', '#/home'));
  const tile = page.locator('.calm-tile', { hasText: 'בשבועיים הקרובים' });
  await tile.waitFor();
  // The rent marked by hand (3,600) and the phone bill found as monthly (59).
  assert.match(await tile.innerText(), /₪3,659/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 13: the gym is found as a monthly payment; "not fixed" is kept for the household', async () => {
  const { page, db, errors } = await openMoneyHousehold(browser, server, HOUSEHOLDS.amar, '#/money');
  await page.waitForSelector('.month-nav');
  await page.locator('.row', { hasText: 'הולמס פלייס' }).first().click();
  const box = page.locator('.tx-fixed input');
  await box.waitFor();
  assert.equal(await box.isChecked(), true);
  assert.match(await page.locator('.tx-fixed').innerText(), /זיהינו שזה חוזר כל חודש/);
  await box.uncheck();
  await page.waitForFunction(() => !document.querySelector('.tx-fixed input').checked);
  assert.deepEqual(db.tables.dupe_ok.map((r) => r.pair), ['nf:הולמס פלייס']);
  // Nothing was written to the lines themselves.
  assert.ok(db.tables.transactions.filter((t) => t.description === 'הולמס פלייס').every((t) => t.nature === 'variable'));
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 15: a yearly insurance can be spread over 12 months from its sheet', async () => {
  const { page, db, errors } = await openMoneyHousehold(browser, server, { ...HOUSEHOLDS.peretz, today: '2026-10-20', variable: [{ ...HOUSEHOLDS.peretz.variable[0], amount: 180 }] }, '#/money');
  await page.waitForSelector('.month-nav');
  await page.locator('.row', { hasText: 'הראל ביטוח רכב שנתי' }).first().click();
  const box = page.locator('.tx-year input');
  await box.waitFor();
  assert.match(await page.locator('.tx-year').innerText(), /₪300 בכל חודש/);
  await box.check();
  await page.waitForFunction(() => document.querySelector('.tx-year input').checked);
  assert.equal(db.tables.transactions.find((t) => t.description === 'הראל ביטוח רכב שנתי').spread, 'year');
  // A small purchase (180) has no such choice.
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  await page.locator('.row', { hasText: 'שופרסל' }).first().click();
  await page.waitForSelector('.tx-fixed');
  assert.equal(await page.locator('.tx-year').count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('round 16: the salary comes on the 10th: one tap starts the month on the 10th', async () => {
  const h = { ...HOUSEHOLDS.mizrahi, startDay: 1, today: '2026-12-05' };
  const { page, db, errors } = await openMoneyHousehold(browser, server, h, '#/plans');
  const offer = page.locator('.month-start-offer');
  await offer.waitFor();
  assert.match(await offer.innerText(), /בדרך כלל ב-10 לחודש/);
  assert.match(await offer.innerText(), /מ-10\.11 עד 9\.12/);
  await offer.getByRole('button', { name: 'לספור מה-10' }).click();
  await page.waitForFunction(() => !document.querySelector('.month-start-offer'));
  assert.equal(db.tables.households[0].month_start_day, 10);
  assert.deepEqual(errors, []);
  await page.close();
});

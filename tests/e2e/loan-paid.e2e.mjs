import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn, collectErrors } from './helpers.mjs';

// A loan against the lines really charged, on a made-up family.
let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

const now = new Date();
const day = (back, d) => { const x = new Date(now.getFullYear(), now.getMonth() - back, d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0'); };

async function open(hash, scheme = 'light') {
  const db = makeFakeDb();
  const line = (id, description, amount, tx_date) => ({ id, household_id: 'h1', created_by: 'u1', type: 'expense', nature: 'fixed', spread: 'month', source: 'import', account_id: 'a9', amount, description, category_id: 'home', tx_date, created_at: '2026-01-01T10:00:00Z' });
  // Paid three and one month ago; two months ago it did not come.
  db.tables.transactions.push(line('lp3', 'הלוואה בנק דוגמה', 1234, day(3, 10)), line('lp1', 'הלוואה בנק דוגמה', 1234, day(1, 10)),
    ...[4, 3, 2, 1].map((b) => ({ ...line('lr' + b, 'מאפייה בדויה ' + 'אבגדה'[b], 20 + b, day(b, 28)), nature: 'variable' })));
  db.tables.loans = [{ id: 'lo', household_id: 'h1', direction: 'iowe', counterparty: 'הלוואה בנק דוגמה', amount: 1234 * 6, monthly_amount: 1234, first_payment: day(3, 10), settled: false }];
  const page = await browser.newPage({ viewport: { width: 390, height: 900 }, colorScheme: scheme });
  const errors = collectErrors(page);
  await mockSupabase(page, db);
  await signIn(page, server.base);
  await page.goto(server.base + '/app/' + hash);
  return { page, errors };
}

test('assets: a payment that did not come is said, and is not taken off the balance', async () => {
  const { page, errors } = await open('#/assets');
  const row = page.locator('.row', { hasText: 'הלוואה בנק דוגמה' });
  await row.waitFor();
  const text = await row.textContent();
  assert.match(text, /תשלום אחד לא ירד/);
  // Six payments; two came, and this month's is counted once its day is here.
  const left = 6 - 2 - (now.getDate() >= 10 ? 1 : 0);
  assert.ok(text.includes((1234 * left).toLocaleString('en-US')), text);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the coming months: the loan is out of the fixed payments after its last one, and it says so', async () => {
  const { page, errors } = await open('#/plans/months');
  await page.locator('.fc-month').first().waitFor();
  await page.locator('.fc-month .row').last().click();
  assert.match(await page.locator('.fc-lines').textContent(), /הוצאות קבועות \(בלי הלוואה בנק דוגמה, שנגמר ב-\d\d\/\d{4}\)/);
  assert.deepEqual(errors, []);
  await page.close();
});

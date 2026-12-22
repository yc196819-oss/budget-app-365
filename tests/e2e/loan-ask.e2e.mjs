import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn, collectErrors } from './helpers.mjs';

// "Is this a loan?" on home, on a made-up family with a made-up bank.
let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

const today = new Date();
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const NAME = 'דוגמה פיננסים';

function withLoan(o = {}) {
  const db = makeFakeDb();
  // The mortgage of the shared family is answered already.
  db.tables.dupe_ok = [{ household_id: 'h1', pair: 'ln:משכנתא|4500' }];
  for (let i = 1; i <= 4; i++) db.tables.transactions.push({ id: 'ln' + i, household_id: 'h1', created_by: 'u1', type: 'expense', nature: 'variable', spread: 'month', source: 'import', account_id: 'a1', amount: 1200, description: NAME, category_id: null, tx_date: iso(new Date(today.getFullYear(), today.getMonth() - i, 10)), created_at: '2026-01-01T10:00:00Z', ...o });
  return db;
}
async function open(db, scheme = 'light') {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
  const errors = collectErrors(page);
  await mockSupabase(page, db);
  await signIn(page, server.base);
  await page.goto(server.base + '/app/#/home');
  await page.waitForSelector('.hero');
  const more = page.locator('.att-more');
  if (!(await page.locator('.ar-third').count()) && await more.count()) await more.click();
  return { page, errors };
}
const card = (page) => page.locator('.att-rise', { has: page.locator('.ar-third') });

test('"loan": what is left is asked, the loan is saved with the rest known, and undo takes it back', async () => {
  const db = withLoan();
  const { page, errors } = await open(db);
  const text = await card(page).textContent();
  assert.match(text, /זו הלוואה\?/);
  assert.match(text, /1,200/);
  assert.match(text, /כבר 4 חודשים/);
  await card(page).getByRole('button', { name: 'הלוואה', exact: true }).click();
  const save = page.locator('.sheet button[type="submit"]');
  assert.equal(await save.isDisabled(), true);
  await page.fill('.sheet input', 'בערך הרבה');
  assert.match(await page.locator('.sheet [role="alert"]').textContent(), /לא הבנתי/);
  await page.fill('.sheet input', '28,800');
  assert.match(await page.locator('.loan-preview').textContent(), /עוד 24 תשלומים/);
  await save.click();
  await page.waitForFunction(() => !document.querySelector('.sheet') && !document.querySelector('.ar-third'));
  await page.waitForFunction(() => document.body.textContent.includes('ההלוואה נוספה'));
  const [loan] = db.tables.loans;
  assert.deepEqual([loan.direction, Number(loan.amount), Number(loan.monthly_amount), loan.settled], ['iowe', 28800, 1200, false]);
  assert.match(loan.counterparty, /דוגמה פיננסים/);
  await page.getByRole('button', { name: 'ביטול' }).click();
  await card(page).waitFor();
  assert.equal(db.tables.loans.length, 0);
  assert.equal(db.tables.dupe_ok.length, 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('"don\'t know now": quiet, and nothing is saved as a loan', async () => {
  const db = withLoan();
  const { page } = await open(db);
  await card(page).getByRole('button', { name: 'משכנתא', exact: true }).click();
  await page.click('text=לא יודעים כרגע');
  await page.waitForFunction(() => !document.querySelector('.sheet') && !document.querySelector('.ar-third'));
  assert.equal((db.tables.loans || []).length, 0);
  assert.ok(db.tables.dupe_ok.some((r) => r.pair.startsWith('ll:')));
  await page.reload();
  await page.waitForSelector('.hero');
  assert.equal(await page.locator('.ar-third').count(), 0);
  await page.close();
});

test('"something else": kinds, a category only when left ticked, and installments with an end', async () => {
  const db = withLoan();
  db.tables.categories.push({ id: 'edu', name: 'חינוך', icon: null, kind: 'expense', parent_id: null, household_id: 'h1' });
  const { page, errors } = await open(db);
  await card(page).getByRole('button', { name: 'משהו אחר' }).click();
  assert.equal(await page.locator('.sheet h2').textContent(), 'אז מה זה?');
  // Kindergarten: a category fits, so it is shown first; unticked, nothing moves.
  await page.getByRole('button', { name: 'גן או לימודים' }).click();
  assert.match(await page.locator('.debt-cat').textContent(), /4 התנועות בקטגוריה "חינוך"/);
  await page.locator('.debt-cat input').uncheck();
  await page.locator('.mv-sub').getByRole('button', { name: 'שמירה' }).click();
  await page.waitForFunction(() => !document.querySelector('.sheet') && !document.querySelector('.ar-third'));
  const mine = () => db.tables.transactions.filter((t) => t.description === NAME);
  assert.ok(mine().every((t) => t.category_id == null));
  await page.getByRole('button', { name: 'ביטול' }).click();
  await card(page).getByRole('button', { name: 'משהו אחר' }).click();
  await page.getByRole('button', { name: 'קנייה בתשלומים' }).click();
  await page.fill('.mv-sub input', '3');
  await page.locator('.mv-sub').getByRole('button', { name: 'שמירה' }).click();
  await page.waitForFunction(() => !document.querySelector('.sheet') && !document.querySelector('.ar-third'));
  assert.ok(db.tables.dupe_ok.some((r) => r.pair.startsWith('fe:')));
  assert.equal((db.tables.loans || []).length, 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('no lender in the line: "what is this?", and the answer can be changed from the line', async () => {
  const db = withLoan({ description: 'העברה לדוד דוגמה' });
  const { page, errors } = await open(db);
  const ask = page.locator('.att-rise', { hasText: 'מה התשלום הזה?' });
  await ask.getByRole('button', { name: 'לא לשאול' }).click();
  await ask.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'ביטול' }).click();
  await ask.getByRole('button', { name: 'לבחור מה זה' }).click();
  await page.locator('.mv-pick', { hasText: 'מנוי' }).click();
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  assert.ok(db.tables.dupe_ok.some((r) => r.pair.startsWith('fk:subs|')));
  // Later: from the line itself, it was a loan after all.
  const line = async () => {
    await page.goto(server.base + '/app/#/money');
    await page.waitForSelector('.month-nav');
    await page.click('text=12 החודשים האחרונים');
    // (Away from the "קבוע" badge, which opens another sheet.)
    await page.locator('.list .row', { hasText: 'העברה לדוד דוגמה' }).first().click({ position: { x: 20, y: 12 } });
    await page.locator('.tx-said').waitFor();
  };
  await line();
  assert.match(await page.locator('.tx-said').textContent(), /מנוי/);
  await page.locator('.tx-said').getByRole('button', { name: 'לשנות' }).click();
  await page.locator('.mv-pick', { hasText: 'הלוואה' }).click();
  await page.fill('.sheet input', '12000');
  await page.locator('.sheet button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  await page.waitForFunction(() => document.body.textContent.includes('ההלוואה נוספה'));
  assert.equal(db.tables.loans.length, 1);
  assert.ok(!db.tables.dupe_ok.some((r) => r.pair.startsWith('fk:')));
  // Undo: the earlier answer is back.
  await page.getByRole('button', { name: 'ביטול' }).click();
  await page.waitForTimeout(500);
  assert.equal(db.tables.loans.length, 0);
  assert.ok(db.tables.dupe_ok.some((r) => r.pair.startsWith('fk:subs|')));
  assert.ok(db.tables.dupe_ok.some((r) => r.pair.startsWith('ln:העברה')));
  assert.deepEqual(errors, []);
  await page.close();
});

test('the card and both sheets pass axe, light and dark', async () => {
  const { createRequire } = await import('node:module');
  const axe = createRequire(import.meta.url).resolve('axe-core');
  for (const scheme of ['light', 'dark']) {
    const { page } = await open(withLoan(), scheme);
    const check = async (where) => {
      await page.waitForTimeout(700);
      const bad = await page.evaluate(async (sel) => (await window.axe.run(sel, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v) => v.id + ': ' + v.nodes.map((x) => x.target).join(' ')), where);
      assert.deepEqual(bad, [], scheme + ' ' + where);
    };
    // Playwright's evaluate of the file's text is not stopped by the page's CSP.
    await page.evaluate((await import('node:fs')).readFileSync(axe, 'utf8') + ';0');
    await check('.home-main');
    await card(page).getByRole('button', { name: 'הלוואה', exact: true }).click();
    await page.fill('.sheet input', '28800');
    await check('.sheet');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.sheet'));
    await card(page).getByRole('button', { name: 'משהו אחר' }).click();
    await page.getByRole('button', { name: 'קנייה בתשלומים' }).click();
    await check('.sheet');
    await page.close();
  }
});

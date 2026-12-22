import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn, collectErrors } from './helpers.mjs';

// Subscriptions on home, on a made-up family with made-up sums.
let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const ago = (n) => { const d = new Date(); return iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n)); };

function withSub(lines, answers = []) {
  const db = makeFakeDb();
  // The mortgage of the shared family is answered already.
  db.tables.dupe_ok = [{ household_id: 'h1', pair: 'ln:משכנתא|4500' }, ...answers.map((pair) => ({ household_id: 'h1', pair }))];
  [[200, 'מכולת דוגמה', 81], ...lines].forEach(([days, description, amount], i) => db.tables.transactions.push({ id: 'sb' + i, household_id: 'h1', created_by: 'u1', type: 'expense', nature: 'variable', spread: 'month', source: 'import', card_id: 'cs', amount, description, category_id: 'food', tx_date: ago(days), created_at: '2026-01-01T10:00:00Z' }));
  return db;
}
async function open(db, scheme = 'light') {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
  const errors = collectErrors(page);
  await mockSupabase(page, db);
  await signIn(page, server.base);
  await page.goto(server.base + '/app/#/home');
  await page.waitForSelector('.hero');
  return { page, errors };
}
const card = (page, title) => page.locator('.att-rise', { hasText: title });

test('a new one: "I know it" is kept and undone; "cancel" gives the words and follows the charges', async () => {
  const db = withSub([[3, 'NETFLIX.COM', 49.9]]);
  const { page, errors } = await open(db);
  const c = card(page, 'מנוי חדש: NETFLIX.COM');
  await c.getByRole('button', { name: 'מוכר לי' }).click();
  await c.waitFor({ state: 'detached' });
  assert.ok(db.tables.dupe_ok.some((r) => r.pair === 'sk:netflix|50'));
  await page.getByRole('button', { name: 'ביטול' }).click();
  await c.getByRole('button', { name: 'רוצה לבטל' }).click();
  assert.match(await page.locator('.sub-text').textContent(), /לבטל את המנוי שלי/);
  await page.getByRole('button', { name: 'ביטלתי, לעקוב אחרי החיובים' }).click();
  await c.waitFor({ state: 'detached' });
  assert.ok(db.tables.dupe_ok.some((r) => r.pair === 'sc:netflix|50|' + ago(0)));
  assert.deepEqual(errors, []);
  await page.close();
});

test('charged after it was cancelled: said once, with a second message', async () => {
  const db = withSub([[33, 'NETFLIX.COM', 49.9], [3, 'NETFLIX.COM', 49.9]], ['sc:netflix|50|' + ago(20)]);
  const { page } = await open(db);
  const c = card(page, 'ביטלתם, ועדיין מחייבים');
  await c.getByRole('button', { name: 'להודעה נוספת' }).click();
  assert.match(await page.locator('.sub-text').textContent(), /ובכל זאת חויבתי שוב/);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  await c.getByRole('button', { name: 'זה בסדר' }).click();
  await c.waitFor({ state: 'detached' });
  await page.close();
});

test('a yearly one about to renew; the cards and the sheet pass axe, light and dark', async () => {
  const { createRequire } = await import('node:module');
  const axe = (await import('node:fs')).readFileSync(createRequire(import.meta.url).resolve('axe-core'), 'utf8') + ';0';
  for (const scheme of ['light', 'dark']) {
    const { page } = await open(withSub([[355, 'NORTON *DEMO', 320]]), scheme);
    const check = async (where) => {
      await page.waitForTimeout(700);
      const bad = await page.evaluate(async (sel) => (await window.axe.run(sel, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v) => v.id + ': ' + v.nodes.map((x) => x.target).join(' ')), where);
      assert.deepEqual(bad, [], scheme + ' ' + where);
    };
    const c = card(page, 'מנוי שנתי מתחדש');
    await c.waitFor();
    await page.evaluate(axe);
    await check('.home-main');
    await c.getByRole('button', { name: 'רוצה לבטל' }).click();
    await check('.sheet');
    await page.close();
  }
});

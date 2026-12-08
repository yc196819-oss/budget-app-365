// Categories → "רק אשראי": the card purchases without the fixed charges,
// by card and against the month before (made-up household "credit").
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startServer, launchBrowser } from './helpers.mjs';
import { openMoneyHousehold } from './money-shots.mjs';
import { HOUSEHOLDS } from '../fixtures/money-households.mjs';

let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

test('only credit: card categories without rent, kindergarten or the fixed card charges; each card; the month before', async () => {
  const { page, errors } = await openMoneyHousehold(browser, server, HOUSEHOLDS.credit, '#/money');
  await page.waitForSelector('.month-nav');
  await page.click('.tabs >> text=קטגוריות');
  const all = await page.locator('.list').last().textContent();
  assert.match(all, /ילדים/, 'the kindergarten is in all spending');
  await page.click('button:has-text("רק אשראי")');
  const view = page.locator('.credit-view');
  await view.waitFor();
  const text = await view.textContent();
  assert.match(text, /קניות באשראי₪4,490/);
  assert.doesNotMatch(text, /ילדים/, 'kindergarten and the painting class are paid from the bank');
  assert.match(text, /ויזה.*1111.*₪3,760/);
  assert.match(text, /מסטרקארד.*2222.*₪730/);
  assert.match(text, /₪1,090 יותר מאשר באותו זמן באוקטובר \(₪3,400\)/);
  assert.match(text, /לא כולל 2 חיובים קבועים בכרטיסים \(₪350\)/);
  // "For next month": the supermarket went up, with a goal and a tip; the
  // furniture (new this month) comes after it, with no goal.
  const watch = await page.locator('.credit-watch').textContent();
  assert.match(watch, /לחודש הבא, שימו לב/);
  assert.match(watch, /מזון: עד עכשיו יצאו ₪2,480, ₪620 יותר.*הכי הרבה: שופרסל, 4 פעמים.*יעד לחודש הבא: עד ₪1,850\. לכתוב רשימה/);
  assert.ok(watch.indexOf('מזון') < watch.indexOf('דיור'));
  assert.match(watch, /דיור: עד עכשיו יצאו ₪900, ובחודשים הקודמים לא היו כאן קניות באשראי.*אם זו קנייה חד-פעמית/);
  // The choice stays after a reload.
  await page.reload();
  await page.waitForSelector('.month-nav');
  await page.click('.tabs >> text=קטגוריות');
  await page.locator('.credit-view').waitFor();
  assert.deepEqual(errors, []);
  await page.close();
});

test('12 months: a monthly average, no comparison', async () => {
  const { page, errors } = await openMoneyHousehold(browser, server, HOUSEHOLDS.credit, '#/money');
  await page.waitForSelector('.month-nav');
  await page.click('text=12 החודשים האחרונים');
  await page.click('.tabs >> text=קטגוריות');
  await page.click('button:has-text("רק אשראי")');
  const text = await page.locator('.credit-view').textContent();
  assert.match(text, /בממוצע ₪[\d,]+ לחודש/);
  assert.doesNotMatch(text, /יותר מאשר|פחות מאשר/);
  assert.deepEqual(errors, []);
  await page.close();
});

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
for (const dark of [false, true]) {
  test(`only credit passes WCAG 2 AA (${dark ? 'dark' : 'light'})`, async () => {
    const { page } = await openMoneyHousehold(browser, server, HOUSEHOLDS.credit, '#/money', { dark, axe: true });
    await page.waitForSelector('.month-nav');
    await page.click('.tabs >> text=קטגוריות');
    await page.click('button:has-text("רק אשראי")');
    await page.locator('.credit-watch').waitFor();
    await page.addScriptTag({ content: AXE });
    await page.waitForTimeout(700);
    const res = await page.evaluate(async () => window.axe.run(document.querySelector('.credit-view'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] }, resultTypes: ['violations'] }));
    assert.deepEqual(res.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(', ')), []);
    await page.close();
  });
}

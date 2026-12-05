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

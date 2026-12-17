import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn } from './helpers.mjs';

// A sheet on a phone: its handle really drags. A short pull springs back, a
// long pull closes it, and every way out (✕, scrim, Escape) leaves with a
// quick slide instead of vanishing.

let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

async function openAdd(page) {
  await page.click('.nav-add');
  await page.waitForSelector('.sheet');
  await page.waitForTimeout(500);
}
const sheetTop = (page) => page.evaluate(() => document.querySelector('.sheet').getBoundingClientRect().top);

test('a phone sheet follows the finger, springs back on a short pull and closes on a long one', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', bypassCSP: true });
  await mockSupabase(page, makeFakeDb());
  await signIn(page, server.base);
  await page.goto(server.base + '/app/#/home');
  await page.waitForSelector('.shell-main h1');
  await openAdd(page);
  const top = await sheetTop(page);
  const h = await page.locator('.sheet-handle').boundingBox();
  const x = h.x + h.width / 2, y = h.y + h.height / 2;

  // A short, slow pull: it moves with the finger, then comes back.
  await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= 6; i++) { await page.mouse.move(x, y + i * 10); await page.waitForTimeout(30); }
  assert.ok((await sheetTop(page)) > top + 40, 'the sheet follows the finger');
  await page.mouse.up();
  await page.waitForTimeout(450);
  assert.ok(Math.abs((await sheetTop(page)) - top) < 2, 'a short pull springs back');
  assert.equal(await page.locator('.sheet').count(), 1);

  // A long pull closes it.
  await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(x, y + i * 40); await page.waitForTimeout(16); }
  await page.mouse.up();
  await page.locator('.sheet').waitFor({ state: 'detached', timeout: 2000 });
  await page.close();
});

test('closing by ✕, scrim or Escape slides the sheet out, then it is gone', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', bypassCSP: true });
  await mockSupabase(page, makeFakeDb());
  await signIn(page, server.base);
  await page.goto(server.base + '/app/#/home');
  await page.waitForSelector('.shell-main h1');
  for (const how of ['x', 'scrim', 'escape']) {
    await openAdd(page);
    if (how === 'x') await page.click('.sheet-head .icon-btn');
    else if (how === 'scrim') await page.mouse.click(195, 30);
    else await page.keyboard.press('Escape');
    await page.waitForTimeout(60);
    const leaving = await page.evaluate(() => { const s = document.querySelector('.sheet'); return !!s && s.getAnimations().some((a) => a.playState === 'running'); });
    assert.ok(leaving, how + ': the sheet is sliding out, not vanishing');
    await page.locator('.sheet').waitFor({ state: 'detached', timeout: 1000 });
  }
  await page.close();
});

test('the sheet close button is 44×44', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', bypassCSP: true });
  await mockSupabase(page, makeFakeDb());
  await signIn(page, server.base);
  await page.goto(server.base + '/app/#/home');
  await page.waitForSelector('.shell-main h1');
  await openAdd(page);
  const b = await page.locator('.sheet-head .icon-btn').boundingBox();
  assert.ok(b.width >= 44 && b.height >= 44, JSON.stringify(b));
  await page.close();
});

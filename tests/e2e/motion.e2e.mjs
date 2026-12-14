import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn } from './helpers.mjs';

// Motion rules that are about time, not about one button:
// first visit to a screen is a show, coming back is about speed.

let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

// Entrances (CSS animations that end) running right now, and when the last one ends.
const entrances = (page) => page.evaluate(() => {
  const a = document.getAnimations().filter((x) => x.animationName && x.playState === 'running' && x.effect.getTiming().iterations !== Infinity && !x.effect.target.closest('nav, .sidebar, .toast'));
  return { count: a.length, endMs: Math.round(Math.max(0, ...a.map((x) => x.effect.getComputedTiming().endTime || 0))) };
});

test('coming back to a screen skips its entrance, and the month number is right at once', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', bypassCSP: true });
  await mockSupabase(page, makeFakeDb());
  await signIn(page, server.base);
  await page.goto(server.base + '/app/#/home');
  await page.waitForSelector('.hero-num');
  const first = await entrances(page);
  assert.ok(first.count >= 3, 'the first visit still has its entrance: ' + JSON.stringify(first));
  await page.waitForTimeout(1500);
  const final = await page.locator('.hero-num [aria-hidden]').textContent();

  await page.click('a.nav-item[href="#/money"]');
  await page.waitForSelector('.shell-main h1:has-text("כסף")');
  await page.waitForTimeout(1200);
  await page.click('a.nav-item[href="#/home"]');
  await page.waitForSelector('.hero-num');
  await page.waitForTimeout(40);
  const back = await entrances(page);
  assert.ok(back.count <= 1, 'coming back, nothing rises or grows: ' + JSON.stringify(back));
  assert.equal(await page.locator('.hero-num [aria-hidden]').textContent(), final, 'the number does not count up from 0 again');
  await page.close();
});

test('the month card has no light sweep', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', bypassCSP: true });
  await mockSupabase(page, makeFakeDb());
  await signIn(page, server.base);
  await page.goto(server.base + '/app/#/home');
  await page.waitForSelector('.hero');
  const sweep = await page.evaluate(() => getComputedStyle(document.querySelector('.hero'), '::after').animationName);
  assert.equal(sweep, 'none');
  await page.close();
});

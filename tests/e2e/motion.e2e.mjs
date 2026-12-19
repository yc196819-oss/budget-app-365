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

// The shopping tab is shown to the owner while it is being tried out.
const OWNER = (await import('node:fs')).readFileSync(new URL('./shop.e2e.mjs', import.meta.url), 'utf8').match(/const OWNER = '([^']+)'/)[1];

test('checking a shopping item: the box pops, the line crosses it out, then it slides into the cart', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', bypassCSP: true });
  const db = makeFakeDb();
  db.tables.shopping_items = ['חלב', 'לחם', 'ביצים', 'אורז'].map((name, i) => ({ id: 's' + i, household_id: db.hid, name, qty: null, aisle: null, done: i === 3, created_at: '2026-12-12T08:00:00Z' }));
  await mockSupabase(page, db);
  await signIn(page, server.base);
  await page.evaluate((e) => { const k = Object.keys(localStorage).find((x) => x.endsWith('-auth-token')); const x = JSON.parse(localStorage.getItem(k)); x.user.email = e; localStorage.setItem(k, JSON.stringify(x)); localStorage.setItem('owner:shop-as-user', '1'); }, OWNER);
  await page.goto(server.base + '/app/#/shop');
  await page.reload();
  const milk = page.locator('.shop-item:not(.done)').filter({ hasText: 'חלב' }).first();
  await milk.locator('input[type=checkbox]').waitFor();
  await page.waitForTimeout(800);
  await milk.locator('input[type=checkbox]').click();
  await page.waitForTimeout(40);
  const now = await page.evaluate(() => {
    const row = document.querySelector('.shop-item.just');
    return { tick: row && row.querySelector('input').getAnimations().some((a) => a.animationName === 'tick'), strike: row && getComputedStyle(row.querySelector('.shop-name')).textDecorationLine };
  });
  assert.ok(now.tick, 'the box pops');
  assert.match(now.strike || '', /line-through/);
  // It stays under the finger for a moment, then slides down into the cart.
  await page.waitForTimeout(1550);
  const slid = await page.evaluate(() => document.querySelector('[data-flip="s0"]').getAnimations().some((a) => /translateY/.test(JSON.stringify(a.effect.getKeyframes()))));
  assert.ok(slid, 'the item slides into the cart instead of jumping');
  await page.close();
});

test('a saved expense glows once where it landed in the list', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', bypassCSP: true });
  await mockSupabase(page, makeFakeDb());
  await signIn(page, server.base);
  await page.goto(server.base + '/app/#/money');
  await page.waitForSelector('.shell-main .row');
  await page.click('.nav-add');
  await page.waitForSelector('.sheet');
  await page.locator('.sheet input').first().fill('46 קפה בארומה');
  await page.locator('.sheet .btn:has-text("להוסיף")').click();
  await page.locator('.row.just-added').first().waitFor({ timeout: 4000 });
  const glow = await page.evaluate(() => document.querySelector('.row.just-added').getAnimations().some((a) => a.animationName === 'landed'));
  assert.ok(glow);
  await page.close();
});

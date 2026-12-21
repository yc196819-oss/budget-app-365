import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn } from './helpers.mjs';

let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

test('opening again is instant: the last data shows at once and refreshes in the background', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  const db = makeFakeDb();
  await mockSupabase(page, db);
  await signIn(page, server.base);
  await page.goto(server.base + '/app/#/home');
  await page.waitForSelector('.hero');
  await page.waitForTimeout(1200); // the copy is written shortly after loading
  // Next time the data is slow (a cold or far server): the screen does not wait.
  let release;
  const gate = new Promise((r) => { release = r; });
  await page.route('**/rest/v1/transactions*', async (r) => { await gate; return r.fallback(); });
  await page.route('**/rest/v1/memberships*', async (r) => { await gate; return r.fallback(); });
  const t0 = Date.now();
  await page.reload();
  await page.waitForSelector('.hero');
  assert.ok(Date.now() - t0 < 5000, 'shown from the copy, not after the data');
  assert.equal(await page.locator('.loading').count(), 0, 'no skeleton: real numbers right away');
  await page.waitForSelector('.refreshing:has-text("מתעדכן")');
  release();
  await page.waitForFunction(() => !document.querySelector('.refreshing'));
  await page.close();
});

test('with no connection at all, the app still opens with the last data and says it could not refresh', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
  const page = await context.newPage();
  await mockSupabase(page, makeFakeDb());
  await signIn(page, server.base);
  await page.goto(server.base + '/app/#/home');
  await page.waitForSelector('.hero');
  // Once more so the worker (now in control) keeps all of the app's files.
  await page.reload();
  await page.waitForSelector('.hero');
  await page.waitForTimeout(1500);
  await page.unroute('**/*.supabase.co/**');
  await page.route('**/*.supabase.co/**', (r) => r.abort('internetdisconnected'));
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('.hero');
  await page.waitForSelector('.toast:has-text("מוצגים הנתונים האחרונים")');
  await context.close();
});

test('signing out removes the data kept on the device', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  await mockSupabase(page, makeFakeDb());
  await signIn(page, server.base);
  await page.goto(server.base + '/app/#/home');
  await page.waitForSelector('.hero');
  await page.waitForTimeout(1200);
  assert.ok(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('cache:household:'))));
  await page.click('.topbar .icon-btn');
  await page.click('button:has-text("יציאה")');
  await page.waitForSelector('.login');
  assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('cache:')).length), 0);
  await page.close();
});

// The phone leaves the app and comes back after `minutes` (a fake clock jump).
async function leaveAndReturn(page, minutes) {
  await page.evaluate((ms) => {
    window.__vis = 'hidden';
    if (!window.__visPatched) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__vis });
      window.__visPatched = true;
    }
    document.dispatchEvent(new Event('visibilitychange'));
    const real = Date.now.bind(Date);
    const shift = (window.__shift || 0) + ms;
    window.__shift = shift;
    Date.now = () => real() + shift;
    window.__vis = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
  }, minutes * 60 * 1000);
}

async function openWithWorker(context) {
  const page = await context.newPage();
  await mockSupabase(page, makeFakeDb());
  await signIn(page, server.base);
  await page.waitForSelector('.hero');
  // The worker is installed, then a fresh load runs under it (as on a phone
  // that already has the app).
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForSelector('.hero');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.evaluate(() => { window.__sameLoad = true; });
  return page;
}

// A deploy: the worker file changes on the server (put back right after).
async function withDeploy(fn) {
  const fs = await import('node:fs');
  const file = new URL('../../public/sw.js', import.meta.url);
  const original = fs.readFileSync(file, 'utf8');
  try {
    // Any change to the app's files gives the worker a new version by itself.
    fs.writeFileSync(file, original + '\n// a new deploy\n');
    await fn();
  } finally {
    fs.writeFileSync(file, original);
  }
}

test('a quick look at another app: coming back does not reload the app, even after a deploy', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
  const page = await openWithWorker(context);
  await withDeploy(async () => {
    // Five quick trips out (a call, a message), 1 minute each.
    for (let i = 0; i < 5; i++) { await leaveAndReturn(page, 1); await page.waitForTimeout(600); }
    await page.waitForTimeout(3000);
  });
  assert.equal(await page.evaluate(() => window.__sameLoad === true), true, 'the same page, not reloaded');
  await context.close();
});

test('a new version reaches an app that stays open: after a long break it loads by itself', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
  const page = await openWithWorker(context);
  const before = await page.evaluate(async () => caches.keys());
  await withDeploy(async () => {
    // The person comes back to the app after 31 minutes in the background.
    await leaveAndReturn(page, 31);
    await page.waitForFunction(() => !window.__sameLoad, null, { timeout: 15000 });
  });
  await page.waitForSelector('.hero');
  const after = await page.evaluate(async () => caches.keys());
  assert.ok(after.some((k) => /^budget-app-[0-9a-f]{12}$/.test(k) && !before.includes(k)), 'running on the new version: ' + after.join());
  await context.close();
});

test('a new icon: its new address never gives the old picture kept on the device', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
  const page = await openWithWorker(context);
  const got = await page.evaluate(async () => {
    const icon = (await (await fetch('/manifest.json')).json()).icons[0].src;
    const name = (await caches.keys()).find((k) => k.startsWith('budget-app-'));
    // What a phone that installed long ago holds: the picture from before.
    await (await caches.open(name)).put(icon.split('?')[0], new Response('old picture'));
    const text = await (await fetch(icon)).text();
    return { versioned: icon.includes('?v='), old: text === 'old picture' };
  });
  assert.deepEqual(got, { versioned: true, old: false });
  await context.close();
});

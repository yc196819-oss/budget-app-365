import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn, collectErrors } from './helpers.mjs';

let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });
const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const SHOT = process.env.SHOT_DIR;

async function open({ scheme = 'light', status }) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: scheme, serviceWorkers: 'block', deviceScaleFactor: SHOT ? 2 : 1 });
  const errors = collectErrors(page);
  await mockSupabase(page, makeFakeDb());
  const state = { status, made: [], unlinked: [] };
  await page.route('**/api/whatsapp/status*', (r) => r.fulfill(json(state.status)));
  await page.route('**/api/whatsapp/code', (r) => {
    state.made.push(JSON.parse(r.request().postData()));
    return r.fulfill(json({ code: '482913', minutes: 15, link: 'https://wa.me/972500000000?text=' + encodeURIComponent('חיבור 482913') }));
  });
  await page.route('**/api/whatsapp/link', (r) => {
    state.unlinked.push(JSON.parse(r.request().postData()));
    state.status = { available: true, phone: '972500000000', link: null };
    return r.fulfill(json({ ok: true }));
  });
  await signIn(page, server.base);
  await page.goto(server.base + '/app/#/home');
  await page.waitForSelector('.hero');
  return { page, errors, state };
}

test('whatsapp: not offered when the server does not offer it', async () => {
  const { page } = await open({ status: { available: false } });
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.waitForSelector('text=תקלות ורעיונות לשיפור');
  assert.equal(await page.locator('text=וואטסאפ: לרשום').count(), 0);
  await page.close();
});

test('whatsapp: a code to send, the link that sends it, then linked and unlink', async () => {
  for (const scheme of SHOT ? ['light', 'dark'] : ['light']) {
    const { page, errors, state } = await open({ scheme, status: { available: true, phone: '972500000000', link: null } });
    await page.click('button[aria-label="פרופיל והגדרות"]');
    await page.click('text=וואטסאפ: לרשום הוצאות וקניות מהצ׳אט');
    await page.waitForSelector('.wa-view .badge');
    assert.match(await page.locator('.wa-view .badge').textContent(), /לא מחובר/);
    assert.equal(await page.locator('.wa-example').count(), 4);
    if (SHOT) await page.locator('.sheet').screenshot({ path: SHOT + '/wa-start-' + scheme + '.png' });

    await page.click('button:has-text("לחבר את הוואטסאפ")');
    await page.waitForSelector('.wa-code');
    assert.deepEqual(state.made, [{ householdId: 'h1' }]);
    assert.equal((await page.locator('.wa-digits').textContent()).trim(), '482 913');
    assert.equal(await page.locator('a:has-text("לפתוח את וואטסאפ ולשלוח")').getAttribute('href'), 'https://wa.me/972500000000?text=' + encodeURIComponent('חיבור 482913'));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'nothing off screen on a phone');
    if (SHOT) await page.locator('.sheet').screenshot({ path: SHOT + '/wa-code-' + scheme + '.png' });

    // Sent from WhatsApp: "שלחתי, לבדוק" shows it linked.
    state.status = { available: true, phone: '972500000000', link: { phone_last4: '0001', linked_at: '2026-12-17T15:00:00Z', last_used_at: null } };
    await page.click('button:has-text("שלחתי, לבדוק")');
    await page.waitForSelector('text=מחובר למספר שמסתיים ב-');
    assert.match(await page.locator('.wa-view .badge').textContent(), /^מחובר$/);
    if (SHOT) await page.locator('.sheet').screenshot({ path: SHOT + '/wa-linked-' + scheme + '.png' });

    await page.click('button:has-text("לנתק")');
    await page.click('button:has-text("בטוח?")');
    await page.waitForSelector('button:has-text("לחבר את הוואטסאפ")');
    assert.deepEqual(state.unlinked, [{ householdId: 'h1' }]);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

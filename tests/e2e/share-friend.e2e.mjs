import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn, collectErrors } from './helpers.mjs';

let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

// Chrome on Windows has navigator.share, but its sheet has no email and no
// chat. Made-up share code from the helpers.
async function open({ width, touch, shot }) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: touch, isMobile: touch });
  const errors = collectErrors(page);
  await page.addInitScript(() => { window.__shared = []; navigator.share = async (d) => { window.__shared.push(d); }; });
  await page.route('**/api/telemetry', (r) => r.fulfill({ status: 204, body: '' }));
  await mockSupabase(page, makeFakeDb());
  await signIn(page, server.base);
  await page.goto(server.base + '/app/?go=profile#/home');
  await page.waitForSelector('.share-card');
  await page.waitForSelector('.share-card .btn');
  if (shot) await page.locator('.share-card').screenshot({ path: shot });
  return { page, errors };
}

test('sharing on a computer: Gmail, the mail program, copy and WhatsApp at once, each with the ready message and the personal link', async () => {
  const { page, errors } = await open({ width: 1280, touch: false, shot: process.env.SHOT_DIR && process.env.SHOT_DIR + '/share-computer.png' });
  const more = page.locator('.share-card .share-more');
  await more.waitFor();
  assert.equal(await page.locator('.share-card button:has-text("לשתף עם חברים")').count(), 0, 'no button that opens the computer\'s share sheet');
  const gmail = await more.locator('a:has-text("Gmail")').getAttribute('href');
  assert.match(gmail, /^https:\/\/mail\.google\.com\/mail\/\?view=cm/);
  assert.match(new URL(gmail).searchParams.get('body'), /\?ref=a1b2c3/);
  assert.match(await more.locator('a:has-text("Outlook או מייל אחר")').getAttribute('href'), /^mailto:\?subject=/);
  assert.match(await more.locator('a:has-text("וואטסאפ")').getAttribute('href'), /^https:\/\/wa\.me\/\?text=/);
  assert.equal(await more.locator('button:has-text("להעתיק את ההודעה")').count(), 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('sharing on a phone: one button opens the phone\'s share sheet with the message', async () => {
  const { page, errors } = await open({ width: 390, touch: true });
  await page.click('.share-card button:has-text("לשתף עם חברים")');
  const shared = await page.evaluate(() => window.__shared);
  assert.equal(shared.length, 1);
  assert.match(shared[0].text, /\?ref=a1b2c3/);
  assert.equal(await page.locator('.share-card .share-more').count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

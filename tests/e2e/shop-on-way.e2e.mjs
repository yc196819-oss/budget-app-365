import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser } from './helpers.mjs';
import { HOUSEHOLDS, openHousehold as openIn } from './households.mjs';

// "יוצאים לקנות? להודיע בבית" and adding by voice. Made-up households; the
// server's answer and the phone's speech recognition are faked.
let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

const openHousehold = (h, setup) => openIn(browser, server, h, setup);
const withPartner = (db) => { db.tables.memberships.push({ ...db.tables.memberships[0], user_id: '99999999-9999-9999-9999-999999999999', display_name: 'דנה' }); };
async function onWay(page, answer) {
  const sent = [];
  await page.route('**/api/shop/on-my-way', (r) => {
    sent.push(JSON.parse(r.request().postData()));
    return r.fulfill({ status: answer.status || 200, contentType: 'application/json', body: JSON.stringify(answer.body) });
  });
  return sent;
}

for (const h of [HOUSEHOLDS[12], HOUSEHOLDS[0]]) {
  test('on my way (' + h.width + 'px): one tap tells the others in the home, and says who got it', async () => {
    const { page, db, errors } = await openHousehold(h, withPartner);
    const sent = await onWay(page, { body: { reached: ['דנה'], others: 1 } });
    const btn = page.locator('.onway-go');
    assert.equal((await btn.locator('b').textContent()).trim(), 'יוצאים לקנות? להודיע בבית');
    const box = await btn.boundingBox();
    const add = await page.locator('.shop-add').boundingBox();
    assert.ok(box.y < add.y, 'above the box to add');
    await btn.click();
    await page.waitForSelector('.onway-sent');
    assert.equal((await page.locator('.onway-sent b').textContent()).trim(), 'הודענו לדנה');
    assert.deepEqual(sent, [{ hid: db.hid }]);
    // No limit: tell again.
    await page.locator('.onway-again').click();
    for (let i = 0; i < 20 && sent.length < 2; i++) await page.waitForTimeout(100);
    assert.equal(sent.length, 2);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('on my way: nobody has notifications on, so the same message goes by WhatsApp, with the list', async () => {
  const { page, errors } = await openHousehold(HOUSEHOLDS[12], withPartner);
  await onWay(page, { body: { reached: [], others: 1 } });
  await page.locator('.shop-add .input').fill('לחם, חלב');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.shop-name');
  await page.locator('.onway-go').click();
  await page.waitForSelector('.onway-none');
  assert.match(await page.locator('.onway-none').textContent(), /אצל אף אחד בבית ההתראות לא פתוחות/);
  const wa = decodeURIComponent((await page.locator('.onway-wa').getAttribute('href')).replace('https://wa.me/?text=', ''));
  assert.match(wa, /יוצא\/ת לסופר/);
  assert.match(wa, /לחם/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('on my way: alone in the home, WhatsApp at once (no notification to send); an error is said', async () => {
  const alone = await openHousehold(HOUSEHOLDS[12]);
  const none = await onWay(alone.page, { body: { reached: [], others: 0 } });
  await alone.page.locator('.onway-go').click();
  await alone.page.waitForSelector('.onway-none');
  assert.match(await alone.page.locator('.onway-none').textContent(), /אין עוד מישהו בבית באפליקציה/);
  assert.equal(none.length, 0);
  await alone.page.close();

  const { page, errors } = await openHousehold(HOUSEHOLDS[12], withPartner);
  await onWay(page, { status: 502, body: { error: 'לא הצלחנו להודיע. נסו שוב.' } });
  await page.locator('.onway-go').click();
  await page.waitForSelector('.onway-err');
  assert.equal(await page.locator('.onway-err').textContent(), 'לא הצלחנו להודיע. נסו שוב.');
  assert.deepEqual(errors.filter((e) => !/502/.test(e)), []);
  await page.close();
});

test('someone at home adds to the list: the server is told, so the one on the way gets a notification', async () => {
  const { page, db, errors } = await openHousehold(HOUSEHOLDS[0], withPartner);
  const told = [];
  await page.route('**/api/shop/added', (r) => { told.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
  await page.locator('.shop-add .input').fill('חלב, לחם');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.shop-name').length === 2);
  for (let i = 0; i < 20 && !told.length; i++) await page.waitForTimeout(100);
  assert.deepEqual(told, [{ hid: db.hid, names: ['חלב', 'לחם'] }]);
  assert.deepEqual(errors, []);
  await page.close();
});

test('adding by voice: things said with no commas show in the box one by one, with amounts, and are added as such', async () => {
  const { page, errors } = await openHousehold(HOUSEHOLDS[12]);
  await page.evaluate(() => {
    window.SpeechRecognition = class {
      start() {
        setTimeout(() => {
          this.onresult({ results: [{ 0: { transcript: 'חלב שתי חלות וקילו עגבניות' }, isFinal: true, length: 1 }] });
          this.onend();
        }, 50);
      }
      stop() {}
    };
  });
  // The mic shows only where the browser can listen: the next render finds it.
  await page.locator('.shop-add .input').fill('x');
  await page.locator('.shop-add .input').fill('');
  await page.locator('.shop-mic').click();
  await page.waitForFunction(() => document.querySelector('.shop-add .input').value.includes(','));
  assert.equal(await page.locator('.shop-add .input').inputValue(), 'חלב, שתי חלות, קילו עגבניות');
  await page.locator('.shop-add button[type=submit]').click();
  await page.waitForFunction(() => document.querySelectorAll('.shop-name').length === 3);
  const names = await page.locator('.shop-name').allTextContents();
  assert.deepEqual(names.sort(), ['חלב', 'חלות', 'עגבניות'].sort());
  assert.deepEqual(errors, []);
  await page.close();
});

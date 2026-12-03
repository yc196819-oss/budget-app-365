import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser } from './helpers.mjs';
import { HOUSEHOLDS, openHousehold as openIn } from './households.mjs';

// "להזמין לרשימה": from the list, a link to the home's shopping list for
// someone without an account, sent by WhatsApp or copied; the open links are
// listed and can be cancelled. Made-up households, the server's answers faked.
let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

const openHousehold = (h, setup) => openIn(browser, server, h, setup);
const TOKEN = 'a'.repeat(32);
async function invites(page) {
  const sent = { made: [], cancelled: [], listed: [] };
  let links = [{ id: '11111111-1111-1111-1111-111111111111', label: 'סבתא', home: true, created_at: '2026-11-20T10:00:00Z', revoked: false, last_used_at: null, uses: 2 }];
  await page.route('**/api/shop/invites**', (r) => {
    const req = r.request();
    const url = new URL(req.url());
    if (req.method() === 'GET') { sent.listed.push(url.searchParams.get('hid')); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ links }) }); }
    if (req.method() === 'POST') {
      const b = JSON.parse(req.postData());
      sent.made.push(b);
      const link = { id: '22222222-2222-2222-2222-222222222222', label: b.label, home: true, created_at: '2026-11-27T10:00:00Z', revoked: false, last_used_at: null, uses: 0 };
      links = [link, ...links];
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ link, token: TOKEN }) });
    }
    sent.cancelled.push(url.pathname.split('/').pop() + '?' + url.searchParams.get('hid'));
    links = links.filter((l) => !url.pathname.endsWith(l.id));
    return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  });
  return sent;
}

for (const h of [HOUSEHOLDS[12], HOUSEHOLDS[3]]) {
  test('invite to the list (' + h.width + 'px): a visible button, a name, then WhatsApp or copy; the links open are listed and one is cancelled', async () => {
    const { page, db, errors } = await openHousehold(h);
    const sent = await invites(page);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    // The button is on the list's head, on the first screen.
    const btn = page.locator('.shop-listhead .shop-invite');
    assert.equal(await btn.textContent(), 'להזמין');
    assert.ok((await btn.boundingBox()).y < 300);
    await btn.click();
    await page.waitForSelector('.invite');
    assert.match(await page.locator('.invite-why').textContent(), /בלי חשבון, ובלי לראות שום דבר מהכסף/);
    await page.waitForSelector('.invite-list li');
    assert.match(await page.locator('.invite-list li').first().textContent(), /סבתא.*נפתח 2 פעמים/);
    await page.locator('.invite-form .input').fill('דנה');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.invite-made');
    assert.deepEqual(sent.made, [{ hid: db.hid, label: 'דנה' }]);
    const wa = decodeURIComponent((await page.locator('.invite-made a').getAttribute('href')).replace('https://wa.me/?text=', ''));
    assert.match(wa, new RegExp('/app/#/guest/' + TOKEN + '$'));
    assert.match(wa, /רשימת הקניות שלנו/);
    await page.locator('.invite-made button', { hasText: 'להעתיק' }).click();
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), new RegExp('#/guest/' + TOKEN));
    assert.equal(await page.locator('.invite-list li').count(), 2);
    await page.locator('.invite-list li', { hasText: 'סבתא' }).locator('button').click();
    await page.waitForFunction(() => document.querySelectorAll('.invite-list li').length === 1);
    assert.deepEqual(sent.cancelled, ['11111111-1111-1111-1111-111111111111?' + db.hid]);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    assert.deepEqual(errors, []);
    await page.close();
  });
}

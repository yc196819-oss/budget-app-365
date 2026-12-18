import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn, collectErrors } from './helpers.mjs';

let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

async function open({ email, setup, width = 390, time = null } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true });
  // A fixed clock, for what depends on the hour of the day.
  if (time) await page.clock.setFixedTime(time);
  const errors = collectErrors(page);
  const db = makeFakeDb();
  const sent = [];
  await page.route('**/api/telemetry', (r) => { sent.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 204, body: '' }); });
  if (setup) setup(db);
  await mockSupabase(page, db);
  await signIn(page, server.base);
  if (email) {
    // The owner's main screen also asks for the last price load and the kashrut queue.
    await page.route('**/api/admin/prices/load', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"running":false,"products":0,"offers":0,"chains":0,"mainChains":8,"lastRun":null}' }));
    await page.route('**/api/admin/kashrut?*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"counts":{"pending":0},"items":[],"next":null}' }));
    await page.evaluate((e) => {
      const k = 'sb-bwwupwbakefjhwropdin-auth-token';
      const s = JSON.parse(localStorage.getItem(k)); s.user.email = e; localStorage.setItem(k, JSON.stringify(s));
    }, email);
  }
  await page.goto(server.base + '/app/#/home');
  await page.reload();
  await page.waitForSelector('.hero');
  return { page, errors, db, sent };
}

test('export: two files, everything as JSON and the transactions as a CSV for Excel', async () => {
  const { page, errors } = await open();
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=המידע שלנו: קבצים, ייצוא ושחזור');
  const files = [];
  page.on('download', (d) => files.push(d));
  await page.click('text=להוריד את כל המידע');
  await page.waitForFunction(() => document.body.textContent.includes('ירדו שני קבצים'));
  await page.waitForTimeout(300);
  assert.equal(files.length, 2);
  const byName = Object.fromEntries(await Promise.all(files.map(async (d) => [d.suggestedFilename().replace(/-\d{4}-\d\d-\d\d/, ''), await readFile(await d.path(), 'utf8')])));
  const all = JSON.parse(byName['budget-all.json']);
  assert.ok(all.tables.transactions.length > 100);
  assert.equal(all.tables.categories.length, 6);
  assert.deepEqual(all.failed, []);
  const csv = byName['budget-transactions.csv'];
  // In Hebrew, money out in חובה and money in in זכות (round 14, Shabbat 3).
  assert.ok(csv.startsWith('﻿תאריך,תיאור,חובה (הוצאה),זכות (הכנסה),קטגוריה'));
  assert.match(csv, /,סונול,280,,רכב,/);
  assert.equal(csv.trim().split('\r\n').length, all.tables.transactions.length + 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('recycle bin: what was deleted is listed with the days left, and comes back with one tap', async () => {
  const removed = new Date(Date.now() - 2 * 86400000).toISOString();
  const restored = [];
  const { page, errors, db } = await open({
    setup: (d) => {
      d.tables.recycle_bin = [
        { id: 7, household_id: 'h1', tbl: 'transactions', removed_at: removed, data: { id: 'gone1', household_id: 'h1', type: 'expense', amount: 999, description: 'מחשב נייד', tx_date: new Date().toISOString().slice(0, 10), category_id: 'home' } },
        { id: 8, household_id: 'h1', tbl: 'goals', removed_at: removed, data: { id: 'g9', household_id: 'h1', name: 'חופשה ביוון', target_amount: 9000 } }
      ];
    }
  });
  await page.route('**/rest/v1/rpc/restore_from_bin', (r) => {
    const { p_id } = JSON.parse(r.request().postData());
    restored.push(p_id);
    const item = db.tables.recycle_bin.find((x) => x.id === p_id);
    db.tables.transactions.push(item.data);
    item.restored_at = new Date().toISOString();
    return r.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
  });
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=המידע שלנו: קבצים, ייצוא ושחזור');
  const bin = page.locator('.recycle-bin');
  await bin.locator('.bin-row').first().waitFor();
  assert.equal(await bin.locator('.bin-row').count(), 2);
  assert.match(await bin.textContent(), /מחשב נייד/);
  assert.match(await bin.textContent(), /עוד 28 ימים/);
  await page.click('button[aria-label="להחזיר: מחשב נייד"]');
  await page.waitForFunction(() => document.querySelectorAll('.recycle-bin .bin-row').length === 1);
  assert.deepEqual(restored, [7]);
  await page.waitForSelector('text=חזר למקום');
  assert.deepEqual(errors, []);
  await page.close();
});

test('the usage switch: on by default, and off stops sending anything from this device', async () => {
  const { page, sent } = await open();
  await page.waitForTimeout(4500);
  assert.ok(sent.some((b) => b.events.includes('app_open')), 'opening the app is counted');
  assert.ok(sent.some((b) => b.events.includes('open_mobile')), 'and on what kind of device (a phone here), nothing more about it');
  await page.click('button[aria-label="פרופיל והגדרות"]');
  const sw = page.locator('input[aria-label="עזרה בשיפור האפליקציה"]');
  assert.equal(await sw.isChecked(), true);
  await sw.click();
  assert.equal(await page.evaluate(() => localStorage.getItem('telemetry:off')), '1');
  const before = sent.length;
  await page.evaluate(() => { location.hash = '#/money'; });
  await page.reload();
  await page.waitForSelector('.hero, .money, main');
  await page.waitForTimeout(4500);
  assert.equal(sent.length, before);
  await page.close();
});

test('owner dashboard: only for the owner, with active people, return rate and failures', async () => {
  const { page: other } = await open();
  await other.click('button[aria-label="פרופיל והגדרות"]');
  assert.equal(await other.locator('text=לוח בעלים').count(), 0);
  await other.close();

  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com', width: 1280 });
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    active: { day: 3, week: 11, month: 25 }, retention: { started: 10, cameBack: 6, pct: 60 }, members: 31,
    use: [{ name: 'tx_add', count: 120 }], errors: { week: 2, top: [{ message: 'boom', count: 2, path: '#/home' }] },
    signedUp: 40, aiCost30d: 1.23, systemCost30d: 0.2,
    live: { users: 3, visitors: 1, screens: { home: 2, money: 1, login: 1 }, devices: { mobile: 3, desktop: 1 }, installed: 2 },
    funnel: { signups: 28, household: 15, tx: 7, import: 7, cameBack: 0, oldEnough: 0, byDay: { [new Date().toISOString().slice(0, 10)]: 2 } },
    daily: Array.from({ length: 14 }, (_, i) => ({ day: new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10), active: i, cost: 0.05 })),
    ownerCost30d: 0.9, sharing: { shares: 5, friends: 2, sharers: 1, mine: { shares: 3, friends: 4 } },
    cohorts: [{ week: '2026-11-01', signups: 12, household: 10, withData: 3, imported: 3, oldEnough: 0, cameBack: 0 }, { week: '2026-10-25', signups: 9, household: 8, withData: 2, imported: 2, oldEnough: 9, cameBack: 1 }],
    upload: { opened: 7, picked: 5, saved: 3, failedPeople: 2, files: [{ key: 'pdf', n: 4 }, { key: 'xlsx', n: 2 }], reasons: [{ key: 'pdf_scan', n: 2 }], leftAt: [{ key: 'review', n: 1 }] },
    users: [{ who: '#a1b2c3', name: 'רון', joined: '2026-10-28', lastSeen: '2026-11-01', opens: 9, added: 2, imports: 3, importFails: 1, asked: 14, aiCalls: 20, tokens: 51000, cost: 0.31, shares: 5, friends: 2, health: { level: 'good', label: 'משתמש פעיל, נעזר ביועץ', reasons: [] } },
      { who: '#bb22cc', name: '', joined: '2026-10-20', lastSeen: null, opens: 0, added: 0, imports: 0, importFails: 0, asked: 0, aiCalls: 0, tokens: 0, cost: 0, health: { level: 'stuck', label: 'נרשם ולא סיים הרשמה', reasons: ['נרשם לפני 15 ימים'] } }]
  }) }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[]}' }));
  await page.route('**/api/admin/reengage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"count":0,"preview":null}' }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ users: 5, visitors: 0, screens: { home: 5 }, devices: { mobile: 5, desktop: 0 }, installed: 1 }) }));
  await page.clock.install();
  await page.click('.side-profile');
  await page.click('text=לוח בעלים');
  const s = page.locator('.admin-stats');
  // A main screen with a button for each part, on a computer too; never sideways scrolling.
  await s.locator('.admin-tile').first().waitFor();
  // On a computer the question box is on the main screen, so no tile for it.
  assert.deepEqual(await s.locator('.admin-tile .bt-t').allTextContents(), ['פעילות ומשתמשים', 'תובנה של אתמול', 'פניות', 'רצף', 'מחירי סופר', 'כשרות', 'מצב המערכת', 'מיילים', 'חשבון הדמו']);
  assert.equal(await s.locator('.per-user').count(), 0);
  await s.locator('.admin-tile:has-text("מצב המערכת")').click();
  assert.match(await s.textContent(), /boom/);
  await s.locator('button:has-text("לוח הבעלים")').click();
  await s.locator('.admin-tile:has-text("פעילות ומשתמשים")').click();
  await s.locator('.per-user').waitFor();
  const noSideways = await page.evaluate(() => [...document.querySelectorAll('.sheet, .sheet *')].every((el) => el.scrollWidth <= el.clientWidth + 2 || getComputedStyle(el).overflowX === 'hidden' || el.tagName === 'TABLE'));
  assert.ok(noSideways, 'nothing scrolls sideways');
  const t = await s.textContent();
  assert.match(t, /60%/);
  assert.match(t, /הוספת תנועה/);
  // Per person: the name they gave, what they did and how they are doing; no email until asked.
  const row = await s.locator('.per-user .people-row').first().textContent();
  assert.match(row, /רון/);
  assert.match(row, /51,000 טוקנים/);
  // Sharing: per person, and in total with the owner's own apart.
  assert.match(row, /שיתף 5 · הצטרפו דרכו 2/);
  assert.match(await s.locator('.people-sharing').textContent(), /1 שיתפו \(5 פעמים ב-30 יום\) · הצטרפו דרכם 2.*דרכך: שיתפת 3, הצטרפו 4/s);
  assert.match(row, /משתמש פעיל/);
  assert.match(await s.locator('.per-user .people-row').nth(1).textContent(), /#bb22cc.*נרשם ולא סיים הרשמה/s);
  await s.locator('.per-user button.chip:has-text("תקועים")').click();
  assert.equal(await s.locator('.per-user .people-row').count(), 1);
  await s.locator('.per-user button.chip:has-text("הכול")').click();
  // The owner's own accounts are not in the list; their AI cost is given apart.
  assert.equal(await s.locator('.per-user .people-row').count(), 2);
  assert.match(await s.textContent(), /החשבונות שלך לא נספרים/);
  assert.match(await s.textContent(), /מתוכם \$0\.9 שלך/);
  assert.match(t, /\$1\.23/);
  assert.doesNotMatch(t, /@/, 'no email before it is asked for');
  // Live: who is on now, by screen and device; refreshed every 15 seconds.
  assert.match(t, /מחוברים עכשיו: 3/);
  assert.match(t, /\+ 1 לא מחוברים/);
  assert.match(t, /בית 2 · כסף 1 · כניסה 1/);
  assert.match(await s.locator('.admin-funnel').textContent(), /הקימו משק בית15 54%/);
  // By week of sign-up, and where uploads stop: numbers only, in Hebrew.
  const coh = await s.locator('.admin-cohorts').textContent();
  assert.match(coh, /01\.11.*12.*10.*3 25%/s);
  assert.match(coh, /מוקדם/);
  assert.match(coh, /25\.10.*1 11%/s);
  const up = await s.locator('.admin-upload').textContent();
  assert.match(up, /פתחו העלאה 7 · בחרו קובץ 5 · שמרו 3/);
  assert.match(up, /PDF סרוק בלי טקסט2/);
  assert.match(up, /במסך הבדיקה, לפני שמירה1/);
  assert.match(t, /נרשמו היום 2/);
  assert.match(t, /פעילים: היום 3 · השבוע 11 · החודש 25/);
  // An email only on request.
  await page.route('**/api/admin/email?who=*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ email: new URL(r.request().url()).searchParams.get('who') === '#a1b2c3' ? 'ron@example.com' : '' }) }));
  await s.locator('.per-user .people-row').first().locator('button:has-text("להציג מייל")').click();
  await s.locator('.people-email:has-text("ron@example.com")').waitFor();
  // "Who came in today?": one tap, a sentence, each person.
  await page.route('**/api/admin/today', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ day: '2026-11-04', items: [
    { who: '#a1b2c3', name: 'רון', first: '13:34', last: '17:27', newToday: false, opens: 4, added: 0, imports: 3, importFails: 0, asked: 12, aiCalls: 23, cost: 0.41, errors: 0, health: { level: 'good', label: 'משתמש פעיל, נעזר ביועץ', reasons: [] } },
    { who: '#dd33ee', name: 'נועה', first: '18:02', last: '18:02', newToday: true, opens: 1, added: 0, imports: 0, importFails: 0, asked: 0, aiCalls: 0, cost: 0, errors: 0, health: { level: 'stuck', label: 'לא העלה אף פירוט', reasons: [] } }] }) }));
  await s.locator('button:has-text("לוח הבעלים")').click();
  await s.locator('.admin-tile[data-k="inbox"]').click();
  await s.locator('.admin-today button:has-text("מי נכנס היום?")').click();
  const today = s.locator('.admin-today');
  await today.locator('.today-summary').waitFor();
  const sum = await today.locator('.today-summary').textContent();
  assert.match(sum, /היום נכנסו 2 משתמשים \(אחד חדש\)/);
  assert.match(sum, /אחד העלה פירוט/);
  assert.match(sum, /כדאי לעזור ל: נועה \(לא העלה אף פירוט\)/);
  assert.match(await today.locator('.people-row').first().textContent(), /13:34–17:27.*3 פירוטים.*12 שאלות ליועץ/s);
  await s.locator('button:has-text("לוח הבעלים")').click();
  await s.locator('.admin-tile:has-text("פעילות ומשתמשים")').click();
  await page.clock.runFor(16000);
  await page.waitForSelector('text=מחוברים עכשיו: 5');
  assert.deepEqual(errors, []);
  await page.close();
});

test('writing to the owner: an answer waits on the profile and home, opens as a conversation, and "still not working" reopens it', async () => {
  const sentReq = [];
  const replies = [];
  const { page, errors } = await open({ setup: (d) => {
    d.tables.feedback = [
      { id: 'f0', user_id: 'u1', kind: 'idea', text: 'רשימת קניות', status: 'done', owner_note: 'בדרך!', closed: true, helped: null, last_by: 'owner', last_at: '2026-11-03T10:00:00Z', user_seen_at: null, created_at: '2026-10-30T10:00:00Z' },
      { id: 'f9', user_id: 'u1', kind: 'bug', text: 'משהו ישן', status: 'new', closed: false, last_by: 'user', last_at: '2026-10-01T10:00:00Z', created_at: '2026-10-01T10:00:00Z' }
    ];
    d.tables.feedback_messages = [{ feedback_id: 'f0', author: 'owner', text: 'בדרך!', created_at: '2026-11-03T10:00:00Z' }];
  } });
  await page.route('**/api/feedback', (r) => { sentReq.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
  await page.route('**/api/feedback/f0', (r) => { replies.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, reopened: true }) }); });
  // The answer is waiting: on the home screen and on the profile button.
  await page.waitForSelector('.answer-notice:has-text("יש תשובה לפנייה שלך")');
  assert.equal(await page.locator('.topbar .fb-dot').textContent(), '1');
  await page.click('.topbar .icon-btn');
  await page.waitForSelector('.fb-has-answer:has-text("תשובה חדשה")');
  await page.click('text=תקלות ורעיונות לשיפור');
  const fb = page.locator('.feedback');
  await fb.locator('.fb-item').first().waitFor();
  assert.match(await fb.locator('.fb-item').first().textContent(), /תשובה חדשה/);
  assert.match(await fb.locator('.fb-item').nth(1).textContent(), /פתוחה · מחכה לתשובה/);
  // Opening it shows the conversation and marks the answer read.
  await fb.locator('.fb-item').first().click();
  await page.waitForSelector('.fb-msg.them:has-text("בדרך!")');
  for (let i = 0; i < 50 && !replies.length; i++) await page.waitForTimeout(100);
  assert.deepEqual(replies[0], { seen: true });
  // Closed: "it helped" or "still not working" (one message reopens it).
  await page.click('.fb-closed button:has-text("עדיין לא עובד")');
  await page.fill('textarea[aria-label="מה עדיין לא עובד"]', 'עדיין אין רשימה');
  await page.click('.fb-compose button:has-text("לשלוח")');
  await page.waitForSelector('text=הפנייה נפתחה מחדש');
  assert.deepEqual(replies[1], { message: 'עדיין אין רשימה' });
  // A new request.
  await page.click('text=→ הפניות שלי');
  await page.click('button:has-text("+ פנייה חדשה")');
  assert.ok(await page.locator('.feedback button[type=submit]').isDisabled());
  await page.fill('textarea[aria-label="הפנייה"]', 'הייבוא של הפירוט נתקע');
  await page.click('.feedback button[type=submit]');
  await page.waitForSelector('text=נשלח. תודה!');
  assert.equal(sentReq.length, 1);
  assert.equal(sentReq[0].kind, 'bug');
  assert.equal(sentReq[0].text, 'הייבוא של הפירוט נתקע');
  assert.deepEqual(errors, []);
  await page.close();
});

// A tiny real PNG (1x1), made-up content.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==', 'base64');

test('a picture with a request: shrunk on the device, sent after the text, and shown in the conversation', async () => {
  const sentImg = [];
  const { page, errors } = await open({ setup: (d) => {
    d.tables.feedback = [{ id: '11111111-1111-1111-1111-111111111111', user_id: 'u1', kind: 'bug', text: 'מסך נתקע', status: 'new', closed: false, last_by: 'user', last_at: '2026-11-07T10:00:00Z', created_at: '2026-11-07T10:00:00Z' }];
    d.tables.feedback_messages = [{ feedback_id: '11111111-1111-1111-1111-111111111111', author: 'user', text: 'צירפתי תמונה', image: '11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.png', created_at: '2026-11-07T10:01:00Z' }];
  } });
  await page.route('**/api/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"id":"33333333-3333-3333-3333-333333333333"}' }));
  await page.route('**/api/feedback/*/image', (r) => { sentImg.push({ url: r.request().url(), body: JSON.parse(r.request().postData()) }); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
  await page.route('**/api/feedback-image?**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.click('.topbar .icon-btn');
  await page.click('text=תקלות ורעיונות לשיפור');
  // The picture in an existing conversation.
  await page.locator('.feedback .fb-item').first().click();
  await page.waitForSelector('.fb-msg img.fb-img');
  // A new request with a picture.
  await page.click('text=→ הפניות שלי');
  await page.click('button:has-text("+ פנייה חדשה")');
  await page.fill('textarea[aria-label="הפנייה"]', 'הכפתור למטה מרצד');
  await page.setInputFiles('input[aria-label="צירוף תמונה"]', { name: 'shot.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForSelector('.img-pick-chosen img');
  await page.click('.feedback button[type=submit]');
  await page.waitForSelector('text=נשלח. תודה!');
  assert.equal(sentImg.length, 1);
  assert.match(sentImg[0].url, /\/api\/feedback\/33333333-3333-3333-3333-333333333333\/image$/);
  assert.match(sentImg[0].body.data, /^data:image\/jpeg;base64,/);
  assert.deepEqual(errors, []);
  await page.close();
});

// A screenshot that is only on the clipboard: Ctrl+V in the text box.
async function pastePng(page, selector, png, text) {
  await page.locator(selector).evaluate((el, { b64, text }) => {
    const dt = new DataTransfer();
    if (b64) dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'image.png', { type: 'image/png' }));
    if (text) dt.setData('text/plain', text);
    el.focus();
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, { b64: png ? png.toString('base64') : '', text });
}

test('a screenshot pasted into the request (Ctrl+V) is attached, in a new request and in a reply', async () => {
  const sentImg = [];
  const { page, errors } = await open({ width: 1280, setup: (d) => {
    d.tables.feedback = [{ id: '44444444-4444-4444-4444-444444444444', user_id: 'u1', kind: 'bug', text: 'הכפתור לא עובד', status: 'new', closed: false, last_by: 'user', last_at: '2026-11-07T10:00:00Z', created_at: '2026-11-07T10:00:00Z' }];
    d.tables.feedback_messages = [];
  } });
  await page.route('**/api/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"id":"33333333-3333-3333-3333-333333333333"}' }));
  await page.route('**/api/feedback/*/image', (r) => { sentImg.push(r.request().url()); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
  await page.goto(server.base + '/app/?go=profile%2Ffeedback#/home');
  await page.click('button:has-text("+ פנייה חדשה")');
  await page.waitForSelector('.img-pick-paste:has-text("להדביק")');
  await page.fill('textarea[aria-label="הפנייה"]', 'הכפתור למטה מרצד');
  // Text pastes as usual; a picture becomes the attachment.
  await pastePng(page, 'textarea[aria-label="הפנייה"]', null, 'טקסט');
  assert.equal(await page.locator('.img-pick-chosen').count(), 0);
  await pastePng(page, 'textarea[aria-label="הפנייה"]', PNG);
  await page.waitForSelector('.img-pick-chosen img');
  if (process.env.SHOT_DIR) await page.locator('.feedback').screenshot({ path: process.env.SHOT_DIR + '/paste-after.png' });
  assert.equal(await page.inputValue('textarea[aria-label="הפנייה"]'), 'הכפתור למטה מרצד', 'the picture is not pasted as text');
  await page.click('.feedback button[type=submit]');
  await page.waitForSelector('text=נשלח. תודה!');
  assert.match(sentImg[0], /\/api\/feedback\/33333333-3333-3333-3333-333333333333\/image$/);
  // In a reply to an open request.
  await page.locator('.feedback .fb-item').first().click();
  await pastePng(page, 'textarea[aria-label="הודעה"]', PNG);
  await page.waitForSelector('.fb-compose .img-pick-chosen img');
  assert.ok(await page.locator('.fb-compose button[type=submit]').isEnabled(), 'a picture alone can be sent');
  assert.deepEqual(errors, []);
  await page.close();
});

test('owner inbox: like a messaging app; unread first, the name, answer and close or ask, notes, read ticks', async () => {
  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com' });
  const acts = [];
  const items = [
    { id: 'f1', who: 'רון', label: '#abc123', kind: 'bug', status: 'new', screen: 'money', device: 'טלפון', created_at: '2026-11-02T10:00:00Z', last_at: '2026-11-02T10:05:00Z', last_by: 'user', unread: 2, pinned: false, archived: false, closed: false, helped: null, readByUser: false,
      messages: [{ author: 'user', text: 'הייבוא נתקע', created_at: '2026-11-02T10:00:00Z' }, { author: 'user', text: 'גם בקובץ השני', created_at: '2026-11-02T10:05:00Z' }] },
    { id: 'f2', who: '#ffee11', label: '#ffee11', kind: 'idea', status: 'done', created_at: '2026-11-01T10:00:00Z', last_at: '2026-11-01T12:00:00Z', last_by: 'owner', unread: 0, pinned: false, archived: false, closed: true, helped: true, readByUser: true,
      messages: [{ author: 'user', text: 'רעיון', created_at: '2026-11-01T10:00:00Z' }, { author: 'owner', text: 'נכנס לרשימה', created_at: '2026-11-01T12:00:00Z' }] }
  ];
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: { day: 1, week: 1, month: 1 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] } }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":0,"visitors":0,"screens":{},"devices":{"mobile":0,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items }) }));
  await page.route('**/api/admin/reengage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"count":0,"preview":null}' }));
  await page.route('**/api/admin/feedback/f1', (r) => { const b = JSON.parse(r.request().postData()); acts.push(b); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, mailed: !!b.mail }) }); });
  const drafts = [];
  await page.route('**/api/admin/feedback/f1/draft', (r) => { const b = JSON.parse(r.request().postData()); drafts.push(b); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: 'היי רון, תיקנו את הייבוא. סגור ופתח את האפליקציה ונסה שוב.', fixed: 'no', why: 'אין ברשימת השינויים תיקון לייבוא, ומאז שכתב הייבוא נכשל פעמיים' }) }); });
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  await page.click('.admin-tile[data-k="inbox"]');
  const inbox = page.locator('.admin-inbox');
  await inbox.waitFor();
  assert.equal(await inbox.locator('.inbox-unread-count').textContent(), '1');
  const rows = inbox.locator('.inbox-row');
  assert.match(await rows.first().textContent(), /רון/);
  assert.equal(await rows.first().locator('.inbox-badge').textContent(), '2');
  assert.match(await rows.nth(1).textContent(), /✓✓ נכנס לרשימה/);
  assert.doesNotMatch(await inbox.textContent(), /@/);
  // Filters.
  await inbox.locator('button.chip:has-text("רעיונות")').click();
  assert.equal(await inbox.locator('.inbox-row').count(), 1);
  await inbox.locator('button.chip:has-text("הכול")').click();
  // Open: marked read; answer with a quick reply, ask (stays open).
  await rows.first().click();
  const t = page.locator('.inbox-thread');
  await t.waitFor();
  assert.match(await t.textContent(), /גם בקובץ השני/);
  // A draft from the AI by where things stand, from the gist the owner typed; nothing is sent until he sends it.
  await t.locator('textarea[aria-label="תשובה לרון"]').fill('תיקנתי את הייבוא');
  await t.locator('.inbox-ai button:has-text("תוקן")').click();
  await page.waitForFunction(() => document.querySelector('textarea[aria-label="תשובה לרון"]').value.startsWith('היי רון'));
  assert.deepEqual(drafts, [{ status: 'fixed', hint: 'תיקנתי את הייבוא' }]);
  assert.equal(acts.filter((a) => !('draft' in a)).length, 1, 'only "seen"; the draft was not sent');
  // It checked: no fix found, so the owner is warned before sending.
  assert.match(await t.locator('.inbox-check').textContent(), /לא מצאתי שזה תוקן.*הייבוא נכשל פעמיים/s);
  await t.locator('.inbox-quick button:has-text("אפשר צילום מסך?")').click();
  await t.locator('button:has-text("לשאול אותו")').click();
  await page.waitForSelector('text=נשלח, הפנייה נשארת פתוחה');
  // A note only the owner sees.
  await t.locator('button[aria-label="אפשרויות"]').click();
  await t.locator('button:has-text("הערה פנימית")').click();
  await t.locator('textarea[aria-label="הערה פנימית"]').fill('לבדוק את הקובץ של מקס');
  await t.locator('button:has-text("לשמור הערה")').click();
  await page.waitForSelector('text=ההערה נשמרה');
  // Answer and close; pin.
  await t.locator('textarea[aria-label="תשובה לרון"]').fill('תוקן, נסו שוב');
  await t.locator('button:has-text("לענות ולסגור")').click();
  await page.waitForSelector('text=נשלח והפנייה נסגרה');
  await t.locator('button[aria-label="אפשרויות"]').click();
  await t.locator('button:has-text("להצמיד למעלה")').click();
  await page.waitForSelector('text=הוצמד למעלה');
  assert.deepEqual(acts.filter((a) => !('draft' in a)), [{ seen: true }, { message: 'אפשר צילום מסך?', close: false, mail: true }, { note: 'לבדוק את הקובץ של מקס' }, { message: 'תוקן, נסו שוב', close: true, mail: true }, { pinned: true }]);
  assert.ok(acts.every((a) => !('draft' in a) || !a.note), 'a note is never kept as the reply draft');
  assert.deepEqual(errors, []);
  await page.close();
});

test('owner inbox: an unsent answer waits in the reply box, is kept as typed, and is gone once sent', async () => {
  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com' });
  const acts = [];
  const items = [
    { id: 'f1', who: 'רון', label: '#abc123', kind: 'idea', status: 'new', created_at: '2026-11-02T10:00:00Z', last_at: '2026-11-02T10:00:00Z', last_by: 'user', unread: 0, pinned: false, archived: false, closed: false, helped: null, readByUser: false,
      draft: 'היי רון, זה כבר קיים.', messages: [{ author: 'user', text: 'רעיון', created_at: '2026-11-02T10:00:00Z' }] }
  ];
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: { day: 1, week: 1, month: 1 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] } }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":0,"visitors":0,"screens":{},"devices":{"mobile":0,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items }) }));
  await page.route('**/api/admin/reengage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"count":0,"preview":null}' }));
  await page.route('**/api/admin/feedback/f1', (r) => { acts.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  await page.click('.admin-tile[data-k="inbox"]');
  await page.locator('.admin-inbox .inbox-row').first().click();
  const box = page.locator('textarea[aria-label="תשובה לרון"]');
  assert.equal(await box.inputValue(), 'היי רון, זה כבר קיים.', 'the saved draft is in the box');
  assert.equal(acts.length, 0, 'opening it sends nothing');
  await box.fill('היי רון, זה כבר קיים. תודה!');
  for (let i = 0; i < 30 && !acts.length; i++) await page.waitForTimeout(100);
  assert.deepEqual(acts, [{ draft: 'היי רון, זה כבר קיים. תודה!' }], 'kept a moment after typing stops, not sent');
  // Leaving right after typing still keeps it.
  await box.fill('היי רון, זה כבר קיים. תודה רבה!');
  await page.click('.inbox-thread button[aria-label="חזרה לפניות"]');
  for (let i = 0; i < 30 && acts.length < 2; i++) await page.waitForTimeout(100);
  assert.deepEqual(acts[1], { draft: 'היי רון, זה כבר קיים. תודה רבה!' });
  await page.locator('.admin-inbox .inbox-row').first().click();
  assert.equal(await page.locator('textarea[aria-label="תשובה לרון"]').inputValue(), 'היי רון, זה כבר קיים. תודה רבה!', 'still there when opened again');
  await page.click('button:has-text("לענות ולסגור")');
  await page.waitForSelector('text=נשלח והפנייה נסגרה');
  assert.deepEqual(acts[2], { message: 'היי רון, זה כבר קיים. תודה רבה!', close: true, mail: true });
  assert.deepEqual(errors, []);
  await page.close();
});

test('the nightly email\'s button opens the owner dashboard itself, also after signing in; never for anyone else', async () => {
  const OWNER = 'budgetapp2852@gmail.com';
  const link = server.base + '/app/?go=profile%2Fadmin#/home';
  const { page, errors } = await open({ email: OWNER });
  const j = (b) => (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
  await page.route('**/api/admin/stats', j({ active: { day: 1, week: 1, month: 1 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] } }));
  await page.route('**/api/admin/live', j({ users: 0, visitors: 0, screens: {}, devices: { mobile: 0, desktop: 0 }, installed: 0 }));
  await page.route('**/api/admin/feedback', j({ items: [] }));
  await page.route('**/api/admin/reengage', j({ count: 0, preview: null }));
  // Signed in: straight to the dashboard, and the mark leaves the address.
  await page.goto(link);
  await page.waitForSelector('.admin-tile');
  assert.ok(!page.url().includes('go='), 'the address is clean');
  // Signed out: sign in first (Google comes back to the app without the mark), then the dashboard.
  const token = await page.evaluate(() => { const k = 'sb-bwwupwbakefjhwropdin-auth-token'; const t = localStorage.getItem(k); localStorage.removeItem(k); return t; });
  await page.goto(link);
  await page.waitForSelector('.login');
  await page.evaluate((t) => localStorage.setItem('sb-bwwupwbakefjhwropdin-auth-token', t), token);
  await page.goto(server.base + '/app/#/home');
  await page.waitForSelector('.admin-tile');
  // Taken once: opening the app again is the home screen.
  await page.reload();
  await page.waitForSelector('.hero');
  await page.waitForTimeout(800);
  assert.equal(await page.locator('.admin-tile').count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
  // Someone else with the same link: the home screen, no dashboard.
  const other = await open();
  await other.page.goto(link);
  await other.page.waitForSelector('.hero');
  await other.page.waitForTimeout(800);
  assert.equal(await other.page.locator('.admin-tile').count(), 0);
  await other.page.close();
});

test('owner inbox: swipe left sends the ready answer after a moment (undo stops it), swipe right sets it aside until tomorrow', async () => {
  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com' });
  const acts = [];
  const at = new Date().toISOString();
  const items = [
    { id: 'f1', who: 'רון', label: '#abc123', kind: 'bug', status: 'new', created_at: at, last_at: at, last_by: 'user', unread: 1, pinned: false, archived: false, closed: false, helped: null, readByUser: false,
      draft: 'היי רון, תיקנו. נסו שוב.', messages: [{ author: 'user', text: 'הייבוא נתקע', created_at: at }] },
    { id: 'f2', who: 'נועה', label: '#def456', kind: 'idea', status: 'new', created_at: at, last_at: at, last_by: 'user', unread: 0, pinned: false, archived: false, closed: false, helped: null, readByUser: false,
      draft: '', messages: [{ author: 'user', text: 'רעיון לקטגוריות', created_at: at }] }
  ];
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: { day: 1, week: 1, month: 1 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] } }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":0,"visitors":0,"screens":{},"devices":{"mobile":0,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items }) }));
  await page.route('**/api/admin/reengage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"count":0,"preview":null}' }));
  await page.route('**/api/admin/feedback/f*', (r) => { acts.push({ id: r.request().url().split('/').pop(), ...JSON.parse(r.request().postData()) }); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  await page.click('.admin-tile[data-k="inbox"]');
  const row = (who) => page.locator('.admin-inbox .inbox-swipe', { hasText: who });
  await row('רון').locator('.inbox-ready').waitFor();
  const swipe = async (who, dx) => {
    await row(who).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const b = await row(who).boundingBox();
    const y = b.y + b.height / 2;
    const x = b.x + b.width / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y + 1);
    await page.mouse.up();
  };
  // Left on a ready answer: gone from the list, nothing sent yet, "ביטול" brings it back.
  await swipe('רון', -180);
  await page.waitForSelector('.toast:has-text("התשובה תישלח לרון")');
  assert.equal(await row('רון').count(), 0, 'the row left the list');
  await page.click('.toast button:has-text("ביטול")');
  await row('רון').waitFor();
  await page.waitForTimeout(5600);
  assert.deepEqual(acts, [], 'undo: nothing was sent');
  // Again, and this time it goes after the toast.
  await swipe('רון', -180);
  for (let i = 0; i < 70 && !acts.length; i++) await page.waitForTimeout(100);
  assert.deepEqual(acts, [{ id: 'f1', message: 'היי רון, תיקנו. נסו שוב.', close: true, mail: true }]);
  // A short pull springs back and a tap still opens it.
  await swipe('נועה', -40);
  assert.equal(await row('נועה').count(), 1);
  // Left without a ready answer: it stays, and says why.
  await swipe('נועה', -180);
  await page.waitForSelector('.toast:has-text("אין תשובה מוכנה")');
  assert.equal(await row('נועה').count(), 1);
  // Right: set aside until tomorrow, found under "למחר", and back with one tap.
  await swipe('נועה', 180);
  await page.waitForSelector('.toast:has-text("הפנייה של נועה תחזור מחר")');
  assert.equal(await row('נועה').count(), 0);
  await page.click('.admin-inbox .chip:has-text("למחר")');
  await row('נועה').waitFor();
  await row('נועה').locator('.inbox-row').click();
  await page.click('.inbox-thread button[aria-label="אפשרויות"]');
  await page.click('button:has-text("להחזיר לרשימה")');
  assert.equal(acts.filter((a) => a.id === 'f2' && a.message).length, 0, 'setting aside sends nothing to the person');
  const z = acts.filter((a) => a.id === 'f2' && 'snooze' in a);
  assert.match(z[0].snooze, /^\d{4}-\d{2}-\d{2}$/, 'kept on the server until a day');
  assert.equal(z[z.length - 1].snooze, null, 'and back from the menu');
  assert.deepEqual(errors, []);
  await page.close();
});

test('a wrong file is removed whole: every line it brought, after a second tap to be sure', async () => {
  const { page, errors, db } = await open({
    setup: (d) => {
      d.tables.imports = [{ id: 'imp1', household_id: 'h1', file_name: 'cal-october.pdf', kind: 'pdf', rows: 2, date_from: '2026-10-01', date_to: '2026-10-20', created_at: '2026-10-28T20:00:00Z' }];
      d.tables.transactions.push(
        { id: 'x1', household_id: 'h1', type: 'expense', amount: 77, description: 'מהקובץ', tx_date: '2026-10-05', import_id: 'imp1', source: 'pdf' },
        { id: 'x2', household_id: 'h1', type: 'expense', amount: 88, description: 'מהקובץ', tx_date: '2026-10-06', import_id: 'imp1', source: 'pdf' }
      );
    }
  });
  const before = db.tables.transactions.length;
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=המידע שלנו: קבצים, ייצוא ושחזור');
  const files = page.locator('.import-files');
  await files.locator('.file-row').waitFor();
  assert.match(await files.textContent(), /cal-october\.pdf/);
  assert.match(await files.textContent(), /2 תנועות/);
  await files.locator('button[aria-label="למחוק את הקובץ cal-october.pdf"]').click();
  assert.equal(db.tables.transactions.length, before, 'the first tap only asks');
  await files.locator('button:has-text("בטוח? למחוק 2")').click();
  await page.waitForSelector('text=הקובץ נמחק עם 2 התנועות שלו');
  assert.equal(db.tables.transactions.length, before - 2);
  assert.ok(!db.tables.transactions.some((t) => t.import_id === 'imp1'));
  assert.ok(db.tables.imports[0].removed_at);
  assert.equal(await files.locator('.file-row').count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('an uploaded file gets a name of its own, and the original file name stays in view', async () => {
  const { page, errors, db } = await open({
    setup: (d) => {
      d.tables.imports = [
        { id: 'imp1', household_id: 'h1', file_name: 'Statement_1029384.pdf', kind: 'pdf', rows: 3, date_from: '2026-10-01', date_to: '2026-10-20', created_at: '2026-10-28T20:00:00Z' },
        { id: 'imp0', household_id: 'h1', file_name: null, kind: 'pdf', rows: 5, created_at: '2026-09-02T20:00:00Z' }
      ];
    }
  });
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=המידע שלנו: קבצים, ייצוא ושחזור');
  const files = page.locator('.import-files');
  await files.locator('.file-row').first().waitFor();
  assert.match(await files.textContent(), /פירוט שהועלה ב-02\.09/, 'a file from before names were kept still shows its date');
  await files.locator('button[aria-label="לתת שם לקובץ Statement_1029384.pdf"]').click();
  await files.locator('input[aria-label="שם לקובץ"]').fill('ויזה אוקטובר');
  await files.locator('button:has-text("לשמור")').click();
  await page.waitForSelector('text=השם נשמר');
  assert.equal(db.tables.imports.find((x) => x.id === 'imp1').title, 'ויזה אוקטובר');
  const row = files.locator('.file-row').first();
  assert.match(await row.textContent(), /ויזה אוקטובר/);
  assert.match(await row.locator('.file-original').textContent(), /Statement_1029384\.pdf/);
  // Clearing the name goes back to the original.
  await files.locator('button[aria-label="לתת שם לקובץ ויזה אוקטובר"]').click();
  await files.locator('input[aria-label="שם לקובץ"]').fill('');
  await files.locator('button:has-text("לשמור")').click();
  await page.waitForFunction(() => !document.querySelector('.file-name-form'));
  assert.equal(db.tables.imports.find((x) => x.id === 'imp1').title, null);
  assert.equal(await files.locator('.file-original').count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('emails to users: one per step, read before sending, a test to yourself, and sent only after a second tap', async () => {
  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com' });
  const posts = [];
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: { day: 1, week: 1, month: 1 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] } }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":0,"visitors":0,"screens":{},"devices":{"mobile":0,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[]}' }));
  const mail = (subject) => ({ subject, text: 'היי,\nקובי', html: '' });
  let left = 7;
  let testFails = true;
  await page.route('**/api/admin/reengage', async (r) => {
    if (r.request().method() === 'POST') {
      const body = JSON.parse(r.request().postData() || '{}');
      posts.push(body);
      if (body.test && testFails) return r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'השרת לא מחובר לשום שירות לשליחת מיילים (לא Resend ולא Gmail/SMTP).' }) });
      if (body.test) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"test":true,"to":"budgetapp2852@gmail.com","provider":"smtp"}' });
      await new Promise((ok) => setTimeout(ok, 120));
      left -= 1;
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sent: 1, failed: 0, left }) });
    }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ mail: { ready: true }, stopped: 2,
      kpis: { month: { sent: 38, failed: 0 }, clicked: 16, went: 38, clickPct: 42, uploaded: 9, people: 21, stopped: 2, stoppedPct: 5 }, campaigns: [
      { id: 'start', title: 'נרשמו ולא פתחו משק בית', count: 14, preview: mail('נשארו לך 2 דקות להתחיל'), done: { sent: 13, failed: 1, last: '2026-11-04T19:28:00Z', clicked: 5, uploaded: 0 } },
      { id: 'first', title: 'פתחו משק בית ולא העלו פירוט', count: 12, preview: mail('עוד צעד אחד, ורואים לאן הכסף הולך') },
      { id: 'more', title: 'העלו פירוט, פחות מ-6 חודשים', count: 7, preview: mail('טיפ קטן שיעשה את התקציב הרבה יותר מדויק') }
    ] }) });
  });
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  await page.click('.admin-tile:has-text("מיילים")');
  const card = page.locator('.admin-reengage');
  await card.waitFor();
  assert.equal(await card.locator('.campaign').count(), 3);
  // What already went out, and who asked to stop.
  assert.match(await card.locator('.campaign-start .campaign-done').textContent(), /נשלח ל-13 · לחצו 5 \(38%\) · נכשל 1 · אחרון 04\.11/);
  // The four numbers on top.
  assert.match(await card.locator('.mb-kpis').textContent(), /נשלחו החודש\s*38.*לחצו על הכפתור\s*42%.*העלו פירוט אחרי המייל\s*9.*מתוך 21/);
  // Emails waiting for people, never sent yet, come first and are marked.
  assert.match(await card.locator('.mb-tabs [aria-selected="true"]').textContent(), /לשלוח\s*3/);
  assert.match(await card.locator('.campaign').first().getAttribute('class'), /campaign-first is-new/);
  assert.equal(await card.locator('.campaign-more .campaign-done').count(), 0);
  assert.match(await card.locator('.campaign-stopped').textContent(), /ביקשו הסרה\s*2/);
  const more = card.locator('.campaign-more');
  assert.equal(await more.locator('iframe.mail-preview').count(), 0, 'the email itself opens on request');
  await more.locator('.mb-peek').click();
  assert.match(await more.textContent(), /טיפ קטן שיעשה את התקציב/);
  // The email itself, with its design.
  await more.frameLocator('iframe.mail-preview').locator('a:has-text("להשלים את התמונה")').waitFor();
  assert.ok(await more.frameLocator('iframe.mail-preview').locator('img[src$="/wallet-192.png"]').count());
  // A test that fails says why, in the row, and stays there.
  await more.locator('button:has-text("ניסיון אליי")').click();
  await more.locator('.mail-job.is-error').waitFor();
  assert.match(await more.locator('.mail-job').textContent(), /לא מחובר לשום שירות לשליחת מיילים/);
  assert.ok(await more.locator('.mail-steps .st-fail').count());
  // A test that goes: each step gets its ✓, and where it went.
  testFails = false;
  await more.locator('button:has-text("ניסיון אליי")').click();
  await more.locator('.mail-job.is-done').waitFor();
  assert.equal(await more.locator('.mail-steps .st-ok').count(), 3);
  assert.match(await more.locator('.mail-job').textContent(), /נשלח אל budgetapp2852@gmail\.com דרך Gmail \/ SMTP/);
  assert.deepEqual(posts, [{ campaign: 'more', test: true }, { campaign: 'more', test: true }]);
  await more.locator('button:has-text("לשלוח ל-7")').click();
  assert.equal(posts.length, 2, 'the first tap only asks');
  await more.locator('button:has-text("בטוח? לשלוח עכשיו ל-7")').click();
  // While it sends, the envelope flies and the bar fills with the real count.
  await more.locator('.mail-job.is-active').waitFor();
  await more.locator('.mail-job.is-done').waitFor({ timeout: 10000 });
  assert.match(await more.locator('.mail-count').textContent(), /נשלחו 7 מתוך 7/);
  assert.match(await more.locator('.mail-bar i').getAttribute('style'), /width: ?100%/);
  const sends = posts.filter((p) => !p.test);
  assert.equal(sends.length, 7, 'one at a time, so the progress is real');
  assert.deepEqual(sends[0], { campaign: 'more', test: false, limit: 1 });
  assert.match(await more.textContent(), /אין כרגע למי לשלוח/);
  assert.match(await card.locator('.campaign-start').textContent(), /14/, 'the other emails stay as they were');
  assert.deepEqual(errors.filter((e) => !/status of 502/.test(e)), [], 'only the failed test send, on purpose');
  await page.close();
});

test('emails to users: the history of who got which, who clicked, and who asked to stop', async () => {
  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com' });
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: { day: 1, week: 1, month: 1 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] } }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":0,"visitors":0,"screens":{},"devices":{"mobile":0,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[]}' }));
  await page.route('**/api/admin/reengage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ mail: { ready: true }, stopped: 1, campaigns: [{ id: 'nudge', title: 'נכנסו ולא העלו פירוט (מכתב אישי עם תמונה)', count: 4, preview: { subject: 'דקה אחת, והתמונה שלך מוכנה', text: 'היי', html: '' } }] }) }));
  let asked = 0;
  await page.route('**/api/admin/mail/history', (r) => { asked++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    rows: [
      { name: 'דנה', code: '#a1b2c3', email: 'da***@example.test', campaign: 'nudge', title: 'נכנסו ולא העלו פירוט', at: '2026-11-10T10:00:00Z', ok: true, clicked: '2026-11-10T12:30:00Z', uploaded: '2026-11-10T12:41:00Z' },
      { name: '', code: '#d4e5f6', email: 'yo***@example.test', campaign: 'first', title: 'פתחו משק בית ולא העלו פירוט', at: '2026-11-02T10:00:00Z', ok: false, clicked: null }
    ],
    stopped: [{ name: '', code: '#d4e5f6', email: 'yo***@example.test', at: '2026-11-03T08:00:00Z' }],
    byCampaign: { nudge: { title: 'נכנסו ולא העלו פירוט', sent: 1, failed: 0, clicked: 1, uploaded: 1 }, first: { title: 'פתחו משק בית ולא העלו פירוט', sent: 0, failed: 1, clicked: 0 } }
  }) }); });
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  await page.click('.admin-tile:has-text("מיילים")');
  const card = page.locator('.admin-reengage');
  await card.waitFor();
  assert.equal(asked, 0, 'opened on request only');
  await card.locator('.mh-open').click();
  const h = card.locator('.mail-history');
  await h.waitFor();
  assert.match(await h.locator('.mh-sum').textContent(), /נכנסו ולא העלו פירוט.*נשלח 1 · לחצו 1 \(100%\)/);
  assert.equal(await h.locator('.mh-list li').count(), 2);
  assert.match(await h.locator('.mh-list li').first().textContent(), /דנה.*da\*\*\*@example\.test.*נכנסו ולא העלו פירוט.*נשלח.*לחץ 1\d:\d\d.*העלה פירוט ✓/);
  await h.locator('.chip:has-text("לחצו")').click();
  assert.equal(await h.locator('.mh-list li').count(), 1);
  await h.locator('.chip:has-text("העלו אחרי")').click();
  assert.equal(await h.locator('.mh-list li').count(), 1);
  await h.locator('.chip:has-text("נכשלו")').click();
  assert.match(await h.locator('.mh-list li').first().textContent(), /#d4e5f6.*נכשל/);
  await card.locator('.mh-stopped').click();
  assert.match(await card.locator('.mb-stopped li').first().textContent(), /#d4e5f6.*ביקש הסרה · 03\.11/);
  assert.equal(asked, 1, 'loaded once for both tabs');
  assert.deepEqual(errors, []);
  await page.close();
});

test('emails to users: when the server cannot email people yet, the dashboard says so and only a test can be sent', async () => {
  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com' });
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: { day: 1, week: 1, month: 1 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] } }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":0,"visitors":0,"screens":{},"devices":{"mobile":0,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[]}' }));
  await page.route('**/api/admin/reengage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ mail: { ready: false, resendTestOnly: true }, campaigns: [{ id: 'more', title: 'העלו פירוט, פחות מ-6 חודשים', count: 7, preview: { subject: 'טיפ', text: 'היי' } }] }) }));
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  await page.click('.admin-tile:has-text("מיילים")');
  const card = page.locator('.admin-reengage');
  await card.waitFor();
  assert.match(await card.locator('.mail-not-ready').textContent(), /עוד לא מוגדר לשלוח מיילים/);
  assert.equal(await card.locator('button:has-text("לשלוח ל-7")').count(), 0);
  assert.equal(await card.locator('button:has-text("ניסיון אליי")').count(), 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('owner: prices come from the chains\' own files; the paid service is not offered', async () => {
  const { page } = await open({ email: 'budgetapp2852@gmail.com' });
  for (const p of ['stats', 'live', 'feedback', 'reengage']) await page.route('**/api/admin/' + p, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: p === 'stats' ? JSON.stringify({ active: { day: 1, week: 1, month: 1 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] } }) : p === 'live' ? '{"users":0,"visitors":0,"screens":{},"devices":{"mobile":0,"desktop":0},"installed":0}' : p === 'feedback' ? '{"items":[]}' : '{"count":0,"preview":null}' }));
  await page.route('**/api/admin/kosher**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"products":0,"confirmed":0,"waiting":[]}' }));
  await page.route('**/api/admin/prices/load', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"running":false,"products":0,"offers":0,"chains":0,"wanted":0}' }));
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  await page.locator('.admin-tile:has-text("מחירי סופר")').click();
  await page.locator('.price-seed').waitFor();
  assert.doesNotMatch(await page.locator('.admin-stats').textContent(), /Apify/);
  await page.close();
});

test('owner on a phone: yesterday\'s insight asks the AI why with one tap; the streak counts days that ended with every request answered', async () => {
  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com' });
  const il = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const day = (b) => il(Date.now() - b * 86400000);
  const daily = Array.from({ length: 30 }, (_, i) => ({ day: day(29 - i), active: i === 28 ? 4 : 10, cost: 0.1 }));
  const at = (b, h) => new Date(Date.parse(day(b) + 'T' + String(h).padStart(2, '0') + ':00:00+02:00')).toISOString();
  // Answered the same day two days ago and yesterday; one waits from today.
  const items = [
    { id: 'f1', who: 'רון', kind: 'bug', status: 'done', last_by: 'owner', closed: false, archived: false, unread: 0, pinned: false, last_at: at(1, 12), created_at: at(2, 9), draft: '',
      messages: [{ author: 'user', text: 'נתקע', created_at: at(2, 9) }, { author: 'owner', text: 'תוקן', created_at: at(2, 10) }, { author: 'user', text: 'שוב', created_at: at(1, 9) }, { author: 'owner', text: 'עכשיו?', created_at: at(1, 12) }] },
    { id: 'f2', who: 'נועה', kind: 'idea', status: 'new', last_by: 'user', closed: false, archived: false, unread: 1, pinned: false, last_at: new Date(Date.now() - 60000).toISOString(), created_at: new Date(Date.now() - 60000).toISOString(), draft: '',
      messages: [{ author: 'user', text: 'רעיון', created_at: new Date(Date.now() - 60000).toISOString() }] }
  ];
  let asked = null;
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: { day: 9, week: 20, month: 40 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] }, daily, funnel: { signups: 0, household: 0, tx: 0, import: 0, cameBack: 0, oldEnough: 0, byDay: {} } }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":1,"visitors":0,"screens":{},"devices":{"mobile":1,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items }) }));
  await page.route('**/api/admin/reengage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"count":0,"preview":null}' }));
  await page.route('**/api/admin/ask', (r) => { asked = JSON.parse(r.request().postData()); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ answer: 'אולי בגלל החג.' }) }); });
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  const s = page.locator('.admin-stats');
  const ins = s.locator('.admin-tile[data-k="insight"]');
  await ins.locator('.bt-insight').waitFor();
  assert.equal(await ins.locator('.bt-insight').textContent(), 'אתמול היו 4 פעילים, 60% פחות מהרגיל (בדרך כלל 10).');
  const st = s.locator('.admin-tile[data-k="streak"]');
  await st.locator('.bt-big').waitFor();
  assert.match(await st.textContent(), /2ימים/);
  assert.match(await st.textContent(), /יש פניות שמחכות היום/);
  assert.equal(await st.locator('.bt-week i.is-open').count(), 1, 'today still open');
  await ins.click();
  await s.locator('.admin-ask-answer').waitFor();
  assert.match(asked.q, /^למה אתמול היו פחות פעילים מהרגיל/);
  assert.match(await s.locator('.admin-ask-answer').textContent(), /אולי בגלל החג/);
  await s.locator('button:has-text("לוח הבעלים")').click();
  await st.click();
  await s.locator('.admin-inbox').waitFor();
  assert.deepEqual(errors, []);
  await page.close();
});

test('owner on a phone: the morning story opens once a day, card by card, each opens its part, and a question about a card goes to the AI', async () => {
  // The story opens by itself only from 6 in the morning (Israel time), so
  // the clock is fixed at 9:00; at night the test would fail.
  const nine = new Date(); nine.setUTCHours(7, 0, 0, 0);
  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com', time: nine });
  await page.evaluate(() => localStorage.removeItem('adminStoryDay'));
  const at = new Date(nine.getTime() - 3 * 3600000).toISOString();
  const items = [{ id: 'f1', who: 'רון', kind: 'bug', status: 'new', last_by: 'user', closed: false, archived: false, unread: 1, pinned: false, last_at: at, created_at: at, draft: 'היי רון, תיקנו.', messages: [{ author: 'user', text: 'נתקע', created_at: at }] }];
  let asked = null;
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: { day: 3, week: 9, month: 20 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] } }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":1,"visitors":0,"screens":{},"devices":{"mobile":1,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items }) }));
  await page.route('**/api/admin/reengage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"count":0,"preview":null}' }));
  await page.route('**/api/admin/prices/load', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ running: false, mainChains: 2, lastRun: { ended_at: at, added: 900, chains: [{ key: 'a', name: 'רשת א', count: 5 }, { key: 'b', name: 'רשת ב', count: 0, error: 'timeout' }] } }) }));
  await page.route('**/api/admin/ask', (r) => { asked = JSON.parse(r.request().postData()); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ answer: 'רשת ב לא שלחה קובץ הלילה.' }) }); });
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  const story = page.locator('.admin-story');
  await story.waitFor();
  assert.match(await story.locator('.story-slide').textContent(), /1פנייה מחכה לך/);
  assert.match(await story.locator('.story-slide').textContent(), /יש לה כבר תשובה מוכנה/);
  // A tap on the left goes on (the keyboard's arrows too).
  const stage = await story.locator('.story-stage').boundingBox();
  await page.mouse.click(stage.x + 40, stage.y + 60);
  assert.match(await story.locator('.story-slide').textContent(), /1\/2רשתות נטענו הלילה/);
  assert.match(await story.locator('.story-slide').textContent(), /לא נטענו: רשת ב/);
  // A question about this card: asked with what the card says.
  await story.locator('.story-ask input').fill('למה רשת ב לא נטענה?');
  await story.locator('.story-ask button').click();
  await story.locator('.story-answer').waitFor();
  assert.match(asked.q, /מחירי סופר/);
  assert.match(asked.q, /למה רשת ב לא נטענה\?$/);
  // To the end, then back to the dashboard; it does not open again today.
  await page.keyboard.press('ArrowLeft');
  await story.locator('.story-end').waitFor();
  await story.locator('button:has-text("ללוח הבעלים")').click();
  assert.equal(await story.count(), 0);
  await page.reload();
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  await page.locator('.admin-tile').first().waitFor();
  await page.waitForTimeout(800);
  assert.equal(await story.count(), 0, 'once a day');
  // The button at the top opens it again; a card's button opens its part.
  await page.click('.admin-story-btn');
  await story.locator('button:has-text("לעבור על הפניות")').click();
  await page.locator('.admin-inbox').waitFor();
  assert.equal(await story.count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('owner on a phone: the main screen has the numbers and a button for each part; each opens its own page', async () => {
  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com' });
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: { day: 7, week: 20, month: 40 }, retention: { started: 10, cameBack: 3, pct: 30 }, members: 1, use: [], errors: { week: 2, top: [] }, aiCost30d: 4.2,
    daily: [{ day: '2026-11-07', active: 5, cost: 0.1 }, { day: '2026-11-08', active: 7, cost: 0.38 }], funnel: { signups: 9, household: 7, tx: 2, import: 2, cameBack: 0, oldEnough: 0, byDay: { '2026-11-08': 3, '2026-11-07': 2 } },
    cohorts: [{ week: '2026-11-08', signups: 5, household: 4, withData: 1, imported: 1, oldEnough: 0, cameBack: 0 }],
    usage: { since: '2026-11-08', byDay: [{ day: '2026-11-07', minutes: 30, people: 3, estimate: true }, { day: '2026-11-08', minutes: 95, people: 5, estimate: false }] } }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":3,"visitors":0,"screens":{},"devices":{"mobile":3,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[]}' }));
  await page.route('**/api/admin/reengage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"count":0,"preview":null}' }));
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  const s = page.locator('.admin-stats');
  await s.locator('.admin-bento').waitFor();
  assert.deepEqual(await s.locator('.admin-tile .bt-t').allTextContents(), ['פעילות ומשתמשים', 'תובנה של אתמול', 'פניות', 'רצף', 'מחירי סופר', 'כשרות', 'שאלו את הנתונים', 'מצב המערכת', 'מיילים', 'חשבון הדמו']);
  // The big tile: active today, the change from yesterday, sign-ups and AI cost today, and one plain sentence.
  const hero = s.locator('.admin-tile[data-k="activity"]');
  await hero.locator('.bt-big').waitFor();
  assert.match(await hero.textContent(), /7פעילים היום/);
  assert.match(await hero.textContent(), /▲ 2 מאתמול/);
  assert.match(await hero.textContent(), /נרשמו 3/);
  assert.match(await hero.textContent(), /עלות AI \$0\.38/);
  assert.match(await hero.textContent(), /השבוע נרשמו 5, 1 מהם כבר עם נתונים/);
  // Time in the app today: in total and per person who was in.
  assert.match(await hero.textContent(), /זמן באתר היום 1:35 שע׳ · 19 דק׳ לאדם/);
  // "השבוע" swaps the numbers.
  await s.locator('.bt-bar button:has-text("השבוע")').click();
  assert.match(await hero.textContent(), /20פעילים השבוע/);
  assert.match(await hero.textContent(), /נרשמו 5/);
  // The week holds a day from before the saving started: marked as an estimate.
  assert.match(await hero.textContent(), /זמן באתר השבוע 2:05 שע׳ · 16 דק׳ לאדם \(הערכה\)/);
  // No requests wait; the system tile shows this week's failures.
  assert.match(await s.locator('.admin-tile[data-k="inbox"]').textContent(), /אין פניות שמחכות לך/);
  assert.match(await s.locator('.admin-tile[data-k="system"]').textContent(), /2תקלות השבוע/);
  // Nothing long on the main screen: the parts open on their own page.
  assert.equal(await s.locator('.admin-funnel').count(), 0);
  await s.locator('.admin-tile:has-text("פעילות ומשתמשים")').click();
  // Inside, the same look: a big card with the number that matters, small tiles, then tabs.
  await s.locator('.admin-page-hero').waitFor();
  // The big number counts up; screen readers get the final value at once.
  assert.match(await s.locator('.admin-page-hero').textContent(), /פעילות ומשתמשים7\d*פעילים היום/);
  assert.equal(await s.locator('.admin-page-hero .bt-big .sr-only').textContent(), '7');
  assert.deepEqual(await s.locator('.admin-mini span').allTextContents(), ['השבוע', 'החודש', 'זמן באתר היום']);
  assert.equal(await s.locator('.admin-bento').count(), 0);
  // The first tab: minutes each day, the estimate drawn lighter.
  assert.equal(await s.locator('.admin-time .admin-bar').count(), 2);
  assert.equal(await s.locator('.admin-time .admin-bar.is-guess').count(), 1);
  assert.equal(await s.locator('.admin-funnel').count(), 0);
  await s.locator('.admin-tabs button:has-text("צמיחה")').click();
  await s.locator('.admin-funnel').waitFor();
  await s.locator('button:has-text("לוח הבעלים")').click();
  await s.locator('.admin-bento').waitFor();
  // The live island opens into what is going on now; a row opens its part.
  await s.locator('.admin-island-pill').click();
  assert.match(await s.locator('.admin-island-body').textContent(), /מחוברים עכשיו: 3/);
  await s.locator('.admin-island-row:has-text("מחוברים עכשיו")').click();
  await s.locator('.admin-page-hero').waitFor();
  await s.locator('button:has-text("לוח הבעלים")').click();
  // The command bar: typing a part's name and Enter opens it.
  await s.locator('.admin-cmd').click();
  await s.locator('.admin-cmd-open input').fill('תקלות');
  await s.locator('.admin-cmd-open input').press('Enter');
  await s.locator('.admin-sec-system').waitFor();
  await s.locator('button:has-text("לוח הבעלים")').click();
  await s.locator('.admin-bento').waitFor();
  // A sideways swipe goes back too.
  await s.locator('.admin-tile:has-text("מצב המערכת")').click();
  const sec = s.locator('.admin-sec');
  await sec.waitFor();
  await page.waitForTimeout(450);
  const box = await sec.boundingBox();
  await sec.evaluate((el, b) => {
    const at = (type, x) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', clientX: x, clientY: b.y + 40 }));
    at('pointerdown', b.x + 300); for (let i = 1; i <= 8; i++) at('pointermove', b.x + 300 - i * 25); at('pointerup', b.x + 100);
  }, box);
  await s.locator('.admin-bento').waitFor();
  // A long press (or "לסדר") lets the owner swap two tiles; the order is kept.
  await s.locator('button:has-text("לסדר את האריחים")').click();
  // (the tiles wiggle while being arranged)
  await s.locator('.admin-tile[data-k="mail"]').click({ force: true });
  await s.locator('.admin-tile[data-k="activity"]').click({ force: true });
  await s.locator('button:has-text("סיום")').click();
  assert.equal(await s.locator('.admin-tile .bt-t').first().textContent(), 'מיילים');
  assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('adminBentoOrder'))).slice(0, 1), ['mail']);
  assert.deepEqual(errors, []);
  await page.close();
});

test('owner dashboard, part two: a greeting, what is happening now, a month chart, where people spend time, and a question for the AI', async () => {
  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com', width: 1280 });
  const now = Date.now();
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    active: { day: 9, week: 20, month: 40 }, retention: { started: 10, cameBack: 3, pct: 30 }, members: 1, errors: { week: 0, top: [] }, aiCost30d: 4.2,
    use: [{ name: 'app_open', count: 400 }, { name: 'tx_add', count: 30 }, { name: 'advisor_ask', count: 50 }, { name: 'shop_add', count: 20 }],
    daily: Array.from({ length: 30 }, (_, i) => ({ day: new Date(now - (29 - i) * 86400000).toISOString().slice(0, 10), active: i === 29 ? 9 : 3, cost: 0.05 })),
    feed: [{ at: new Date(now - 4 * 60000).toISOString(), who: 'דנה', what: 'העלה/תה פירוט', kind: 'data' }, { at: new Date(now - 90 * 60000).toISOString(), who: 'משתמש/ת', what: 'נרשם/ה', kind: 'join' }],
    users: [{ who: '#a1b2c3', name: 'דנה', email: 'x@example.com', joined: '2026-10-28', lastSeen: '2026-11-01', opens: 1, added: 0, imports: 0, importFails: 0, asked: 0, aiCalls: 0, tokens: 0, cost: 0, health: { level: 'good', label: 'ok', reasons: [] } }]
  }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":1,"visitors":0,"screens":{},"devices":{"mobile":1,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[]}' }));
  await page.route('**/api/admin/reengage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"count":0,"preview":null}' }));
  let asked = null;
  await page.route('**/api/admin/ask', (r) => { asked = JSON.parse(r.request().postData()); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ answer: 'השבוע נרשמו 5.' }) }); });
  await page.click('.side-profile');
  await page.click('text=לוח בעלים');
  const s = page.locator('.admin-stats');
  await s.locator('.admin-feed').waitFor();
  assert.match(await s.locator('.admin-hello').textContent(), /(בוקר טוב|צהריים טובים|ערב טוב|לילה טוב)יום /);
  const feed = await s.locator('.admin-feed li').allTextContents();
  assert.equal(feed.length, 2);
  assert.match(feed[0], /דנה העלה\/תה פירוט.*לפני 4 דק׳/);
  // A record of the month: today is the busiest of 30 days.
  assert.match(await s.locator('.admin-record').textContent(), /שיא חודשי: 9 פעילים היום/);
  // Tools are tiles; each part opens on its own page.
  assert.deepEqual(await s.locator('.admin-tile .bt-t').allTextContents(), ['פעילות ומשתמשים', 'תובנה של אתמול', 'פניות', 'רצף', 'מחירי סופר', 'כשרות', 'מצב המערכת', 'מיילים', 'חשבון הדמו']);
  // A question: the answer shows, and the stats sent along are whitelisted on the server.
  await s.locator('.admin-ask-chips .chip').first().click();
  await s.locator('.admin-ask-answer:has-text("השבוע נרשמו 5.")').waitFor();
  assert.equal(asked.q, 'כמה נרשמו השבוע לעומת שבוע שעבר?');
  await s.locator('.admin-tile:has-text("פעילות ומשתמשים")').click();
  // Two weeks first, a month on request.
  await s.locator('.admin-daily').waitFor();
  assert.equal(await s.locator('.admin-daily .admin-bar').count(), 14);
  await s.locator('.admin-daily button:has-text("חודש")').click();
  assert.equal(await s.locator('.admin-daily .admin-bar').count(), 30);
  // Where people spend their actions, without app openings.
  const legend = await s.locator('.admin-donut-legend li').allTextContents();
  assert.deepEqual(legend, ['יועץ50%', 'כסף ותנועות30%', 'קניות20%']);
  assert.deepEqual(errors, []);
  await page.close();
});

test('owner on a phone: what is happening now on the main screen, and the question box behind its own button', async () => {
  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com' });
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: { day: 1, week: 1, month: 1 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] },
    feed: Array.from({ length: 8 }, (_, i) => ({ at: new Date(Date.now() - i * 600000).toISOString(), who: 'משתמש/ת', what: 'הוסיף/ה תנועה', kind: 'use' })) }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":0,"visitors":0,"screens":{},"devices":{"mobile":0,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[]}' }));
  await page.route('**/api/admin/reengage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"count":0,"preview":null}' }));
  await page.route('**/api/admin/ask', (r) => r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'לא התקבלה תשובה. נסו שוב.' }) }));
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  const s = page.locator('.admin-stats');
  await s.locator('.admin-feed').waitFor();
  assert.equal(await s.locator('.admin-feed li').count(), 4, 'a short feed on the phone');
  await s.locator('.admin-tile:has-text("שאלו את הנתונים")').click();
  await s.locator('.admin-ask input').fill('מה קרה היום?');
  await s.locator('.admin-ask button[type="submit"]').click();
  await s.locator('.admin-ask-answer.is-error:has-text("לא התקבלה תשובה")').waitFor();
  assert.deepEqual(errors.filter((e) => !/502/.test(e)), []);
  await page.close();
});

test('owner: which kashrut exactly: what families buy first, a whole product line at once', async () => {
  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com' });
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: { day: 1, week: 1, month: 1 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] } }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":0,"visitors":0,"screens":{},"devices":{"mobile":0,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[]}' }));
  await page.route('**/api/admin/reengage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"count":0,"preview":null}' }));
  await page.route('**/api/admin/prices/**', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"no key"}' }));
  let waiting = [{ barcode: '1001', name: 'חלב 3% בד"ץ בית יוסף', maker: 'מחלבה א', qty: 1, unit: 'ליטר', fam: 4 }, { barcode: '1002', name: 'גבינה לבנה 5%', maker: null, qty: 250, unit: 'גרם', kosher_cert: 'רבנות' }, { barcode: '1003', name: 'גבינה צהובה', maker: null, qty: 200, unit: 'גרם' }];
  const confirmed = [];
  await page.route('**/api/admin/kosher**', (r) => {
    if (r.request().method() === 'POST') {
      const b = JSON.parse(r.request().postData());
      confirmed.push(b);
      waiting = waiting.filter((p) => !b.barcodes.includes(p.barcode));
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, count: b.barcodes.length }) });
    }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ products: 3, confirmed: confirmed.length, waiting }) });
  });
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  await page.route('**/api/admin/kashrut?**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"counts":{},"items":[],"next":null}' }));
  // The earlier tools are kept, folded, under the kashrut tab.
  await page.locator('.admin-tile:has-text("כשרות")').click();
  await page.locator('.kr-old summary').click();
  const k = page.locator('.kosher-admin');
  await k.locator('button:has-text("להציג מוצרים")').click();
  await k.locator('.kosher-list li').first().waitFor();
  const first = await k.locator('.kosher-list li').first().textContent();
  assert.match(first, /4 משפחות קונות/);
  assert.match(first, /בשם: בד"ץ בית יוסף/, 'what the name says, as a hint');
  assert.match(await k.locator('.kosher-list li').nth(1).textContent(), /250 גרם.*במאגר: רבנות/);
  // One product: pick it, say which certifier.
  await k.locator('.kosher-list li').first().locator('input[type=checkbox]').check();
  assert.equal(await k.locator('.kosher-bar button').isDisabled(), true, 'which certifier first');
  await k.locator('.kosher-bar select').selectOption('בד"ץ בית יוסף');
  await k.locator('.kosher-bar button:has-text("לסמן 1")').click();
  await page.waitForFunction(() => document.querySelectorAll('.kosher-admin .kosher-list li').length === 2);
  assert.deepEqual(confirmed[0], { barcodes: ['1001'], cert: 'בד"ץ בית יוסף' });
  // A whole line at once: all on the list.
  await k.locator('.kosher-all input').check();
  await k.locator('.kosher-bar select').selectOption('רבנות');
  await k.locator('.kosher-bar button:has-text("לסמן 2")').click();
  await page.waitForFunction(() => /אין מוצרים שמחכים/.test(document.querySelector('.kosher-admin')?.textContent || ''));
  assert.deepEqual(confirmed[1], { barcodes: ['1002', '1003'], cert: 'רבנות' });
  // The one-time lookup in the open product database: started once, its
  // report read while it runs and when it is done.
  let lookup = { running: false, asked: 0, found: 0, certs: {}, kosherNoCert: 0, missing: 0, failed: 0, done_at: null };
  const started = [];
  await page.route('**/api/admin/kosher/open', (r) => {
    if (r.request().method() === 'POST') {
      started.push(JSON.parse(r.request().postData()));
      lookup = { ...lookup, running: true, asked: 5 };
      setTimeout(() => { lookup = { running: false, asked: 200, found: 120, certs: { 'בד"ץ בית יוסף': 30, 'רבנות': 50 }, kosherNoCert: 25, missing: 80, failed: 0, done_at: '2026-01-01T10:00:00Z' }; }, 500);
    }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(lookup) });
  });
  const go = k.locator('button:has-text("לבדוק כשרות במאגר הפתוח")');
  await go.click();
  await k.locator('button:has-text("בודק במאגר הפתוח")').waitFor();
  assert.deepEqual(started, [{ limit: 200 }]);
  await page.waitForFunction(() => /נבדקו 200 מוצרים: 120 נמצאו במאגר, 80 עם כשרות מוגדרת, 25 כתוב רק "כשר", 80 לא נמצאו/.test(document.querySelector('.kosher-admin')?.textContent || ''), null, { timeout: 15000 });
  assert.match(await k.textContent(), /רבנות: 50 · בד"ץ בית יוסף: 30/);
  assert.equal(await go.isDisabled(), false, 'can run another batch');
  // The list as a file: downloaded to fill, and the filled file read back,
  // checked by the owner, and only what is checked saved.
  const asked = [];
  await page.route('**/api/admin/kosher/todo**', (r) => { asked.push(new URL(r.request().url()).searchParams.get('limit')); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ products: [{ barcode: '7290000000011', name: 'פתיתים 500 גרם', maker: 'יצרן א', chains: 28 }, { barcode: '16000423534', name: 'מארז', maker: 'יצרן ב', chains: 28 }] }) }); });
  // A list already handed out (the first one, with Hebrew headers) is left out.
  await k.locator('label:has-text("לדלג על רשימה שכבר נשלחה") input').setInputFiles({ name: 'sent.csv', mimeType: 'text/csv', buffer: Buffer.from('#,ברקוד,מוצר\n1,"16000423534","מארז"') });
  await k.locator('text=הרשימה הבאה תהיה בלי 1 המוצרים שכבר נשלחו').waitFor();
  const [dl] = await Promise.all([page.waitForEvent('download'), k.locator('button:has-text("להוריד רשימה למילוי")').click()]);
  assert.equal(dl.suggestedFilename(), 'products-to-find-kashrut.csv');
  const got = await readFile(await dl.path(), 'utf8');
  assert.match(got, /7290000000011/);
  assert.doesNotMatch(got, /16000423534/, 'what was sent before is not in the new list');
  assert.deepEqual(asked, ['2001']);
  const filled = ['barcode,kashrut,source_url,confidence,notes', '7290000000011,בד"ץ בית יוסף,https://example.com/a,high,על האריזה', '7290000000028,רבנות,https://example.com/b,low,רק לפי השם', '7290000000035,לא ידוע,,low,'].join('\n');
  await k.locator('label:has-text("לטעון קובץ כשרות שמולא") input').setInputFiles({ name: 'filled.csv', mimeType: 'text/csv', buffer: Buffer.from(filled) });
  await k.locator('.kashrut-file .kosher-list li').nth(1).waitFor();
  assert.match(await k.locator('.kashrut-file').textContent(), /2 מוצרים עם כשרות, 1 "לא ידוע"/);
  assert.equal(await k.locator('.kashrut-file .kosher-list li').nth(0).locator('input').isChecked(), true);
  assert.equal(await k.locator('.kashrut-file .kosher-list li').nth(1).locator('input').isChecked(), false, 'low confidence is not checked from the start');
  const before = confirmed.length;
  await k.locator('.kashrut-file button:has-text("לשמור 1")').click();
  await page.waitForFunction(() => !document.querySelector('.kashrut-file .kosher-list'));
  assert.deepEqual(confirmed.slice(before), [{ barcodes: ['7290000000011'], cert: 'בד"ץ בית יוסף' }]);  assert.deepEqual(errors.filter((e) => !/503/.test(e)), []);
  await page.close();
});

test('owner: the kashrut tab: a queue, sources with a link, confirm only from a primary source, "not found" needs a note', async () => {
  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com' });
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: { day: 1, week: 1, month: 1 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] } }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":0,"visitors":0,"screens":{},"devices":{"mobile":0,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[]}' }));
  await page.route('**/api/admin/reengage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"count":0,"preview":null}' }));
  const product = { name: 'חומוס מוכן 400 גרם', names: 'חומוס מוכן 400 גרם', maker: 'יצרן לדוגמה', qty: 400, unit: 'גרם', kosher_cert: null };
  const review = { barcode: '7290000000011', status: 'pending', cert: null, chains: 26, families: 4, priority: 426, decided_at: null, note: null };
  const sources = [];
  const sent = [];
  const views = [];
  const fileCalls = [];
  let fileState = 'idle';
  await page.route('**/api/admin/kashrut**', (r) => {
    const u = new URL(r.request().url());
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (u.pathname === '/api/admin/kashrut-file') {
      // Built on the server: idle, then running (asked again), then ready.
      fileCalls.push(r.request().method());
      if (r.request().method() === 'POST') { fileState = 'running'; return json(200, { status: 'running', read: 0, found: 0, total: 119255, files: [] }); }
      if (fileState === 'running') { fileState = 'ready'; return json(200, { status: 'running', read: 48000, found: 41000, total: 119255, files: [] }); }
      if (fileState === 'ready') return json(200, { status: 'ready', read: 119255, found: 7, total: 119255, finished_at: '2026-12-04T09:30:00Z', files: [{ name: 'kashrut-all.csv', rows: 7 }] });
      return json(200, { status: 'idle', read: 0, found: 0, total: 0, files: [] });
    }
    if (u.pathname === '/api/admin/kashrut-file/kashrut-all.csv') return json(200, { name: 'kashrut-all.csv', rows: 7, text: '#,barcode,name,maker,size,chains,kashrut,source_url,confidence,notes\r\n1,7290000000200,מוצר לדוגמה 0,יצרן,500 גרם,20,,,,\r\n' });
    if (u.pathname === '/api/admin/kashrut') {
      views.push(u.searchParams.get('view'));
      return json(200, { counts: { pending: 1, manual: 0, conflict: 0, verified: 0, missing: 0, free: 5, due: 0 }, items: [{ ...review, product }], next: null });
    }
    const step = u.pathname.split('/')[5];
    if (!step) return json(200, { review, product: { barcode: review.barcode, ...product }, sources, decisions: [] });
    const body = JSON.parse(r.request().postData() || '{}');
    sent.push([step, body]);
    if (step === 'source') { sources.push({ id: 's' + sources.length, cert_text: body.cert_text || body.cert, cert: body.cert || null, url: body.url, issuer: body.issuer, kind: body.kind, source_date: body.source_date, note: null }); review.status = 'manual'; return json(200, { ok: true, status: 'manual' }); }
    if (step === 'verify') { review.status = 'verified'; review.cert = 'בד"ץ בית יוסף'; return json(200, { ok: true, status: 'verified' }); }
    return json(200, { ok: true, status: 'missing' });
  });
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  await page.locator('.admin-tile:has-text("כשרות")').click();
  const k = page.locator('.kr');
  await k.locator('.kr-row').first().waitFor();
  assert.match(await k.textContent(), /0 אושרו · 1 מחכים · 5 לא צריכים כשרות/);
  assert.match(await k.locator('.kr-row').first().textContent(), /ב-26 רשתות · 4 משפחות.*מחכה לבדיקה/s);
  await k.locator('.kr-row').first().click();
  await k.locator('.kr-detail b:has-text("מקורות")').waitFor();
  // "Not found" waits for a note on where it was looked for.
  const notFound = k.locator('button:has-text("לא נמצא מקור")');
  assert.equal(await notFound.isDisabled(), true);
  // A secondary source is kept but cannot confirm.
  await k.locator('button:has-text("להוסיף מקור")').click();
  const form = k.locator('.kr-form');
  await form.locator('select').first().selectOption('בד"ץ בית יוסף');
  await form.locator('label:has-text("סוג המקור") select').selectOption('other');
  await form.locator('label:has-text("מי אמר") input').fill('אתר רשת לדוגמה');
  await form.locator('label:has-text("קישור") input').fill('https://example.com/p/1');
  assert.match(await form.textContent(), /לא מספיק לאישור לבד/);
  await form.locator('button:has-text("לשמור את המקור")').click();
  await k.locator('.kr-sources li').first().waitFor();
  assert.match(await k.locator('.kr-sources li').first().textContent(), /מקור משני: לא מספיק לאישור/);
  assert.equal(await k.locator('.kr-sources button:has-text("לאשר")').count(), 0);
  // A primary source: confirm it with one tap.
  await k.locator('button:has-text("להוסיף מקור")').click();
  await form.locator('select').first().selectOption('בד"ץ בית יוסף');
  await form.locator('label:has-text("סוג המקור") select').selectOption('authority');
  await form.locator('label:has-text("מי אמר") input').fill('בד"ץ בית יוסף');
  await form.locator('label:has-text("קישור") input').fill('https://example.org/cert/1');
  await form.locator('button:has-text("לשמור את המקור")').click();
  await k.locator('.kr-sources li').nth(1).waitFor();
  assert.equal(sent[1][1].kind, 'authority');
  assert.match(sent[1][1].source_date, /^\d{4}-\d{2}-\d{2}$/, 'today by default');
  await k.locator('.kr-sources button:has-text("לאשר: בד\\"ץ בית יוסף")').click();
  await k.locator('.kr-sources .kosher:has-text("זה מה שאושר")').waitFor();
  assert.deepEqual(sent[2], ['verify', { source_id: 's1', note: '' }]);
  await k.locator('.kr-detail .input[placeholder^="למשל"]').fill('חיפשתי באתר היצרן');
  await notFound.click();
  await page.waitForFunction(() => document.querySelectorAll('.kr-detail').length === 1);
  // The detail is on screen before and after the click: wait for the request itself.
  for (let i = 0; i < 100 && sent.length < 4; i++) await page.waitForTimeout(50);
  assert.deepEqual(sent[3], ['missing', { note: 'חיפשתי באתר היצרן' }]);
  // Everything still waiting, as files to fill in outside the app.
  await k.locator('.kr-files summary').click();
  await k.locator('.kr-files button:has-text("להכין את הקבצים")').click();
  // While it builds on the server: moving dots, how many out of how many, a bar.
  await k.locator('.kr-progress').waitFor();
  await page.waitForFunction(() => /48,000/.test(document.querySelector('.kr-progress').textContent));
  assert.match(await k.locator('.kr-progress').textContent(), /אוסף מוצרים… 48,000 מתוך 119,255/);
  assert.match(await k.locator('.kr-progress').textContent(), /אפשר לצאת ולחזור/);
  assert.equal(await k.locator('.kr-bar').getAttribute('aria-valuenow'), '40');
  await k.locator('.kr-files button:has-text("קובץ אחד של הכל")').waitFor();
  assert.deepEqual(fileCalls.slice(0, 2), ['GET', 'POST'], 'first looks, then starts once');
  assert.match(await k.locator('.kr-files').textContent(), /7 מוצרים/);
  assert.equal(await k.locator('.kr-files button:has-text("חלק")').count(), 0, 'one file only: no part buttons');
  const [file] = await Promise.all([page.waitForEvent('download'), k.locator('.kr-files button:has-text("קובץ אחד של הכל")').click()]);
  assert.equal(file.suggestedFilename(), 'kashrut-all.csv');
  const text = await readFile(await file.path(), 'utf8');
  assert.match(text, /#,barcode,name,maker,size,chains,kashrut,source_url,confidence,notes/);
  assert.match(text, /7290000000200,מוצר לדוגמה 0,יצרן,500 גרם,20/);
  // The lists: each chip asks for its own.
  await Promise.all([page.waitForResponse((q) => q.url().includes('view=conflict')), k.locator('.chip:has-text("סותר")').click()]);
  assert.deepEqual([...new Set(views)], ['todo', 'conflict']);
  const noSideways = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  assert.ok(noSideways, 'nothing scrolls sideways on a phone');
  assert.deepEqual(errors.filter((e) => !/503/.test(e)), []);
  await page.close();
});

test('owner: the catalog loads on the server; the card shows the numbers from the database and goes on while closed', async () => {
  const { page, errors } = await open({ email: 'budgetapp2852@gmail.com' });
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: { day: 1, week: 1, month: 1 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] } }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":0,"visitors":0,"screens":{},"devices":{"mobile":0,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[]}' }));
  await page.route('**/api/admin/reengage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"count":0,"preview":null}' }));
  await page.route('**/api/admin/kosher**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"products":0,"confirmed":0,"waiting":[]}' }));
  await page.route('**/api/admin/prices/**', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"no key"}' }));
  let state = { running: false, part: 0, parts: 0, added: 0, cost: 0, error: null, endedAt: null, products: 120, offers: 131, chains: 19, wanted: 3, chainsDone: [{ key: 'shufersal', name: 'שופרסל', count: 7500 }, { key: 'keshet', name: 'קשת טעמים', count: 0, error: 'HTTP 403' }] };
  let started = 0;
  await page.route('**/api/admin/prices/load', (r) => {
    if (r.request().method() === 'POST') { started++; state = { ...state, running: true, free: true, part: 3, parts: 7, current: 'רמי לוי', chainsDone: [...state.chainsDone, { key: 'rami', name: 'יוחננוף', count: 11000 }] }; }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state) });
  });
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  await page.locator('.admin-tile:has-text("מחירי סופר")').click();
  const c = page.locator('.price-seed');
  await c.locator('.price-seed-stats').waitFor();
  assert.match(await c.textContent(), /120\s*מוצרים.*131\s*מחירים.*19\s*רשתות.*3\s*חיפשו ולא נמצאו/);
  assert.match(await c.locator('.price-seed-chains li.ok').textContent(), /שופרסל.*7,500 מוצרים/);
  assert.match(await c.locator('.price-seed-chains li.bad').textContent(), /קשת טעמים.*לא נטען/);
  assert.match(await c.textContent(), /בחינם מהקבצים הרשמיים/);
  await c.locator('button:has-text("לעדכן מחירים מהרשתות עכשיו (חינם)")').click();
  await c.locator('text=טוען רשת 3 מתוך 7').waitFor();
  // A cart rolls along the way, with a product for each chain done.
  assert.match(await c.locator('.cart-load').textContent(), /עכשיו בסל: רמי לוי/);
  assert.equal(await c.locator('.cart-good').count(), 2);
  if (process.env.SHOT_DIR) { await c.scrollIntoViewIfNeeded(); await page.waitForTimeout(700); await c.screenshot({ path: process.env.SHOT_DIR + '/cart.png' }); }
  assert.equal(started, 1);
  assert.equal(await c.locator('button:has-text("לעדכן")').count(), 0, 'no second start while it runs');
  assert.match(await c.textContent(), /אפשר לסגור את המסך/);
  assert.deepEqual(errors.filter((e) => !/503/.test(e)), []);
  await page.close();
});

test('a new household is made without reading it back: people may read only the households they belong to', async () => {
  const { page, db } = await open({ setup: (d) => { d.tables.households = []; } });
  const reads = [];
  page.on('request', (r) => { if (/\/rest\/v1\/households/.test(r.url()) && r.method() === 'GET') reads.push(r.url()); });
  db.tables.memberships = [];
  const posted = [];
  page.on('request', (r) => { if (/\/rest\/v1\/households/.test(r.url()) && r.method() === 'POST') posted.push({ body: JSON.parse(r.postData() || '{}'), accept: r.headers()['accept'] || '', prefer: r.headers()['prefer'] || '' }); });
  const out = await page.evaluate(async () => {
    const { createHousehold } = await import('/app/src/data/onboarding.js');
    return createHousehold({ id: 'u1', email: 'dana@example.test' }, { name: 'דנה', mode: 'solo', cards: [] });
  });
  assert.equal(posted.length, 1);
  assert.match(posted[0].body.id, /^[0-9a-f-]{36}$/, 'the id is made on the device');
  assert.doesNotMatch(posted[0].prefer, /return=representation/, 'and the row is not asked back');
  assert.equal(out.household_id, posted[0].body.id);
  assert.ok(db.tables.memberships.some((m) => m.household_id === out.household_id && m.user_id === 'u1' && m.role === 'owner'));
  assert.deepEqual(reads.filter((u) => !/id=eq\./.test(u)), [], 'no reading of households beyond one\'s own');
  await page.close();
});

test('emails to users: when nothing went out, the board says so instead of "done"', async () => {
  const { page } = await open({ email: 'budgetapp2852@gmail.com' });
  await page.route('**/api/admin/stats', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ active: { day: 1, week: 1, month: 1 }, retention: { started: 0, cameBack: 0, pct: null }, members: 1, use: [], errors: { week: 0, top: [] } }) }));
  await page.route('**/api/admin/live', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"users":0,"visitors":0,"screens":{},"devices":{"mobile":0,"desktop":0},"installed":0}' }));
  await page.route('**/api/admin/feedback', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[]}' }));
  await page.route('**/api/admin/reengage', (r) => r.request().method() === 'POST'
    ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sent: 0, failed: 0, left: 51 }) })
    : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ mail: { ready: true }, stopped: 0, campaigns: [{ id: 'nudge', title: 'נכנסו ולא העלו פירוט', count: 52, preview: { subject: 'דקה אחת', text: 'היי' } }] }) }));
  await page.click('button[aria-label="פרופיל והגדרות"]');
  await page.click('text=לוח בעלים');
  await page.click('.admin-tile:has-text("מיילים")');
  const c = page.locator('.campaign-nudge');
  await c.locator('button:has-text("לשלוח ל-52")').click();
  await c.locator('button:has-text("בטוח? לשלוח עכשיו ל-52")').click();
  await c.locator('.mail-job.is-error').waitFor();
  assert.match(await c.locator('.mail-job').textContent(), /אף מייל לא נשלח/);
  assert.equal(await c.locator('.mail-steps .st-ok').count() < 3, true, 'no ✓ on "done"');
  await page.close();
});

test('the weekly summary by email: off at first, one switch turns it on and it is saved', async () => {
  const { page, db, errors } = await open();
  await page.click('button[aria-label="פרופיל והגדרות"]');
  const sw = page.locator('input[aria-label="סיכום שבועי במייל"]');
  await sw.waitFor();
  assert.equal(await sw.isChecked(), false);
  await sw.check();
  await page.waitForFunction(() => true);
  await page.waitForTimeout(300);
  const row = (db.tables.mail_prefs || []).find((r) => r.user_id);
  assert.equal(row && row.weekly, true);
  assert.equal(row.monthly, undefined, 'the monthly choice is left as it was');
  assert.deepEqual(errors, []);
  await page.close();
});

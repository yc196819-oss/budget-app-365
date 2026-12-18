import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn, collectErrors } from './helpers.mjs';

let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

// Two old conversations: one with per-message rows, one from before that
// table (messages in a JSON column), opened by the partner.
function withConversations(db) {
  db.tables.memberships.push({ household_id: 'h1', user_id: 'u2', display_name: 'דני', role: 'member' });
  db.tables.advisor_conversations = [
    { id: 'c1', household_id: 'h1', user_id: 'u1', title: 'איפה לחסוך — 3.9', messages: [], is_private: false, updated_at: '2026-09-03T10:00:00Z' },
    { id: 'c2', household_id: 'h1', user_id: 'u2', title: 'שיחה ישנה על הרכב', messages: [{ role: 'user', text: 'כמה עולה לנו הרכב?' }, { role: 'ai', text: 'בערך 1,400 בחודש.' }], is_private: false, updated_at: '2026-08-01T10:00:00Z' }
  ];
  db.tables.advisor_messages = [
    { id: 'm1', conversation_id: 'c1', household_id: 'h1', author_id: 'u1', role: 'user', text: 'איפה אפשר לחסוך?', created_at: '2026-09-03T10:00:00Z' },
    { id: 'm2', conversation_id: 'c1', household_id: 'h1', author_id: 'u1', role: 'ai', text: 'באוכל בחוץ.\n@@הצעות: כמה?|ומה עוד?', created_at: '2026-09-03T10:00:05Z' }
  ];
  db.tables.advisor_memories = [{ household_id: 'h1', text: 'לא לוקחים הלוואות לחופשות', created_at: '2026-08-01' }];
  return db;
}

async function open({ width = 390, hash = '#/home', setup } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const db = withConversations(makeFakeDb());
  if (setup) setup(db);
  const calls = [];
  const errors = collectErrors(page);
  const asked = [];
  await mockSupabase(page, db, calls);
  await page.route('**/api/ai/advice-chat-stream', (r) => {
    asked.push(JSON.parse(r.request().postData()));
    const body = ['כדאי ', 'לקצץ באוכל בחוץ ב-400 ש"ח.', '\n@@הצעות: איך מתחילים? | כמה זה בשנה?']
      .map((d) => 'data: ' + JSON.stringify({ delta: d }) + '\n\n').join('') + 'data: {"done":true}\n\n';
    return r.fulfill({ status: 200, contentType: 'text/event-stream', body });
  });
  await signIn(page, server.base);
  await page.goto(server.base + '/app/' + hash);
  await page.waitForSelector(hash === '#/home' ? '.hero' : '.month-nav');
  return { page, db, calls, errors, asked };
}

test('recent conversations are all there, including old-format ones, and nothing is deleted', async () => {
  const { page, db, calls, errors } = await open();
  await page.click('.ask-fab');
  await page.waitForSelector('.adv .row');
  const titles = await page.locator('.adv .row').allTextContents();
  assert.match(titles[0], /איפה לחסוך/);
  assert.match(titles[1], /שיחה ישנה על הרכב/);
  assert.match(titles[1], /של דני/);
  await page.locator('.adv .row', { hasText: 'שיחה ישנה על הרכב' }).click();
  await page.waitForSelector('.adv-msg');
  const msgs = await page.locator('.adv-msg').allTextContents();
  assert.equal(msgs.length, 2);
  // The partner's message carries their name.
  assert.match(msgs[0], /^דני.*כמה עולה לנו הרכב\?/);
  assert.match(msgs[1], /בערך 1,400 בחודש\./);
  assert.equal(calls.filter((c) => c.method === 'DELETE' && /advisor/.test(c.table)).length, 0);
  assert.equal(db.tables.advisor_conversations.length, 2);
  assert.equal(db.tables.advisor_messages.length, 2);
  assert.deepEqual(errors, []);
  await page.close();
});

test('continuing an old conversation: the answer streams, both turns are saved, follow-ups appear', async () => {
  const { page, db, asked } = await open();
  await page.click('.ask-fab');
  await page.locator('.adv .row', { hasText: 'איפה לחסוך' }).click();
  await page.waitForSelector('.adv-msg');
  assert.match(await page.locator('.adv-log').textContent(), /באוכל בחוץ\./);
  assert.doesNotMatch(await page.locator('.adv-log').textContent(), /@@/);
  await page.fill('[aria-label="שאלה ליועץ"]', 'ובכמה בדיוק?');
  await page.click('.adv-compose button[type="submit"]');
  await page.waitForSelector('.adv .chip:has-text("איך מתחילים?")');
  assert.match(await page.locator('.adv-msg.ai').last().textContent(), /כדאי לקצץ באוכל בחוץ ב-400 ש"ח\./);
  const added = db.tables.advisor_messages.filter((m) => m.conversation_id === 'c1').slice(2);
  assert.deepEqual(added.map((m) => [m.role, m.author_id]), [['user', 'u1'], ['ai', 'u1']]);
  assert.equal(added[0].text, 'ובכמה בדיוק?');
  // What the server got: history, the screen, decisions, and where the money
  // went by business (so it can answer about the real lines); no raw rows or card digits.
  const p = asked[0];
  assert.equal(p.message, 'ובכמה בדיוק?');
  assert.equal(p.history.length, 2);
  assert.equal(p.summary.screen, 'home');
  assert.deepEqual(p.summary.memories, ['לא לוקחים הלוואות לחופשות']);
  assert.match(JSON.stringify(p.summary.topMerchants), /שופרסל/);
  assert.ok(p.summary.recentTransactions.length > 0 && p.summary.recentTransactions.length <= 30);
  assert.doesNotMatch(JSON.stringify(p.summary), /"description"|"last4"|household_id|created_by/);
  await page.close();
});

test('a new conversation from a suggested question is saved with a title, on the screen it was asked from', async () => {
  const { page, db, asked } = await open({ hash: '#/money' });
  await page.click('.ask-fab');
  await page.click('.adv .chip:has-text("איפה אפשר לקצץ החודש?")');
  await page.waitForSelector('.adv-msg.ai:has-text("כדאי")');
  const conv = db.tables.advisor_conversations.find((c) => /איפה אפשר לקצץ החודש\?/.test(c.title));
  assert.ok(conv, 'conversation created');
  assert.equal(conv.user_id, 'u1');
  assert.equal(conv.is_private, false);
  assert.equal(db.tables.advisor_messages.filter((m) => m.conversation_id === conv.id).length, 2);
  assert.equal(asked[0].summary.screen, 'money');
  await page.close();
});

test('with the advisor off nothing is sent, and old conversations can still be read', async () => {
  const { page, asked } = await open();
  await page.click('.topbar .icon-btn');
  await page.locator('input[aria-label="היועץ והצעות AI"]').uncheck();
  await page.keyboard.press('Escape');
  await page.click('.ask-fab');
  await page.waitForSelector('.adv-off');
  assert.equal(await page.locator('[aria-label="שאלה ליועץ"]').count(), 0);
  await page.locator('.adv .row', { hasText: 'איפה לחסוך' }).click();
  await page.waitForSelector('.adv-msg');
  assert.equal(await page.locator('[aria-label="שאלה ליועץ"]').count(), 0);
  assert.equal(asked.length, 0);
  await page.click('text=להפעיל את היועץ');
  await page.waitForSelector('[aria-label="שאלה ליועץ"]');
  await page.close();
});

test('desktop: the advisor sits in the side rail', async () => {
  const { page, errors } = await open({ width: 1536 });
  await page.waitForSelector('.rail .adv .row');
  assert.equal(await page.locator('.adv').count(), 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('while the advisor thinks, an animated indicator shows; it gives way to the answer', async () => {
  const { page } = await open();
  let release;
  const gate = new Promise((r) => { release = r; });
  await page.route('**/api/ai/advice-chat-stream', async (r) => {
    await gate;
    return r.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"delta":"תשובה קצרה."}\n\ndata: {"done":true}\n\n' });
  });
  await page.click('.ask-fab');
  await page.fill('[aria-label="שאלה ליועץ"]', 'מה המצב?');
  await page.click('.adv-compose button[type="submit"]');
  await page.waitForSelector('.adv-msg.ai .adv-thinking .dots i');
  assert.match(await page.locator('.adv-thinking').textContent(), /היועץ חושב/);
  // While it thinks, "ask" gives way to "stop".
  assert.equal(await page.locator('.adv-compose .adv-stop').count(), 1);
  release();
  await page.waitForSelector('.adv-msg.ai:has-text("תשובה קצרה.")');
  // The answer shows while it streams in; "stop" gives way once the reply is
  // saved (a moment later), so wait for that instead of checking at once.
  await page.waitForSelector('.adv-compose .adv-stop', { state: 'detached' });
  assert.equal(await page.locator('.adv-thinking').count(), 0);
  assert.equal(await page.locator('.adv-compose .adv-stop').count(), 0);
  assert.equal(await page.locator('.adv-compose button[type="submit"]').count(), 1);
  await page.close();
});

test('when the AI fails, a clear message shows and the question is not lost from the log', async () => {
  const { page } = await open();
  await page.route('**/api/ai/advice-chat-stream', (r) => r.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: ' + JSON.stringify({ error: 'היועץ לא הצליח לענות כרגע. נסו שוב בעוד דקה.' }) + '\n\n' }));
  await page.click('.ask-fab');
  await page.fill('[aria-label="שאלה ליועץ"]', 'מה המצב?');
  await page.click('.adv-compose button[type="submit"]');
  await page.waitForSelector('.adv-err');
  assert.match(await page.locator('.adv-err').textContent(), /נסו שוב/);
  assert.equal(await page.locator('.adv-thinking').count(), 0);
  assert.match(await page.locator('.adv-log').textContent(), /מה המצב\?/);
  await page.close();
});

test('the question box: a long question is shown in full (the box grows), Enter sends, Shift+Enter is a new line', async () => {
  const { page, asked, errors } = await open();
  await page.click('.ask-fab');
  const box = page.locator('[aria-label="שאלה ליועץ"]');
  await box.waitFor();
  const one = (await box.boundingBox()).height;
  const long = 'אני רוצה לדעת איך אפשר לחסוך יותר כסף בחודש הבא, במיוחד על אוכל בחוץ, דלק, מנויים וקניות אונליין שמצטברות';
  await box.fill(long);
  const grown = await box.evaluate((el) => ({ h: el.getBoundingClientRect().height, sh: el.scrollHeight, ch: el.clientHeight }));
  assert.ok(grown.h > one + 20, 'the box grew to show more lines');
  assert.ok(grown.sh <= grown.ch + 2, 'every word is visible, nothing hidden');
  await box.press('Shift+Enter');
  assert.match(await box.inputValue(), /\n$/);
  await box.press('Enter');
  await page.waitForSelector('.adv-msg.ai:has-text("לקצץ באוכל בחוץ")');
  assert.equal(asked.length, 1);
  assert.equal(await box.inputValue(), '');
  assert.ok((await box.boundingBox()).height <= one + 2, 'back to one line after sending');
  assert.deepEqual(errors, []);
  await page.close();
});

test('desktop: the advisor opens in its own window, with only the conversation', async () => {
  const { page, errors } = await open({ width: 1536 });
  await page.waitForSelector('.rail .rail-pop');
  // The button asks the browser for a separate window at #/advisor.
  await page.evaluate(() => { window.__opened = []; window.open = (...a) => { window.__opened.push(a); return { focus() {} }; }; });
  await page.click('.rail .rail-pop');
  const [[url, name, features]] = await page.evaluate(() => window.__opened);
  assert.match(url, /#\/advisor$/);
  assert.equal(name, 'budget-advisor');
  assert.match(features, /popup/);
  // What that window shows: only the conversation, no tabs.
  await page.goto(server.base + '/app/#/advisor');
  await page.waitForSelector('.advisor-solo [aria-label="שאלה ליועץ"]');
  assert.equal(await page.locator('.sidebar:visible, nav:visible, .rail:visible').count(), 0, 'no tabs, only the advisor');
  assert.deepEqual(errors, []);
  await page.close();
});

test('"how do I…" about the app: answered at once from the guide, no AI, and the button goes there', async () => {
  const { page, db, asked, errors } = await open();
  await page.click('.ask-fab');
  await page.fill('[aria-label="שאלה ליועץ"]', 'איך מוחקים קטגוריה?');
  await page.keyboard.press('Enter');
  const answer = page.locator('.adv-msg.ai', { has: page.locator('.adv-howto') });
  await answer.waitFor();
  assert.match(await answer.textContent(), /ניהול קטגוריות/);
  assert.match(await answer.textContent(), /תשובה מהירה מהמדריך/);
  // Nothing went to the AI, and nothing was saved.
  assert.equal(asked.length, 0);
  assert.equal(db.tables.advisor_conversations.length, 2);
  // "Take me there": the advisor closes and "manage categories" is open.
  await answer.locator('button:has-text("לניהול קטגוריות")').click();
  await page.waitForSelector('.manage-categories');
  assert.match(page.url(), /#\/money\/manage$/);
  assert.equal(await page.locator('.sheet:has-text("שאלו כל דבר")').count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('not the answer wanted: "ask the advisor" sends the same question to the AI, without the quick answer', async () => {
  const { page, asked } = await open();
  await page.click('.ask-fab');
  await page.fill('[aria-label="שאלה ליועץ"]', 'איך מוסיפים כרטיס אשראי?');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.adv-howto');
  await page.click('.adv-howto button:has-text("לא זה? לשאול את היועץ")');
  await page.waitForSelector('.adv-msg.ai:has-text("כדאי")');
  assert.equal(asked.length, 1);
  assert.equal(asked[0].message, 'איך מוסיפים כרטיס אשראי?');
  // The quick answer is not part of what the AI is told.
  assert.ok(!JSON.stringify(asked[0].history).includes('תשובה מהירה'));
  assert.ok(!JSON.stringify(asked[0].history).includes('+ כרטיס'));
  await page.close();
});

test('a question about the money still goes to the advisor, and a sheet target opens over the screen', async () => {
  const { page, asked } = await open();
  await page.click('.ask-fab');
  await page.fill('[aria-label="שאלה ליועץ"]', 'איך אפשר לחסוך באוכל?');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.adv-msg.ai:has-text("כדאי")');
  assert.equal(asked.length, 1);
  assert.equal(await page.locator('.adv-howto').count(), 0);
  // A quick answer whose target is a sheet: "the data" in the profile.
  await page.fill('[aria-label="שאלה ליועץ"]', 'איך מורידים את כל המידע?');
  await page.keyboard.press('Enter');
  await page.click('.adv-howto button:has-text("למידע שלנו")');
  await page.waitForSelector('.sheet:has-text("ייצוא כל המידע")');
  await page.close();
});

test('typing right away as the advisor opens: the box keeps the cursor, so Enter sends', async () => {
  const { page } = await open();
  // The sheet takes the cursor a moment after it opens; typing first must win.
  await page.evaluate(() => {
    document.querySelector('.ask-fab').click();
    return new Promise((ok) => setTimeout(() => {
      const box = document.querySelector('[aria-label="שאלה ליועץ"]');
      if (box) box.focus();
      ok();
    }, 0));
  });
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('aria-label')), 'שאלה ליועץ');
  await page.close();
});

test('stopping the advisor while it answers: the question stays, marked, and is back in the box to edit and send again', async () => {
  const { page, errors, db } = await open();
  // An answer that does not come (the advisor is still "thinking").
  let release;
  await page.route('**/api/ai/advice-chat-stream', (r) => new Promise((res) => { release = res; }).then(() => r.abort()).catch(() => {}));
  await page.click('.ask-fab');
  await page.waitForSelector('[aria-label="שאלה ליועץ"]');
  await page.fill('[aria-label="שאלה ליועץ"]', 'כמה אפשר להוציא על אוכל השבוע?');
  await page.click('.adv-compose button[type="submit"]');
  const stop = page.locator('.adv-stop');
  await stop.waitFor();
  assert.match(await stop.textContent(), /לעצור/);
  await stop.click();
  await page.locator('.adv-stopped').waitFor();
  const msgs = await page.locator('.adv-msg').allTextContents();
  assert.equal(msgs.length, 1, 'no answer bubble left behind: ' + JSON.stringify(msgs));
  assert.match(msgs[0], /כמה אפשר להוציא על אוכל השבוע\?.*נעצר לפני שענה/);
  const box = page.locator('[aria-label="שאלה ליועץ"]');
  assert.equal(await box.inputValue(), 'כמה אפשר להוציא על אוכל השבוע?');
  assert.equal(await box.isEnabled(), true, 'it can be edited');
  assert.equal(await page.locator('.adv-stop').count(), 0);
  assert.equal(await page.locator('.adv-err').count(), 0, 'stopping is not an error');
  // Saved: opened again, the question still shows as stopped.
  for (let i = 0; i < 30 && !db.tables.advisor_messages.some((m) => m.text === '@@נעצר'); i++) await page.waitForTimeout(100);
  await page.click('.adv-bar .btn-text');
  await page.locator('.adv .row', { hasText: 'כמה אפשר להוציא' }).click();
  await page.locator('.adv-stopped').waitFor();
  assert.equal(await page.locator('.adv-msg').count(), 1, 'the saved mark is not shown as a message');
  if (release) release();
  await page.close();
  assert.deepEqual(errors.filter((e) => !/abort|Failed to fetch|ERR_/i.test(e)), []);
});

test('a balance from the advisor shows as a card with income, expenses, their totals and what is left; only the conversation scrolls', async () => {
  const { page, errors } = await open();
  await page.route('**/api/ai/advice-chat-stream', (r) => {
    const body = ['בסוף החודש יישארו בערך 7,600 ₪.', '\n@@מאזן: {"title":"המאזן של דצמבר","start":[{"label":"יתרה של דנה","amount":-1200},{"label":"יתרה של יואב","amount":-800}],"income":[{"label":"משכורת דנה","amount":12000},{"label":"משכורת יואב","amount":4000},{"label":"קצבה","amount":100}],"expenses":[{"label":"שכר דירה","amount":4500},{"label":"מעון","amount":2000}]}', '\n@@הצעות: איך לחסוך? | מה עם ינואר?']
      .map((d) => 'data: ' + JSON.stringify({ delta: d }) + '\n\n').join('') + 'data: {"done":true}\n\n';
    return r.fulfill({ status: 200, contentType: 'text/event-stream', body });
  });
  await page.click('.ask-fab');
  await page.fill('[aria-label="שאלה ליועץ"]', 'כמה סך הכל הכנסות וכמה הוצאות? תכלול את היתרות');
  await page.click('.adv-compose button[type="submit"]');
  const card = page.locator('.adv-msg.ai .bal-card');
  await card.waitFor();
  const t = await card.textContent();
  assert.match(t, /המאזן של דצמבר/);
  assert.match(t, /סך היתרות−₪2,000/);
  assert.match(t, /סך ההכנסות₪16,100/);
  assert.match(t, /סך ההוצאות₪6,500/);
  assert.match(t, /יישאר בסוף₪7,600/);
  assert.doesNotMatch(await page.locator('.adv-msg.ai').last().textContent(), /@@/, 'no raw mark shown');
  // Only the conversation scrolls: the sheet itself does not, the box and the title stay.
  assert.ok(await page.evaluate(() => { const s = document.querySelector('.sheet'); return s.scrollHeight - s.clientHeight <= 1; }), 'the sheet does not scroll');
  assert.ok(await page.evaluate(() => { const l = document.querySelector('.adv-log'); return getComputedStyle(l).overflowY === 'auto'; }), 'the conversation scrolls');
  assert.ok(await page.evaluate(() => document.querySelector('.adv-log').contains(document.querySelector('.adv .chips'))), 'the suggested questions scroll with the conversation');
  assert.ok(await page.locator('.adv-bar').isVisible(), 'the buttons at the top stay in view');
  await page.close();
  assert.deepEqual(errors, []);
});

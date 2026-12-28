import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { serviceOf } from '../public/app/src/domain/subNames.js';
import { subscriptions, subsToShow, splitBySum, knownKey, renewKey, cancelKey, lateKey, cancelText } from '../public/app/src/domain/subs.js';
import { fixedCosts } from '../public/app/src/domain/fixedcheck.js';
import { attention } from '../public/app/src/domain/home.js';

// All sums are made up.
const TODAY = new Date(2026, 11, 21); // 21.12.2026
let n = 0;
const tx = (description, amount, tx_date, o = {}) => ({ id: 'q' + (++n), type: 'expense', nature: 'variable', spread: 'month', card_id: 'c1', category_id: null, description, amount, tx_date, ...o });
// The card has been known for a long time.
const old = () => ['2025-10-05', '2026-06-05', '2026-10-05'].map((d) => tx('מכולת דוגמה', 80, d));
const show = (list, answers = [], today = TODAY) => subsToShow([...old(), ...list], { today, answers: new Set(answers) });
const states = (...a) => show(...a).map((s) => s.state);

test('the names of services; a shop is not one', () => {
  for (const d of ['NETFLIX.COM', 'PAYPAL *SPOTIFY', 'GOOGLE *YouTube', 'ADOBE *CREATIVE', 'CANVA* 0442', 'DROPBOX*ABC', 'CURSOR, AI', 'NORTON *AP', 'WOLT PLUS', 'DUOLINGO', 'ידיעות אחרונות', 'הארץ', 'הולמס פלייס דוגמה', 'CLAUDE.AI SUBSCRIPTION', 'PLAYSTATION NETWORK', 'XBOX GAME', 'APPLE.COM/BILL', 'מנוי תיאטרון']) assert.ok(serviceOf(d), d);
  for (const d of ['WOLT', 'סופר הארץ הטובה', 'APPLEBEE', 'מכולת', 'PAYPAL *SHOP', 'גלובס סנטר']) assert.equal(serviceOf(d), null, d);
  assert.equal(serviceOf('Netflix AMSTERDAM').id, serviceOf('NETFLIX.COM').id);
});

test('new: a first charge of a known service, once, on a card known well before', () => {
  const [s] = show([tx('NETFLIX.COM', 49.9, '2026-12-18')]);
  assert.deepEqual([s.state, s.first, s.monthly], ['new', '2026-12-18', false]);
  assert.deepEqual(states([tx('NETFLIX.COM', 49.9, '2026-12-18')], [knownKey(s)]), []);
  // Charged before; long ago; a card whose statements only start now.
  assert.deepEqual(states(['2026-08-18', '2026-09-18', '2026-10-18', '2026-11-18', '2026-12-18'].map((d) => tx('NETFLIX.COM', 49.9, d))), []);
  assert.deepEqual(states([tx('NETFLIX.COM', 49.9, '2026-10-18')]), []);
  assert.deepEqual(states([tx('NETFLIX.COM', 49.9, '2026-12-18', { card_id: 'c9' })]), []);
  // Its price changed: not new.
  assert.deepEqual(states([tx('NETFLIX.COM', 39.9, '2026-10-18'), tx('NETFLIX.COM', 39.9, '2026-11-18'), tx('NETFLIX.COM', 54.9, '2026-12-18')]), []);
  assert.deepEqual(states([tx('NETFLIX.COM', 49.9, '2026-12-18', { type: 'income' })]), []);
});

test('an app store: only once it is charged again, each sum on its own', () => {
  assert.deepEqual(states([tx('APPLE.COM/BILL', 12.9, '2026-12-05')]), []);
  const three = ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].flatMap((m) => [tx('APPLE.COM/BILL', 12.9, m + '-05'), tx('APPLE.COM/BILL', 44.9, m + '-09')]);
  const plus = [tx('APPLE.COM/BILL', 79.9, '2026-11-12'), tx('APPLE.COM/BILL', 79.9, '2026-12-12')];
  assert.deepEqual(subscriptions([...three, ...plus]).map((s) => s.amount).sort((a, b) => a - b), [12.9, 44.9, 79.9]);
  const got = show([...three, ...plus]);
  assert.deepEqual(got.map((s) => [s.state, s.amount, s.monthly]), [['new', 79.9, true]]);
  const subs = fixedCosts([...three, ...plus], { today: TODAY }).find((k) => k.key === 'subs');
  assert.deepEqual(subs.items.map((i) => i.monthly), [79.9, 44.9, 12.9]);
  // Every 30 days: twice in one calendar month is still one subscription.
  assert.equal(splitBySum([tx('NETFLIX.COM', 49.9, '2026-10-01'), tx('NETFLIX.COM', 49.9, '2026-10-31')]).length, 1);
});

test('a yearly one: two weeks before, not when it is kept, and not one that came monthly', () => {
  const y = tx('NORTON *AP', 320, '2026-01-02');
  const [s] = show([y]);
  assert.deepEqual([s.state, s.next, s.days], ['renew', '2027-01-02', 12]);
  assert.deepEqual(states([y], [renewKey(s)]), []);
  assert.deepEqual(states([y], [], new Date(2026, 11, 10)), []);
  assert.deepEqual(states([y], [], new Date(2027, 0, 3)), []);
  assert.deepEqual(states(['2025-11-02', '2025-12-02', '2026-01-02'].map((d) => tx('NETFLIX.COM', 49.9, d))), []);
  assert.deepEqual(states([tx('NETFLIX.COM', 49.9, '2026-01-02'), tx('NETFLIX.COM', 69.9, '2026-02-02')]), []);
});

test('cancelled: quiet, a charge on its way is fine, a later one is not', () => {
  const nov = tx('NETFLIX.COM', 49.9, '2026-11-18');
  const [s] = show([nov]);
  const key = cancelKey(s, new Date(2026, 11, 1));
  assert.equal(key, 'sc:netflix|50|2026-12-01');
  assert.deepEqual(states([nov], [key]), []);
  assert.deepEqual(states([nov, tx('NETFLIX.COM', 49.9, '2026-12-05')], [key]), []);
  const dec = tx('NETFLIX.COM', 49.9, '2026-12-18');
  const [late] = show([nov, dec], [key]);
  assert.deepEqual([late.state, late.cancelled], ['late', '2026-12-01']);
  assert.match(cancelText(late, TODAY), /ביטלתי את המנוי שלי ב-1\.12\.2026.*18\.12\.2026 \(49\.90 ש"ח\)/);
  assert.match(cancelText(s, TODAY), /החל מהיום, 21\.12\.2026/);
  assert.deepEqual(states([nov, dec], [key, lateKey(late)]), []);
  // Cancelled again: counted from the new day.
  assert.deepEqual(states([nov, dec], [key, cancelKey(late, TODAY)]), []);
});

test('a payment the household said is a subscription can be followed too', () => {
  const l = ['2026-10-03', '2026-11-03', '2026-12-03'].map((d) => tx('סטודיו דוגמה', 320, d, { card_id: null, account_id: 'a1' }));
  assert.equal(subscriptions(l).length, 0);
  assert.equal(subscriptions(l, new Set(['fk:subs|סטודיו דוגמה|320|3'])).length, 1);
});

test('home: one card on top of the limit; it waits for a loan question, unless charged after it was cancelled', () => {
  const at = (txs, dupeOk = new Set()) => attention({ txs, categories: [], budgets: [], cards: [], today: TODAY, plan: {}, dupeOk });
  const sub = [...old(), tx('NETFLIX.COM', 49.9, '2026-12-18')];
  const card = at(sub).find((a) => a.kind === 'sub');
  assert.match(card.title, /מנוי חדש: NETFLIX/);
  assert.match(card.side, /אם זה כל חודש/);
  assert.deepEqual([card.action.to, card.second.to], ['sub-ok', 'sub']);
  const loan = ['2026-10-10', '2026-11-10', '2026-12-10'].map((d) => tx('הלוואה בנק דוגמה', 900, d, { card_id: null, account_id: 'a1' }));
  assert.deepEqual(at([...sub, ...loan]).map((a) => a.kind).filter((k) => k === 'sub' || k === 'debt'), ['debt']);
  assert.deepEqual(at([...sub, ...loan], new Set(['sc:netflix|50|2026-12-01'])).map((a) => a.kind).filter((k) => k === 'sub' || k === 'debt').sort(), ['debt', 'sub']);
});

test('keys fit the table, and the events are known to the server', () => {
  const s = { who: 'א'.repeat(60), amount: 123456, next: '2027-01-01', line: { id: 'x'.repeat(36) } };
  for (const k of [knownKey(s), renewKey(s), cancelKey(s, TODAY), lateKey(s)]) assert.ok(k.length <= 80, k);
  const { EVENTS } = createRequire(import.meta.url)('../server/ops.js');
  for (const e of ['sub_known', 'sub_keep', 'sub_cancel', 'sub_copy', 'sub_late_ok']) assert.ok(EVENTS.includes(e), e);
});

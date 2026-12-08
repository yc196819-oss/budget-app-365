import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creditReport, isCreditLine, savingTip } from '../public/app/src/domain/creditReport.js';

let n = 0;
const tx = (o) => ({ id: 'x' + (++n), type: 'expense', amount: 100, spread: 'month', nature: 'variable', ...o });
const CATS = [{ id: 'food', name: 'מזון' }, { id: 'home', name: 'דיור' }, { id: 'fun', name: 'פנאי' }];
const CARDS = [{ id: 'k1', name: 'ויזה', last4: '1111' }, { id: 'k2', name: 'מקס', last4: '2222' }];

test('a card line counts; bank lines, card bills, income and hand-typed lines with no card do not', () => {
  assert.equal(isCreditLine(tx({ card_id: 'k1' })), true);
  // From a card's statement file with no card chosen.
  assert.equal(isCreditLine(tx({ source: 'pdf', payment_method: 'credit' })), true);
  assert.equal(isCreditLine(tx({ source: 'pdf', payment_method: 'credit', account_id: 'a1' })), false);
  assert.equal(isCreditLine(tx({ source: 'manual', payment_method: 'credit' })), false);
  assert.equal(isCreditLine(tx({ account_id: 'a1', payment_method: 'standing_order' })), false);
  assert.equal(isCreditLine(tx({ description: 'חיוב כרטיס אשראי ויזה', amount: 3000, account_id: 'a1' })), false);
  assert.equal(isCreditLine(tx({ type: 'income', card_id: 'k1' })), false);
});

test('one month: categories and cards of the card purchases, fixed charges left out and counted apart', () => {
  const txs = [
    tx({ card_id: 'k1', category_id: 'food', amount: 600, tx_date: '2026-11-03' }),
    tx({ card_id: 'k2', category_id: 'food', amount: 200, tx_date: '2026-11-20' }),
    tx({ card_id: 'k1', category_id: 'fun', amount: 150, tx_date: '2026-11-21' }),
    tx({ card_id: 'k1', category_id: 'fun', amount: 50, tx_date: '2026-11-15', nature: 'fixed' }),
    tx({ account_id: 'a1', category_id: 'home', amount: 5000, tx_date: '2026-11-01', nature: 'fixed', payment_method: 'standing_order' }),
    tx({ card_id: 'k1', category_id: 'food', amount: 999, tx_date: '2026-10-03' })
  ];
  const r = creditReport({ txs, cards: CARDS, categories: CATS, months: [{ y: 2026, m: 10 }], today: new Date(2026, 11, 8) });
  assert.equal(r.total, 950);
  assert.deepEqual(r.rows.map((x) => [x.name, x.spent]), [['מזון', 800], ['פנאי', 150]]);
  assert.deepEqual(r.perCard.map((c) => [c.id, c.amount]), [['k1', 750], ['k2', 200]]);
  assert.deepEqual(r.fixed, { count: 1, amount: 50 });
  // November is over: compared with all of October.
  assert.equal(r.prev.until, null);
  assert.equal(r.prev.total, 999);
  assert.equal(r.prev.diff, -49);
  assert.equal(r.rows[0].prev, 999);
  assert.equal(r.rows[1].prev, 0);
});

test('the running month is compared with the month before up to the same day (month from the 10th)', () => {
  const txs = [
    tx({ card_id: 'k1', category_id: 'food', amount: 300, tx_date: '2026-12-02' }),
    tx({ card_id: 'k1', category_id: 'food', amount: 400, tx_date: '2026-11-01' }), // 22nd day of 10.10–9.11
    tx({ card_id: 'k1', category_id: 'food', amount: 700, tx_date: '2026-11-05' })  // after the same day: left out
  ];
  const months = [{ y: 2026, m: 10, s: 10 }]; // 10.11–9.12
  const r = creditReport({ txs, cards: CARDS, categories: CATS, months, today: new Date(2026, 11, 2) });
  assert.equal(r.total, 300);
  assert.equal(r.prev.until, '2026-11-01');
  assert.equal(r.prev.total, 400);
  assert.equal(r.prev.diff, -100);
});

test('lines from a card file with no card: one row "כרטיס לא ידוע"; 12 months: a monthly average and no comparison', () => {
  const txs = [
    tx({ source: 'pdf', payment_method: 'credit', category_id: 'food', amount: 1200, tx_date: '2026-09-03' }),
    tx({ card_id: 'gone', category_id: 'food', amount: 1200, tx_date: '2026-10-03' })
  ];
  const months = Array.from({ length: 12 }, (_, i) => ({ y: 2026, m: i }));
  const r = creditReport({ txs, cards: CARDS, categories: CATS, months, today: new Date(2026, 11, 8) });
  assert.equal(r.prev, null);
  assert.equal(r.monthly, 200);
  assert.deepEqual(r.perCard.map((c) => c.label).sort(), ['כרטיס לא ידוע', 'כרטיס שנמחק'].sort());
});

test('no card lines at all: any is false', () => {
  const r = creditReport({ txs: [tx({ account_id: 'a1', category_id: 'home', tx_date: '2026-11-01' })], categories: CATS, months: [{ y: 2026, m: 10 }] });
  assert.equal(r.any, false);
  assert.equal(r.total, 0);
});

test('for next month: a category above the 3 months before gets the rise, the main business, a goal and a tip', () => {
  const txs = [];
  for (const [mo, amounts] of [['2026-08', [500, 500]], ['2026-09', [500, 500]], ['2026-10', [500, 500]], ['2026-11', [700, 700, 300]]]) {
    amounts.forEach((a, i) => txs.push(tx({ card_id: 'k1', category_id: 'food', amount: a, tx_date: mo + '-0' + (i + 3), description: i < 2 ? 'שופרסל דיל 123' : 'מכולת' })));
    txs.push(tx({ card_id: 'k1', category_id: 'fun', amount: 200, tx_date: mo + '-15', description: 'קולנוע' }));
  }
  const r = creditReport({ txs, cards: CARDS, categories: CATS, months: [{ y: 2026, m: 10 }], today: new Date(2026, 11, 8) });
  assert.equal(r.watch.months, 3);
  assert.equal(r.watch.items.length, 1, 'fun stayed the same');
  const w = r.watch.items[0];
  assert.deepEqual([w.name, w.spent, w.avg, w.over, w.goal, w.isNew], ['מזון', 1700, 1000, 700, 1000, false]);
  assert.deepEqual(w.shop, { name: 'שופרסל דיל', amount: 1400, times: 2 });
  assert.match(w.tip, /רשימה/);
  assert.equal(r.watch.goal, null);
});

test('for next month: nothing went up → a 10% goal in the biggest category; months with no card lines are not averaged', () => {
  const txs = [
    tx({ card_id: 'k1', category_id: 'food', amount: 1000, tx_date: '2026-10-05' }),
    tx({ card_id: 'k1', category_id: 'food', amount: 1000, tx_date: '2026-11-05' })
  ];
  const r = creditReport({ txs, cards: CARDS, categories: CATS, months: [{ y: 2026, m: 10 }], today: new Date(2026, 11, 8) });
  assert.equal(r.watch.months, 1);
  assert.deepEqual(r.watch.items, []);
  assert.deepEqual([r.watch.goal.name, r.watch.goal.goal, r.watch.goal.save], ['מזון', 900, 100]);
});

test('for next month: a category with nothing before is new (no goal) and comes after a real rise; first month: nothing to say', () => {
  const txs = [
    tx({ card_id: 'k1', category_id: 'food', amount: 1000, tx_date: '2026-10-05' }),
    tx({ card_id: 'k1', category_id: 'food', amount: 1300, tx_date: '2026-11-05' }),
    tx({ card_id: 'k1', category_id: 'home', amount: 3000, tx_date: '2026-11-06', description: 'רהיטים' })
  ];
  const r = creditReport({ txs, cards: CARDS, categories: CATS, months: [{ y: 2026, m: 10 }], today: new Date(2026, 11, 8) });
  assert.deepEqual(r.watch.items.map((x) => [x.name, x.isNew]), [['מזון', false], ['דיור', true]]);
  const first = creditReport({ txs: txs.slice(0, 1), cards: CARDS, categories: CATS, months: [{ y: 2026, m: 9 }], today: new Date(2026, 11, 8) });
  assert.deepEqual(first.watch, { items: [], goal: null, months: 0 });
});

test('a saving tip by the category name, and a general one', () => {
  assert.match(savingTip('מסעדות ובילויים'), /יציאות/);
  assert.match(savingTip('רכב'), /נסיעה אחת/);
  assert.match(savingTip('משהו אחר'), /תקרה/);
});

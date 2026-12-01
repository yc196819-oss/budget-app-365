import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spendingDetail, buildSummary } from '../public/app/src/domain/advisor.js';

const TODAY = new Date(2026, 10, 2);
const cats = [{ id: 'food', name: 'אוכל', kind: 'expense' }, { id: 'subs', name: 'מנויים', kind: 'expense' }];
const tx = (d, desc, amount, category_id = 'food', type = 'expense') => ({ tx_date: d, description: desc, amount, category_id, type });

test('the advisor sees where the money went by business, what repeats monthly, and the latest lines', () => {
  const txs = [
    tx('2026-08-10', 'נטפליקס', 54.9, 'subs'), tx('2026-09-10', 'נטפליקס', 54.9, 'subs'), tx('2026-10-10', 'נטפליקס', 59.9, 'subs'),
    tx('2026-09-05', 'שופרסל דיל 123', 400), tx('2026-10-05', 'שופרסל דיל 456', 650), tx('2026-10-20', 'שופרסל דיל', 120),
    tx('2026-10-28', 'משכורת', 18000, null, 'income'), tx('2025-01-01', 'ישן', 9999)
  ];
  const d = spendingDetail({ txs, categories: cats, today: TODAY });
  assert.equal(d.topMerchants[0].merchant.startsWith('שופרסל'), true);
  assert.equal(d.topMerchants[0].total3Months, 1170);
  assert.equal(d.topMerchants[0].charges, 3);
  assert.ok(!d.topMerchants.some((m) => m.merchant === 'ישן'), 'older than 3 months is left out');
  assert.deepEqual(d.recurring, [{ merchant: 'נטפליקס', category: 'מנויים', monthly: 57 }]);
  assert.equal(d.recentTransactions[0].what, 'משכורת');
  assert.equal(d.recentTransactions[0].type, 'income');
  assert.equal(d.recentTransactions.length, 8);
});

test('the summary carries accounts, open loans and cards, never card numbers', () => {
  const s = buildSummary({ txs: [], categories: cats, budgets: [], accounts: [{ name: 'עו"ש', balance: 5000 }], cards: [{ name: 'ויזה', last4: '4821', billing_day: 10 }], loans: [{ counterparty: 'אבא', amount: 2000, direction: 'iowe', settled: false }, { counterparty: 'x', amount: 1, settled: true }], today: TODAY });
  assert.deepEqual(s.accounts, [{ name: 'עו"ש', balance: 5000 }]);
  assert.deepEqual(s.loans, [{ with: 'אבא', amount: 2000, direction: 'we_owe' }]);
  assert.ok(!JSON.stringify(s).includes('4821'));
});

import { yearTotals } from '../public/app/src/domain/advisor.js';
test('the advisor knows the last 12 months by sub-category and by business', () => {
  const cats = [{ id: 'car', name: 'רכב' }, { id: 'fuel', name: 'דלק', parent_id: 'car' }];
  const txs = [
    { type: 'expense', amount: 300, description: 'סונול רמות', tx_date: '2026-10-05', category_id: 'car', subcategory_id: 'fuel' },
    { type: 'expense', amount: 250, description: 'סונול גבעת שאול', tx_date: '2026-06-05', category_id: 'car', subcategory_id: 'fuel' },
    { type: 'expense', amount: 999, description: 'ישן מאוד', tx_date: '2024-01-01', category_id: 'car', subcategory_id: 'fuel' }
  ];
  const y = yearTotals({ txs, categories: cats, today: new Date('2026-11-07T12:00:00') });
  assert.deepEqual(y.byCategory[0], { what: 'רכב ← דלק', total: 550, avgMonthly: 46 });
  assert.deepEqual(y.byBusiness[0], { business: 'סונול', total: 550, charges: 2 });
});

import { byPaymentMethod } from '../public/app/src/domain/advisor.js';

test('spending by payment method: each card, the bank card charge, and what is not known', () => {
  const today = new Date('2026-11-15T12:00:00');
  const cards = [{ id: 'k1', name: 'ויזה', last4: '1111' }, { id: 'k2', name: 'מאסטר', last4: '2222' }];
  const accounts = [{ id: 'a1', name: 'עו"ש' }];
  const tx = (tx_date, amount, extra) => ({ type: 'expense', tx_date, amount, spread: 'month', payment_method: 'credit', ...extra });
  const txs = [
    tx('2026-08-03', 300, { card_id: 'k1', account_id: 'a1' }),
    tx('2026-09-03', 600, { card_id: 'k1' }),
    tx('2026-10-03', 900, { card_id: 'k1' }),
    tx('2026-10-05', 150, { card_id: 'k2' }),
    tx('2026-11-02', 100, { card_id: 'k1' }),
    // The bank's charge of a card whose purchases were not loaded.
    tx('2026-10-10', 1200, { description: 'מקס איט פיננסים', account_id: 'a1' }),
    tx('2026-10-01', 5000, { description: 'שכירות', payment_method: 'standing_order', account_id: 'a1' }),
    tx('2026-10-12', 80, { description: 'עמלה', account_id: 'a1' }),
    tx('2026-09-20', 45, { description: 'פלאפל' }),
    { type: 'income', tx_date: '2026-10-01', amount: 9000, card_id: 'k1' }
  ];
  const r = byPaymentMethod({ txs, cards, accounts, today });
  assert.equal(r.months.length, 6);
  assert.equal(r.months[5], 'נובמבר 2026 (עד היום)');
  assert.equal(r.avgOf, 'אוגוסט 2026, ספטמבר 2026, אוקטובר 2026');
  // Aug 300, Sep 600, Oct 900+150+1200: the average leaves out November.
  assert.deepEqual(r.allCreditCards, { monthly: [0, 0, 300, 600, 2250, 100], avgFullMonths: 1050 });
  const line = (w) => r.lines.find((l) => l.what.includes(w));
  assert.deepEqual(line('1111'), { what: 'כרטיס אשראי ויזה ••••1111', kind: 'credit_card', monthly: [0, 0, 300, 600, 900, 100], avgFullMonths: 600 });
  assert.equal(line('2222').avgFullMonths, 50);
  assert.equal(line('מדף הבנק').monthly[4], 1200);
  assert.equal(line('הוראת קבע').monthly[4], 5000);
  assert.equal(line('עו"ש').monthly[4], 80);
  // "credit" without a card is only the default: it is not counted as a card.
  assert.equal(line('לא ידוע').monthly[3], 45);
  // Ready for a household that counts them as credit: Sep 600+45, Oct 2250.
  assert.deepEqual(r.creditCardsWithUnknown, { monthly: [0, 0, 300, 645, 2250, 100], avgFullMonths: 1065 });
  assert.equal(r.lines[0].what, 'הוראת קבע');
  assert.ok(!JSON.stringify(r).includes('⁦'));
});

test('the advisor summary carries spending by payment method', () => {
  const s = buildSummary({ txs: [{ type: 'expense', tx_date: '2026-10-03', amount: 400, card_id: 'k1', spread: 'month' }], categories: [], budgets: [], cards: [{ id: 'k1', name: 'ויזה כאל' }], today: new Date('2026-11-15T12:00:00') });
  assert.equal(s.spendingByPaymentMethod.allCreditCards.monthly[4], 400);
  assert.equal(s.spendingByPaymentMethod.lines[0].what, 'כרטיס אשראי ויזה כאל');
  // Nothing without a card: no second total.
  assert.equal(s.spendingByPaymentMethod.creditCardsWithUnknown, undefined);
});

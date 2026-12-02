import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startDayOf, periodOf, periodBounds, dayOfPeriod, dateInPeriod, periodShare } from '../public/app/src/domain/period.js';
import { monthPlan, expectedFixed, recurringComing } from '../public/app/src/domain/home.js';
import { paceOf, monthPace } from '../public/app/src/domain/goals.js';

// Made-up household. Its month starts on the 10th; today is 1 December 2026.
const TODAY = new Date(2026, 11, 1);
let n = 0;
const tx = (o) => ({ id: 'm' + (++n), type: 'expense', amount: 100, spread: 'month', nature: 'variable', category_id: 'food', ...o });
const BUDGETS = [{ category_id: 'food', monthly_amount: 5000 }, { category_id: 'home', monthly_amount: 5000 }];

test('startDayOf: 1 to 28, anything else is 1', () => {
  assert.equal(startDayOf(10), 10);
  assert.equal(startDayOf('28'), 28);
  for (const v of [0, 29, 31, -3, null, undefined, 'x']) assert.equal(startDayOf(v), 1);
});

test('periodOf: before the start day it is still last month\'s period', () => {
  assert.deepEqual(periodOf('2026-12-09', 10), { y: 2026, m: 10 });
  assert.deepEqual(periodOf('2026-12-10', 10), { y: 2026, m: 11 });
  assert.deepEqual(periodOf('2027-01-05', 10), { y: 2026, m: 11 });
  assert.deepEqual(periodOf(TODAY, 10), { y: 2026, m: 10 });
  // Start day 1 is the calendar month.
  assert.deepEqual(periodOf('2026-12-01', 1), { y: 2026, m: 11 });
});

test('periodBounds and dayOfPeriod: 10.11 to 9.12, 1.12 is day 22 of 30', () => {
  const b = periodBounds({ y: 2026, m: 10 }, 10);
  assert.equal(b.from, '2026-11-10');
  assert.equal(b.until, '2026-12-09');
  assert.equal(b.days, 30);
  assert.deepEqual(dayOfPeriod(TODAY, 10), { day: 22, days: 30 });
  assert.deepEqual(dayOfPeriod(TODAY, 1), { day: 1, days: 31 });
  // Across the new year.
  assert.equal(periodBounds({ y: 2026, m: 11 }, 10).until, '2027-01-09');
});

test('dateInPeriod: a payment on the 5th falls in the second calendar month', () => {
  const p = { y: 2026, m: 10 };
  assert.equal(dateInPeriod(p, 5, 10).getMonth(), 11);
  assert.equal(dateInPeriod(p, 20, 10).getMonth(), 10);
});

test('periodShare: in the period, and spread over a year from its own period', () => {
  const p = { y: 2026, m: 10 };
  assert.equal(periodShare(tx({ tx_date: '2026-11-10' }), p, 10), 100);
  assert.equal(periodShare(tx({ tx_date: '2026-12-09' }), p, 10), 100);
  assert.equal(periodShare(tx({ tx_date: '2026-11-09' }), p, 10), 0);
  assert.equal(periodShare(tx({ tx_date: '2026-06-15', amount: 1200, spread: 'year' }), p, 10), 100);
});

test('monthPlan: on 1.12 with a month from the 10th, November\'s spending counts', () => {
  const txs = [
    tx({ amount: 3000, tx_date: '2026-11-08' }), // the period before
    tx({ amount: 2500, tx_date: '2026-11-12' }),
    tx({ amount: 1500, tx_date: '2026-11-28' }),
    tx({ amount: 400, tx_date: '2026-12-01' })
  ];
  const cal = monthPlan({ txs, budgets: BUDGETS, today: TODAY });
  assert.equal(cal.spent, 400);
  assert.equal(cal.remaining, 9600);
  assert.equal(cal.daysLeft, 31);
  const own = monthPlan({ txs, budgets: BUDGETS, today: TODAY, startDay: 10 });
  assert.equal(own.spent, 4400);
  assert.equal(own.remaining, 5600);
  assert.equal(own.daysLeft, 9);
  assert.equal(own.from, '2026-11-10');
  assert.equal(own.until, '2026-12-09');
  assert.equal(own.startDay, 10);
  assert.equal(own.dayPct, Math.round((22 / 30) * 100));
});

test('expectedFixed with a start day: last period\'s rent not yet here, expected on its day', () => {
  const txs = [
    tx({ description: 'שכר דירה', amount: 4000, nature: 'fixed', category_id: 'home', tx_date: '2026-11-03' }), // period of October
    tx({ description: 'ועד בית', amount: 200, nature: 'fixed', category_id: 'home', tx_date: '2026-10-20' }), // period of October
    tx({ description: 'ועד בית', amount: 200, nature: 'fixed', category_id: 'home', tx_date: '2026-11-20' })
  ];
  const out = expectedFixed(txs, TODAY, 10);
  assert.equal(out.length, 1);
  assert.equal(out[0].description, 'שכר דירה');
  assert.equal(out[0].date, '2026-12-03');
  assert.equal(out[0].late, false);
});

test('recurringComing with a start day: monthly payment of the last 3 periods, not yet in this one', () => {
  const txs = ['2026-08-15', '2026-09-15', '2026-10-15'].map((d) => tx({ description: 'הלוואה', amount: 1500, category_id: 'home', tx_date: d }));
  const coming = recurringComing(txs, TODAY, { startDay: 10 });
  assert.equal(coming.length, 1);
  assert.equal(coming[0].amount, 1500);
  // Once it came in this period (12.11), nothing is still coming.
  assert.equal(recurringComing([...txs, tx({ description: 'הלוואה', amount: 1500, category_id: 'home', tx_date: '2026-11-12' })], TODAY, { startDay: 10 }).length, 0);
});

test('paceOf with a start day: spent and pace of the household\'s own month', () => {
  const cats = [{ id: 'food', name: 'אוכל', kind: 'expense', parent_id: null }];
  const txs = [tx({ amount: 2000, tx_date: '2026-11-20' }), tx({ amount: 100, tx_date: '2026-12-01' })];
  const p = paceOf({ txs, categories: cats, budgets: [{ category_id: 'food', monthly_amount: 5000 }], today: TODAY, startDay: 10 });
  assert.equal(p.spent, 2100);
  assert.equal(p.pace, monthPace(TODAY, 10));
  assert.equal(Math.round(p.pace * 30), 22);
});

test('topCategories and the over-budget alert follow the household\'s month', async () => {
  const { topCategories, attention } = await import('../public/app/src/domain/home.js');
  const cats = [{ id: 'food', name: 'אוכל', kind: 'expense', parent_id: null }];
  const budgets = [{ category_id: 'food', monthly_amount: 1000 }];
  const txs = [tx({ amount: 1200, tx_date: '2026-11-20' })];
  assert.equal(topCategories(txs, cats, budgets, TODAY).total, 0);
  assert.equal(topCategories(txs, cats, budgets, TODAY, 3, 10).total, 1200);
  const plan = monthPlan({ txs, budgets, today: TODAY, startDay: 10 });
  const items = attention({ txs, categories: cats, budgets, cards: [], today: TODAY, plan, startDay: 10 });
  assert.ok(items.some((i) => i.kind === 'over'));
});

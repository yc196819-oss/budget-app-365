import { test } from 'node:test';
import assert from 'node:assert/strict';
import { periodTxs } from '../public/app/src/domain/spend.js';
import { monthsBack } from '../public/app/src/domain/money.js';

// Made-up transactions only.
const txs = [
  { id: 'a', tx_date: '2026-11-11', amount: 200, type: 'expense', category_id: 'home' },
  { id: 'b', tx_date: '2026-10-25', amount: 50, type: 'expense', category_id: 'home' },
  { id: 'c', tx_date: '2026-10-03', amount: 80, type: 'expense', category_id: 'home' },
  { id: 'd', tx_date: '2026-09-01', amount: 30, type: 'expense', category_id: 'home' },
  { id: 'e', tx_date: '2026-10-10', amount: 900, type: 'income', category_id: 'home' },
  { id: 'f', tx_date: '2026-10-12', amount: 70, type: 'expense', category_id: 'food' }
];
const months = monthsBack(new Date(2026, 10, 28), 12);
const home = (t) => t.category_id === 'home';

test('a category picked in October lists only October, newest first', () => {
  const oct = [{ y: 2026, m: 9 }];
  assert.deepEqual(periodTxs(txs, oct, home).map((t) => t.id), ['b', 'c']);
});

test('with the 12 months picked, the category lists all of them', () => {
  assert.deepEqual(periodTxs(txs, months, home).map((t) => t.id), ['a', 'b', 'c', 'd']);
});

test('a yearly payment shows in each month it is spread over', () => {
  const yearly = [{ id: 'y', tx_date: '2026-03-01', amount: 1200, type: 'expense', spread: 'year', category_id: 'home' }];
  assert.deepEqual(periodTxs(yearly, [{ y: 2026, m: 9 }], home).map((t) => t.id), ['y']);
  assert.deepEqual(periodTxs(yearly, [{ y: 2026, m: 1 }], home), []);
});

// Fresh food sold by the kilo with a deal on one kilo ("עגבניה ב-4.9,
// מוגבל ל-3"): the deal is a lower price a kilo, also for 848 grams
// (2026-12-17 receipt check: the till gave it, the app did not).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseAll, basket, count } from '../public/app/src/domain/prices.js';

const NOW = new Date('2026-12-17T12:00:00Z');
const deal = (unit_price, max_qty = null) => ({ text: 'deal', unit_price, need: 1, max_qty, everyone: true, club: null, coupon: false, min_buy: 0, starts_at: '2026-12-01T00:00:00Z', ends_at: '2027-01-01T00:00:00Z' });
const prod = (barcode, name, qty, unit, offers) => ({ barcode, name, names: [name], qty, unit, kosher: {}, offers: offers.map(([chain, price, promos = []]) => ({ chain, chain_name: chain, price, promos })) });
const run = (cat, items) => {
  const choices = chooseAll(items, cat, 'any');
  const qtyOf = (c) => count((items.find((i) => i.id === c.id) || {}).qty, c.pick, c.query);
  return basket(choices, qtyOf, NOW, new Set());
};
const lineAt = (rows, chain) => rows.find((r) => r.chain === chain).lines[0];

test('848 grams of tomatoes at a ₪4.90 kilo deal cost ₪4.16, not ₪5.85', () => {
  const cat = { 'עגבניות': [prod('1', 'עגבניה', 1, 'קילוגרם', [['a', 6.9, [deal(4.9, 3)]], ['b', 5.9]])] };
  const rows = run(cat, [{ id: 1, name: 'עגבניות', qty: '0.848 ק"ג' }]);
  const l = lineAt(rows, 'a');
  assert.equal(l.cost, 4.16);
  assert.ok(l.promo);
  assert.equal(lineAt(rows, 'b').cost, 5.0);
});

test('beyond the deal limit, the regular price a kilo', () => {
  const cat = { 'עגבניות': [prod('1', 'עגבניה', 1, 'קילוגרם', [['a', 6.9, [deal(4.9, 3)]]])] };
  const rows = run(cat, [{ id: 1, name: 'עגבניות', qty: '4 ק"ג' }]);
  assert.equal(lineAt(rows, 'a').cost, 21.6);
});

test('at a chain that sells it under its own code, its kilo deal counts too', () => {
  const cat = { 'מלפפונים': [
    prod('1', 'מלפפון', 1, 'קילוגרם', [['a', 6.9], ['b', 7.9]]),
    prod('2', 'מלפפון', 1, 'קילוגרם', [['c', 8.9, [deal(5.9, 3)]]])
  ] };
  const rows = run(cat, [{ id: 1, name: 'מלפפונים', qty: '0.254 ק"ג' }]);
  assert.equal(lineAt(rows, 'c').cost, 1.5);
});

// Rami Levy cuts its product names at 20 letters ("קרמבו מוקה ריאו 8 יח"),
// and its file then gives the size as a count of pieces, where another maker's
// box has a weight (2026-12-22). Made-up products and prices.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseAll, basket } from '../public/app/src/domain/prices.js';

const NOW = new Date('2026-12-22T12:00:00Z');
const prod = (barcode, name, qty, unit, offers, maker = null) => ({ barcode, name, names: [name], qty, unit, maker, kosher: {}, offers: offers.map(([chain, price]) => ({ chain, chain_name: chain, price, promos: [] })) });
const at = (items, cat, chain) => basket(chooseAll(items, cat, 'any'), () => 1, NOW).find((r) => r.chain === chain);

test('a box counted in pieces stands for one weighed in grams when its name is only what was asked, its maker and the count', () => {
  const cat = { 'קרמבו מוקה': [
    prod('1', 'קרמבו בטעם מוקה ממתקי', 200, '100 גרם', [['a', 18.9], ['b', 18.9], ['c', 19.9]], 'ממתקי הצפון'),
    prod('2', 'קרמבו מוקה הרשת 8 יח', 1, 'יחידות', [['a', 14.8]], 'הרשת')
  ] };
  const a = at([{ id: 1, name: 'קרמבו מוקה' }], cat, 'a');
  assert.equal(a.lines[0].product.barcode, '2');
  assert.equal(a.total, 14.8);
});

test('not another kind counted in pieces: vanilla sugar sachets are not a kilo of sugar', () => {
  const cat = { 'סוכר': [
    prod('1', 'סוכר לבן 1 ק"ג', 1, 'קילוגרם', [['a', 4.9], ['b', 4.9], ['c', 5.2]]),
    prod('2', 'סוכר וניל 10 יח', 1, 'יחידות', [['a', 2.9]])
  ] };
  const a = at([{ id: 1, name: 'סוכר' }], cat, 'a');
  assert.equal(a.lines[0].product.barcode, '1');
  assert.equal(a.total, 4.9);
});

test('a count against a count is still compared by how many', () => {
  const cat = { 'פיתות': [
    prod('1', 'פיתות 10 יח מאפייה', 10, 'יחידות', [['a', 11.9], ['b', 11.9], ['c', 12.9]]),
    prod('2', 'פיתות 30 יח הרשת', 30, 'יחידות', [['a', 19.9]])
  ] };
  const a = at([{ id: 1, name: 'פיתות' }], cat, 'a');
  assert.notEqual(a.lines[0].product.barcode, '2');
});

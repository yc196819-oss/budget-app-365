// A made-up family list (2026-12-18): what each plain line should be.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchTerm, chooseAll, notIt } from '../public/app/src/domain/prices.js';

const prod = (barcode, name, qty, unit, offers) => ({ barcode, name, names: [name], qty, unit, kosher: {}, offers: offers.map(([chain, price]) => ({ chain, chain_name: chain, price, promos: [] })) });

test('"חלב" is the liter carton, not the cheaper-per-liter 2 liter bottle', () => {
  const ch = (p) => [['a', p], ['b', p], ['c', p], ['d', p]];
  const cat = { 'חלב': [prod('1', 'חלב 3% 2 ליטר', 2, 'ליטר', ch(14.4)), prod('2', 'חלב 3% 1 ליטר', 1, 'ליטר', ch(7.1))] };
  assert.equal(chooseAll([{ id: 1, name: 'חלב', qty: '×3' }], cat, 'any')[0].pick.barcode, '2');
});

test('dish soap and tinned corn are searched as the chains name them', () => {
  assert.equal(searchTerm('סבון כלים'), 'נוזל כלים');
  assert.equal(searchTerm('תירס שימורים'), 'תירס מתוק');
  assert.equal(searchTerm('תירס בקופסה'), 'תירס מתוק');
});

test('wet toilet paper is not toilet paper; masala chai is not plain tea', () => {
  assert.equal(notIt('נייר טואלט לח לילדים', 'נייר טואלט'), true);
  assert.equal(notIt('מגבונים לחים לניקוי', 'מגבונים לחים'), false);
  const cat = { 'תה': [prod('1', 'תה מסאלה צ"אי 25 שקיקים', 50, 'גרם', [['a', 9.9]]), prod('2', 'תה שחור 100 שקיקים', 150, 'גרם', [['a', 14.9]])] };
  assert.equal(chooseAll([{ id: 1, name: 'תה' }], cat, 'any')[0].pick.barcode, '2');
});

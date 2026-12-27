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

test('a few lemons or avocados are pieces, potatoes "2" stay kilos', async () => {
  const { count } = await import('../public/app/src/domain/prices.js');
  const kilo = (name) => ({ name, qty: 1, unit: 'קילוגרם', offers: [] });
  assert.ok(count('4', kilo('לימון'), 'לימונים') < 1);
  assert.ok(count('×3', kilo('אבוקדו'), 'אבוקדו') < 1.5);
  assert.equal(count('2', kilo('תפוח אדמה'), 'תפוחי אדמה'), 2);
});

test('10 pitas are one bag of 10, also where the bag does not say how many', async () => {
  const { count } = await import('../public/app/src/domain/prices.js');
  assert.equal(count('10', { name: "פיתות של פעם אנג'ל", qty: 1, unit: 'ק"ג' }, 'פיתות'), 1);
  assert.equal(count('20', { name: 'פיתות ברמן 10 יח', qty: 1, unit: 'ק"ג' }, 'פיתות'), 2);
  assert.equal(count('12', { name: 'לחמניות', qty: null, unit: null }, 'לחמניות'), 2);
});

test('soy milk is "משקה סויה"; bare chocolate is a milk one; a stand-in five times the price is another product', async () => {
  const { basket } = await import('../public/app/src/domain/prices.js');
  assert.equal(searchTerm('חלב סויה'), 'משקה סויה');
  assert.equal(searchTerm('חלב שיבולת שועל'), 'משקה שיבולת שועל');
  const cat = { 'שוקולד': [prod('1', 'שוקולד חלב 100 גרם', 100, 'גרם', [['a', 6.9], ['b', 6.9]]), prod('2', "שוקולד ג'מייקה 100 גרם", 100, 'גרם', [['a', 4.9]])] };
  const [c] = chooseAll([{ id: 1, name: 'שוקולד' }], cat, 'any');
  assert.equal(basket([c]).find((r) => r.chain === 'a').lines[0].product.barcode, '1');
  const wine = { 'יין לקידוש': [prod('1', 'יין אדום מתוק קידוש 750 מל', 750, 'מ"ל', [['a', 15.5], ['b', 18.9]]), prod('2', 'יין אדום מתוק משובח 750 מל', 750, 'מ"ל', [['c', 119.9]])] };
  const [w] = chooseAll([{ id: 1, name: 'יין לקידוש' }], wine, 'any');
  assert.equal(basket([w]).find((r) => r.chain === 'c').lines[0].product, null);
});

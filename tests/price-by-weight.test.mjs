// A weight on the list of something sold from the bin (nuts, spices,
// sweets): the weight is what is bought, by the kilo or in packs, whichever
// is cheaper at each chain (2026-12-17 receipt check: 230 grams of gummies
// were counted as packs, ₪90 instead of about ₪10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askedKg, chooseAll, basket, count } from '../public/app/src/domain/prices.js';

const NOW = new Date('2026-12-17T12:00:00Z');
const prod = (barcode, name, qty, unit, offers) => ({ barcode, name, names: [name], qty, unit, kosher: {}, offers: offers.map(([chain, price, promos = []]) => ({ chain, chain_name: chain, price, promos })) });
const run = (cat, items) => {
  const choices = chooseAll(items, cat, 'any');
  const qtyOf = (c) => count((items.find((i) => i.id === c.id) || {}).qty, c.pick, c.query);
  return { choices, rows: basket(choices, qtyOf, NOW, new Set()) };
};
const lineAt = (rows, chain) => rows.find((r) => r.chain === chain).lines[0];

test('the weight a list asks for, in kilos', () => {
  assert.equal(askedKg('0.23 ק"ג'), 0.23);
  assert.equal(askedKg('230 גרם'), 0.23);
  assert.equal(askedKg('חצי קילו'), 0.5);
  assert.equal(askedKg('×2'), null);
  assert.equal(askedKg('2 יח\''), null);
  assert.equal(askedKg('1.5 ליטר'), null);
  assert.equal(askedKg(''), null);
});

test('230 grams of gummies: from the bin by the kilo, not packs', () => {
  const cat = { 'סוכריות גומי': [
    prod('1', 'סוכריות גומי חמצוצים', 40, '100 גרם', [['a', 6.9], ['b', 6.4], ['c', 6.5], ['d', 6.9]]),
    prod('2', 'סוכריות גומי', 1, 'קילוגרם', [['a', 45]])
  ] };
  const { rows } = run(cat, [{ id: 1, name: 'סוכריות גומי', qty: '0.23 ק"ג' }]);
  const l = lineAt(rows, 'a');
  assert.equal(l.product.barcode, '2');
  assert.equal(l.cost, 10.35);
  // Where only packs are sold: enough packs for the weight (6 of 40 grams).
  assert.equal(lineAt(rows, 'b').cost, 38.4);
});

test('66 grams of cloves: the bin at ₪129 a kilo beats three 25 gram packs', () => {
  const cat = { 'ציפורן שלם': [
    prod('1', 'ציפורן שלם 25 גרם', 25, '100 גרם', [['a', 15.9], ['b', 15.1], ['c', 15.9], ['d', 14.9]]),
    prod('2', 'ציפורן שלם', 1, 'קילוגרם', [['a', 129]])
  ] };
  const { rows } = run(cat, [{ id: 1, name: 'ציפורן שלם', qty: '66 גרם' }]);
  assert.equal(lineAt(rows, 'a').cost, 8.51);
  assert.equal(lineAt(rows, 'd').cost, 44.7);
});

test('a big pack is not dearer than the bin just for its size: the cheaper for the weight', () => {
  const cat = { 'קשיו': [
    prod('1', 'קשיו 200 גרם', 200, '100 גרם', [['a', 16.9], ['b', 17.9], ['c', 16.5], ['d', 18]]),
    prod('2', 'קשיו', 1, 'קילוגרם', [['a', 99]])
  ] };
  // 150 grams: the bin (₪14.85) beats a 200 gram bag (₪16.90)...
  let { rows } = run(cat, [{ id: 1, name: 'קשיו', qty: '150 גרם' }]);
  assert.equal(lineAt(rows, 'a').cost, 14.85);
  // ...200 grams: the bag (₪16.90) beats the bin (₪19.80).
  ({ rows } = run(cat, [{ id: 1, name: 'קשיו', qty: '200 גרם' }]));
  assert.equal(lineAt(rows, 'a').cost, 16.9);
});

test('asked in packs, nothing changes (×2 is two packs)', () => {
  const cat = { 'קשיו': [
    prod('1', 'קשיו 200 גרם', 200, '100 גרם', [['a', 16.9], ['b', 17.9], ['c', 16.5], ['d', 18]]),
    prod('2', 'קשיו', 1, 'קילוגרם', [['a', 99]])
  ] };
  const { choices, rows } = run(cat, [{ id: 1, name: 'קשיו', qty: '×2' }]);
  assert.equal(choices[0].kg, undefined);
  assert.equal(lineAt(rows, 'a').cost, 33.8);
});

test('fresh produce by weight keeps its own counting', () => {
  const cat = { 'עגבניות': [prod('1', 'עגבניה', 1, 'קילוגרם', [['a', 6.9], ['b', 5.9]])] };
  const { choices, rows } = run(cat, [{ id: 1, name: 'עגבניות', qty: '0.848 ק"ג' }]);
  assert.equal(choices[0].kg, undefined);
  assert.equal(lineAt(rows, 'a').cost, 5.85);
});

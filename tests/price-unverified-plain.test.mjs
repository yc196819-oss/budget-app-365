// A plain item whose products nobody marked for the family's kashrut yet is
// still priced at each chain by its own cheapest plain one (2026-12-18,
// Rami Levy receipt: white flour ₪7.50 at the chain, its own one ₪3.80).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseAll, basket } from '../public/app/src/domain/prices.js';

const NOW = new Date('2026-12-18T12:00:00Z');
const prod = (barcode, name, qty, unit, offers, kosher = {}) => ({ barcode, name, names: [name], qty, unit, kosher, offers: offers.map(([chain, price]) => ({ chain, chain_name: chain, price, promos: [] })) });
const PREF = ['בד"ץ העדה החרדית'];

test('unverified plain flour: each chain\'s cheapest plain flour of the same size', () => {
  const cat = { 'קמח לבן': [
    prod('1', 'קמח לבן מנופה מותג', 1, 'קילוגרם', [['a', 7.5], ['b', 6.9]]),
    prod('2', 'קמח לבן הבית של א', 1, 'קילוגרם', [['a', 3.8]]),
    prod('3', 'קמח כוסמין לבן', 1, 'קילוגרם', [['a', 2.9]])
  ] };
  const choices = chooseAll([{ id: 1, name: 'קמח לבן' }], cat, PREF);
  assert.equal(choices[0].status, 'unverified');
  const rows = basket(choices, () => 2, NOW);
  const a = rows.find((r) => r.chain === 'a');
  assert.equal(a.lines[0].product.barcode, '2'); // not spelt flour, even if cheaper
  assert.equal(a.total, 7.6);
});

test('a product known to have another kashrut never stands in, nor one the person chose', () => {
  const other = { certs: { 'רבנות': 3 } };
  const cat = { 'קמח לבן': [
    prod('1', 'קמח לבן מנופה מותג', 1, 'קילוגרם', [['a', 7.5]]),
    prod('2', 'קמח לבן זול', 1, 'קילוגרם', [['a', 3.8]], other)
  ] };
  const choices = chooseAll([{ id: 1, name: 'קמח לבן' }], cat, PREF);
  assert.equal(basket(choices, () => 1, NOW).find((r) => r.chain === 'a').lines[0].product.barcode, '1');
  const cat2 = { 'קמח לבן': [prod('1', 'קמח לבן מנופה מותג', 1, 'קילוגרם', [['a', 7.5]]), prod('2', 'קמח לבן הבית', 1, 'קילוגרם', [['a', 3.8]])] };
  const kept = chooseAll([{ id: 1, name: 'קמח לבן', barcode: '1' }], cat2, PREF);
  assert.equal(kept[0].status, 'chosen');
  assert.equal(basket(kept, () => 1, NOW).find((r) => r.chain === 'a').lines[0].product.barcode, '1');
});

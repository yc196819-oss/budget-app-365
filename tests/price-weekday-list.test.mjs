// A made-up weekday family list (2026-12-18, round 7): white cheese,
// chocolate spread and tins of tuna, as a family writes them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchTerm, chooseAll, count, basket } from '../public/app/src/domain/prices.js';

const prod = (barcode, name, qty, unit, offers) => ({ barcode, name, names: [name], qty, unit, kosher: {}, offers: offers.map(([chain, price]) => ({ chain, chain_name: chain, price, promos: [] })) });
const NOW = new Date('2026-12-18T12:00:00Z');

test('white cheese and chocolate spread are searched as the chains name them', () => {
  assert.equal(searchTerm('גבינה לבנה 5%'), 'גבינה 5%');
  assert.equal(searchTerm('גבינה לבנה 9%'), 'גבינה 9%');
  assert.equal(searchTerm('גבינה לבנה'), 'גבינה 5%');
  assert.equal(searchTerm('שוקולד למריחה'), 'ממרח שוקולד');
  // (a cheese of its own kind keeps its name)
  assert.equal(searchTerm('גבינה בולגרית'), 'גבינה בולגרית');
});

test('"גבינה לבנה" is the 250 gram cup, not the 750 gram tub', () => {
  const ch = (p) => [['a', p], ['b', p], ['c', p], ['d', p]];
  const cat = { 'גבינה לבנה': [prod('1', 'גבינה 5% מחלבה 750 גרם', 750, 'גרם', ch(16.9)), prod('2', 'גבינה 5% מחלבה 250 גרם', 250, 'גרם', ch(5.9))] };
  assert.equal(chooseAll([{ id: 1, name: 'גבינה לבנה', qty: '×2' }], cat, 'any')[0].pick.barcode, '2');
});

test('four tins of tuna are four tins, or one pack of four where it is cheaper', () => {
  const cat = { 'טונה': [
    prod('1', 'טונה בשמן מותג 4*160 גרם', 640, 'גרם', [['a', 22.9], ['b', 19.9], ['c', 21.9], ['d', 22.9]]),
    prod('2', 'טונה בשמן מותג 160 גרם', 160, 'גרם', [['a', 6.9], ['b', 15.5], ['c', 6.5], ['d', 7.9]]),
  ] };
  const items = [{ id: 1, name: 'טונה', qty: '×4' }];
  const choices = chooseAll(items, cat, 'any');
  assert.equal(choices[0].pick.barcode, '2');
  const rows = basket(choices, (c) => count('×4', c.pick, c.query), NOW);
  const at = (chain) => rows.find((r) => r.chain === chain).total;
  // four single tins where they are cheap (4 × 6.90)
  assert.ok(Math.abs(at('a') - 22.9) < 0.05 || Math.abs(at('a') - 27.6) < 0.05, 'a: ' + at('a'));
  // one pack of four where single tins are dear (not 4 × 15.50 = 62)
  assert.ok(Math.abs(at('b') - 19.9) < 0.05, 'b: ' + at('b'));
});

test('two tins are not a pack of four', () => {
  const cat = { 'טונה': [
    prod('1', 'טונה בשמן מותג 4*160 גרם', 640, 'גרם', [['a', 19.9], ['b', 19.9], ['c', 19.9], ['d', 19.9]]),
    prod('2', 'טונה בשמן מותג 160 גרם', 160, 'גרם', [['a', 15.5], ['b', 6.9], ['c', 6.9], ['d', 6.9]]),
  ] };
  const choices = chooseAll([{ id: 1, name: 'טונה', qty: '×2' }], cat, 'any');
  const rows = basket(choices, (c) => count('×2', c.pick, c.query), NOW);
  assert.ok(Math.abs(rows.find((r) => r.chain === 'a').total - 31) < 0.05);
});

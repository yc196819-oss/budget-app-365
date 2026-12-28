// A single product, not a pack of it, when the list did not ask for a pack
// (2026-12-28 receipt). Made-up products and prices.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseAll, basket } from '../public/app/src/domain/prices.js';

const NOW = new Date('2026-12-28T12:00:00Z');
const prod = (barcode, name, qty, unit, offers) => ({ barcode, name, names: [name], qty, unit, kosher: {}, offers: offers.map(([chain, price]) => ({ chain, chain_name: chain, price, promos: [] })) });
const four = [['a', 1], ['b', 1], ['c', 1], ['d', 1], ['e', 1], ['f', 1], ['g', 1], ['h', 1]];
const at = (rows, k) => rows.map(([c, p]) => [c, p * k]);

test('"מיני" is not found in "שמיניה": a mini dessert is not the eight-pack', () => {
  const cat = { 'מעדן מיני': [
    prod('1', 'מיני מעדן שוקולד 70 גרם', 70, 'גרם', at(four.slice(0, 5), 1.9)),
    prod('2', 'שמיניה מעדן שוקולד 133 גרם', 1064, 'גרם', at(four, 21.2))
  ] };
  const [c] = chooseAll([{ id: 1, name: 'מעדן מיני', qty: '4' }], cat, 'any');
  assert.equal(c.pick.barcode, '1');
  const a = basket([c], () => 4, NOW).find((r) => r.chain === 'a');
  assert.equal(a.total, 7.6);
});

test('a bar, not "רביעית" of it, when no pack was asked; a pack when it was', () => {
  const cat = { 'שוקולד חלב': [
    prod('1', 'שוקולד חלב 100 גרם', 100, 'גרם', at(four.slice(0, 5), 8.5)),
    prod('2', 'רביעית שוקולד חלב 400 גרם', 100, 'גרם', at(four.slice(0, 7), 26.9))
  ] };
  const [one] = chooseAll([{ id: 1, name: 'שוקולד חלב' }], cat, 'any');
  assert.equal(one.pick.barcode, '1');
  const [pack] = chooseAll([{ id: 1, name: 'רביעית שוקולד חלב' }], { 'רביעית שוקולד חלב': cat['שוקולד חלב'] }, 'any');
  assert.equal(pack.pick.barcode, '2');
});

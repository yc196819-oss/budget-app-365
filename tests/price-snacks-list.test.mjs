// A made-up list of snacks, drinks and home goods (2026-12-18, round 8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchTerm, chooseAll, count, basket } from '../public/app/src/domain/prices.js';

const prod = (barcode, name, qty, unit, offers) => ({ barcode, name, names: [name], qty, unit, kosher: {}, offers: offers.map(([chain, price]) => ({ chain, chain_name: chain, price, promos: [] })) });
const NOW = new Date('2026-12-18T12:00:00Z');

test('foil and sandwich bags are searched as the chains name them', () => {
  assert.equal(searchTerm('נייר כסף'), 'רדיד אלומיניום');
  assert.equal(searchTerm('נייר אלומיניום'), 'רדיד אלומיניום');
  assert.equal(searchTerm("שקיות סנדוויץ'"), 'שקיות אוכל');
  assert.equal(searchTerm('שקיות לסנדוויץ'), 'שקיות אוכל');
});

test('a six-pack of water is one pack when the product is the pack, even with a cut name', () => {
  // 6 × 1.5 liters filed as 9 liters, the name cut before it says so
  assert.equal(count('שישייה', { name: 'מים מינרליים טבעיים', qty: 9, unit: 'ליטר' }), 1);
  assert.equal(count('2 שישיות', { name: 'מים מינרליים טבעיים', qty: 9, unit: 'ליטר' }), 2);
  // one bottle: six of it
  assert.equal(count('שישייה', { name: 'מים מינרליים 1.5 ליטר', qty: 1.5, unit: 'ליטר' }), 6);
});

test('three small bags of a snack are not a family bag of another size', () => {
  const cat = { 'במבה': [
    prod('1', 'במבה קלאסי 60 גרם', 60, 'גרם', [['a', 4], ['b', 4], ['c', 4], ['d', 4]]),
    prod('2', 'במבה קלאסי 200 גרם', 200, 'גרם', [['a', 8.9], ['b', 9.9]]),
  ] };
  const choices = chooseAll([{ id: 1, name: 'במבה', qty: '×3' }], cat, 'any');
  assert.equal(choices[0].pick.barcode, '1');
  const rows = basket(choices, (c) => count('×3', c.pick, c.query), NOW);
  assert.ok(Math.abs(rows.find((r) => r.chain === 'a').total - 12) < 0.05);
});

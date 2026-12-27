// The right kind and size for what the list says (2026-12-17 receipt
// check): "ג'לי" is one word, a size in the item's name or a count of eggs
// is the package bought, bare "שום" is one head, and a chain's own product
// filed with no size still stands for the item there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { words, score, chooseAll, basket, count } from '../public/app/src/domain/prices.js';

const NOW = new Date('2026-12-17T12:00:00Z');
const prod = (barcode, name, qty, unit, offers) => ({ barcode, name, names: [name], qty, unit, kosher: {}, offers: offers.map(([chain, price]) => ({ chain, chain_name: chain, price, promos: [] })) });
const run = (cat, items) => {
  const choices = chooseAll(items, cat, 'any');
  const qtyOf = (c) => count((items.find((i) => i.id === c.id) || {}).qty, c.pick, c.query);
  return { choices, rows: basket(choices, qtyOf, NOW, new Set()) };
};
const lineAt = (rows, chain) => rows.find((r) => r.chain === chain).lines[0];

test("a geresh inside a word keeps it one word: jelly powder, not onion powder", () => {
  assert.deepEqual(words("אבקת ג'לי"), ['אבקת', 'גלי']);
  assert.deepEqual(words("מס' 9"), ['מס', '9']);
  assert.equal(score("אבקת ג'לי", { name: 'אבקת בצל 396 ג' }), 0);
  assert.ok(score("אבקת ג'לי", { name: "אבקת ג'לי טעם תות" }) > 0);
});

test('"חלב 3% 1 ליטר" is the liter carton, not the 1.5 liter', () => {
  const cat = { 'חלב 3% 1 ליטר': [
    prod('1', 'חלב 3% 1.5 ליטר', null, null, [['a', 9.9], ['b', 10.8], ['c', 10.5], ['d', 10.2]]),
    prod('2', 'חלב 3% 1 ליטר', 1, 'ליטר', [['a', 7.1], ['b', 7.0]])
  ] };
  const { choices, rows } = run(cat, [{ id: 1, name: 'חלב 3% 1 ליטר', qty: '×3' }]);
  assert.equal(choices[0].pick.barcode, '2');
  assert.equal(lineAt(rows, 'a').cost, 21.3);
});

test('12 eggs are a tray of 12, not of 30', () => {
  const cat = { 'ביצים': [
    prod('1', 'ביצים 30 יח בינוני M', 1, 'יחידות', [['a', 33.4], ['b', 32], ['c', 31], ['d', 33]]),
    prod('2', 'ביצים 12 יח בינוני M', 1, 'יחידות', [['a', 13.4], ['b', 13.1]])
  ] };
  let { rows } = run(cat, [{ id: 1, name: 'ביצים', qty: '12' }]);
  assert.equal(lineAt(rows, 'a').cost, 13.4);
  // Bare "ביצים" is still a tray of 30.
  ({ rows } = run(cat, [{ id: 1, name: 'ביצים' }]));
  assert.equal(lineAt(rows, 'a').cost, 33.4);
});

test('bare "שום" is one head, not a kilo', () => {
  assert.equal(count('', { name: 'שום טרי', qty: 1, unit: 'קילוגרם' }, 'שום'), 0.1);
  assert.equal(count('', { name: 'שום יבש', qty: 1, unit: 'יחידות' }, 'שום'), 1);
});

test("a chain's own product with no size stands for the sized pick, at about its price", () => {
  const cat = { 'מיץ ענבים אדום': [
    prod('1', 'מיץ ענבים אדום 1 ליטר', 1, 'ליטר', [['a', 19.9], ['b', 17.9], ['c', 18.9], ['d', 18.5]]),
    prod('2', 'מיץ ענבים אדום רשת', 1, 'יחידות', [['a', 11.9]]),
    prod('3', 'מיץ ענבים אדום רשת שישייה', 1, 'יחידות', [['b', 59.9]])
  ] };
  const { choices, rows } = run(cat, [{ id: 1, name: 'מיץ ענבים אדום' }]);
  assert.equal(choices[0].pick.barcode, '1');
  assert.equal(lineAt(rows, 'a').cost, 11.9);
  // Far dearer than the pick (a six-pack): not the same thing.
  assert.equal(lineAt(rows, 'b').cost, 17.9);
});

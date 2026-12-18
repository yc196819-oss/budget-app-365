// Disposable cups and plates as the chains file them (2026-12-17 receipt
// check): "לשתייה" or "שתיה" in the name, a pack size written "ארוז 100",
// and a chain's cups filed as "1 unit" with no count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchTerm, score, size, chooseAll, basket, count } from '../public/app/src/domain/prices.js';

const NOW = new Date('2026-12-18T12:00:00Z');
const deal = (need, unit_price) => ({ need, unit_price, max_qty: null, everyone: true, club: null, starts_at: '2026-01-01', ends_at: '2027-01-30', text: '' });
const prod = (barcode, name, qty, unit, offers) => ({ barcode, name, names: [name], qty, unit, kosher: {}, offers: offers.map(([chain, price, promos]) => ({ chain, chain_name: chain, price, promos: promos || [] })) });
const run = (cat, item) => {
  const choices = chooseAll([item], cat, 'any');
  return { choices, rows: basket(choices, (c) => count(item.qty, c.pick, c.query), NOW, new Set()) };
};
const lineAt = (rows, chain) => rows.find((r) => r.chain === chain).lines[0];

test('"כוסות לשתייה חמה" also finds cups named "שתיה" or "שתייה"', () => {
  const t = searchTerm('כוסות לשתייה חמה');
  assert.equal(t, 'כוסות שתי חמה');
  assert.ok(score(t, { name: 'כוסות שתיה חמה 40 יח' }) > 0);
  assert.ok(score(t, { name: 'כוסות לשתייה חמה 50' }) > 0);
  assert.equal(score(t, { name: 'כוסות יין חד פעמי' }), 0);
  // A drink on its own is still a drink.
  assert.equal(searchTerm('שתייה קלה'), 'קולה 1.5 ליטר');
});

test('a pack written "ארוז 100" is a hundred', () => {
  assert.deepEqual(size(1, 'יחידות', 'צלחות 9 לבן ארוז 100'), { unit: 'unit', qty: 100 });
  assert.deepEqual(size(1, 'יחידות', 'צלחות לבן 50 יח'), { unit: 'unit', qty: 50 });
  assert.deepEqual(size(1, 'יחידות', 'צלחות לבן'), { unit: 'unit', qty: 1 });
});

test('plates packed "ארוז 100" are compared with a pack of 100 elsewhere', () => {
  const cat = { 'צלחות לבן': [
    prod('1', 'צלחות לבן 100 יח', 100, 'יחידות', [['a', 12.9], ['b', 13.5], ['c', 11.9]]),
    prod('2', 'צלחות 9 לבן ארוז 100', 1, 'יחידות', [['d', 14.9, [deal(2, 13)]]])
  ] };
  const { rows } = run(cat, { id: 1, name: 'צלחות לבן' });
  assert.equal(lineAt(rows, 'd').cost, 14.9);
});

test("a chain's cups filed as one unit stand for a pack of 100, at about its price", () => {
  const cat = { 'כוסות חד פעמיות': [
    prod('1', 'כוסות חד פעמי לבן', 100, 'יחידות', [['a', 6.9, [deal(3, 3.33)]], ['b', 3.9]]),
    prod('2', 'כוסות חד פעמי לשתייה', 1, 'יחידות', [['c', 4.9, [deal(4, 2.5)]]]),
    prod('3', 'כוסות חד פעמי מעוצבות', 1, 'יחידות', [['d', 19.9]])
  ] };
  const { rows } = run(cat, { id: 1, name: 'כוסות חד פעמיות', qty: '×4' });
  assert.equal(lineAt(rows, 'c').cost, 10);
  // Far dearer than a pack usually costs: not the same thing.
  assert.ok(!lineAt(rows, 'd').product);
});

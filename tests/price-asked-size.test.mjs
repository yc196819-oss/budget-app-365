import test from 'node:test';
import assert from 'node:assert/strict';
import { choose } from '../public/app/src/domain/prices.js';

// Made-up products and prices; each sold at the same four chains, so no size
// is more usual than another and the price per liter or kilo decides.
const P = (barcode, name, prices) => ({ barcode, name, names: [], offers: prices.map((price, i) => ({ chain: 'c' + i, chain_name: 'רשת ' + i, price })), kosher: {} });
const cola = [P('1', 'קולה דוגמה 1.5 ליטר', [7.9, 8.2, 7.5, 8]), P('2', 'קולה דוגמה 6*1.5 ליטר', [39, 40, 38, 41])];
const oil = [P('3', 'שמן קנולה 1 ליטר', [11, 12, 11.5, 12]), P('4', 'שמן קנולה 3 ליטר', [28, 30, 29, 31])];
const flour = [P('5', 'קמח לבן 1 ק"ג', [5, 5.5, 5.2, 5.4]), P('6', 'קמח לבן 2 ק"ג', [8, 8.5, 8.2, 8.4])];

test('the size written on the list is the one chosen, not a cheaper-per-liter pack', () => {
  assert.equal(choose('קולה 1.5 ליטר', cola, 'any', { name: 'קולה 1.5 ליטר' }).pick.barcode, '1');
  assert.equal(choose('שמן קנולה', oil, 'any', { name: 'שמן קנולה 1 ליטר' }).pick.barcode, '3');
  assert.equal(choose('קמח', flour, 'any', { name: 'קמח 1 ק"ג' }).pick.barcode, '5');
  // (grams written in the item: 1000 grams is the kilo bag)
  assert.equal(choose('קמח', flour, 'any', { name: 'קמח 1000 גרם' }).pick.barcode, '5');
});

test('the bigger size, when that is what was written', () => {
  assert.equal(choose('שמן קנולה', oil, 'any', { name: 'שמן קנולה 3 ליטר' }).pick.barcode, '4');
  assert.equal(choose('קמח', flour, 'any', { name: 'קמח 2 ק"ג' }).pick.barcode, '6');
});

test('no size written: as before, the cheapest by the liter or kilo', () => {
  assert.equal(choose('שמן קנולה', oil, 'any', { name: 'שמן קנולה' }).pick.barcode, '4');
  assert.equal(choose('קמח', flour, 'any', { name: 'קמח' }).pick.barcode, '6');
});

test('a size no product comes in changes nothing', () => {
  assert.equal(choose('שמן קנולה', oil, 'any', { name: 'שמן קנולה 5 ליטר' }).pick.barcode, '4');
});

test('the size typed as the amount counts too ("קולה" with "1.5 ליטר"), on the list and in its cost', async () => {
  const { chooseAll, listCost } = await import('../public/app/src/domain/prices.js');
  const [c] = chooseAll([{ id: 'a', name: 'קולה', qty: '1.5 ליטר' }], { 'קולה': cola.map((p) => ({ ...p, by: 'קולה' })) });
  assert.equal(c.pick.barcode, '1');
  // A count is not a size: "×2" leaves the choice as it was.
  const [d] = chooseAll([{ id: 'b', name: 'שמן קנולה', qty: '×2' }], { 'שמן קנולה': oil.map((p) => ({ ...p, by: 'שמן קנולה' })) });
  assert.equal(d.pick.barcode, '4');
  const cost = listCost([{ id: 'a', name: 'קולה', qty: '1.5 ליטר' }], { 'קולה': cola.map((p) => ({ ...p, by: 'קולה' })) });
  assert.ok(cost.best && cost.best.total < 10, 'one bottle, not a six-pack: ' + (cost.best && cost.best.total));
});

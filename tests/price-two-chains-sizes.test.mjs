import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseAll, basket, twoChains, count } from '../public/app/src/domain/prices.js';

const now = new Date('2026-12-11T10:00:00Z');
const off = (chain, price) => ({ chain, chain_name: chain, price, promos: [] });
const P = (barcode, name, qty, unit, offers) => ({ barcode, name, qty, unit, offers });

// Rice is sold as a kilo at a, c and d, and only as half a kilo at b.
const catalog = {
  'אורז': [P('r1', 'אורז פרסי 1 ק"ג', 1, 'קילוגרם', [off('a', 12), off('c', 13), off('d', 12.8)]),
    P('r2', 'אורז פרסי 500 גרם', 500, 'גרם', [off('b', 5)])],
  'קפה נמס': [P('k1', 'קפה נמס 200 גרם', 200, 'גרם', [off('a', 30), off('b', 45), off('c', 31), off('d', 32)])],
  'שמן קנולה': [P('s1', 'שמן קנולה 1 ליטר', 1, 'ליטר', [off('a', 15), off('b', 9), off('c', 14), off('d', 14.5)])]
};
const items = [{ id: 1, name: 'אורז' }, { id: 2, name: 'קפה נמס' }, { id: 3, name: 'שמן קנולה' }];
const rows = () => basket(chooseAll(items, catalog, 'any'), (c) => count(null, c.pick, c.query), now);

test('each line says what it adds to the chain total', () => {
  for (const r of rows()) {
    const sum = r.lines.reduce((t, l) => t + (l.counted || 0), 0);
    assert.ok(Math.abs(sum - r.total) < 0.02, r.chain + ': ' + sum + ' vs ' + r.total);
  }
});

// Before: the split counted half a kilo of rice at ₪5 against a kilo at ₪12,
// and said it saves ₪13 (it saves ₪8: the half kilo is ₪10 a kilo).
test('splitting between two chains compares the same amounts', () => {
  const r = rows();
  const b = r.find((x) => x.chain === 'b');
  const rice = b.lines.find((l) => l.id === 1);
  assert.equal(rice.otherSize, true);
  assert.equal(rice.cost, 5);
  assert.equal(rice.counted, 10);
  const split = twoChains(r, { min: 1 });
  assert.equal(split.a.chain, 'a');
  assert.equal(split.b.chain, 'b');
  assert.equal(split.total, 49);
  assert.equal(split.saved, 8);
});

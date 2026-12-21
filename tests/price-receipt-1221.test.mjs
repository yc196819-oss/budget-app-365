// What the app prices, checked against two Rami Levy receipts (2026-12-21).
// Made-up products and prices; only the shape of the case is real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseAll, basket } from '../public/app/src/domain/prices.js';
import { promoBlock } from '../public/app/src/domain/promos.js';

const NOW = new Date('2026-12-21T12:00:00Z');
const deal = (text, unit_price, need = 1, extra = {}) => ({ text, unit_price, need, everyone: true, club: null, coupon: false, min_buy: 0, max_qty: null, starts_at: '2026-12-01T00:00:00Z', ends_at: '2027-01-01T00:00:00Z', ...extra });
const prod = (barcode, name, qty, unit, offers) => ({ barcode, name, names: [name], qty, unit, kosher: {}, offers: offers.map(([chain, price, promos = []]) => ({ chain, chain_name: chain, price, promos })) });

test('a deal with a minimum purchase counts when the list there comes to that much', () => {
  const p = deal('נוגט 17.90 מעל 75', 17.9, 1, { min_buy: 75, max_qty: 2 });
  assert.equal(promoBlock(p, 2, NOW), 'min-buy');
  assert.equal(promoBlock(p, 2, NOW, null, 60), 'min-buy');
  assert.equal(promoBlock(p, 2, NOW, null, 80), null);
  const cat = {
    'כריות נוגט': [prod('1', 'כריות נוגט 500 גרם', 500, 'גרם', [['a', 27.9, [p]]])],
    'שמן קנולה': [prod('2', 'שמן קנולה 1 ליטר', 1, 'ליטר', [['a', 10]])]
  };
  const items = [{ id: 1, name: 'כריות נוגט', qty: '2' }, { id: 2, name: 'שמן קנולה', qty: '1' }];
  // A small list: the deal is shown, not counted.
  const small = basket(chooseAll(items, cat, 'any'), (c) => (c.id === 1 ? 2 : 1), NOW)[0];
  assert.equal(small.total, 65.8);
  assert.equal(small.lines[0].other.why, 'min-buy');
  // Five bottles of oil make it ₪105.80: the deal counts.
  const big = basket(chooseAll(items, cat, 'any'), (c) => (c.id === 1 ? 2 : 5), NOW)[0];
  assert.equal(big.total, 85.8);
  assert.equal(big.lines[0].promo, p);
});

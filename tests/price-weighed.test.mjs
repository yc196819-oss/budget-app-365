// Meat and fish bought by weight, priced as the till prices them
// (2026-12-16: an Osher Ad receipt against the app's own search).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { count, perKiloCost } from '../public/app/src/domain/prices.js';

const NOW = new Date('2026-12-16T12:00:00Z');
const offer = (chain, price, promos = []) => ({ chain, chain_name: chain, price, promos });
const deal = (unit_price, need = 1, extra = {}) => ({ unit_price, need, everyone: true, club: null, coupon: false, min_buy: 0, max_qty: null, starts_at: '2026-12-01T00:00:00Z', ends_at: '2027-01-01T00:00:00Z', ...extra });

test('a weight is counted to the gram, not to 100 grams', () => {
  assert.equal(count('1.118 ק"ג', { name: 'פילה נסיכת הנילוס פר', qty: 1, unit: 'יחידה' }, 'פילה נסיכת הנילוס'), 1.118);
  assert.equal(count('1.666 ק"ג', { name: 'אסאדו עם עצם טרי', qty: 1, unit: 'יחידה' }, 'אסאדו'), 1.666);
});

test('a butcher pack filed as "1 קילוגרם" is priced by the kilo, not as whole packs', () => {
  const p = { name: 'פרגיות עוף טרי ארוז פלייש', qty: 1, unit: '1קילוגרם' };
  assert.equal(count('1.236 ק"ג', p, 'פרגיות עוף'), 1.236);
  // A pack with its weight in the name is still whole packs.
  assert.equal(count('1 ק"ג', { name: 'כבד עוף צלוי 500 גרם', qty: 500, unit: 'גרם' }, 'כבד עוף צלוי'), 2);
  // Not meat, packed: a kilo bag of rice is still whole bags.
  assert.equal(count('1.5 ק"ג', { name: 'אורז פרסי ארוז', qty: 1, unit: 'קילוגרם' }, 'אורז'), 2);
});

test('a deal a kilo counts for every kilo bought by weight', () => {
  // 1.118 kilos at the ₪49.90 deal, as on the receipt (before: 1.1 × 59.90 = 65.89).
  const d = perKiloCost(offer('osher-ad', 59.9, [deal(49.9)]), 1.118, NOW);
  assert.equal(d.cost, 55.79);
  assert.equal(d.promo.unit_price, 49.9);
  assert.equal(d.saved, 11.18);
  // No deal: the kilo price.
  assert.equal(perKiloCost(offer('a', 79.9), 1.666, NOW).cost, 133.11);
  // A deal of two is for pieces, not for kilos.
  assert.equal(perKiloCost(offer('a', 59.9, [deal(45, 2)]), 1.118, NOW).cost, 66.97);
  // Up to the deal's limit: beyond it, the regular price.
  assert.equal(perKiloCost(offer('a', 59.9, [deal(49.9, 1, { max_qty: 1 })]), 1.5, NOW).cost, 79.85);
  // Over, or for a club the family has not: not counted.
  assert.equal(perKiloCost(offer('a', 59.9, [deal(49.9, 1, { ends_at: '2026-12-10T00:00:00Z' })]), 1, NOW).cost, 59.9);
  assert.equal(perKiloCost(offer('a', 59.9, [deal(49.9, 1, { everyone: false, club: 'club' })]), 1, NOW).cost, 59.9);
});

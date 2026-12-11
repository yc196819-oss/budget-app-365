import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promoCost } from '../public/app/src/domain/promos.js';
import { listCost } from '../public/app/src/domain/prices.js';

const now = new Date('2026-12-11T10:00:00Z');
const kiloDeal = { chain: 'a', price: 10, promos: [{ unit_price: 6, everyone: true }] };

// Before: 600 grams on a kilo deal paid the regular price, and the deal was
// shown as "not counted: buy 1".
test('a deal on one kilo is for part of a kilo too', () => {
  const d = promoCost(kiloDeal, 0.6, now);
  assert.equal(d.cost, 3.6);
  assert.equal(d.saved, 2.4);
  assert.equal(d.other, null);
});

// Before: 1.5 kilos paid one kilo at the deal and half a kilo at the regular price.
test('1.5 kilos on a kilo deal are all at the deal price', () => {
  assert.equal(promoCost(kiloDeal, 1.5, now).cost, 9);
});

test('a deal for several still needs enough of them', () => {
  const two = { chain: 'a', price: 10, promos: [{ unit_price: 7.5, need: 2, everyone: true }] };
  assert.equal(promoCost(two, 1, now).cost, 10);
  assert.equal(promoCost(two, 1, now).other.why, 'more');
  assert.equal(promoCost(two, 3, now).cost, 25);
});

test('a deal\'s limit holds for kilos as for units', () => {
  const capped = { chain: 'a', price: 10, promos: [{ unit_price: 6, max_qty: 1, everyone: true }] };
  assert.equal(promoCost(capped, 1.5, now).cost, 11);
});

test('the list prices loose tomatoes on a deal for the kilos asked', () => {
  const off = (chain, price, promos = []) => ({ chain, chain_name: chain, price, promos });
  const catalog = { 'עגבניות': [{ barcode: '1', name: 'עגבניות', qty: 1, unit: 'קילוגרם',
    offers: [off('a', 8, [{ unit_price: 5, everyone: true }]), off('b', 7), off('c', 7.5), off('d', 7.2)] }] };
  const r = listCost([{ id: 1, name: 'עגבניות', qty: '1.5 ק"ג' }], catalog, { now });
  assert.equal(r.best.chain, 'a');
  assert.equal(r.best.total, 7.5);
});

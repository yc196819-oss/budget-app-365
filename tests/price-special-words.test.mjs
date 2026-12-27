// A special kind is special by any of its words, not only the first
// (2026-12-20: "עגבנית שרי אורגנית" stood for "עגבניות שרי" at Rami Levy,
// because "שרי" came first and was asked). Made-up products.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { special, chooseAll } from '../public/app/src/domain/prices.js';

test('organic cherry tomatoes are a special kind of cherry tomatoes', () => {
  assert.equal(special('עגבנית שרי אורגנית', 'עגבני שרי'), true);
  assert.equal(special('עגבניות שרי לובלו', 'עגבני שרי'), false);
  assert.equal(special('עגבנית שרי אורגנית', 'עגבניות שרי אורגניות'), false, 'asked organic: it is what they want');
});

test('the plain cherry tomatoes come first', () => {
  const prod = (barcode, name, price) => ({ barcode, name, names: [name], qty: 1, unit: 'ק"ג', kosher: {}, offers: [{ chain: 'a', chain_name: 'a', price, promos: [] }, { chain: 'b', chain_name: 'b', price, promos: [] }] });
  const cat = { 'עגבניות שרי': [prod('1', 'עגבנית שרי אורגנית', 12.9), prod('2', 'עגבניות שרי לובלו', 14.9)] };
  assert.equal(chooseAll([{ id: 1, name: 'עגבניות שרי' }], cat, 'any')[0].pick.barcode, '2');
});

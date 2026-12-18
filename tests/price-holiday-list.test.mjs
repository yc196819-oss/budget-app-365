// A made-up holiday list for a big family (2026-12-18, round 10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseAll, notIt } from '../public/app/src/domain/prices.js';

const prod = (barcode, name, qty, unit, offers) => ({ barcode, name, names: [name], qty, unit, kosher: {}, offers: offers.map(([chain, price]) => ({ chain, chain_name: chain, price, promos: [] })) });

test('pretzels are not bagels, unless pretzels are asked', () => {
  assert.equal(notIt('בייגלה שמיניות מלוחות', 'בייגל'), true);
  assert.equal(notIt('בייגל סימיט', 'בייגל'), false);
  assert.equal(notIt('בייגלה מקלות', 'בייגלה'), false);
  const cat = { 'בייגל': [prod('1', 'בייגלה מקלות 350 גרם', 350, 'גרם', [['a', 6.9], ['b', 6.9]]), prod('2', 'בייגל סימיט', null, null, [['a', 5.9]])] };
  assert.equal(chooseAll([{ id: 1, name: 'בייגל' }], cat, 'any')[0].pick.barcode, '2');
});

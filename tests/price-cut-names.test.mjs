// Osher Ad receipt (2026-12-16), checked again 2026-12-18: names the chains
// cut at 20 letters, and fresh meat by weight where no plain kind is sold.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { score, looser, chooseAll, basket, count } from '../public/app/src/domain/prices.js';

const NOW = new Date('2026-12-16T12:00:00Z');
const prod = (barcode, name, qty, unit, offers) => ({ barcode, name, names: [name], qty, unit, kosher: {}, offers: offers.map(([chain, price]) => ({ chain, chain_name: chain, price, promos: [] })) });

test('a name cut at 20 letters still has the typed word its last word starts', () => {
  assert.ok(score('נקניקיות עוף פיקנטיות', { name: 'נקניקיות עוף פיקנטיו' }) > 0);
  // Not a name of another length, and not a cut of two letters.
  assert.equal(score('נקניקיות עוף פיקנטיות', { name: 'נקניקיות עוף פיק' }), 0);
  assert.equal(score('שוקולד חלב', { name: 'שוקולד מריר איכותי ח' }), 0);
});

test('a long last word is tried by its start before it is dropped', () => {
  assert.equal(looser('נקניקיות עוף פיקנטיות'), 'נקניקיות עוף פיקנ');
  assert.equal(looser('חצאי אפרסק בסירופ'), 'חצאי אפרסק'); // 6 letters: dropped as before
  assert.equal(looser('עוגיות שוקולדיות'), null); // two words: the kind is not cut
});

test('meat asked by weight, no plain kind at the chain: its close match by the kilo', () => {
  const cat = { 'אסאדו': [
    prod('1', 'אסאדו לצלי רובין', 1, 'קילוגרם', [['b', 99.9]]),
    prod('2', "בשר מס' 9 אסאדו עם ע", 1, 'יחידה', [['a', 79.9]])
  ] };
  const items = [{ id: 1, name: 'אסאדו', qty: '1.666 ק"ג' }];
  const choices = chooseAll(items, cat, 'any');
  const rows = basket(choices, (c) => count(items[0].qty, c.pick, c.query), NOW);
  const a = rows.find((r) => r.chain === 'a');
  assert.equal(a.missing, 0);
  assert.equal(Math.round(a.total * 100) / 100, 133.11);
});

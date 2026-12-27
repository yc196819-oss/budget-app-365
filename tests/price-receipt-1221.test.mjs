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

test('no size asked: one package of the chain\'s own plain one, when it is cheaper by the kilo and in all', () => {
  const cat = { 'מיונז': [
    prod('1', 'מיונז אמיתי ברנד 800 גרם', 800, 'גרם', [['a', 22.9], ['b', 23.9], ['c', 22.9], ['d', 24.9]]),
    prod('2', 'מיונז אמיתי 500 גרם הרשת', 500, 'גרם', [['a', 8.9]]),
    prod('3', 'מיונז אמיתי 1.5 ק"ג הרשת', 1500, 'גרם', [['a', 31.9]])
  ] };
  const [c] = chooseAll([{ id: 1, name: 'מיונז' }], cat, 'any');
  assert.equal(c.pick.barcode, '1');
  const a = basket([c], () => 1, NOW).find((r) => r.chain === 'a');
  // One jar of 500 grams, as bought, not 800 grams' worth of it.
  assert.equal(a.lines[0].product.barcode, '2');
  assert.equal(a.total, 8.9);
  // A size asked: that size.
  const [s] = chooseAll([{ id: 1, name: 'מיונז 800 גרם' }], { 'מיונז 800 גרם': cat['מיונז'] }, 'any');
  assert.equal(basket([s], () => 1, NOW).find((r) => r.chain === 'a').lines[0].product.barcode, '1');
});

test('a bigger package for less is bought; floor cleaner needs no kashrut', () => {
  const cat = { 'נוזל רצפות': [
    prod('1', 'נוזל מנקה רצפות ברנד 2 ליטר', 2, 'ליטר', [['a', 29.9], ['b', 29.9], ['c', 32.9]]),
    prod('2', 'נוזל רצפות 4 ליטר הרשת', 4, 'ליטר', [['a', 12.9]])
  ] };
  // A family that keeps a strict kashrut: a cleaner is not food.
  const [c] = chooseAll([{ id: 1, name: 'נוזל רצפות' }], cat, ['בד"ץ העדה החרדית']);
  assert.equal(c.status, 'auto');
  const a = basket([c], () => 1, NOW).find((r) => r.chain === 'a');
  assert.equal(a.lines[0].product.barcode, '2');
  assert.equal(a.total, 12.9);
});

test('"גב." is "גבינת", and a number stuck to a word is apart from it', async () => {
  const { words, score } = await import('../public/app/src/domain/prices.js');
  assert.deepEqual(words('גב.שמנת שום שמיר25% 225ג').slice(0, 4), words('גבינת שמנת שום שמיר'));
  // (not a word that ends in "גב")
  assert.equal(words('מגב.רצפה')[0], 'מגב');
  assert.ok(score('גבינת שמנת שום שמיר', { name: 'גב.שמנת שום שמיר25% 225ג' }) >= 2);
});

test('cheese asked without a weight is a package, not a kilo from the counter', () => {
  const cat = { 'שמנת שום שמיר': [
    prod('1', 'שמנת שום שמיר 30% מהמעדנייה', 1, 'קילוגרם', [['a', 41], ['b', 44]]),
    prod('2', 'גבינת שמנת שום שמיר 25% 230 גרם', 230, 'גרם', [['a', 11.9], ['b', 12.9]])
  ] };
  const [c] = chooseAll([{ id: 1, name: 'שמנת שום שמיר' }], cat, 'any');
  assert.equal(c.pick.barcode, '2');
  // Asked by weight: the counter is fine.
  const [w] = chooseAll([{ id: 1, name: 'שמנת שום שמיר', qty: '300 גרם' }], cat, 'any');
  assert.ok(w.pool.some((p) => p.barcode === '1'));
});

test('a six-pack written in the name is six bottles; decaf is not the plain one', async () => {
  const { count } = await import('../public/app/src/domain/prices.js');
  const bottle = prod('1', 'קולה זירו 1.5 ליטר', 1.5, 'ליטר', [['a', 8]]);
  assert.equal(count('', bottle, 'קולה זירו שישייה'), 6);
  assert.equal(count('2', bottle, 'קולה זירו שישייה'), 12);
  const cat = { 'קולה זירו': [
    prod('1', 'קולה זירו נטול 1.5 ליטר', 1.5, 'ליטר', [['a', 7.9], ['b', 7.9]]),
    prod('2', 'קולה זירו 1.5 ליטר', 1.5, 'ליטר', [['a', 7.9], ['b', 7.9]])
  ] };
  const [c] = chooseAll([{ id: 1, name: 'קולה זירו' }], cat, 'any');
  assert.equal(c.pick.barcode, '2');
});

test('"בצל" is the ordinary dry onion, not the red one at the same price', () => {
  const cat = { 'בצל': [
    prod('1', 'בצל אדום', 1, 'קילוגרם', [['a', 5.6]]),
    prod('2', 'בצל יבש', 1, 'קילוגרם', [['a', 5.6]])
  ] };
  const [c] = chooseAll([{ id: 1, name: 'בצל', qty: '1 ק"ג' }], cat, ['בד"ץ העדה החרדית']);
  assert.equal(c.pick.barcode, '2');
});

test('a Haredi family: checked leafy vegetables and mehadrin meat first; where none is sold, the ordinary one, marked', () => {
  const PREF = ['בד"ץ העדה החרדית'];
  const cat = { 'כרוב לבן': [
    prod('1', 'כרוב לבן', 1, 'קילוגרם', [['a', 3.3], ['b', 3.5]]),
    prod('2', 'כרוב לבן מהדרין', 1, 'קילוגרם', [['a', 12.9]])
  ] };
  const [c] = chooseAll([{ id: 1, name: 'כרוב לבן', qty: '1 ק"ג' }], cat, PREF);
  assert.equal(c.pick.barcode, '2');
  const rows = basket([c], () => 1, NOW);
  const a = rows.find((r) => r.chain === 'a'), b = rows.find((r) => r.chain === 'b');
  assert.equal(a.lines[0].product.barcode, '2');
  assert.ok(!a.lines[0].notMehadrin);
  // Chain b sells only the ordinary one: priced, and marked.
  assert.equal(b.lines[0].product.barcode, '1');
  assert.equal(b.lines[0].notMehadrin, true);
  // Any kashrut: the ordinary one, as before.
  const [d] = chooseAll([{ id: 1, name: 'כרוב לבן', qty: '1 ק"ג' }], cat, 'any');
  assert.equal(d.pick.barcode, '1');
  // Meat under a mehadrin supervision.
  const meat = { 'כרעיים עוף': [
    prod('3', 'כרעיים עוף טרי', 1, 'קילוגרם', [['a', 14.9]]),
    prod('4', 'כרעיים עוף טרי מחפוד', 1, 'קילוגרם', [['a', 37.9]])
  ] };
  const [m] = chooseAll([{ id: 1, name: 'כרעיים עוף', qty: '1 ק"ג' }], meat, PREF);
  assert.equal(m.pick.barcode, '4');
});

test('"שמיניית קרמבו" is named for krembo, and the chain\'s own box with no size stands for the pick', () => {
  const cat = { 'קרמבו וניל': [
    prod('1', 'קרמבו 1/8 וניל', 1, 'יחידות', [['a', 18.9], ['b', 18.9], ['c', 19.9], ['d', 21.9]]),
    prod('2', 'שמיניית קרמבו וניל הרשת', null, null, [['a', 14.8]])
  ] };
  const [c] = chooseAll([{ id: 1, name: 'קרמבו וניל' }], cat, 'any');
  assert.ok(c.plain.some((p) => p.barcode === '2'));
  const a = basket([c], () => 1, NOW).find((r) => r.chain === 'a');
  assert.equal(a.lines[0].product.barcode, '2');
  assert.equal(a.total, 14.8);
});

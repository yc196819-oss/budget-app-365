// What a search finds, checked against a real receipt (2026-12-16, Osher Ad):
// yogurt not razors, roasted liver found, milk chocolate for plain
// "chocolate", and one deal on several snacks counted together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { score, madeFrom, notBasic, chooseAll, basket } from '../public/app/src/domain/prices.js';

const NOW = new Date('2026-12-16T12:00:00Z');
const deal = (text, unit_price, need) => ({ text, unit_price, need, everyone: true, club: null, coupon: false, min_buy: 0, max_qty: null, starts_at: '2026-12-01T00:00:00Z', ends_at: '2027-01-01T00:00:00Z' });
const prod = (barcode, name, qty, unit, offers) => ({ barcode, name, names: [name], qty, unit, kosher: {}, offers: offers.map(([chain, price, promos = []]) => ({ chain, chain_name: chain, price, promos })) });

test('a typed word inside a longer other word is a weaker match ("גיל" in "גילט")', () => {
  assert.ok(score('גיל תות', { name: 'גיל בטעם תות תנובה' }) > score('גיל תות', { name: 'גילט מארז ונוס תות' }) + 0.6);
  // A plural or another Hebrew ending is the word itself.
  assert.ok(score('כרעי עוף', { name: 'כרעיים עוף' }) >= 2);
  assert.ok(score('פרגי עוף', { name: 'פרגיות עוף טרי' }) >= 2);
});

test('the taste asked for is not a made product ("גיל בטעם תות" for "גיל תות")', () => {
  assert.equal(madeFrom('גיל בטעם תות תנובה', 'גיל תות'), false);
  assert.equal(madeFrom('גיל בטעם תות תנובה', 'גיל'), true);
});

test('Gil strawberry yogurt is picked, not Gillette razors', () => {
  const cat = { 'גיל תות': [
    prod('1', 'גילט מארז ונוס תות', null, null, [['a', 44.4]]),
    prod('2', 'גיל בטעם תות תנובה', 125, 'גרם', [['a', 1.5], ['b', 1.6]])
  ] };
  const [c] = chooseAll([{ id: 1, name: 'גיל תות' }], cat, 'any');
  assert.equal(c.pick.barcode, '2');
});

test('cooked meat asked by name is a packaged product, not raw meat by the kilo', () => {
  const cat = { 'כבד עוף צלוי': [
    prod('1', 'כבד עוף צלוי מצונן', 200, 'גרם', [['a', 19.9], ['b', 24.9]]),
    prod('2', 'כבד עוף צלוי מצונן גדול', 500, 'גרם', [['a', 21.9]])
  ] };
  const [c] = chooseAll([{ id: 1, name: 'כבד עוף צלוי' }], cat, 'any');
  assert.equal(c.status, 'auto');
  assert.ok(c.pick);
  assert.ok(!c.byWeight);
});

test('plain "שוקולד" is milk chocolate: dark and white are not the basic one', () => {
  assert.equal(notBasic('שוקולד פרה מריר 100 גרם', 'שוקולד פרה'), true);
  assert.equal(notBasic('שוקולד פרה לבן 100 גרם', 'שוקולד פרה'), true);
  assert.equal(notBasic('שוקולד פרה חלב 100 גרם', 'שוקולד פרה'), false);
  assert.equal(notBasic('שוקולד פרה מריר 100 גרם', 'שוקולד פרה מריר'), false);
  // Not chocolate: "לבן" is still plain there.
  assert.equal(notBasic('לחם לבן אחיד', 'לחם'), false);
});

test('one deal on several products is counted for all of them together (6 for ₪20)', () => {
  const six = deal('חטיפים מלוחים 6 ב 20', 20 / 6, 6);
  const cat = {
    'דוריטוס': [prod('1', 'דוריטוס חריף', 70, 'גרם', [['a', 3.5, [six]]])],
    'ביסלי': [prod('2', 'ביסלי גריל', 70, 'גרם', [['a', 3.9, [six]]])],
    'במבה': [prod('3', 'במבה', 80, 'גרם', [['a', 3.5, [six]]])]
  };
  const items = [{ id: 1, name: 'דוריטוס' }, { id: 2, name: 'ביסלי' }, { id: 3, name: 'במבה' }];
  const row = basket(chooseAll(items, cat, 'any'), () => 2, NOW).find((r) => r.chain === 'a');
  // Two of each is six: ₪20, not 3.5×2 + 3.9×2 + 3.5×2 = ₪21.80.
  assert.equal(row.total, 20);
  assert.equal(Math.round(row.lines.reduce((a, l) => a + l.cost, 0) * 100) / 100, 20);
  assert.ok(row.lines.every((l) => l.promo));
  // One of each is only three: no deal.
  const row1 = basket(chooseAll(items, cat, 'any'), () => 1, NOW).find((r) => r.chain === 'a');
  assert.equal(row1.total, 10.9);
});

test('a butcher name after a meat label is the meat itself ("בשר מס\' 9 אסאדו" is asado)', () => {
  // As high as a name that starts with it, not a weak match.
  assert.ok(score('אסאדו', { name: "בשר מס' 9 אסאדו עם עצם" }) >= 2);
  const cat = { 'אסאדו': [
    prod('1', 'אסאדו עם עצם טרי', 1, 'ק"ג', [['a', 89.9], ['b', 99.9]]),
    prod('2', 'אסאדו פרוס קפוא', 1, 'יחידה', [['b', 89.9]]),
    prod('3', "בשר מס' 9 אסאדו עם עצם", 1, 'יחידה', [['b', 79.9]])
  ] };
  const ch = chooseAll([{ id: 1, name: 'אסאדו' }], cat, 'any');
  assert.ok(ch[0].pool.some((p) => p.barcode === '3'), 'in the pool');
});

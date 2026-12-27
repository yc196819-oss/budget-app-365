import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseItem, parseItems, pastedList } from '../public/app/src/domain/shopping.js';

const item = (s) => { const p = parseItem(s); return p && [p.name, p.qty]; };

// Before: "חלב - 2" was a thing called "חלב -".
test('a dash or a colon before the amount is not part of the name', () => {
  assert.deepEqual(item('חלב - 2'), ['חלב', '×2']);
  assert.deepEqual(item('לחם: 3'), ['לחם', '×3']);
  assert.deepEqual(item('חלב 3% - 2 ליטר'), ['חלב 3%', '2 ליטר']);
  assert.deepEqual(item('קוקה-קולה 2'), ['קוקה-קולה', '×2']);
  const pasted = pastedList('חלב - 2\nלחם - 1');
  assert.deepEqual(parseItems(pasted).map((x) => [x.name, x.qty]), [['חלב', '×2'], ['לחם', '×1']]);
});

// Before: "3 - 4 עגבניות" was three of a thing called "4 עגבניות".
test('a range with spaces is a range', () => {
  assert.deepEqual(item('3 - 4 עגבניות'), ['עגבניות', '3-4']);
  assert.deepEqual(item('1 - חלב'), ['חלב', '×1']);
});

// Before: "בשר טחון 500 גר'" kept the grams in the name.
test('grams and millilitres at the end, however written', () => {
  assert.deepEqual(item("בשר טחון 500 גר'"), ['בשר טחון', '500 גרם']);
  assert.deepEqual(item('יוגורט 150 ג׳'), ['יוגורט', '150 גרם']);
  assert.deepEqual(item('שמנת 250 מל'), ['שמנת', '250 מ"ל']);
});

// Before: "ביצים (12)" was twelve trays.
test('a bare number in brackets reads as if written without them', () => {
  assert.deepEqual(item('ביצים (12)'), ['ביצים 12', null]);
  assert.deepEqual(item('חלב (2)'), ['חלב', '×2']);
  assert.deepEqual(item('חלב (×2)'), ['חלב', '×2']);
  assert.deepEqual(item('עגבניות (1 ק"ג)'), ['עגבניות', '1 ק"ג']);
  assert.deepEqual(item('בשר טחון (מהקצב)'), ['בשר טחון (מהקצב)', null]);
});

test('"4x" after the name is four', () => {
  assert.deepEqual(item('טונה 4x'), ['טונה', '×4']);
  assert.deepEqual(item('טונה x4'), ['טונה', '×4']);
  assert.deepEqual(item('ביצים 12x'), ['ביצים', '×12']);
});

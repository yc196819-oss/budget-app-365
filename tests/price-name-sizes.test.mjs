import { test } from 'node:test';
import assert from 'node:assert/strict';
import { size, count } from '../public/app/src/domain/prices.js';

const of = (name) => size(null, null, name);

// Before: "שישיית מים 1.5 ליטר" was one bottle, so a six-pack looked six
// times cheaper per liter than it is.
test('a six-pack named "שישיית" is six', () => {
  assert.deepEqual(of('שישיית מים 1.5 ליטר'), { unit: 'l', qty: 9 });
  assert.deepEqual(of('רביעיית בירה 330 מ"ל'), { unit: 'l', qty: 1.32 });
  assert.deepEqual(of('מים 1.5 ליטר שישייה'), { unit: 'l', qty: 9 });
});

test('sizes in Latin letters, right after the number', () => {
  assert.deepEqual(of('קולה 1.5L'), { unit: 'l', qty: 1.5 });
  assert.deepEqual(of('שוקולד 100g'), { unit: 'kg', qty: 0.1 });
  assert.deepEqual(of('מים מינרליים 6X1.5L'), { unit: 'l', qty: 9 });
  assert.deepEqual(of('קפה 200 gr'), { unit: 'kg', qty: 0.2 });
  assert.equal(of('ביצים 12 L'), null, 'eggs of size L, not 12 liters');
});

test('the count after the size: "1.5 ליטר X6" is six bottles', () => {
  assert.deepEqual(of('סודה 1.5 ליטר X6'), { unit: 'l', qty: 9 });
  assert.deepEqual(of('מים 0.5 ליטר X 24'), { unit: 'l', qty: 12 });
  // Not counted twice with a pack word.
  assert.deepEqual(of('מים 1.5 ליטר X6 שישייה'), { unit: 'l', qty: 9 });
});

test('what stays as it was', () => {
  assert.deepEqual(of('קוקה קולה 6*1.5 ליטר'), { unit: 'l', qty: 9 });
  assert.deepEqual(of('יוגורט 4X150 גרם'), { unit: 'kg', qty: 0.6 });
  assert.deepEqual(of("ביצים L 12 יח'"), { unit: 'unit', qty: 12 });
  assert.deepEqual(of('חומוס 400 גרם 3+1'), { unit: 'kg', qty: 0.4 });
});

test('three liters of a six-pack of 1.5 is one six-pack', () => {
  assert.equal(count('3 ליטר', { name: 'שישיית מים 1.5 ליטר' }, 'מים'), 1);
  assert.equal(count('שישייה', { name: 'שישיית מים 1.5 ליטר' }, 'מים'), 1);
});

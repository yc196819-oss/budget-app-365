// Shabbat 2026-12-18/19: 15 rounds on areas not tested before. Each round is
// a made-up household (names and sums invented) and what it found.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { typedAmount, amountOk } from '../public/app/src/domain/typed.js';
import { agoText } from '../public/app/src/domain/portfolio.js';

test('round 1 (investments, the "Nahari" family): amounts are read the way people type them', () => {
  assert.equal(typedAmount('12,000 ש״ח'), 12000);
  assert.equal(typedAmount('12000 ש"ח'), 12000);
  assert.equal(typedAmount('100 שח'), 100);
  assert.equal(typedAmount('₪ 8,400.50'), 8400.5);
  assert.equal(typedAmount('$1,234.5'), 1234.5);
  assert.equal(typedAmount('45 אלף'), 45000);
  assert.equal(typedAmount('3,200-'), -3200);
  assert.equal(typedAmount('−3,200'), -3200);
  assert.equal(typedAmount(''), null);
  assert.ok(Number.isNaN(typedAmount('בערך מאה')));
  assert.equal(amountOk(''), true);
  assert.equal(amountOk('', { empty: false }), false);
  assert.equal(amountOk('בערך'), false);
  assert.equal(amountOk('-50'), false);
  assert.equal(amountOk('-50', { negative: true }), true);
});

test('round 1: a value a month and a half old is "לפני חודש", not "לפני 1 חודשים"', () => {
  assert.equal(agoText(45), 'עודכן לפני חודש');
  assert.equal(agoText(60), 'עודכן לפני חודשיים');
  assert.equal(agoText(120), 'עודכן לפני 4 חודשים');
});

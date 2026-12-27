// A made-up dairy brunch list (2026-12-18, round 9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchTerm, count } from '../public/app/src/domain/prices.js';

test('labaneh, vanilla, pickles and frozen berries are searched as the chains name them', () => {
  assert.equal(searchTerm('לבנה'), 'לאבנה');
  assert.equal(searchTerm('וניל'), 'סוכר וניל');
  assert.equal(searchTerm('חמוצים'), 'מלפפון חמוץ');
  assert.equal(searchTerm('פירות יער קפואים'), 'מיקס פירות יער');
  // (white cheese is still white cheese)
  assert.equal(searchTerm('גבינה לבנה'), 'גבינה 5%');
});

test('croissants sold by the kilo, asked in pieces, are a weight of that many', () => {
  const kilo = (name, unit = 'ק"ג') => ({ name, qty: 1, unit });
  // six regular croissants, about 70 grams each
  assert.equal(count('×6', kilo('קרואסון חמאה'), 'קרואסון'), 0.42);
  // six small ("ביס") ones, about a third of it
  assert.ok(count('×6', kilo('קרואסון ביס חמאה'), 'קרואסון') < 0.2);
  assert.ok(count('6', kilo('קרואסון קטן במשקל', '1קילוגרם'), 'קרואסונים') < 0.2);
  // a bag that says how many is still bags
  assert.equal(count('×2', { name: 'קרואסון חמאה 6 יח', qty: 360, unit: 'גרם' }, 'קרואסון'), 2);
  // asked by weight: as written
  assert.equal(count('0.5 ק"ג', kilo('קרואסון חמאה'), 'קרואסון'), 0.5);
});

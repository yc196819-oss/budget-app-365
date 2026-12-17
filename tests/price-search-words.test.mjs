// What the search looks for, as the chains name things (2026-12-17 receipt
// check): oranges are "תפוז", the bins say "אגוז מלך" and "גרעין אבטיח",
// canned pineapple is "אננס במיץ", and "בירה קרומבאכר" is found by its brand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchTerm, looser, isFresh } from '../public/app/src/domain/prices.js';
import { aisleOf } from '../public/app/src/domain/shopping.js';

test('oranges are fruit, and searched as the chains write them', () => {
  assert.equal(aisleOf('תפוזים'), 'produce');
  assert.equal(aisleOf('מיץ תפוזים'), 'drinks');
  assert.ok(isFresh('תפוזים'));
  assert.equal(searchTerm('תפוזים'), 'תפוז');
});

test('nuts and seeds as the bins are labeled', () => {
  assert.equal(searchTerm('אגוזי מלך'), 'אגוז מלך');
  assert.equal(searchTerm('גרעיני אבטיח'), 'גרעין אבטיח');
  // (a word of its own, not a start of another)
  assert.equal(searchTerm('שקדי מרק'), 'שקדי מרק');
});

test('canned pineapple is the canned one', () => {
  assert.equal(searchTerm('אננס בקופסה'), 'אננס במיץ');
  assert.equal(searchTerm('אננס משומר'), 'אננס במיץ');
  assert.ok(!isFresh('אננס במיץ'));
});

test('a drink named by its kind and brand is searched by the brand when the two find nothing', () => {
  assert.equal(looser('בירה קרומבאכר'), 'קרומבאכר');
  assert.equal(looser('יין ברקן'), 'ברקן');
  assert.equal(looser('חצאי אפרסק בסירופ'), 'חצאי אפרסק');
});

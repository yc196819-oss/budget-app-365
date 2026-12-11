import test from 'node:test';
import assert from 'node:assert/strict';
import { searchTerm, looser, score } from '../public/app/src/domain/prices.js';

// Made-up product names, as the chains' files write them.
test('a common misspelling is searched as the chains write it', () => {
  assert.equal(searchTerm('קטשאפ'), 'קטשופ');
  assert.equal(searchTerm('מיונייז היינץ'), 'מיונז היינץ');
  assert.equal(searchTerm('קורנפלייקס'), 'קורנפלקס');
  assert.equal(searchTerm('טונא'), 'טונה');
  assert.ok(score(searchTerm('קטשאפ'), { name: 'קטשופ דוגמה 750 גרם' }) > 0);
  // Mineral water is written both ways by the chains: either finds both.
  assert.equal(looser(searchTerm('מים מינרליים 6 בקבוקים')), 'מים מינרל');
  assert.ok(score('מים מינרל', { name: 'מים מינרלים דוגמה 1.5 ליטר' }) > 0);
  assert.ok(score('מים מינרל', { name: 'מים מינרליים דוגמה 6*1.5 ליטר' }) > 0);
});

test('a plural that found nothing is searched once more in the single', () => {
  assert.equal(looser('יוגורטים'), 'יוגורט');
  assert.ok(score(looser('יוגורטים'), { name: 'יוגורט 3% 200 גרם' }) > 0);
  assert.equal(looser('פיתות'), 'פית');
  assert.ok(score(looser('פיתות'), { name: 'פיתה דוגמה 10 יח' }) > 0);
  assert.equal(looser('לחמניות'), 'לחמני');
  assert.ok(score(looser('לחמניות'), { name: 'לחמניה מתוקה' }) > 0);
  assert.equal(looser('עוגיות שוקולד'), 'עוגי שוקולד');
});

test('toilet paper is found also when the chain shortens the word paper', () => {
  assert.equal(looser('נייר טואלט'), 'טואלט');
  assert.ok(score(looser('נייר טואלט'), { name: 'נ.טואלט דוגמה 24 גלילים' }) > 0);
  // Other paper keeps its word: baking paper is not baking powder.
  assert.equal(looser('נייר אפייה'), null);
});

test('what was loosened before stays as it was', () => {
  assert.equal(looser('חלות לשבת'), 'חלה');
  assert.equal(looser('נייר טואלט 32 גלילים'), 'נייר טואלט');
  assert.equal(looser('חומוס צבר'), null);
  assert.equal(looser('חלב'), null);
  assert.equal(searchTerm('עגבניות'), searchTerm('עגבניה'), 'fresh food as before');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseItems, spokenList } from '../public/app/src/domain/shopping.js';

const typed = (t) => parseItems(t).map((i) => [i.name, i.qty]);
const said = (t) => parseItems(spokenList(t)).map((i) => [i.name, i.qty]);

// Before: "1,5 ק"ג תפוחים" became two things, "1" and "תפוחים 5 ק"ג".
test('a comma between two digits is a decimal point, not a new item', () => {
  assert.deepEqual(typed('1,5 ק"ג תפוחים'), [['תפוחים', '1.5 ק"ג']]);
  assert.deepEqual(typed('1,5 ק"ג תפוחים, חלב'), [['תפוחים', '1.5 ק"ג'], ['חלב', null]]);
  assert.deepEqual(typed('עגבניות 2,5 ק"ג'), [['עגבניות', '2.5 ק"ג']]);
  // A comma right after a number, or before one, still separates things.
  assert.deepEqual(typed('חלב 2,לחם'), [['חלב', '×2'], ['לחם', null]]);
  assert.deepEqual(typed('לחם,2 ביצים'), [['לחם', null], ['ביצים', '×2']]);
});

// Before: "5-3 עגבניות" became a thing named "-3 עגבניות", five of it.
test('a range said the other way round is the same range', () => {
  assert.deepEqual(typed('5-3 עגבניות'), [['עגבניות', '3-5']]);
  assert.deepEqual(typed('2-3 עגבניות'), [['עגבניות', '2-3']]);
  assert.deepEqual(typed('3-3 עגבניות'), [['עגבניות', '×3']]);
});

test('"x2 חלב" is two of milk', () => {
  assert.deepEqual(typed('x2 חלב'), [['חלב', '×2']]);
  assert.deepEqual(typed('×3 לחם'), [['לחם', '×3']]);
  assert.deepEqual(typed('2x חלב'), [['חלב', '×2']]);
});

// Before: a numbered line left empty ("1.") added a thing called "1".
test('a line with no letters is not a thing to buy', () => {
  assert.deepEqual(typed('1.'), []);
  assert.deepEqual(typed('1.\n2. חלב'), [['חלב', null]]);
  assert.deepEqual(typed('---, לחם'), [['לחם', null]]);
  // Numbers inside a name stay.
  assert.deepEqual(typed('חלב 3%'), [['חלב 3%', null]]);
});

// Before: "חלב שלוש אחוז" added milk and a thing called "אחוז", three of it.
test('said: the fat of the milk is part of its name', () => {
  assert.deepEqual(said('חלב שלוש אחוז'), [['חלב 3%', null]]);
  assert.deepEqual(said('חלב 3 אחוז ולחם'), [['חלב 3%', null], ['לחם', null]]);
  assert.deepEqual(said('קוטג׳ חמש אחוז'), [['קוטג׳ 5%', null]]);
});

// Before: "ביצים שתי תבניות" was eggs, and a thing called "תבניות".
test('said: an amount after its thing is that thing\'s amount', () => {
  assert.deepEqual(said('ביצים שתי תבניות'), [['ביצים', '2 תבניות']]);
  assert.deepEqual(said('לחם שתיים'), [['לחם', '×2']]);
  assert.deepEqual(said('חלב שתיים ושלוש לחמניות'), [['חלב', '×2'], ['לחמניות', '×3']]);
  // An amount before its thing is still its own (as before).
  assert.deepEqual(said('חלב שתי חלות וקילו עגבניות'), [['חלב', null], ['חלות', '×2'], ['עגבניות', '1 ק"ג']]);
  assert.deepEqual(said('שני קילו עגבניות ושלושה מלפפונים'), [['עגבניות', '2 ק"ג'], ['מלפפונים', '×3']]);
});

// Before: "עגבניות קילו וחצי ואורז" gave the tomatoes no amount and the rice
// a kilo and a half; "וחצי קילו מלפפונים" went to the tomatoes.
test('said: "ו" starts the next thing, so the amount before it is the last thing\'s', async () => {
  const { spokenList } = await import('../public/app/src/domain/shopping.js');
  assert.equal(spokenList('עגבניות קילו וחצי ואורז חצי קילו'), 'עגבניות קילו וחצי, אורז חצי קילו');
  assert.equal(spokenList('עגבניות חצי קילו ומלפפונים'), 'עגבניות חצי קילו, מלפפונים');
  assert.equal(spokenList('גבינה צהובה רבע קילו ולחם'), 'גבינה צהובה רבע קילו, לחם');
  assert.deepEqual(said('קילו עגבניות וחצי קילו מלפפונים'), [['עגבניות', '1 ק"ג'], ['מלפפונים', '0.5 ק"ג']]);
  assert.deepEqual(said('חלב ולחם וביצים'), [['חלב', null], ['לחם', null], ['ביצים', null]]);
});

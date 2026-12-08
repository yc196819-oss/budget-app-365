import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spokenList, parseItems } from '../public/app/src/domain/shopping.js';

const require = createRequire(import.meta.url);
const { onWayMessage, onWayGate, WAIT_MS } = require('../server/shopOnWay.js');

const said = (t) => parseItems(spokenList(t)).map((i) => [i.name, i.qty]);

// Before: the whole sentence became one item ("חלב לחם ביצים").
test('said with no commas: each thing on its own, with its amount', () => {
  assert.deepEqual(said('חלב לחם ביצים'), [['חלב', null], ['לחם', null], ['ביצים', null]]);
  assert.deepEqual(said('חלב שתי חלות וקילו עגבניות'), [['חלב', null], ['חלות', '×2'], ['עגבניות', '1 ק"ג']]);
  assert.deepEqual(said('שני קילו עגבניות ושלושה מלפפונים וגבינה צהובה'), [['עגבניות', '2 ק"ג'], ['מלפפונים', '×3'], ['גבינה צהובה', null]]);
  assert.deepEqual(said('2 חבילות פסטה ורוטב עגבניות'), [['פסטה', '2 חבילות'], ['רוטב עגבניות', null]]);
});

test('names of two words stay one thing; a brand stays with its thing', () => {
  assert.deepEqual(said('קוטג׳ שמנת חמוצה ונייר טואלט'), [['קוטג׳', null], ['שמנת חמוצה', null], ['נייר טואלט', null]]);
  assert.deepEqual(said('חזה עוף ושניצל קפוא'), [['חזה עוף', null], ['שניצל קפוא', null]]);
  assert.deepEqual(said('חלב תנובה לחם אחיד'), [['חלב תנובה', null], ['לחם אחיד', null]]);
  assert.deepEqual(said('תה ויסוצקי וקפה'), [['תה ויסוצקי', null], ['קפה', null]]);
  assert.deepEqual(said('קילו וחצי בשר טחון'), [['בשר טחון', '1.5 ק"ג']]);
});

test('words said to the phone ("תוסיף", "צריך", "גם") are not things to buy', () => {
  assert.deepEqual(said('תוסיף חלב ולחם'), [['חלב', null], ['לחם', null]]);
  assert.deepEqual(said('צריך גם במבה'), [['במבה', null]]);
});

test('a line with commas is left as it was typed', () => {
  assert.equal(spokenList('לחם, חלב 3%'), 'לחם, חלב 3%');
  assert.equal(spokenList(''), '');
});

test('the "on my way" message names who is on the way, and opens the list', () => {
  const m = onWayMessage('דנה');
  assert.equal(m.title, 'דנה בדרך לסופר 🛒');
  assert.match(m.body, /אצל דנה/);
  assert.equal(m.url, '/app/#/shop');
  assert.equal(onWayMessage('').title, 'מישהו מהבית בדרך לסופר 🛒');
});

test('one "on my way" in 15 minutes per person; a tap that reached nobody does not count', () => {
  let now = 1000;
  const gate = onWayGate(() => now);
  assert.equal(gate.take('a'), 0);
  assert.equal(gate.take('b'), 0);
  now += 60 * 1000;
  assert.equal(gate.take('a'), 14);
  now += WAIT_MS;
  assert.equal(gate.take('a'), 0);
  gate.undo('a');
  assert.equal(gate.take('a'), 0);
});

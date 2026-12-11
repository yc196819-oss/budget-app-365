import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseItem, parseItems } from '../public/app/src/domain/shopping.js';
import { count } from '../public/app/src/domain/prices.js';

const item = (s) => { const p = parseItem(s); return p && [p.name, p.qty]; };

// Before: an amount said after the name stayed in the name ("עגבניות חצי קילו"),
// so the price search looked for that whole phrase and counted one kilo.
test('half, a kilo and a half, a quarter: after the name too', () => {
  assert.deepEqual(item('עגבניות חצי קילו'), ['עגבניות', '0.5 ק"ג']);
  assert.deepEqual(item('בשר טחון קילו וחצי'), ['בשר טחון', '1.5 ק"ג']);
  assert.deepEqual(item('גבינה צהובה רבע קילו'), ['גבינה צהובה', '0.25 ק"ג']);
  assert.deepEqual(item('עגבניות 1/2 קילו'), ['עגבניות', '0.5 ק"ג']);
  assert.deepEqual(item('קולה 2 וחצי ליטר'), ['קולה', '2.5 ליטר']);
  assert.deepEqual(item('חלב חצי ליטר'), ['חלב', '0.5 ליטר']);
  assert.deepEqual(item('עגבניות קילו'), ['עגבניות', '1 ק"ג']);
});

test('a quarter before the name, and a number word after it', () => {
  assert.deepEqual(item('רבע קילו גבינה צהובה'), ['גבינה צהובה', '0.25 ק"ג']);
  assert.deepEqual(item('חלב שלושה'), ['חלב', '×3']);
  assert.deepEqual(item('לחמניות שש'), ['לחמניות', '×6']);
});

test('what stays as it was', () => {
  assert.deepEqual(item('חצי קילו עגבניות'), ['עגבניות', '0.5 ק"ג']);
  assert.deepEqual(item('עגבניות 2 קילו'), ['עגבניות', '2 ק"ג']);
  assert.deepEqual(item('חצי עוף'), ['חצי עוף', null]);
  assert.deepEqual(item('באר שבע'), ['באר שבע', null]);
  assert.deepEqual(item('חצי קילו'), ['חצי קילו', null]);
  assert.deepEqual(item('ליטר'), ['ליטר', null]);
});

test('the amount is what gets priced', () => {
  const tomatoes = { name: 'עגבניות', qty: 1, unit: 'ק"ג' };
  const [t, c] = parseItems('עגבניות חצי קילו, מלפפונים קילו וחצי');
  assert.equal(count(t.qty, tomatoes, t.name), 0.5);
  assert.equal(count(c.qty, { ...tomatoes, name: 'מלפפונים' }, c.name), 1.5);
});

// Before: the advisor's "×2 תבניות" of eggs for six people was priced as one tray.
test('"×2 תבניות" is two trays', () => {
  const eggs = { name: "ביצים L 12 יח'", qty: 12, unit: 'יחידה' };
  assert.equal(count('×2 תבניות', eggs, 'ביצים'), 2);
  assert.equal(count('×3', eggs, 'ביצים'), 3);
  assert.equal(count('תבנית', eggs, 'ביצים'), 1);
});

test('a number with a decimal before the unit is left to the usual reading', () => {
  assert.deepEqual(item('עגבניות 1.5 קילו'), ['עגבניות', '1.5 ק"ג']);
  assert.equal(parseItem('עגבניות 2,5 קילו').name, 'עגבניות');
});

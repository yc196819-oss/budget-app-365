import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usual, onList, sameThing, grouped } from '../public/app/src/domain/shopping.js';

const past = (name, day) => ({ name, done: true, cleared_at: '2026-11-' + String(day).padStart(2, '0') + 'T10:00:00Z' });

// A year of weekly shoppings (made-up names): the same answer as one by one.
const NAMES = ['חלב 3%', 'לחם אחיד', 'ביצים', 'ביצה', 'גבינה לבנה', 'עגבניות', 'עגבנייה', 'בננות', 'קפה', 'במבה', 'נייר טואלט', 'טחינה'];
const year = [];
for (let w = 0; w < 52; w++) for (let k = 0; k < NAMES.length; k++) if ((w + k) % 3) year.push(past(NAMES[(k + w) % NAMES.length], (w % 28) + 1));

test('what this home buys again: one and many counted together, what is on the list left out', () => {
  const items = [...year, { name: 'קפה', done: false, cleared_at: null }];
  const top = usual(items, 20);
  assert.ok(!top.includes('קפה'), 'on the list');
  assert.ok(!(top.includes('ביצה') && top.includes('ביצים')), 'one and many are one');
  assert.ok(!(top.includes('עגבנייה') && top.includes('עגבניות')));
  assert.equal(new Set(top).size, top.length);
});

test('the newest spelling is the one shown, and the most bought first', () => {
  const items = [past('חלב', 1), past(' חלב ', 9), past('לחם', 2), past('לחם', 3), past('לחם', 4)];
  assert.deepEqual(usual(items), ['לחם', 'חלב']);
});

test('names looked up again and again give the same answers', () => {
  for (let n = 0; n < 3; n++) {
    assert.equal(sameThing('ביצה', 'ביצים'), true);
    assert.equal(sameThing('ביצה', 'ביצה קשה'), false);
    assert.equal(onList([{ name: 'עגבניות' }], 'עגבנייה'), true);
    assert.equal(onList([{ name: 'עגבניות' }], 'מלפפון'), false);
  }
  assert.ok(grouped([{ name: 'חלב', aisle: 'dairy' }]).length >= 1);
});

test('a big history stays quick', () => {
  const big = [];
  for (let w = 0; w < 100; w++) for (let k = 0; k < 40; k++) big.push(past(NAMES[k % NAMES.length] + (k > 11 ? ' ' + k : ''), (w % 28) + 1));
  const t = performance.now();
  for (let i = 0; i < 5; i++) usual(big);
  assert.ok((performance.now() - t) / 5 < 250, 'usual over 4,000 lines');
});

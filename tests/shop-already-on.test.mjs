import { test } from 'node:test';
import assert from 'node:assert/strict';
import { covers, suggestList } from '../public/app/src/domain/shopping.js';
import { alreadyOn, toItems, qtyText } from '../public/app/src/domain/shopList.js';

test('covers: one thing, or a plain name and a kind of it; never two kinds of one thing', () => {
  assert.equal(covers('חלב', 'חלב 3%'), true);
  assert.equal(covers('חלב 3%', 'חלב'), true);
  assert.equal(covers('ביצה', 'ביצים'), true);
  assert.equal(covers('ביצים', 'ביצה L'), true);
  assert.equal(covers('גבינה לבנה', 'גבינה צהובה'), false);
  assert.equal(covers('גבינה לבנה', 'גבינה בולגרית'), false);
  assert.equal(covers('עוגת גבינה', 'עוגת שיש'), false);
  assert.equal(covers('גבינה', 'עוגת גבינה'), false);
  assert.equal(covers('', 'חלב'), false);
});

// Before: with "גבינה לבנה" on the list, the advisor's yellow cheese and
// cheesecake were dropped without a word, because they start with the same word.
test('the advisor\'s list keeps other kinds of what is on the list', () => {
  const onList = ['גבינה לבנה', 'ביצה', 'חלב'];
  assert.equal(alreadyOn('גבינה צהובה', onList), false);
  assert.equal(alreadyOn('ביצים', onList), true);
  assert.equal(alreadyOn('חלב 1%', onList), true);
  const list = { people: 4, items: [
    { name: 'גבינה צהובה', qty: 200, unit: 'גרם', scale: true, aisle: 'dairy' },
    { name: 'ביצים', qty: 12, unit: '', scale: true, aisle: 'dairy' },
    { name: 'עוגת גבינה', qty: 1, unit: '', scale: false, aisle: 'bakery' }
  ] };
  const add = toItems(list, 4, new Set(list.items.map((i) => i.name)), onList).map((i) => i.name);
  assert.deepEqual(add, ['גבינה צהובה', 'עוגת גבינה']);
});

test('the week\'s suggestion: yellow cheese bought often does not hide white cheese; milk on the list hides milk 3%', () => {
  const past = (name, day) => ({ name, done: true, cleared_at: '2026-11-' + day + 'T10:00:00Z' });
  const items = [past('גבינה צהובה', 10), past('גבינה צהובה', 17), { name: 'חלב', done: false, cleared_at: null }];
  const names = suggestList({ items, people: 2 }).map((x) => x.name);
  assert.ok(names.includes('גבינה צהובה'));
  assert.ok(names.includes('גבינה לבנה'));
  assert.ok(!names.includes('חלב 3%'));
});

test('a kilo and a quarter stays a kilo and a quarter', () => {
  assert.equal(qtyText({ qty: 1.25, unit: 'ק"ג', scale: false }, 4, 4), '1.25 ק"ג');
  assert.equal(qtyText({ qty: 1.75, unit: 'ק"ג', scale: false }, 4, 4), '1.75 ק"ג');
  assert.equal(qtyText({ qty: 1.5, unit: 'ק"ג', scale: false }, 4, 4), '1.5 ק"ג');
});

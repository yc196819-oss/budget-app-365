import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepQty, parseItem } from '../public/app/src/domain/shopping.js';

// Before: − and + did nothing for these (null), though the list writes them.
test('− and + step trays, cups, jars and single units too', () => {
  assert.equal(stepQty("3 יח'", 1), "4 יח'");
  assert.equal(stepQty('3 יח׳', 1), "4 יח'");
  assert.equal(stepQty('2 תבניות', 1), '3 תבניות');
  assert.equal(stepQty('3 גביעים', -1), '2 גביעים');
  assert.equal(stepQty('2 צנצנות', 1), '3 צנצנות');
  // Down to one is nothing, as for bottles and packs.
  assert.equal(stepQty('2 גביעים', -1), '');
  assert.equal(stepQty("2 יח'", -1), '');
});

test('one of a thing steps up to the plural', () => {
  assert.equal(stepQty('1 חבילה', 1), '2 חבילות');
  assert.equal(stepQty('1 תבנית', 1), '2 תבניות');
  assert.equal(stepQty('1 בקבוק', 1), '2 בקבוקים');
  assert.equal(stepQty('1 חבילה', -1), '');
});

// The advisor's suggested amounts are written with the Hebrew mark ("ק״ג").
test('kilos written with the Hebrew mark step like kilos', () => {
  assert.equal(stepQty('1.5 ק״ג', 1), '2 ק"ג');
  assert.equal(stepQty('1 ק״ג', -1), '0.5 ק"ג');
});

test('what the list itself writes can be stepped', () => {
  for (const t of ['שתי תבניות ביצים', '2 שקיות חלב', '3 בקבוקי יין', '1 ק"ג עגבניות', '2 ביצים']) {
    const { qty } = parseItem(t);
    assert.notEqual(stepQty(qty, 1), null, t);
  }
});

test('what cannot be stepped stays for typing', () => {
  assert.equal(stepQty('2-3', 1), null);
  assert.equal(stepQty('שישייה', 1), null);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aisleOf, parseItem, parseItems, grouped, usual, previousList, onList, listText, perWeek } from '../public/app/src/domain/shopping.js';

test('each item goes to its department; a longer match wins', () => {
  assert.equal(aisleOf('חלב 3%'), 'dairy');
  assert.equal(aisleOf('עגבניות שרי'), 'produce');
  assert.equal(aisleOf('לחם מלא'), 'bakery');
  assert.equal(aisleOf('סבון כלים'), 'clean');
  assert.equal(aisleOf('סבון ידיים'), 'care');
  assert.equal(aisleOf('חיתולים מידה 4'), 'baby');
  assert.equal(aisleOf('משהו לא מוכר'), 'other');
});

test('an item with its amount, however it is written', () => {
  assert.deepEqual(parseItem('2 ביצים'), { name: 'ביצים', qty: '×2' });
  assert.deepEqual(parseItem('ביצים x2'), { name: 'ביצים', qty: '×2' });
  assert.deepEqual(parseItem('שתי תבניות ביצים'), { name: 'ביצים', qty: '2 תבניות' });
  assert.deepEqual(parseItem('1 ק"ג עגבניות'), { name: 'עגבניות', qty: '1 ק"ג' });
  assert.deepEqual(parseItem('חלב'), { name: 'חלב', qty: null });
  assert.equal(parseItem('   '), null);
});

test('several items in one line, with commas or "ו"', () => {
  const items = parseItems('חלב, 2 ביצים ולחם, ומשהו לכביסה');
  assert.deepEqual(items.map((i) => [i.name, i.qty, i.aisle]), [
    ['חלב', null, 'dairy'], ['ביצים', '×2', 'dairy'], ['לחם', null, 'bakery'], ['משהו לכביסה', null, 'clean']
  ]);
});

const at = (d) => '2026-11-0' + d + 'T10:00:00Z';
const list = [
  { id: '1', name: 'חלב', aisle: 'dairy', done: false, created_at: at(8) },
  { id: '2', name: 'עגבניות', aisle: 'produce', done: true, created_at: at(8) },
  { id: '3', name: 'לחם', aisle: 'bakery', done: false, created_at: at(8), qty: '×2' },
  // Two finished shoppings.
  { id: '4', name: 'ביצים', aisle: 'dairy', done: true, created_at: at(1), cleared_at: at(2) },
  { id: '5', name: 'קוטג׳', aisle: 'dairy', done: true, created_at: at(1), cleared_at: at(2) },
  { id: '6', name: 'ביצים', aisle: 'dairy', done: true, created_at: at(5), cleared_at: at(6) },
  { id: '7', name: 'חלב', aisle: 'dairy', done: true, created_at: at(5), cleared_at: at(6) },
  { id: '8', name: 'אורז', aisle: 'dry', done: true, created_at: at(5), cleared_at: at(6) }
];

test('the open list in store order, done last within a department', () => {
  const g = grouped(list);
  assert.deepEqual(g.map((x) => x.aisle), ['produce', 'bakery', 'dairy']);
  assert.deepEqual(g.find((x) => x.aisle === 'dairy').items.map((i) => i.name), ['חלב']);
});

test('what this household usually buys, without what is already on the list', () => {
  assert.deepEqual(usual(list), ['ביצים', 'אורז', 'קוטג׳']);
});

test('the previous shopping, to bring back, without what is already on the list', () => {
  assert.deepEqual(previousList(list).map((i) => i.name), ['ביצים', 'אורז']);
  assert.equal(onList(list, 'חלב '), true);
  assert.equal(onList(list, 'ביצים'), false);
});

test('the list as text for an email or print: open items only, by department', () => {
  assert.equal(listText(list), 'מאפים:\n☐ לחם (×2)\n\nמוצרי חלב:\n☐ חלב');
});

test('how much per week keeps the food budget until the month ends', () => {
  // 8 November: 23 days left, about 3.3 weeks.
  assert.equal(perWeek(1000, new Date(2026, 10, 8)), 304);
  // The last days of the month count as one whole week.
  assert.equal(perWeek(500, new Date(2026, 10, 29)), 500);
  assert.equal(perWeek(0, new Date(2026, 10, 8)), 0);
  assert.equal(perWeek(-50, new Date(2026, 10, 8)), 0);
});

test('the advisor\'s week: what the home buys again first, then the basics sized by the people, nothing twice', async () => {
  const { suggestList } = await import('../public/app/src/domain/shopping.js');
  const items = [
    { name: 'במבה', done: true, cleared_at: '2026-11-01T10:00:00Z' }, { name: 'במבה', done: true, cleared_at: '2026-11-08T10:00:00Z' },
    { name: 'חלב', done: true, cleared_at: '2026-11-08T10:00:00Z' },
    { name: 'עגבניות', done: false, cleared_at: null }
  ];
  const four = suggestList({ items, people: 4 });
  assert.equal(four[0].name, 'במבה');
  assert.equal(four[0].why, 'קונים בדרך כלל');
  assert.ok(!four.some((x) => x.name === 'עגבניות'), 'already on the list');
  assert.ok(!four.some((x) => x.name === 'חלב 3%'), 'milk is already there from the usual list');
  assert.equal(four.find((x) => x.name === 'ביצים').qty, 'תבנית');
  assert.equal(four.find((x) => x.name === 'מלפפונים').qty, '2 ק״ג');
  assert.equal(four.find((x) => x.name === 'לחם').qty, '×2');
  assert.equal(four.find((x) => x.name === 'לחם').why, 'לפי 4 נפשות');
  const six = suggestList({ items: [], people: 6 });
  assert.equal(six.find((x) => x.name === 'ביצים').qty, '×2 תבניות');
  assert.equal(six.find((x) => x.name === 'חלב 3%').qty, '×6');
  assert.equal(suggestList({ people: 1 }).find((x) => x.name === 'חלב 3%').why, 'לפי נפש אחת');
  assert.equal(suggestList({ people: 1 }).find((x) => x.name === 'חזה עוף').aisle, 'meat');
});

test('suggestNames: what this home bought before, by the start of a word, most bought first; on the list marked', async () => {
  const { suggestNames } = await import('../public/app/src/domain/shopping.js');
  const past = (name, day) => ({ name, done: true, cleared_at: '2026-11-' + day + 'T10:00:00Z' });
  const items = [past('חלב 3%', 10), past('חלב 3%', 17), past('חלב סויה', 17), past('חלה', '03'), past('גבינה לבנה', 17), { name: 'חלב סויה', done: false, cleared_at: null }];
  assert.deepEqual(suggestNames(items, 'חל'), [{ name: 'חלב 3%', on: false }, { name: 'חלב סויה', on: true }, { name: 'חלה', on: false }]);
  assert.deepEqual(suggestNames(items, 'לבנה').map((s) => s.name), ['גבינה לבנה']);
  assert.deepEqual(suggestNames(items, '3'), [], 'one letter is not enough');
  assert.deepEqual(suggestNames(items, 'בנה'), [], 'not by the middle of a word');
  assert.deepEqual(suggestNames(items, 'חלב 3%'), [], 'the very name typed is not offered back');
});

test('similarOnList: "חלב" while "חלב 3%" is on the list, and back; not the same name, not a bought-and-saved one', async () => {
  const { similarOnList } = await import('../public/app/src/domain/shopping.js');
  const items = [{ name: 'חלב 3%', cleared_at: null }, { name: 'לחם', cleared_at: null }, { name: 'גבינה צהובה', cleared_at: '2026-11-01' }];
  assert.equal(similarOnList(items, 'חלב'), 'חלב 3%');
  assert.equal(similarOnList(items, 'לחם מלא'), 'לחם');
  assert.equal(similarOnList(items, 'לחם'), null);
  assert.equal(similarOnList(items, 'גבינה'), null);
  assert.equal(similarOnList(items, 'חלבה'), null);
});

test('stepQty: plain numbers step, nothing is one, a ranged or named amount is typed', async () => {
  const { stepQty } = await import('../public/app/src/domain/shopping.js');
  assert.equal(stepQty('', 1), '2');
  assert.equal(stepQty(null, -1), '');
  assert.equal(stepQty('2', -1), '');
  assert.equal(stepQty('3', 1), '4');
  assert.equal(stepQty('×3', -1), '2');
  assert.equal(stepQty('2-3', 1), null);
  assert.equal(stepQty('שישייה', 1), null);
});

test('listCost: the cheapest chain for the list, each thing\'s price there, and how many have a price at all', async () => {
  const { listCost } = await import('../public/app/src/domain/prices.js');
  const P = (barcode, name, offers) => ({ barcode, name, names: [name], qty: 1, unit: 'יחידה', kosher: { certs: { 'רבנות': 2 } }, offers });
  const catalog = {
    'קפה טורקי': [P('5', 'קפה טורקי 200 גרם', [{ chain: 'a', chain_name: 'רשת א', price: 14.9 }, { chain: 'b', chain_name: 'רשת ב', price: 16.9 }])],
    'במבה': [P('7', 'במבה 80 גרם', [{ chain: 'a', chain_name: 'רשת א', price: 4.5 }, { chain: 'b', chain_name: 'רשת ב', price: 5.2 }])],
    'אקונומיקה': []
  };
  const open = [{ id: 'x', name: 'קפה טורקי', qty: null }, { id: 'y', name: 'במבה', qty: '3' }, { id: 'z', name: 'אקונומיקה', qty: null }];
  const r = listCost(open, catalog, { now: new Date(2026, 10, 27) });
  assert.equal(r.best.name, 'רשת א');
  assert.equal(r.priced, 2);
  assert.equal(r.total, 3);
  assert.equal(r.byId.x, 14.9);
  assert.equal(Math.round(r.byId.y * 100) / 100, 13.5);
  assert.equal(r.byId.z, undefined, 'no price: nothing made up');
  assert.equal(Math.round(r.best.total * 100) / 100, 28.4);
});

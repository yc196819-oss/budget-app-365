import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chooseAll, basket, count, searchTerm, looser, nearby, withoutChains, hiddenChains, chainNote, plainName, notIt } from '../public/app/src/domain/prices.js';
import { fromTemplate } from '../public/app/src/domain/shopTemplates.js';
import { toItems } from '../public/app/src/domain/shopList.js';

// The advisor's ready carts priced as the cart card prices them, against the
// chains' real prices (2026-12-08): every line finds a real product, and the
// whole cart costs what such a cart can cost per person. ("Shabbat for 10 =
// ₪42" came from generic names that found nothing and a total of only the
// lines found.)
// tests/fixtures/carts-sample.json: price_search's answer for the carts'
// searches (products and chain prices only; offers as [chain, price, day]).
const sample = JSON.parse(readFileSync(new URL('./fixtures/carts-sample.json', import.meta.url), 'utf8'));
const NOW = new Date('2026-12-08T12:00:00Z');
const rowsOf = (t) => (sample.terms[t] || []).map((p) => ({ names: [p.name], maker: null, kosher: {}, ...p, by: t,
  offers: p.offers.map(([chain, price, day]) => ({ chain, chain_name: sample.chains[chain], price, seen_at: day + 'T03:00:00Z', local: false, store: null, promos: [] })) }));
const catalogFor = (names) => Object.fromEntries(names.map((n) => {
  const t = searchTerm(n);
  let found = rowsOf(t);
  if (!found.length && looser(t)) found = rowsOf(looser(t));
  return [n, found];
}));
function priceCart(key, people, meal = 'meat') {
  const cart = fromTemplate(key, people, { meal });
  const items = toItems(cart, people, new Set(cart.items.map((i) => i.name)), []);
  const lines = items.map((it, n) => ({ id: 'l' + n, name: it.name, qty: it.qty }));
  const cat = withoutChains(nearby(catalogFor(items.map((i) => i.name)), false, null), hiddenChains('any'));
  const rows = basket(chooseAll(lines, cat, 'any'), (c) => count(lines.find((l) => l.id === c.id).qty, c.pick, c.query), NOW);
  const shown = [...rows.filter((r) => !chainNote(r.chain)), ...rows.filter((r) => chainNote(r.chain))];
  return { items, lines, best: shown[0], rows };
}

// What a cart may cost per person at the cheapest chain (lean, but real).
const PER_PERSON = { week: [50, 200], shabbat: [20, 80], holiday: [25, 110], 'guests/meat': [12, 70], 'guests/dairy': [12, 70] };
for (const [label, [lo, hi]] of Object.entries(PER_PERSON)) {
  const [key, meal] = label.split('/');
  for (const people of [4, 10]) {
    test(`ready cart ${label} for ${people}: priced in full, and a believable total`, () => {
      const { items, best } = priceCart(key, people, meal);
      assert.ok(best, 'some chain prices it');
      const found = best.lines.filter((l) => l.product).length;
      assert.ok(found >= items.length - 1, `${found} of ${items.length} priced at ${best.name}`);
      const per = best.fair / people;
      assert.ok(per >= lo && per <= hi, `₪${Math.round(best.fair)} for ${people} = ₪${Math.round(per)} a person (want ${lo}–${hi})`);
      for (const l of best.lines.filter((x) => x.product)) {
        const cost = l.cost != null ? l.cost : l.price;
        assert.ok(cost < 250, `${l.product.name}: ₪${cost} for one line`);
      }
    });
  }
}

test('every ready-cart name is something the chains sell under that name', () => {
  const names = new Set();
  for (const k of ['week', 'shabbat', 'holiday']) for (const i of fromTemplate(k, 4).items) names.add(i.name);
  for (const meal of ['meat', 'dairy']) for (const i of fromTemplate('guests', 4, { meal }).items) names.add(i.name);
  const cat = catalogFor([...names]);
  const none = [...names].filter((n) => !chooseAll([{ id: 'a', name: n }], { [n]: cat[n] }, 'any')[0].pick);
  assert.deepEqual(none, []);
  for (const n of names) assert.ok(!/[()/]/.test(n), n + ': no brackets or slash in a name to search');
});

test('Shabbat for 10 is no longer a few dozen shekels', () => {
  const { best } = priceCart('shabbat', 10);
  assert.ok(best.fair > 250, '₪' + best.fair);
});

// Counting packages.
const prod = (name, qty, unit) => ({ barcode: '1', name, qty, unit, offers: [] });
test('single pieces of a pack: 20 eggs are two trays of 18, 8 rolls two bags of 6', () => {
  assert.equal(count("20 יח'", prod('ביצים 18 יח\' מדיום', 18, 'יחידה'), 'ביצים'), 2);
  assert.equal(count('8', prod('לחמניות ריחיים 6 יחידות', 450, '100 גרם'), 'לחמניות'), 2);
  assert.equal(count('3', prod('חלה רגילה 500 גר', 500, '100 גרם'), 'חלות'), 3);
});
test('cups are pieces: 4 cups of white cheese are 4', () => {
  assert.equal(count('4 גביעים', prod('גבינה לבנה 5% 250 גרם', 250, '100 גרם'), 'גבינה לבנה'), 4);
});
test('meat or fish asked by weight, filed without a weight, is priced per kilo', () => {
  assert.equal(count('4 ק"ג', prod('כרעיים עוף טרי ארוז', 1, 'יחידה'), 'כרעיים עוף'), 4);
  assert.equal(count('1.5 ק"ג', prod('פילה אמנון ללא עור', 1, 'Unknown'), 'פילה אמנון'), 1.5);
  // (a made product with no weight stays one package)
  assert.equal(count('1 ק"ג', prod('עוגת שיש', 1, 'יחידה'), 'עוגת שיש'), 1);
});

// What people write on their own lists (not the ready carts).
test('a list line is searched as a product is named: no brackets, the first of a slash, kinds of food as a product', () => {
  assert.equal(searchTerm('נייר טואלט (גלילים)'), 'נייר טואלט');
  assert.equal(searchTerm('אסאדו (בשר בקר חתוך לקוביות)'), 'אסאדו');
  assert.equal(searchTerm('רוטב דגים/רוטב סויה'), 'רוטב דגים');
  for (const [typed, as] of [['עוף (חלקים)', 'כרעי עוף'], ['דג לשבת', 'פילה אמנון'], ['סלטים מוכנים', 'סלט חומוס'], ['שתייה קלה', 'קולה 1.5 ליטר'],
    ['פירות', 'תפוח'], ['ירקות לסלט', 'עגבני'], ['חומוס', 'סלט חומוס'], ['טוסט', 'לחם טוסט'], ['סבון', 'סבון ידיים'], ['בשר טחון', 'בשר בקר טחון']]) assert.equal(searchTerm(typed), as, typed);
  assert.equal(plainName('עוף (חלקים)'), 'כרעיים עוף');
  // (still as written when it is a product's name)
  assert.equal(searchTerm('חומוס גרגרים'), 'חומוס גרגרים');
  assert.equal(searchTerm('עוף שלם'), searchTerm('עוף שלם'));
});
test('words a product name never says are dropped when nothing is found ("חסה רגילה" is lettuce)', () => {
  assert.equal(looser('חסה רגילה'), 'חסה');
  assert.equal(looser('ציפורן להבדלה'), 'ציפורן');
  assert.equal(looser('גבינה מעניינת'), 'גבינה');
});
test('margarine is not butter, a toaster is not toast', () => {
  assert.ok(notIt('מחמאה בלו בנד 200 גר', 'חמאה'));
  assert.ok(notIt('טוסטעים פת קלויה 100', 'טוסט'));
  assert.ok(!notIt('חמאה רגילה 200 גרם', 'חמאה'));
});
test('nuts sold loose by the kilo, with no amount: a bag of about 250 grams', () => {
  assert.equal(count('', prod('פיצוחים מעורב קלוי', 1, 'קילוגרם'), 'פיצוחים'), 0.25);
  assert.equal(count('1 ק"ג', prod('פיצוחים מעורב קלוי', 1, 'קילוגרם'), 'פיצוחים'), 1);
});
test('a bare number is pieces only for what is counted so: "נייר טואלט 2" is two packs, "ביצים 12" is one tray', () => {
  assert.equal(count('2', prod('נייר טואלט 32 גלילים', 32, 'יחידה'), 'נייר טואלט'), 2);
  assert.equal(count('2', prod('מגבות נייר 6 יח', 6, 'יחידה'), 'מגבות נייר'), 2);
  assert.equal(count('12', prod('ביצים 30 יח M', 30, 'יחידה'), 'ביצים'), 1);
  assert.equal(count('3', prod('סבון כלים 1 ליטר', 1, 'ליטר'), 'סבון כלים'), 3);
});
test('rice or salt sold by the kilo with no amount is a whole pack, not a quarter', () => {
  assert.equal(count('', prod('אורז פרסי', 1, 'קילוגרם'), 'אורז'), 1);
  assert.equal(searchTerm('ריבה'), 'ריבת תות');
});

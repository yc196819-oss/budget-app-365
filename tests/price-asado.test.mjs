// Asado on a list or in a recipe (2026-12-07: a recipe's asado was ₪28 at
// some chains): searched without the note in brackets, and compared by the
// kilo like other meat, not as the cheapest small pack.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chooseAll, basket, count, searchTerm } from '../public/app/src/domain/prices.js';
import { produceOf } from '../public/app/src/domain/produce.js';

// tests/fixtures/asado-sample.json: part of price_search's answer for
// "אסאדו" (public shelf prices, 2026-12-14).
const sample = JSON.parse(readFileSync(new URL('./fixtures/asado-sample.json', import.meta.url), 'utf8'))['אסאדו'];
const NOW = new Date('2026-12-14T12:00:00Z');

function priced(name, qty) {
  const catalog = { [name]: sample.map((p) => ({ ...p, by: searchTerm(name) })) };
  const choices = chooseAll([{ id: 1, name }], catalog);
  const rows = basket(choices, (c) => count(qty, c.pick, c.query), NOW);
  return { choice: choices[0], rows };
}

test('the note in brackets is not searched', () => {
  assert.equal(searchTerm('אסאדו (בשר בקר חתוך לקוביות)'), 'אסאדו');
});

test('asado is meat sold by the kilo', () => {
  assert.ok(produceOf('אסאדו'));
  assert.equal(produceOf('אסאדו').max, 150);
});

test('a kilo of asado: raw asado by the kilo at each chain, not a small pack or a made dish', () => {
  const { choice, rows } = priced('אסאדו (בשר בקר חתוך לקוביות)', '1 ק"ג');
  assert.equal(choice.byWeight, true);
  // Before: 5 chains, the cheapest a 250 gram pack counted as ₪139.5.
  assert.ok(rows.length >= 12, 'chains with a price: ' + rows.length);
  const names = rows.flatMap((r) => r.lines.map((l) => (l.product ? l.product.name : '')));
  for (const bad of ['מפורק', 'דים סאם', 'המבורגר', 'נקניקיה', 'כריך', 'טחון', 'מעושן', 'דק דק 250']) {
    assert.ok(!names.some((n) => n.includes(bad)), bad + ' is not asado to roast');
  }
  for (const r of rows) {
    const l = r.lines[0];
    assert.ok(l.cost >= 40 && l.cost <= 150, r.name + ': ₪' + l.cost + ' for a kilo');
  }
  assert.equal(rows[0].lines[0].cost, 49.9);
});

test('frozen asado counts as asado (it is sold so)', () => {
  const { rows } = priced('אסאדו', '1 ק"ג');
  const rami = rows.find((r) => r.name === 'רמי לוי');
  assert.equal(rami.lines[0].product.name, 'אסאדו בקר קפוא חלק');
  assert.equal(rami.lines[0].cost, 53.5);
});

test('600 grams of asado cost 0.6 of the kilo price', () => {
  const { rows } = priced('אסאדו', '600 גרם');
  assert.ok(Math.abs(rows[0].lines[0].cost - 29.94) < 0.01);
});

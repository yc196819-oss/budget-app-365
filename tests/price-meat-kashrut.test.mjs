// Meat, chicken and fish always get a price (2026-12-19): ground beef was
// left "by weight: not compared", and a list never stays without a price.
// Made-up products and prices.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseAll, searchTerm } from '../public/app/src/domain/prices.js';

const prod = (barcode, name, qty, unit, offers, kosher = {}) => ({ barcode, name, names: [name], qty, unit, kosher, offers: offers.map(([chain, price]) => ({ chain, chain_name: chain, price, promos: [] })) });
const mine = ['בד"ץ העדה החרדית', 'הרב לנדא'];

test('ground beef by the kilo is priced, though the chains name it "בשר בקר טחון"', () => {
  const beef = [prod('1', 'בשר בקר טחון טרי', 1, 'ק"ג', [['a', 59.9], ['b', 64.9]]), prod('2', 'בשר בקר טחון קפוא500 נתח', 500, 'גרם', [['a', 28.9]])];
  for (const name of ['בשר טחון', 'בשר', 'בשר בקר']) {
    assert.equal(searchTerm(name), 'בשר בקר טחון', name);
    const [c] = chooseAll([{ id: 1, name, qty: '1 ק"ג' }], { [name]: beef }, mine);
    assert.ok(c.pick, name + ': priced');
    assert.equal(c.pick.barcode, '1', name + ': the fresh kilo');
    assert.equal(c.status, 'unverified', name + ': kashrut not known, said so');
  }
});

test('"נתחי עוף" are chicken pieces, priced', () => {
  assert.equal(searchTerm('נתחי עוף'), searchTerm('עוף'));
});

test('only another kashrut: still priced and marked, never "not kosher"', () => {
  const other = prod('3', 'פילה סלמון טרי', 1, 'ק"ג', [['a', 79.9]], { open: 'רבנות' });
  const treif = prod('4', 'פילה סלמון מעושן', 0.1, 'ק"ג', [['a', 9.9]], { certs: { 'לא כשר': 1 } });
  const [c] = chooseAll([{ id: 1, name: 'פילה סלמון' }], { 'פילה סלמון': [other, treif] }, mine);
  assert.equal(c.status, 'other');
  assert.equal(c.pick.barcode, '3');
  const [s] = chooseAll([{ id: 1, name: 'פילה סלמון' }], { 'פילה סלמון': [other] }, mine, { strict: true });
  assert.equal(s.status, 'other', 'a strict family gets the price too; the screen marks it');
  assert.equal(s.pick.barcode, '3');
});

// Stage 1 of the investments upgrade: the numbers on the long-term view.
// Made-up names and amounts only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { withDeposits, investmentValue, quoteRate, gain, placeName, investDeposits, changeWhen } from '../public/app/src/domain/assets.js';

const require = createRequire(import.meta.url);
const server = require('../server/market.js');

const place = (name, lines) => ({ name, amount: lines.reduce((s, l) => s + l.amount, 0), lines });

test('a typed "put in" is kept: only deposits after it was written are added', () => {
  // Before: what was put in became the 12,000 the lines show, and the screen said +130,000 (1,083%).
  const inv = [{ id: 'a', name: 'קרן בדויה', cost: 100000, current_value: 130000, value_updated_at: '2026-01-01T09:00:00Z' }];
  const p = place('קרן בדויה', [{ date: '2026-03-01', amount: 6000 }, { date: '2026-06-01', amount: 6000 }]);
  const [o] = withDeposits(inv, [p]);
  assert.equal(o.cost, 112000);
  assert.equal(o.current_value, 142000);
  assert.deepEqual(gain(o, o.current_value).amount, 30000);
});

test('deposits before the value was written are already in it', () => {
  const inv = [{ id: 'a', name: 'קרן בדויה', cost: 50000, current_value: 52000, value_updated_at: '2026-05-15T09:00:00Z' }];
  const p = place('קרן בדויה', [{ date: '2026-03-01', amount: 1000 }, { date: '2026-06-01', amount: 1000 }]);
  const [o] = withDeposits(inv, [p]);
  assert.equal(o.cost, 51000);
  assert.equal(o.current_value, 53000);
});

test('nothing typed as put in: all the deposits', () => {
  const inv = [{ id: 'a', name: 'קרן בדויה', cost: 0, current_value: 9000, value_updated_at: '2026-05-15T09:00:00Z' }];
  const p = place('קרן בדויה', [{ date: '2026-03-01', amount: 4000 }, { date: '2026-06-01', amount: 4000 }]);
  assert.equal(withDeposits(inv, [p])[0].cost, 8000);
});

test('no date at all: the larger of what was typed and the deposits', () => {
  const p = place('קרן בדויה', [{ date: '2026-03-01', amount: 4000 }]);
  assert.equal(withDeposits([{ id: 'a', name: 'קרן בדויה', cost: 10000, current_value: 11000 }], [p])[0].cost, 10000);
  assert.equal(withDeposits([{ id: 'a', name: 'קרן בדויה', cost: 1000, current_value: 11000 }], [p])[0].cost, 4000);
});

test('the creation date counts when the value was never written (live price)', () => {
  const inv = [{ id: 'a', name: 'תיק בדוי', symbol: 'SPY', units: 2, cost: 3000, current_value: 0, created_at: '2026-04-01T00:00:00Z' }];
  const p = place('תיק בדוי', [{ date: '2026-03-01', amount: 500 }, { date: '2026-05-01', amount: 700 }]);
  const [o] = withDeposits(inv, [p]);
  assert.equal(o.cost, 3700);
  assert.equal(o.current_value, 0, 'a live price is left as it is');
});

const MKT = { usdIls: 3.7, fx: { EUR: 4.0, GBP: 4.6 }, quotes: {} };
test('each currency by its own rate; minor units divided by 100', () => {
  assert.equal(quoteRate('USD', MKT), 3.7);
  assert.equal(quoteRate('ILS', MKT), 1);
  assert.equal(quoteRate('ILA', MKT), 0.01);
  assert.equal(quoteRate('EUR', MKT), 4.0);
  assert.equal(quoteRate('GBP', MKT), 4.6);
  assert.ok(Math.abs(quoteRate('GBp', MKT) - 0.046) < 1e-12);
  assert.ok(Math.abs(quoteRate('GBX', MKT) - 0.046) < 1e-12);
  assert.equal(quoteRate('CHF', MKT), null, 'no rate: no live value');
});

test('a euro fund and a London fund are valued right (before: by the dollar rate, and pence as dollars)', () => {
  const m = { ...MKT, quotes: { 'VWCE.DE': { price: 100, currency: 'EUR' }, 'VUSA.L': { price: 9000, currency: 'GBp' } } };
  assert.equal(investmentValue({ symbol: 'VWCE.DE', units: 10 }, m).value, 4000);
  assert.ok(Math.abs(investmentValue({ symbol: 'VUSA.L', units: 10 }, m).value - 4140) < 1e-6);
});

test('no rate for the currency: the value typed by hand, not a wrong live one', () => {
  const m = { usdIls: 3.7, quotes: { 'X.SW': { price: 100, currency: 'CHF' } } };
  const v = investmentValue({ symbol: 'X.SW', units: 10, current_value: 3333 }, m);
  assert.equal(v.live, false);
  assert.equal(v.value, 3333);
});

test('server and app agree on every currency', () => {
  for (const cur of ['USD', 'ILS', 'ILA', 'EUR', 'GBP', 'GBp', 'GBX', 'ZAc', 'CHF']) {
    assert.equal(server.rateFor(cur, MKT.usdIls, MKT.fx), quoteRate(cur, MKT), cur);
  }
  assert.deepEqual(server.fxNeeded({ a: { currency: 'EUR' }, b: { currency: 'GBp' }, c: { currency: 'ILA' }, d: { currency: 'USD' }, e: { error: 'x', currency: 'JPY' } }).sort(), ['EUR', 'GBP']);
});

test('a reference number in the line does not make a new place each month', () => {
  assert.equal(placeName('העברה לבית השקעות בדוי 4471'), 'העברה לבית השקעות בדוי');
  assert.equal(placeName('העברה לבית השקעות בדוי 4502'), 'העברה לבית השקעות בדוי');
  assert.equal(placeName('קרן מחקה S&P 500'), 'קרן מחקה S&P 500', 'a short number is part of the name');
  assert.equal(placeName('12345678'), '12345678');
  const cats = [{ id: 'inv', name: 'השקעות', kind: 'expense' }];
  const txs = ['4471', '4502', '4533'].map((r, k) => ({ type: 'expense', amount: 1000, description: 'העברה לבית השקעות בדוי ' + r, tx_date: '2026-0' + (k + 7) + '-03', category_id: 'inv' }));
  const d = investDeposits(txs, cats, new Date(2026, 10, 15));
  assert.equal(d.places.length, 1);
  assert.equal(d.places[0].amount, 3000);
});

test('"today" only for a price from today', () => {
  const now = new Date(2026, 11, 13, 12);
  assert.equal(changeWhen('2026-12-13T08:00:00', now), 'היום');
  assert.equal(changeWhen('2026-12-11T21:00:00', now), 'ביום המסחר האחרון');
});

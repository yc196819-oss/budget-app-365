// Stage 2 of the investments upgrade: the portfolio engine. Made-up numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { xirr, flowsIn, performance, freshness, agoText, portfolio, groupOf, currencyOf } from '../public/app/src/domain/portfolio.js';
import { withDeposits } from '../public/app/src/domain/assets.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, a + ' ≉ ' + b);

test('xirr: one deposit, a year later 10% more', () => {
  near(xirr([{ date: '2025-01-01', amount: -1000 }, { date: '2026-01-01', amount: 1100 }]), 0.1, 1e-4);
});

test('xirr: monthly deposits that did not grow are 0%, not a loss or a gain', () => {
  const f = Array.from({ length: 12 }, (_, k) => ({ date: '2025-' + String(k + 1).padStart(2, '0') + '-01', amount: -500 }));
  near(xirr([...f, { date: '2026-01-01', amount: 6000 }]), 0, 1e-6);
});

test('xirr: the same 20% gain is a much higher yearly return when the money came in late', () => {
  // All in two years ago vs. in equal monthly parts: the same 12,000 → 14,400.
  const once = xirr([{ date: '2024-01-01', amount: -12000 }, { date: '2026-01-01', amount: 14400 }]);
  const monthly = xirr([...Array.from({ length: 24 }, (_, k) => ({ date: new Date(Date.UTC(2024, k, 1)).toISOString().slice(0, 10), amount: -500 })), { date: '2026-01-01', amount: 14400 }]);
  near(once, Math.sqrt(1.2) - 1, 1e-3); // 731 days: 2024 is a leap year
  assert.ok(monthly > 0.17 && monthly < 0.2, String(monthly));
});

test('xirr: a loss and no answer', () => {
  near(xirr([{ date: '2025-01-01', amount: -1000 }, { date: '2026-01-01', amount: 500 }]), -0.5, 1e-4);
  assert.equal(xirr([{ date: '2025-01-01', amount: -1000 }]), null);
  assert.equal(xirr([{ date: '2025-01-01', amount: -1000 }, { date: '2026-01-01', amount: -5 }]), null);
});

test('flows: deposits from the lines, plus what was typed beyond them on the day it was bought', () => {
  const [inv] = withDeposits([{ id: 'a', name: 'קרן בדויה', cost: 10000, current_value: 12000, value_updated_at: '2026-01-01', buy_date: '2023-05-01' }],
    [{ name: 'קרן בדויה', amount: 2000, lines: [{ date: '2026-02-01', amount: 1000 }, { date: '2026-03-01', amount: 1000 }] }]);
  assert.deepEqual(flowsIn(inv), [{ date: '2023-05-01', amount: 10000 }, { date: '2026-02-01', amount: 1000 }, { date: '2026-03-01', amount: 1000 }]);
  assert.deepEqual(flowsIn({ cost: 0, current_value: 5 }), []);
});

test('performance: a yearly rate only after a year in; before that, the period', () => {
  const today = new Date(2026, 5, 1);
  const short = performance([{ date: '2026-03-01', amount: 1000 }], 1050, today);
  assert.equal(short.yearly, false);
  near(short.rate, 5);
  const long = performance([{ date: '2024-06-01', amount: 1000 }], 1210, today);
  assert.equal(long.yearly, true);
  near(long.rate, 10, 0.05);
  assert.equal(performance([], 100, today), null);
});

test('freshness: a value typed by hand is old after 90 days; live and derived are never old', () => {
  const today = new Date(2026, 11, 15);
  assert.deepEqual(freshness({ value_updated_at: '2026-12-01T10:00:00Z' }, { live: false }, today), { days: 14, stale: false });
  assert.equal(freshness({ value_updated_at: '2026-08-01' }, { live: false }, today).stale, true);
  assert.equal(freshness({}, { live: false }, today).stale, true);
  assert.equal(freshness({ value_updated_at: '2020-01-01' }, { live: true }, today), null);
  assert.equal(freshness({ derived: true }, { live: false }, today), null);
  assert.equal(agoText(0), 'עודכן היום');
  assert.equal(agoText(14), 'עודכן לפני 14 ימים');
  assert.equal(agoText(61), 'עודכן לפני חודשיים');
  assert.equal(agoText(130), 'עודכן לפני 4 חודשים');
  assert.equal(agoText(400), 'עודכן לפני שנה');
  assert.equal(agoText(null), 'השווי לא עודכן');
});

test('groups and currencies', () => {
  assert.equal(groupOf({ asset_type: 'מניות/ETF' }), 'stocks');
  assert.equal(groupOf({ asset_type: 'קרן/נייר ישראלי' }), 'il');
  assert.equal(groupOf({ asset_type: 'קרן כספית' }), 'cash');
  assert.equal(groupOf({ asset_type: 'לפי ההפקדות' }), 'deposits');
  assert.equal(groupOf({ asset_type: null }), 'other');
  const m = { quotes: { 'VUSA.L': { currency: 'GBp' }, 'TEVA.TA': { currency: 'ILA' } } };
  assert.equal(currencyOf({ symbol: 'VUSA.L' }, m), 'GBP');
  assert.equal(currencyOf({ symbol: 'TEVA.TA' }, m), 'ILS');
  assert.equal(currencyOf({ symbol: 'SPY', currency: 'USD' }, null), 'USD');
  assert.equal(currencyOf({ current_value: 5 }, m), 'ILS');
});

const today = new Date(2026, 11, 15);
const MKT = { usdIls: 4, quotes: { SPY: { price: 500, currency: 'USD', changePct: 1 } } };
const INV = [
  { id: 'a', name: 'S&P בדוי', asset_type: 'מניות/ETF', symbol: 'SPY', units: 10, cost: 15000, buy_date: '2024-12-15' },
  { id: 'b', name: 'קרן בדויה', asset_type: 'קרן/נייר ישראלי', cost: 4000, current_value: 3000, value_updated_at: '2026-01-01', buy_date: '2025-06-01' },
  { id: 'c', name: 'כספית בדויה', asset_type: 'קרן כספית', cost: 0, current_value: 2000, value_updated_at: '2026-12-10' },
  { id: 'p', name: 'פנסיה בדויה', asset_type: 'פנסיה/השתלמות', cost: 0, current_value: 90000 }
];

test('portfolio: value, today, what is made of, without the pension', () => {
  const p = portfolio(INV, MKT, today);
  assert.equal(p.count, 3);
  assert.equal(p.value, 20000 + 3000 + 2000);
  near(p.todayMove, 20000 * 1 / 101);
  assert.deepEqual(p.byGroup.map((g) => g.key), ['stocks', 'il', 'cash']);
  near(p.byGroup[0].share, 0.8);
  assert.deepEqual(p.byCurrency.map((c) => c.key), ['USD', 'ILS']);
  near(p.foreign, 0.8);
});

test('portfolio: the return counts only what has a known "put in"; tax offsets the loss', () => {
  const p = portfolio(INV, MKT, today);
  assert.equal(p.known, 2);
  near(p.perf.gain, (20000 + 3000) - (15000 + 4000));
  assert.equal(p.perf.yearly, true);
  near(p.tax, 4000 * 0.25, 1e-9);
  near(p.afterTax, 25000 - 1000, 1e-9);
});

test('portfolio: notes for one investment over 40% and for values not updated in 90 days', () => {
  const p = portfolio(INV, MKT, today);
  const conc = p.notes.find((n) => n.kind === 'concentration');
  assert.equal(conc.id, 'a');
  near(conc.share, 0.8);
  const stale = p.notes.find((n) => n.kind === 'stale');
  assert.deepEqual(stale.ids, ['b']);
});

test('portfolio: a study fund is not taxed; nothing to show without investments', () => {
  const p = portfolio([{ id: 's', name: 'השתלמות בדויה (נזילה)', asset_type: 'קרן/נייר ישראלי', cost: 1000, current_value: 2000, buy_date: '2020-01-01', value_updated_at: '2026-12-01' }], null, today);
  // isLongTerm keeps it with the pension: not in this portfolio at all.
  assert.equal(p.count, 0);
  assert.equal(p.perf, null);
  assert.equal(p.tax, 0);
  assert.deepEqual(p.notes, []);
});

// ── stage 3: worth over time ──
import { valueHistory, thin } from '../public/app/src/domain/portfolio.js';

test('history: nights without pension, deposits-only places as put in, today from the screen', () => {
  const t = new Date(2026, 11, 15);
  const inv = [
    { id: 'a', name: 'S&P בדוי', asset_type: 'מניות/ETF', cost: 10000, current_value: 12000, value_updated_at: '2026-12-01', buy_date: '2025-01-01' },
    { id: 'p', name: 'פנסיה בדויה', asset_type: 'פנסיה/השתלמות', current_value: 90000 },
    { id: 'dep:x', name: 'בית השקעות בדוי', asset_type: 'לפי ההפקדות', derived: true, cost: 2000, current_value: 2000, lines: [{ date: '2026-06-01', amount: 1000 }, { date: '2026-11-01', amount: 1000 }] }
  ];
  const pf = portfolio(inv, null, t);
  const snaps = [
    { snap_date: '2026-03-01', detail: [{ id: 'a', value: 10500 }, { id: 'p', value: 85000 }] },
    { snap_date: '2026-09-01', detail: [{ id: 'a', value: 11000 }, { id: 'p', value: 88000 }] },
    { snap_date: '2025-01-01', detail: [{ id: 'a', value: 10000 }] }
  ];
  const h = valueHistory(snaps, pf, '1y', t);
  assert.equal(h.enough, true);
  assert.deepEqual(h.points.map((p) => p.date), ['2026-03-01', '2026-09-01', '2026-12-15']);
  assert.deepEqual(h.points.map((p) => p.value), [10500, 12000, 14000], 'September: 11,000 + 1,000 put in the place; today: 12,000 + 2,000');
  assert.deepEqual(h.points.map((p) => p.put), [10000, 11000, 12000]);
  assert.equal(h.change, 3500);
  assert.equal(h.deposited, 2000);
  assert.equal(h.market, 1500);
  assert.equal(valueHistory(snaps, pf, 'all', t).points.length, 4);
  assert.equal(valueHistory([], pf, '1y', t).enough, false);
  assert.equal(valueHistory(snaps, portfolio([], null, t), '1y', t), null);
});

test('thin keeps the first and the last', () => {
  const pts = Array.from({ length: 500 }, (_, k) => ({ k }));
  const out = thin(pts, 50);
  assert.equal(out.length, 50);
  assert.equal(out[0].k, 0);
  assert.equal(out[49].k, 499);
});

// ── stage 4: buys and sells ──
import { applyTrade, position, tradeFlows, openingTrade } from '../public/app/src/domain/portfolio.js';

test('trades: average cost, a sale takes out units at that cost and books the gain', () => {
  let p = applyTrade({ units: 0, cost: 0 }, { side: 'buy', units: 10, price: 100, fx: 4, fees: 10 });
  assert.deepEqual(p, { units: 10, cost: 4010, realized: 0 });
  p = applyTrade(p, { side: 'buy', units: 10, price: 120, fx: 4, fees: 10 });
  assert.equal(p.cost, 8820);
  p = applyTrade(p, { side: 'sell', units: 5, price: 150, fx: 4, fees: 10 });
  assert.equal(p.units, 15);
  near(p.cost, 8820 * 15 / 20);
  near(p.realized, 5 * 150 * 4 - 10 - 5 * 441);
  assert.deepEqual(applyTrade(p, { side: 'sell', units: 16, price: 1, fx: 1 }), { error: 'too-many' });
  assert.deepEqual(applyTrade(p, { side: 'buy', units: 0, price: 1 }), { error: 'missing' });
  // Selling everything leaves nothing (no rounding crumbs).
  assert.equal(applyTrade({ units: 3, cost: 300 }, { side: 'sell', units: 3, price: 200, fx: 1 }).cost, 0);
});

test('position from trades in any order; flows: buys in, sales out', () => {
  const trades = [
    { trade_date: '2026-03-01', side: 'sell', units: 2, price: 150, fx: 1, fees: 0 },
    { trade_date: '2025-01-01', side: 'buy', units: 10, price: 100, fx: 1, fees: 5 }
  ];
  const pos = position(trades);
  assert.equal(pos.units, 8);
  near(pos.cost, 1005 * 0.8);
  near(pos.realized, 300 - 201);
  near(pos.avg, 100.5);
  assert.deepEqual(tradeFlows(trades), [{ date: '2025-01-01', amount: 1005 }, { date: '2026-03-01', amount: -300 }]);
  const perf = performance(tradeFlows(trades), 8 * 120, new Date(2026, 11, 15));
  near(perf.gain, 960 + 300 - 1005);
  assert.equal(perf.yearly, true);
});

test('an investment with trades: its return follows the trades, not the typed cost', () => {
  const inv = { id: 'a', name: 'S&P בדוי', asset_type: 'מניות/ETF', symbol: 'SPY', units: 8, cost: 999999, buy_date: '2025-01-01',
    trades: [{ trade_date: '2025-01-01', side: 'buy', units: 10, price: 100, fx: 1, fees: 0 }, { trade_date: '2026-03-01', side: 'sell', units: 2, price: 150, fx: 1, fees: 0 }] };
  const pf = portfolio([inv], { usdIls: 1, quotes: { SPY: { price: 120, currency: 'USD' } } }, new Date(2026, 11, 15));
  near(pf.perf.gain, 960 + 300 - 1000);
  near(pf.tax, (960 - 800) * 0.25, 1e-9);
});

test('opening trade: what was held before trades, at what was typed', () => {
  const t = openingTrade({ id: 'a', units: 20, cost: 38000, buy_date: '2024-01-10' }, 3.8);
  assert.equal(t.side, 'buy');
  assert.equal(t.trade_date, '2024-01-10');
  near(t.units * t.price * t.fx, 38000);
  assert.equal(openingTrade({ id: 'a', units: 0, cost: 5 }), null);
});

// ── trades written out of date order ──
import { replay, heldOn, tradeChange } from '../public/app/src/domain/portfolio.js';

const T = (trade_date, side, units, price, id) => ({ id, trade_date, side, units, price, fx: 1, fees: 0 });

test('a sale written after a later buy books the gain and cost of its own day', () => {
  const list = [T('2026-01-01', 'buy', 10, 100, 'a'), T('2026-06-01', 'buy', 10, 200, 'b')];
  const sale = T('2026-03-01', 'sell', 5, 150);
  const ch = tradeChange(list, { add: [sale] });
  assert.deepEqual(ch.broken, []);
  near(ch.realized, 5 * 150 - 5 * 100); // 250, not 0 against today's average of 150
  near(ch.pos.cost, 500 + 2000);
  assert.equal(ch.pos.units, 15);
});

test('a sale of more than was held on its day is stopped, even if there is enough today', () => {
  const list = [T('2026-01-01', 'buy', 10, 100, 'a'), T('2026-06-01', 'buy', 10, 200, 'b')];
  const sale = T('2026-03-01', 'sell', 15, 150);
  const ch = tradeChange(list, { add: [sale] });
  assert.equal(ch.broken.length, 1);
  assert.equal(ch.broken[0].trade, sale);
  assert.equal(ch.broken[0].held, 10);
  assert.equal(heldOn(list, '2026-03-01'), 10);
  assert.equal(heldOn(list, '2026-06-01'), 20);
  assert.equal(heldOn(list, '2025-12-31'), 0);
});

test('an early sale that leaves a later sale short is stopped, and names the later one', () => {
  const later = T('2026-09-01', 'sell', 10, 300, 'c');
  const list = [T('2026-01-01', 'buy', 10, 100, 'a'), later];
  const ch = tradeChange(list, { add: [T('2026-03-01', 'sell', 4, 150)] });
  assert.equal(ch.broken[0].trade, later);
  assert.equal(ch.broken[0].held, 6);
});

test('deleting a buy a later sale needs is stopped; deleting one it does not need is fine', () => {
  const list = [T('2026-01-01', 'buy', 10, 100, 'a'), T('2026-02-01', 'buy', 5, 120, 'b'), T('2026-03-01', 'sell', 12, 150, 'c')];
  assert.equal(tradeChange(list, { drop: ['b'] }).broken[0].trade.id, 'c');
  const ok = tradeChange(list, { drop: ['c'] });
  assert.deepEqual(ok.broken, []);
  assert.equal(ok.pos.units, 15);
});

test('a sale already broken before does not stop a new, unrelated trade', () => {
  const list = [T('2026-01-01', 'buy', 1, 100, 'a'), T('2026-02-01', 'sell', 5, 100, 'old')];
  const ch = tradeChange(list, { add: [T('2026-04-01', 'buy', 2, 100)] });
  assert.deepEqual(ch.broken, []);
  assert.equal(ch.pos.units, 3);
});

test('same day: trades keep the order they were written in', () => {
  const steps = replay([T('2026-01-01', 'buy', 10, 100, 'a'), T('2026-01-01', 'sell', 10, 120, 'b'), T('2026-01-01', 'buy', 3, 90, 'c')]).steps;
  assert.deepEqual(steps.map((s) => s.trade.id), ['a', 'b', 'c']);
  assert.ok(steps.every((s) => !s.error));
});

// ── stage 6: the same deposits in an index ──
import { benchmark } from '../public/app/src/domain/portfolio.js';
import { createRequire } from 'node:module';
const serverMarket = createRequire(import.meta.url)('../server/market.js');

test('benchmark: each deposit buys the index at its month; a dollar index through the rate', () => {
  const t = new Date(2026, 11, 15);
  const hist = { currency: 'ILS', months: [{ m: '2025-01', c: 100 }, { m: '2025-06', c: 110 }, { m: '2026-12', c: 150 }] };
  const flows = [{ date: '2025-01-10', amount: 1000 }, { date: '2025-07-05', amount: 1100 }];
  const b = benchmark(flows, hist, null, t);
  near(b.value, (10 + 10) * 150, 1e-9);
  assert.equal(b.perf.yearly, true);
  const usdHist = { currency: 'USD', months: hist.months };
  const usd = [{ m: '2025-01', c: 4 }, { m: '2026-12', c: 3.5 }];
  near(benchmark([{ date: '2025-01-10', amount: 4000 }], usdHist, usd, t).value, 10 * 150 * 3.5, 1e-9);
  assert.equal(benchmark([{ date: '2020-01-01', amount: 1 }], hist, null, t), null, 'history too short');
  assert.equal(benchmark([], hist, null, t), null);
  near(benchmark([{ date: '2025-01-10', amount: 1000 }, { date: '2026-12-01', amount: -500 }], hist, null, t).value, 1000 / 100 * 150 - 500, 1e-9);
});

test('server: Yahoo monthly chart → one close a month; only known benchmarks', () => {
  const ts = (y, m) => Date.UTC(y, m - 1, 1) / 1000;
  const json = { chart: { result: [{ timestamp: [ts(2025, 1), ts(2025, 2), ts(2025, 3)], indicators: { quote: [{ close: [100, null, 120] }] } }] } };
  assert.deepEqual(serverMarket.parseMonthly(json), [{ m: '2025-01', c: 100 }, { m: '2025-03', c: 120 }]);
  assert.deepEqual(serverMarket.parseMonthly({}), []);
  assert.deepEqual(Object.keys(serverMarket.BENCHMARKS), ['sp500', 'ta125']);
});

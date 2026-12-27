// The investments as a portfolio: how it did, what it is made of, what is
// out of date, and what would be left after tax. Pure logic: no DOM, no
// network. It works on the investments as the long-term view lists them
// (withDeposits in assets.js: with `lines`, the deposits the bank lines show)
// and their values (investmentValue).
//
// Professional rules kept here on purpose:
// - The return counts WHEN money went in (money-weighted, XIRR). "Up 20%"
//   means little for someone who deposits every month.
// - A return over less than a year is not made into a yearly one (a fund up
//   3% in a month is not "up 42% a year").
// - Tax is an estimate of selling everything today: 25% of the gain, losses
//   offset gains, the study fund is exempt. Not tax advice.

import { isLongTerm, investmentValue, gain as gainOf } from './assets.js';

const num = (v) => Number(v) || 0;
const DAY = 86400000;
const dayOf = (v) => { if (!v) return null; const s = String(v).slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
const toTime = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const isoOf = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

export const CAPITAL_GAINS_TAX = 0.25;
export const STALE_DAYS = 90;

// ── money-weighted return ───────────────────────────────────────────────
// flows: [{ date: 'YYYY-MM-DD', amount }], money in negative, money out (and
// the value today) positive. The yearly rate r with Σ amount·(1+r)^-years = 0,
// or null when there is none (all in, all out, or no sign change).
export function xirr(flows) {
  const list = (flows || []).filter((f) => f && dayOf(f.date) && Number.isFinite(f.amount) && f.amount !== 0)
    .map((f) => ({ t: toTime(dayOf(f.date)), a: f.amount }));
  if (list.length < 2 || !list.some((f) => f.a < 0) || !list.some((f) => f.a > 0)) return null;
  const t0 = Math.min(...list.map((f) => f.t));
  const yrs = list.map((f) => ({ y: (f.t - t0) / (365 * DAY), a: f.a }));
  const npv = (r) => yrs.reduce((s, f) => s + f.a / Math.pow(1 + r, f.y), 0);
  const d = (r) => yrs.reduce((s, f) => s - (f.y * f.a) / Math.pow(1 + r, f.y + 1), 0);
  let r = 0.1;
  for (let k = 0; k < 50; k++) {
    const v = npv(r), dv = d(r);
    if (!Number.isFinite(v) || !Number.isFinite(dv) || dv === 0) break;
    const next = r - v / dv;
    if (!Number.isFinite(next) || next <= -0.9999) break;
    if (Math.abs(next - r) < 1e-10) return next;
    r = next;
  }
  // Newton did not settle: bisection between -99.99% and +1000%.
  let lo = -0.9999, hi = 10;
  let flo = npv(lo), fhi = npv(hi);
  if (!Number.isFinite(flo) || !Number.isFinite(fhi) || flo * fhi > 0) return null;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2, fm = npv(mid);
    if (Math.abs(fm) < 1e-7 || hi - lo < 1e-10) return mid;
    if (fm * flo < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
  }
  return (lo + hi) / 2;
}

// When the money of one investment went in: the deposits the lines show, and
// what was typed as put in beyond them, on the day it was bought (or added).
// [] when nothing is known about what was put in.
export function flowsIn(inv) {
  // With buys and sells written, they tell the whole story (the first one
  // opens the position as it was).
  if (inv.trades && inv.trades.length) return tradeFlows(inv.trades);
  const lines = (inv.lines || []).filter((l) => dayOf(l.date) && num(l.amount) > 0).map((l) => ({ date: dayOf(l.date), amount: num(l.amount) }));
  const fromLines = lines.reduce((s, l) => s + l.amount, 0);
  const extra = Math.round((num(inv.cost) - fromLines) * 100) / 100;
  const start = dayOf(inv.buy_date) || dayOf(inv.created_at) || dayOf(inv.first) || (lines.length ? lines.map((l) => l.date).sort()[0] : null);
  const out = [...lines];
  if (extra > 0.5 && start) out.push({ date: start, amount: extra });
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// How one investment (or several) did: { gain, pct, yearly, rate, since }.
// rate is the yearly money-weighted return when the money has been in for a
// year or more (yearly: true); under a year it is the return for the period.
// null when what was put in is not known.
// Money in is positive, money taken out (a sale) negative.
export function performance(ins, value, today = new Date()) {
  const flows = ins.filter((f) => f.amount !== 0 && dayOf(f.date));
  const paid = flows.reduce((s, f) => s + Math.max(0, f.amount), 0);
  const got = flows.reduce((s, f) => s + Math.max(0, -f.amount), 0);
  if (!(paid > 0)) return null;
  const put = paid - got;
  const since = flows.filter((f) => f.amount > 0).map((f) => f.date).sort()[0];
  const end = isoOf(today);
  const days = (toTime(end) - toTime(since)) / DAY;
  const g = value + got - paid;
  const base = { gain: g, pct: (g / paid) * 100, put, since, days };
  if (days >= 365) {
    const r = xirr([...flows.map((f) => ({ date: f.date, amount: -f.amount })), { date: end, amount: value }]);
    if (r !== null) return { ...base, rate: r * 100, yearly: true };
  }
  return { ...base, rate: base.pct, yearly: false };
}

// ── what is out of date ─────────────────────────────────────────────────
// A value typed by hand gets old. { days, stale } for one written by hand,
// null for a live price or one worked out from the deposits.
export function freshness(inv, v, today = new Date()) {
  if (v && v.live) return null;
  if (inv.derived) return null;
  const at = dayOf(v && v.lastKnown ? v.at : inv.value_updated_at);
  if (!at) return { days: null, stale: true };
  const days = Math.max(0, Math.floor((toTime(isoOf(today)) - toTime(at)) / DAY));
  return { days, stale: days > STALE_DAYS };
}

// "עודכן היום", "לפני 12 ימים", "לפני 4 חודשים", "לפני שנה וחצי".
export function agoText(days) {
  if (days === null || days === undefined) return 'השווי לא עודכן';
  if (days === 0) return 'עודכן היום';
  if (days === 1) return 'עודכן אתמול';
  if (days < 45) return 'עודכן לפני ' + days + ' ימים';
  const months = Math.round(days / 30.4);
  if (months < 12) return 'עודכן לפני ' + (months <= 1 ? 'חודש' : months === 2 ? 'חודשיים' : months + ' חודשים');
  const years = days / 365;
  if (years < 1.25) return 'עודכן לפני שנה';
  if (years < 1.75) return 'עודכן לפני שנה וחצי';
  if (years < 2.5) return 'עודכן לפני שנתיים';
  return 'עודכן לפני ' + Math.round(years) + ' שנים';
}

// ── what it is made of ──────────────────────────────────────────────────
const GROUPS = [
  { key: 'stocks', label: 'מניות וקרנות סל', test: (t) => /מניות|ETF/i.test(t) },
  { key: 'il', label: 'קרנות וניירות בארץ', test: (t) => /ישראלי/.test(t) },
  { key: 'cash', label: 'קרן כספית', test: (t) => /כספית/.test(t) },
  { key: 'crypto', label: 'קריפטו', test: (t) => /קריפטו/.test(t) },
  { key: 'realestate', label: 'נדל״ן', test: (t) => /נדל/.test(t) },
  { key: 'deposits', label: 'לפי ההפקדות', test: (t) => /לפי ההפקדות/.test(t) }
];
export function groupOf(inv) {
  const t = String(inv.asset_type || '');
  const g = GROUPS.find((x) => x.test(t));
  return g ? g.key : 'other';
}
export const GROUP_LABEL = Object.fromEntries([...GROUPS.map((g) => [g.key, g.label]), ['other', 'אחר']]);

// The currency an investment moves with: its quote's for a live price, the
// one written on it otherwise (a value typed in shekels: the shekel).
export function currencyOf(inv, market) {
  const q = market && market.quotes && inv.symbol ? market.quotes[inv.symbol] : null;
  const raw = q && !q.error ? String(q.currency || 'USD') : String(inv.symbol ? inv.currency || 'USD' : 'ILS');
  const minor = { GBp: 'GBP', ZAc: 'ZAR' }[raw] || { ILA: 'ILS', GBX: 'GBP', ZAC: 'ZAR' }[raw.toUpperCase()];
  return minor || raw.toUpperCase();
}
export const CURRENCY_LABEL = { ILS: 'שקל', USD: 'דולר', EUR: 'אירו', GBP: 'לירה שטרלינג', CHF: 'פרנק', JPY: 'ין' };

// Parts of a whole, largest first: [{ key, label, value, share }].
function parts(rows, keyOf, labelOf) {
  const total = rows.reduce((s, r) => s + r.value, 0);
  const m = new Map();
  for (const r of rows) { const k = keyOf(r); m.set(k, (m.get(k) || 0) + r.value); }
  return [...m].filter(([, v]) => v > 0).map(([key, value]) => ({ key, label: labelOf(key), value, share: total > 0 ? value / total : 0 }))
    .sort((a, b) => b.value - a.value);
}

// ── the whole portfolio ─────────────────────────────────────────────────
// The investments that are not pension or study funds (those have their own
// section), with their values, how they did, and the notes worth a look.
export function portfolio(investments = [], market = null, today = new Date()) {
  const rows = investments.filter((i) => !isLongTerm(i)).map((inv) => {
    const v = investmentValue(inv, market);
    const ins = flowsIn(inv);
    return {
      inv, value: v.value, live: v.live, changePct: v.changePct,
      group: groupOf(inv), currency: currencyOf(inv, market),
      gain: gainOf(inv, v.value), perf: performance(ins, v.value, today),
      fresh: freshness(inv, v, today), ins
    };
  });
  const value = rows.reduce((s, r) => s + r.value, 0);
  // How it did: only the investments where what was put in is known.
  const known = rows.filter((r) => r.perf);
  const perf = performance(known.flatMap((r) => r.ins), known.reduce((s, r) => s + r.value, 0), today);
  // Today: what the live prices moved (the change is to yesterday's close).
  const todayMove = rows.filter((r) => r.live && r.changePct !== null && r.changePct !== undefined)
    .reduce((s, r) => s + (r.value * r.changePct) / (100 + r.changePct), 0);
  // Tax if everything were sold today (losses offset gains).
  const taxable = known.filter((r) => !/השתלמות/.test(String(r.inv.asset_type || '') + ' ' + String(r.inv.name || '')));
  // The gain still in it: over the average cost when trades are written.
  const net = taxable.reduce((s, r) => s + (r.value - (r.inv.trades && r.inv.trades.length ? position(r.inv.trades).cost : r.perf.put)), 0);
  const tax = net > 0 ? net * CAPITAL_GAINS_TAX : 0;
  const byGroup = parts(rows, (r) => r.group, (k) => GROUP_LABEL[k]);
  const byCurrency = parts(rows, (r) => r.currency, (k) => CURRENCY_LABEL[k] || k);
  const top = rows.slice().sort((a, b) => b.value - a.value)[0];
  const stale = rows.filter((r) => r.fresh && r.fresh.stale);
  const notes = [];
  if (rows.length >= 2 && top && value > 0 && top.value / value > 0.4 && top.group !== 'deposits') {
    notes.push({ kind: 'concentration', id: top.inv.id, name: top.inv.name, share: top.value / value });
  }
  if (stale.length) notes.push({ kind: 'stale', ids: stale.map((r) => r.inv.id), names: stale.map((r) => r.inv.name) });
  const foreign = byCurrency.filter((c) => c.key !== 'ILS').reduce((s, c) => s + c.share, 0);
  return {
    rows, value, perf, todayMove,
    todayPct: value - todayMove > 0 ? (todayMove / (value - todayMove)) * 100 : 0,
    hasLive: rows.some((r) => r.live),
    tax, afterTax: value - tax,
    known: known.length, count: rows.length,
    byGroup, byCurrency, foreign,
    notes
  };
}

// ── worth over time ─────────────────────────────────────────────────────
// The server writes the investments' worth every night (investment_snapshots:
// { snap_date, total_ils, detail: [{ id, value }] }). This turns those nights
// into the portfolio's line: pension and study funds left out (they have
// their own section), places known only from the deposits valued as what was
// put in by that night (the server does not know them), and today's point
// as the screen shows it. Next to it, what was put in by each night, so the
// change splits into "you deposited" and "the market moved".
export const RANGES = [
  { key: '3m', label: '3 חודשים', months: 3 },
  { key: '1y', label: 'שנה', months: 12 },
  { key: 'all', label: 'הכול', months: null }
];

export function valueHistory(snapshots = [], pf, range = '1y', today = new Date()) {
  if (!pf || !pf.count) return null;
  const rows = pf.rows;
  const ids = new Set(rows.filter((r) => !r.inv.derived).map((r) => r.inv.id));
  const derived = rows.filter((r) => r.inv.derived);
  const allIns = rows.flatMap((r) => r.ins).sort((a, b) => (a.date < b.date ? -1 : 1));
  const putBy = (d) => allIns.reduce((s, f) => (f.date <= d ? s + f.amount : s), 0);
  const derivedBy = (d) => derived.reduce((s, r) => s + r.ins.reduce((t, f) => (f.date <= d ? t + f.amount : t), 0), 0);
  const end = isoOf(today);
  const r = RANGES.find((x) => x.key === range) || RANGES[1];
  const start = r.months ? isoOf(new Date(today.getFullYear(), today.getMonth() - r.months, today.getDate())) : '0000-00-00';
  const points = [];
  for (const s of snapshots) {
    const d = dayOf(s.snap_date);
    if (!d || d < start || d >= end || !Array.isArray(s.detail)) continue;
    const mine = s.detail.filter((x) => x && ids.has(x.id));
    if (!mine.length && !derived.length) continue;
    points.push({ date: d, value: mine.reduce((t, x) => t + num(x.value), 0) + derivedBy(d), put: putBy(d) });
  }
  points.sort((a, b) => (a.date < b.date ? -1 : 1));
  points.push({ date: end, value: pf.value, put: putBy(end), today: true });
  if (points.length < 2) return { points, enough: false, range: r.key };
  const first = points[0], last = points[points.length - 1];
  const change = last.value - first.value;
  const deposited = last.put - first.put;
  return { points, enough: true, range: r.key, from: first.date, change, deposited, market: change - deposited };
}

// Fewer points for drawing: the first, the last, and evenly between.
export function thin(points, max = 120) {
  if (points.length <= max) return points;
  const out = [];
  const step = (points.length - 1) / (max - 1);
  for (let k = 0; k < max; k++) out.push(points[Math.round(k * step)]);
  return out;
}

// ── buys and sells ──────────────────────────────────────────────────────
// A trade (table investment_trades): { trade_date, side: 'buy' | 'sell',
// units, price (in the quote's own unit: dollars, agorot, pence), fx
// (shekels for one such unit), fees (shekels) }.
export const tradeShekels = (t) => num(t.units) * num(t.price) * (num(t.fx) || 1);

// Money in (a buy, with its fees) and out (a sale, less its fees), in shekels.
export function tradeFlows(trades = []) {
  return trades.filter((t) => dayOf(t.trade_date) && num(t.units) > 0)
    .map((t) => ({ date: dayOf(t.trade_date), amount: t.side === 'sell' ? -(tradeShekels(t) - num(t.fees)) : tradeShekels(t) + num(t.fees) }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// A position after one trade, at average cost: a buy adds its units and its
// cost (fees included); a sale takes out units at the average cost so far,
// and what it made over that cost (less its fees) is the realised gain.
// { units, cost, realized } or { error } when selling more than there is.
export function applyTrade(pos, t) {
  const units = num(pos.units), cost = num(pos.cost), u = num(t.units);
  if (!(u > 0) || !(num(t.price) > 0)) return { error: 'missing' };
  if (t.side === 'sell') {
    if (u > units + 1e-9) return { error: 'too-many' };
    const avg = units > 0 ? cost / units : 0;
    const left = Math.max(0, units - u);
    return { units: left, cost: left > 1e-9 ? cost - avg * u : 0, realized: tradeShekels(t) - num(t.fees) - avg * u };
  }
  return { units: units + u, cost: cost + tradeShekels(t) + num(t.fees), realized: 0 };
}

// Trades oldest first. On the same day they keep the order they were
// written in (the list comes from the database by date, then by when it was
// written, and a new trade is added at the end).
const byDate = (trades) => trades.slice().sort((a, b) => (a.trade_date < b.trade_date ? -1 : a.trade_date > b.trade_date ? 1 : 0));

// The trades of one investment played in date order. Each step has what was
// held just before it and the gain it booked; a sale of more than was held
// on its day is { error: 'too-many' } and is left out of the position.
// { pos: { units, cost, realized, avg }, steps: [{ trade, held, realized | error }] }
export function replay(trades = []) {
  let pos = { units: 0, cost: 0, realized: 0 };
  const steps = [];
  for (const t of byDate(trades)) {
    const next = applyTrade(pos, t);
    if (next.error) { steps.push({ trade: t, held: pos.units, error: next.error }); continue; }
    steps.push({ trade: t, held: pos.units, realized: next.realized });
    pos = { units: next.units, cost: next.cost, realized: pos.realized + next.realized };
  }
  return { pos: { ...pos, avg: pos.units > 0 ? pos.cost / pos.units : 0 }, steps };
}

// All the trades of one investment, oldest first, as a position:
// { units, cost, realized, avg }.
export function position(trades = []) { return replay(trades).pos; }

// Units held at the end of a day: after every trade on that day or before.
export const heldOn = (trades = [], day) => position(trades.filter((t) => t.trade_date <= day)).units;

// What changes when trades are added (add) or taken out (drop: ids) of the
// list, replayed by date, so a sale written late is measured against what
// was held on its own day. Sales that were fine and no longer are come back
// in broken ({ trade, held }), the earliest first; sales that were already
// broken before do not stop the change.
// { pos, realized (the gain booked by the added trades), broken }
export function tradeChange(trades = [], { add = [], drop = [] } = {}) {
  const before = new Set(replay(trades).steps.filter((s) => s.error === 'too-many').map((s) => s.trade));
  const after = replay(trades.filter((t) => !drop.includes(t.id)).concat(add));
  const broken = after.steps.filter((s) => s.error === 'too-many' && !before.has(s.trade)).map((s) => ({ trade: s.trade, held: s.held }));
  const realized = after.steps.filter((s) => add.includes(s.trade) && !s.error).reduce((n, s) => n + s.realized, 0);
  return { pos: after.pos, realized, broken };
}

// The trade that opens a position written before trades existed: what is
// held, bought on its buy date at what was typed as put in.
export function openingTrade(inv, fx = 1) {
  const units = num(inv.units), cost = num(inv.cost);
  if (!(units > 0) || !(cost > 0)) return null;
  const rate = num(fx) || 1;
  return { investment_id: inv.id, trade_date: dayOf(inv.buy_date) || dayOf(inv.created_at) || isoOf(new Date()), side: 'buy', units, price: cost / units / rate, fx: rate, fees: 0, note: 'פתיחה: מה שהיה לפני שנרשמו קניות' };
}

// ── what if the same money had gone into an index ──────────────────────
// hist: { months: [{ m: 'YYYY-MM', c }], currency } and, for a dollar index,
// usd: [{ m, c }] (shekels for a dollar). Every flow buys (or sells) the
// index at its month's close; today it is worth units × the last close.
// { value, perf } or null when the history does not reach back to the
// first flow. A price index, without dividends: a little below the real one.
export function benchmark(flows, hist, usd = null, today = new Date()) {
  if (!hist || !Array.isArray(hist.months) || !hist.months.length || !flows.length) return null;
  const price = new Map(hist.months.map((x) => [x.m, x.c]));
  const rate = new Map((usd || []).map((x) => [x.m, x.c]));
  const dollar = hist.currency === 'USD';
  const lastM = hist.months[hist.months.length - 1].m;
  const near = (map, m) => { if (map.has(m)) return map.get(m); const keys = [...map.keys()].filter((k) => k <= m).sort(); return keys.length ? map.get(keys[keys.length - 1]) : null; };
  let units = 0;
  for (const f of flows) {
    const m = f.date.slice(0, 7);
    if (m < hist.months[0].m) return null;
    const p = near(price, m);
    const fx = dollar ? near(rate, m) : 1;
    if (!(p > 0) || !(fx > 0)) return null;
    units += f.amount / (p * fx);
  }
  const fxNow = dollar ? near(rate, lastM) : 1;
  if (!(fxNow > 0)) return null;
  const value = units * near(price, lastM) * fxNow;
  return { value, perf: performance(flows, value, today) };
}

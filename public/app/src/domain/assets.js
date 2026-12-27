// Pure logic for the Assets screen: what the household has and owes. No DOM,
// no network. Rows come from the same tables the current app uses:
//   bank_accounts { id, name, bank_name, balance, balance_updated_at }
//   investments   { id, name, asset_type, symbol, units, currency, cost, current_value, value_updated_at }
//   loans         { id, direction: 'iowe' | 'tome', counterparty, amount, loan_date, note, settled,
//                   monthly_amount, first_payment } (paid back month by month: amount is the
//                   debt when the payments start)
//   installments  { id, description, total_amount, payments_count, first_payment }

import { parseDate } from './money.js';
import { cardCycle } from './home.js';
import { INVEST } from './moves.js';
import { LOAN } from './loanWords.js';

const num = (v) => Number(v) || 0;
const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);

// Pension, study fund and provident funds are long-term money.
export function isLongTerm(inv) {
  return /פנסי|השתלמות|גמל|ביטוח מנהלים/.test(String(inv.asset_type || '') + ' ' + String(inv.name || ''));
}

// Shekels for one quoted unit. Yahoo quotes each market in its own currency,
// some in the minor unit: Tel Aviv in agorot (ILA), London in pence (GBp,
// GBX), Johannesburg in cents (ZAc). The dollar rate comes with the quotes
// (usdIls), any other in market.fx ({ EUR: 4.02 }). An unknown rate is null:
// better no live value than a wrong one. Same rules as server/market.js.
export function quoteRate(currency, market) {
  const raw = String(currency || 'USD').trim();
  const minor = { GBp: 'GBP', ZAc: 'ZAR' }[raw] || { ILA: 'ILS', GBX: 'GBP', ZAC: 'ZAR' }[raw.toUpperCase()];
  const code = minor || raw.toUpperCase();
  const factor = minor ? 0.01 : 1;
  const base = code === 'ILS' ? 1 : code === 'USD' ? num(market && market.usdIls) : num(market && market.fx && market.fx[code]);
  return base > 0 ? base * factor : null;
}

// With a live quote and units, the value is units × price × the currency's
// rate; otherwise the value typed in by hand. `at` is when the price is from.
// A price kept from an earlier visit (q.lastKnown: the quotes server is down
// or missed this symbol) still gives units × price, but not as live: the
// screen says how old it is.
export function investmentValue(inv, market) {
  const q = market && market.quotes && inv.symbol ? market.quotes[inv.symbol] : null;
  if (q && !q.error && num(inv.units) > 0) {
    const rate = quoteRate(q.currency, q.lastKnown ? q.rates || market : market);
    if (rate > 0 && q.lastKnown) return { value: num(inv.units) * num(q.price) * rate, live: false, lastKnown: true, changePct: null, at: q.at || null };
    if (rate > 0) return { value: num(inv.units) * num(q.price) * rate, live: true, changePct: q.changePct ?? null, at: q.at || null };
  }
  return { value: num(inv.current_value), live: false, changePct: null, at: inv.value_updated_at || null };
}

// "היום" only when the price is from today; on a weekend or a holiday the
// change is from the last trading day.
// The last good price of each symbol, with the rates it was worth by, to
// keep on this device: last (what was kept before) updated by a fresh answer.
export function keepLastKnown(market, last) {
  const out = { quotes: { ...((last && last.quotes) || {}) } };
  if (!market || !market.quotes) return out;
  const when = market.fetchedAt || new Date().toISOString();
  for (const [sym, q] of Object.entries(market.quotes)) {
    if (!q || q.error || !(num(q.price) > 0)) continue;
    const rates = { usdIls: market.usdIls, fx: market.fx || {} };
    if (!(quoteRate(q.currency, rates) > 0)) continue;
    out.quotes[sym] = { symbol: sym, price: num(q.price), currency: q.currency, at: q.at || when, rates };
  }
  return out;
}

// A fresh answer with the kept prices filling in the symbols it lacks (or
// got an error for), marked lastKnown. market null: only the kept ones.
// null when there is nothing either way.
export function withLastKnown(market, last) {
  const kept = (last && last.quotes) || {};
  if (!market) {
    const keys = Object.keys(kept);
    return keys.length ? { quotes: Object.fromEntries(keys.map((k) => [k, { ...kept[k], lastKnown: true }])), lastKnownOnly: true } : null;
  }
  const quotes = { ...(market.quotes || {}) };
  for (const [sym, q] of Object.entries(kept)) {
    if (!quotes[sym] || quotes[sym].error) quotes[sym] = { ...q, lastKnown: true };
  }
  return { ...market, quotes };
}

export function changeWhen(at, today = new Date()) {
  if (!at) return 'היום';
  const d = new Date(at);
  return d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate() ? 'היום' : 'ביום המסחר האחרון';
}

export function gain(inv, value) {
  const cost = num(inv.cost);
  return cost > 0 ? { amount: value - cost, pct: ((value - cost) / cost) * 100 } : null;
}

// Payments left on an installment purchase.
export function installmentLeft(inst, today) {
  const count = num(inst.payments_count);
  const total = num(inst.total_amount);
  if (!count || !total || !inst.first_payment) return { left: 0, amount: 0, monthly: 0 };
  const f = parseDate(inst.first_payment);
  // Payments made: months from the first payment up to this month, counting a
  // payment as made once its day has come.
  let made = (today.getFullYear() - f.y) * 12 + (today.getMonth() - f.m) + (today.getDate() >= f.d ? 1 : 0);
  made = Math.max(0, Math.min(count, made));
  const monthly = total / count;
  return { left: count - made, amount: (count - made) * monthly, monthly };
}

export function openLoans(loans, today = new Date()) {
  return loans.filter((l) => !l.settled && loanPlan(l, today).left > 0);
}

// ── debts paid back month by month ──────────────────────────────────────
const round2 = (v) => Math.round(v * 100) / 100;
const dayOnly = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
// Payment k (from 0): the first payment's day, k months on (the 31st is the
// month's last day in a shorter month).
export function payDate(f, k) {
  const y = f.y + Math.floor((f.m + k) / 12);
  const m = (f.m + k) % 12;
  return new Date(y, m, Math.min(f.d, new Date(y, m + 1, 0).getDate()));
}
const payAmount = (amount, monthly, k) => round2(Math.max(0, Math.min(monthly, amount - k * monthly)));

// Where a debt stands: how much is left today, how many payments were made
// and are left, the next one (date and sum) and the month of the last. With
// no monthly payment, just what was typed as left. A payment that did not
// come (l.missed, loanPaid.js) is not taken off: it and all after it wait a
// month.
export function loanPlan(l, today = new Date()) {
  const amount = num(l.amount);
  const monthly = num(l.monthly_amount);
  if (!(monthly > 0) || !l.first_payment) return { plan: false, amount, left: amount };
  const f = parseDate(l.first_payment);
  const count = Math.max(1, Math.ceil(amount / monthly - 1e-9));
  const now = dayOnly(today);
  const missed = new Set(l.missed || []);
  let paid = 0;
  let k = 0;
  for (; paid < count && payDate(f, k) <= now; k++) if (!missed.has(k)) paid++;
  const left = round2(Math.max(0, amount - paid * monthly));
  return {
    plan: true, amount, monthly, count, paid, left, missed: missed.size,
    next: paid < count ? payDate(f, k) : null,
    nextAmount: paid < count ? payAmount(amount, monthly, paid) : 0,
    last: payDate(f, k + count - paid - 1),
    done: left <= 0
  };
}

// The payment of a debt due in a month ({ y, m }), if any: its sum, its
// number and date.
export function loanDueIn(l, mo) {
  const amount = num(l.amount);
  const monthly = num(l.monthly_amount);
  if (l.settled || !(monthly > 0) || !l.first_payment) return null;
  const f = parseDate(l.first_payment);
  // mo may carry s, the day the household's month starts (money.js): a
  // payment on the 5th belongs to the month that started on the 10th before it.
  const k = (mo.y - f.y) * 12 + (mo.m - f.m) + (f.d < (mo.s || 1) ? 1 : 0);
  const count = Math.max(1, Math.ceil(amount / monthly - 1e-9));
  if (k < 0 || k >= count) return null;
  return { amount: payAmount(amount, monthly, k), n: k + 1, count, date: payDate(f, k) };
}

// A monthly payment written in a loan's note ("1,450 בחודש", "₪800 לחודש",
// "החזר חודשי 1200"), or null.
export function monthlyFromNote(note) {
  const t = String(note || '');
  const m = t.match(/(\d[\d,]*(?:\.\d+)?)\s*(?:₪|ש["״]?ח|שקל(?:ים)?)?\s*(?:בחודש|לחודש|כל חודש)/) || t.match(/(?:החזר|תשלום)\s+חודשי\s*(?:של)?\s*₪?\s*(\d[\d,]*(?:\.\d+)?)/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return n > 0 ? n : null;
}

// properties: the family's apartments (their value is had, their mortgage owed).
export function summary({ accounts = [], investments = [], loans = [], installments = [], cards = [], txs = [], market = null, today, properties = [] }) {
  const cash = sum(accounts.filter((a) => a.balance !== null && a.balance !== undefined && a.balance !== ''), (a) => num(a.balance));
  const values = investments.map((i) => ({ inv: i, ...investmentValue(i, market) }));
  const longTerm = sum(values.filter((v) => isLongTerm(v.inv)), (v) => v.value);
  const invest = sum(values.filter((v) => !isLongTerm(v.inv)), (v) => v.value);
  const open = openLoans(loans, today);
  const owedToUs = sum(open.filter((l) => l.direction === 'tome'), (l) => loanPlan(l, today).left);
  const loanDebt = sum(open.filter((l) => l.direction !== 'tome'), (l) => loanPlan(l, today).left);
  const instDebt = sum(installments, (i) => installmentLeft(i, today).amount);
  const cardDebt = sum(cards, (c) => cardCycle(c, txs, today).pending);
  const realEstate = sum(properties, (p) => num(p.value));
  const mortgages = sum(properties, (p) => (p.mortgage ? num(p.mortgage.balance) : 0));
  const assets = cash + invest + longTerm + owedToUs + realEstate;
  const debts = loanDebt + instDebt + cardDebt + mortgages;
  return {
    cash, invest, longTerm, owedToUs, loanDebt, instDebt, cardDebt, realEstate, mortgages,
    assets, debts, net: assets - debts,
    // "Daily" money: what is in the bank and what will go out of it soon.
    daily: { have: cash + owedToUs, owe: loanDebt + instDebt + cardDebt },
    hasAnything: accounts.length + investments.length + loans.length + installments.length + cards.length > 0
  };
}

// Symbols worth asking the server a quote for.
export function symbolsOf(investments) {
  return [...new Set(investments.map((i) => String(i.symbol || '').trim().toUpperCase()).filter((s) => /^[A-Z0-9.\-=^]{1,15}$/.test(s)))];
}

// ── what went into investments, from the lines ──────────────────────────
// The lines sorted to the household's "השקעות" category (or one under it),
// and lines with no category whose words say investment (a fund, securities,
// a trading platform). Money out of the account is a deposit; money back in
// that category is a withdrawal. No return is counted: what was put in.
const ymOf = (iso) => String(iso || '').slice(0, 7);
const ymBack = (today, k) => { const d = new Date(today.getFullYear(), today.getMonth() - k, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
// Is a line money into (or back from) investments?
export function investLine(categories = []) {
  const inv = new Set(categories.filter((c) => (c.kind || 'expense') !== 'income' && /השקע/.test(c.name || '')).map((c) => c.id));
  for (const c of categories) if (c.parent_id && inv.has(c.parent_id)) inv.add(c.id);
  return (t) => (t.category_id ? inv.has(t.category_id) || inv.has(t.subcategory_id) : t.type !== 'income' && INVEST.test(String(t.description || '')) && !LOAN.test(String(t.description || '')));
}

// Regular deposits or one-offs? Regular: in at least 3 of the last 4 full
// months; the usual sum is the middle of those months. One-offs (a single
// big deposit) are not expected again.
export function investPattern(txs = [], categories = [], today = new Date()) {
  const isInv = investLine(categories);
  const months = [1, 2, 3, 4].map((k) => ymBack(today, k));
  const totals = months.map((ym) => round2(sum(txs.filter((t) => t.type !== 'income' && t.tx_date && ymOf(t.tx_date) === ym && isInv(t)), (t) => num(t.amount))));
  const used = totals.filter((v) => v > 0).sort((a, b) => a - b);
  const recurring = used.length >= 3;
  const monthly = recurring ? (used.length % 2 ? used[(used.length - 1) / 2] : Math.round((used[used.length / 2 - 1] + used[used.length / 2]) / 2)) : 0;
  return { recurring, monthly, months: used.length, isInv };
}

export function investDeposits(txs = [], categories = [], today = new Date()) {
  const isInv = investLine(categories);
  const lines = txs.filter((t) => t.tx_date && isInv(t));
  const nowYm = ymBack(today, 0);
  const year = new Set(Array.from({ length: 12 }, (_, k) => ymBack(today, k + 1)));
  const deposits = lines.filter((t) => t.type !== 'income');
  const back = lines.filter((t) => t.type === 'income');
  const total = round2(sum(deposits, (t) => num(t.amount)));
  const withdrawn = round2(sum(back, (t) => num(t.amount)));
  const inYear = deposits.filter((t) => year.has(ymOf(t.tx_date)));
  const first = deposits.reduce((m, t) => (!m || t.tx_date < m ? t.tx_date : m), '');
  // The average is over the full months since the first deposit (up to 12),
  // so a fund opened 3 months ago is not divided by 12.
  const months = first ? Math.min(12, Math.max(1, Array.from(year).filter((ym) => ym >= ymOf(first)).length)) : 0;
  const lastYear = round2(sum(inYear, (t) => num(t.amount)));
  const byMonth = Array.from({ length: 6 }, (_, k) => { const ym = ymBack(today, 5 - k); return { ym, amount: round2(sum(deposits.filter((t) => ymOf(t.tx_date) === ym), (t) => num(t.amount))) }; });
  const where = new Map();
  const places = new Map();
  for (const t of deposits) {
    const k = placeName(t.description);
    where.set(k, round2((where.get(k) || 0) + num(t.amount)));
    const p = places.get(k) || { name: k, amount: 0, lines: [] };
    p.amount = round2(p.amount + num(t.amount));
    p.lines.push({ date: t.tx_date, amount: num(t.amount) });
    places.set(k, p);
  }
  return {
    any: deposits.length > 0,
    count: deposits.length,
    total, withdrawn, net: round2(total - withdrawn),
    lastYear,
    monthlyAvg: months ? Math.round(lastYear / months) : 0,
    months,
    thisMonth: round2(sum(deposits.filter((t) => ymOf(t.tx_date) === nowYm), (t) => num(t.amount))),
    first: first || null,
    byMonth,
    where: Array.from(where, ([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount).slice(0, 4),
    // Every place money went to, with its deposits (for the investments list).
    places: [...places.values()].sort((a, b) => b.amount - a.amount)
  };
}

// Where a deposit went, from the line's words. Bank lines often carry a
// reference or account number that changes every month ("העברה לבית השקעות
// 4471"); without it, the same place is one place, not one a month.
export function placeName(description) {
  const s = String(description || '')
    .replace(/\d[\d\-/.]{3,}/g, ' ')
    .replace(/[#*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s || String(description || '').trim() || 'השקעה';
}

// An investment and a place deposits went to are the same when one name holds the other.
export const samePlace = (a, b) => { const x = String(a || '').trim(), y = String(b || '').trim(); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

// The investments as the lines tell them, with nothing to type:
// - one typed in that deposits went to: what was put in grows by every
//   deposit made after the investment was last written (what was typed
//   already holds the ones before; the lines may start long after the
//   investment did), and so does its value (a live price is left as it is);
//   never less than all the deposits the lines show;
// - a place deposits went to with no investment yet: it is in the list on its
//   own, worth what was put in, until a value is written for it.
export function withDeposits(investments = [], places = []) {
  const used = new Set();
  const out = investments.map((i) => {
    const p = places.find((x) => !used.has(x.name) && samePlace(i.name, x.name));
    if (!p) return i;
    used.add(p.name);
    // Buys and sells written: they hold what was put in (portfolio.js).
    if (i.trades && i.trades.length) return { ...i, fromDeposits: true, lines: p.lines };
    const stamp = i.value_updated_at || i.created_at;
    const since = stamp ? String(stamp).slice(0, 10) : null;
    const after = since ? round2(p.lines.filter((l) => l.date > since).reduce((s, l) => s + l.amount, 0)) : 0;
    // What was typed holds the deposits up to then, unless the lines show
    // more by then (a sum typed long ago and never updated).
    const cost = since ? round2(Math.max(num(i.cost), round2(p.amount - after)) + after) : Math.max(num(i.cost), p.amount);
    return { ...i, cost, current_value: i.symbol ? i.current_value : round2(num(i.current_value) + after), fromDeposits: true, lines: p.lines };
  });
  for (const p of places) {
    if (used.has(p.name)) continue;
    out.push({ id: 'dep:' + p.name, name: p.name, asset_type: 'לפי ההפקדות', cost: p.amount, current_value: p.amount, derived: true, lines: p.lines, first: p.lines.reduce((m, l) => (!m || l.date < m ? l.date : m), '') });
  }
  return out;
}

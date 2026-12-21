// "Our fixed charges": every payment that comes once a month, in one list.
// Rent, a loan, the health fund, insurance, the phone, subscriptions, a
// monthly donation. Each: what it costs a month, what it cost before (when
// it went up or down), the day it usually comes, and whether it already came
// this month. Pure.
//
// A payment counts when it came in at least 2 of the last 3 full months,
// about the same sum (12%), to the same payee, about the same day of the
// month (a week either way), and once a month (the supermarket, many times a
// month, is not one). A line that is fixed (marked by the family, or found by
// recurring.js, which the lines pass through on load) counts too, even from
// one month. A business the family said is not fixed ('nf:' key) is left out.
// Card bills on the bank statement are not (their purchases are).
// A purchase in installments is in the list with the month it ends; a bill
// that comes every two months counts by half; a payment missing from a full
// month whose statement is here has stopped, and is left out.

import { parseDate, isoDate, merchantKey, monthsBack, inMonth } from './money.js';
import { isTransfer } from './transfers.js';
import { isCardCharge, installmentOf } from './statement.js';
import { samePayeeStrict } from './home.js';
import { notFixedKey, coverage } from './recurring.js';
import { LOAN } from './loanWords.js';
import { endOf } from './loanAsk.js';
import { isGeneric } from './money.js';
import { periodOf, periodKey, periodAdd, periodBounds, dateInPeriod } from './period.js';

const near = (a, b) => Math.abs(a - b) <= Math.max(a, b) * 0.12;
const median = (xs) => { const s = [...xs].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
const round = (n) => Math.round(n * 100) / 100;
// The name without "(תשלום 3 מתוך 10)": two shops paid in installments are
// not the same payee because of the label.
const bare = (d) => String(d || '').replace(/\(?\s*תשלום\s*\d+\s*מתוך\s*\d+\s*\)?/, ' ').replace(/\s+/g, ' ').trim();
const BACK = 6;

export function recurringList(txs, today = new Date(), { startDay = 1, no = new Set() } = {}) {
  const cur = periodOf(today, startDay);
  const now = periodKey(cur);
  const past = [1, 2, 3].map((k) => now - k);
  const lines = [];
  const older6 = [];
  const covered = coverage(txs);
  // Period k's part from the payment's day on: are its lines here?
  const isHere = (t, k, day) => {
    const p = periodAdd(cur, k - now);
    return covered(t, isoDate(dateInPeriod(p, day, startDay)), periodBounds(p, startDay).until);
  };
  for (const t of txs || []) {
    if (t.type === 'income' || isTransfer(t) || isCardCharge(t) || t.spread === 'year' || !(Number(t.amount) > 0)) continue;
    const k = periodKey(periodOf(t.tx_date, startDay));
    if (k > now || k < now - BACK) continue;
    const line = { t, k, a: Number(t.amount), day: parseDate(t.tx_date).d };
    older6.push(line);
    if (k === now || past.includes(k)) lines.push(line);
  }
  const used = new Set();
  const out = [];
  // The payee test is the slow part: once per pair of descriptions.
  const seen = new Map();
  const samePayee = (a, b) => {
    const k = a < b ? a + '\u0000' + b : b + '\u0000' + a;
    if (!seen.has(k)) seen.set(k, samePayeeStrict(a, b) || (!!merchantKey(a) && merchantKey(a) === merchantKey(b)));
    return seen.get(k);
  };
  for (const b of everyTwoMonths(older6, now, isHere)) {
    b.lines.forEach((o) => used.add(o));
    const x = b.lines[0], due = b.lines[0].k + 2;
    if (no.has(notFixedKey(x.t))) continue;
    out.push({
      payee: bare(x.t.description), ids: b.lines.map((o) => o.t.id), description: bare(x.t.description) || 'בלי תיאור', category_id: x.t.category_id || null,
      amount: round(x.a), before: null, day: b.day, paid: x.k === now, due: due === now, every: 2,
      next: isoDate(dateInPeriod(periodAdd(cur, due - now), b.day, startDay)), months: b.lines.length
    });
  }
  // Newest first, so a group is named after its latest line.
  const older = lines.filter((x) => x.k !== now).sort((p, q) => q.k - p.k || String(q.t.tx_date).localeCompare(String(p.t.tx_date)));
  for (const x of older) {
    if (used.has(x)) continue;
    const payee = (o) => {
      const a = bare(o.t.description), b = bare(x.t.description);
      if (!a || !b) return !!o.t.category_id && o.t.category_id === x.t.category_id;
      return samePayee(a, b);
    };
    const sameDay = (o) => { const d = Math.abs(o.day - x.day); return Math.min(d, 31 - d) <= 7; };
    const group = older.filter((o) => !used.has(o) && near(o.a, x.a) && sameDay(o) && payee(o));
    const months = new Set(group.map((o) => o.k));
    const marked = group.some((o) => o.t.nature === 'fixed');
    group.forEach((o) => used.add(o));
    // Once a month: the same payee about the same sum on other days of those
    // months too (the supermarket every week) is not a monthly payment.
    // (Two tracks of a mortgage about the same size are one payment, their sum.)
    const tracks = LOAN.test(x.t.description) && group.length > months.size && group.length % months.size === 0 ? group.length / months.size : 1;
    const twice = tracks === 1 && older.some((o) => months.has(o.k) && near(o.a, x.a) && !group.includes(o) && payee(o));
    if ((months.size < 2 && !marked) || (group.length > months.size && tracks === 1) || twice || no.has(notFixedKey(x.t))) continue;
    // This month: the same payee about the same sum, any day.
    const here = lines.find((o) => o.k === now && !used.has(o) && near(o.a, x.a) && payee(o));
    if (here) used.add(here);
    // Not in the last full month, though its lines are here, nor at another
    // price: it stopped.
    const last = Math.max(...months);
    if (!here && last < now - 1 && isHere(x.t, now - 1, x.day) && !lines.some((o) => o.k === now - 1 && payee(o) && sameDay(o) && Math.abs(o.a - x.a) <= x.a * 0.35)) continue;
    const rest = tracks > 1 && here ? lines.filter((o) => o.k === now && !used.has(o) && near(o.a, x.a) && payee(o)).slice(0, tracks - 1) : [];
    rest.forEach((o) => used.add(o));
    const byMonth = [...months].sort((p, q) => q - p).map((k) => ({ k, a: group.filter((o) => o.k === k).reduce((s, o) => s + o.a, 0) }));
    const whole = here && rest.length === tracks - 1;
    const latest = whole ? here.a + rest.reduce((s, o) => s + o.a, 0) : byMonth[0].a;
    const prev = whole ? byMonth[0].a : byMonth[1] ? byMonth[1].a : null;
    // In installments: how many are left after the newest one.
    const newest = here || group.find((o) => o.k === last);
    const inst = installmentOf(newest.t.description);
    const toGo = inst ? inst.of - inst.n - (newest.k < now - 1 ? now - 1 - newest.k : 0) : null;
    if (inst && toGo <= 0 && !here) continue;
    const day = median(group.map((o) => o.day));
    const desc = bare(x.t.description);
    // The month of the last payment: by the label, or as the household said.
    const said = inst ? null : endOf({ description: x.t.description, amount: latest }, no);
    const endK = inst ? (here ? now : now - 1) + toGo : said ? Number(said.slice(0, 4)) * 12 + Number(said.slice(5, 7)) - 1 : null;
    if (endK != null && endK < now) continue;
    out.push({
      payee: desc,
      ids: [...group.map((o) => o.t.id), ...(here ? [here.t.id] : []), ...rest.map((o) => o.t.id)],
      description: desc || 'בלי תיאור',
      category_id: x.t.category_id || null,
      amount: round(latest),
      before: prev != null && Math.abs(latest - prev) >= Math.max(5, prev * 0.03) ? round(prev) : null,
      day,
      paid: !!here,
      next: here ? isoDate(dateInPeriod(periodAdd(cur, 1), day, startDay)) : isoDate(dateInPeriod(cur, day, startDay)),
      months: months.size + (here ? 1 : 0),
      ...(endK != null ? { ends: Math.floor(endK / 12) + '-' + String((endK % 12) + 1).padStart(2, '0'), left: endK - now + (here ? 0 : 1) } : {})
    });
  }
  out.sort((p, q) => q.amount - p.amount);
  const monthly = round(out.reduce((s, r) => s + r.amount / (r.every || 1), 0));
  // A year from now: a purchase in installments only until it ends.
  const yearly = round(out.reduce((s, r) => s + (r.amount / (r.every || 1)) * (r.left != null ? Math.min(12, r.left) : 12), 0));
  return { items: out, monthly, yearly, left: round(out.filter((r) => !r.paid && (!r.every || r.due)).reduce((s, r) => s + r.amount, 0)), rises: out.filter((r) => r.before != null && r.amount > r.before) };
}

// Bills that come every two months (water, city tax, gas): the same business,
// once in a month, at least 3 times with exactly one month between, about the
// same day; the month between has lines, so it was not a missing statement.
function everyTwoMonths(lines, now, isHere) {
  const by = new Map();
  for (const l of lines) {
    const key = merchantKey(l.t.description);
    if (key.length < 3 || isGeneric(l.t.description) || installmentOf(l.t.description)) continue;
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(l);
  }
  const out = [];
  for (const list of by.values()) {
    if (list.length < 3 || list.length > 4) continue;
    list.sort((p, q) => q.k - p.k);
    if (!list.every((l, i) => !i || list[i - 1].k - l.k === 2)) continue;
    // The next one is not late by a whole month: it still comes.
    if (list[0].k < now - 2) continue;
    const mid = median(list.map((l) => l.a)), day = median(list.map((l) => l.day));
    if (list.some((l) => Math.abs(l.a - mid) > mid * 0.35)) continue;
    if (list.some((l) => { const d = Math.abs(l.day - day); return Math.min(d, 31 - d) > 7; })) continue;
    if (!list.slice(1).every((l) => isHere(l.t, l.k + 1, day))) continue;
    out.push({ lines: list, day });
  }
  return out;
}

// Each monthly payment over the last 12 of the household's months, for the
// badge on its lines and the price chart: in each month, the line of that
// payee nearest its price (within 35%, so a rise still counts), or null when
// it did not come. Lines the family marked fixed that match no payment get
// the badge too. Returns { months, series: [[12 numbers or null] per item],
// total: [12 numbers], byTx: Map(tx id -> item index, or -1 for "fixed, no
// payment found") }. Income (a salary marked fixed) has no badge.
export function fixedHistory(txs, items, today = new Date(), { startDay = 1 } = {}) {
  const months = monthsBack(today, 12, startDay);
  const byTx = new Map();
  const seen = new Map();
  const samePayee = (a, b) => {
    const k = a < b ? a + '\u0000' + b : b + '\u0000' + a;
    if (!seen.has(k)) seen.set(k, samePayeeStrict(a, b) || (!!merchantKey(a) && merchantKey(a) === merchantKey(b)));
    return seen.get(k);
  };
  const lines = (txs || []).filter((t) => t.type !== 'income' && !isTransfer(t) && !isCardCharge(t) && t.spread !== 'year' && Number(t.amount) > 0);
  const series = items.map((it, i) => {
    for (const id of it.ids || []) byTx.set(id, i);
    const mine = lines.filter((t) => (it.ids || []).includes(t.id) || (Math.abs(Number(t.amount) - it.amount) <= it.amount * 0.35 && it.payee && samePayee(bare(t.description), it.payee)));
    return months.map((mo) => {
      const here = mine.filter((t) => inMonth(t, mo) && (!byTx.has(t.id) || byTx.get(t.id) === i));
      if (!here.length) return null;
      const best = here.reduce((p, q) => (Math.abs(Number(q.amount) - it.amount) < Math.abs(Number(p.amount) - it.amount) ? q : p));
      byTx.set(best.id, i);
      return round(Number(best.amount));
    });
  });
  for (const t of lines) if (t.nature === 'fixed' && !byTx.has(t.id)) byTx.set(t.id, -1);
  const total = months.map((_, k) => round(series.reduce((s, row) => s + (row[k] || 0), 0)));
  return { months, series, total, byTx };
}

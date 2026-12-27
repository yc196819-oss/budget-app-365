// A loan paid back month by month, against the lines that were really
// charged: which payments did not come, and when the last one is. Pure.

import { isoDate, parseDate } from './money.js';
import { isRefund } from './moves.js';
import { coverage } from './recurring.js';
import { LOAN, LENDER } from './loanWords.js';
import { payDate, loanPlan } from './assets.js';
import { sameName, endOf } from './loanAsk.js';

const near = (a, b, p) => Math.abs(a - b) <= Math.max(a, b) * p;
const shift = (d, n) => isoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
const spent = (t) => t && t.type !== 'income' && Number(t.amount) > 0 && !isRefund(t);

// Is this line a payment of the loan? One with its name, up to its sum (a
// mortgage comes in tracks) and not a fee, or its very sum under any name.
const pays = (l, t) => (Number(t.amount) <= Number(l.monthly_amount) * 1.15 && Number(t.amount) >= Number(l.monthly_amount) * 0.2 && sameName(l.counterparty, t.description))
  || near(Number(t.amount), Number(l.monthly_amount), 0.03);

// The loans, each with `missed`: the payments (0 = the first) that did not
// come. Only when that is known: the loan's payments were seen in an
// account, and that account's lines are there both before the day and well
// after it (a month whose statement was not uploaded says nothing).
// Everything else goes by the calendar, as before.
export function withMissed(loans, txs, today = new Date()) {
  const lines = (txs || []).filter(spent);
  const covered = coverage(txs);
  const used = new Set();
  return (loans || []).map((l) => {
    if (l.direction === 'tome' || l.settled || !(Number(l.monthly_amount) > 0) || !l.first_payment) return l;
    const f = parseDate(l.first_payment);
    const byDay = (t) => { const x = Math.abs(parseDate(t.tx_date).d - f.d); return Math.min(x, 31 - x) <= 10; };
    const mine = lines.filter((t) => byDay(t) && pays(l, t));
    if (!mine.length) return l;
    const count = Math.max(1, Math.ceil(Number(l.amount) / Number(l.monthly_amount) - 1e-9));
    const missed = [];
    let paid = 0;
    for (let k = 0; paid < count && payDate(f, k) <= today; k++) {
      const due = payDate(f, k);
      const from = shift(due, -10), to = shift(due, 10);
      const hits = mine.filter((t) => t.tx_date >= from && t.tx_date <= to && !used.has(t));
      const named = hits.filter((t) => sameName(l.counterparty, t.description) && !near(Number(t.amount), Number(l.monthly_amount), 0.03));
      const exact = hits.filter((t) => near(Number(t.amount), Number(l.monthly_amount), 0.03))
        .sort((a, b) => Math.abs(a.amount - l.monthly_amount) - Math.abs(b.amount - l.monthly_amount))[0];
      const got = exact ? [exact] : named;
      const known = covered(mine[0], shift(due, -20), shift(due, -1)) && covered(mine[0], shift(due, 11), shift(due, 20));
      if (got.length || !known) { got.forEach((t) => used.add(t)); paid++; } else missed.push(k);
    }
    return missed.length ? { ...l, missed } : l;
  });
}

// The fixed payments that end, with the day of the last one:
// [{ name, amount, last }]. items: forecast.js fixedItems (their newest
// month's lines are `recent`).
export function endings(items, { txs = [], loans = [], answers = new Set(), today = new Date() } = {}) {
  const out = [];
  const taken = new Set();
  const plans = loans.filter((l) => l.direction !== 'tome' && !l.settled).map((l) => ({ l, p: loanPlan(l, today) })).filter((x) => x.p.plan);
  // Its name and about its sum, or its very sum on a line that says a loan.
  const fits = (l, desc, amount) => { const m = Number(l.monthly_amount); return (near(m, amount, 0.15) && sameName(l.counterparty, desc)) || (near(m, amount, 0.03) && (LOAN.test(desc) || LENDER.test(desc))); };
  // Charged after its last payment: what is left was not the whole story
  // (interest), so nobody knows when it ends.
  const goesOn = (l, last) => txs.some((t) => spent(t) && t.tx_date > shift(last, 10) && fits(l, t.description, Number(t.amount)));
  for (const it of items) {
    const parts = [{ lines: it.recent, amount: it.amount }, ...(it.recent.length > 1 ? it.recent.map((t) => ({ lines: [t], amount: Number(t.amount) })) : [])];
    for (const part of parts) {
      if (part.lines.some((t) => taken.has(t))) continue;
      const i = plans.findIndex(({ l }) => fits(l, it.desc, part.amount) || fits(l, part.lines[0].description, part.amount));
      const ym = i < 0 ? endOf({ description: part.lines[0].description, amount: part.amount }, answers) : null;
      let last = null;
      if (i >= 0) { const [x] = plans.splice(i, 1); if (!goesOn(x.l, x.p.last)) last = x.p.last; part.lines.forEach((t) => taken.add(t)); }
      else if (ym) { const [y, m] = ym.split('-').map(Number); last = new Date(y, m - 1, Math.min(parseDate(part.lines[0].tx_date).d, new Date(y, m, 0).getDate())); part.lines.forEach((t) => taken.add(t)); }
      if (last) out.push({ name: it.desc, amount: part.amount, last });
    }
  }
  return out;
}

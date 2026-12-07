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

import { parseDate, isoDate, merchantKey } from './money.js';
import { isTransfer } from './transfers.js';
import { isCardCharge } from './statement.js';
import { samePayeeStrict } from './home.js';
import { notFixedKey } from './recurring.js';
import { periodOf, periodKey, periodAdd, dateInPeriod } from './period.js';

const near = (a, b) => Math.abs(a - b) <= Math.max(a, b) * 0.12;
const median = (xs) => { const s = [...xs].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
const round = (n) => Math.round(n * 100) / 100;

export function recurringList(txs, today = new Date(), { startDay = 1, no = new Set() } = {}) {
  const cur = periodOf(today, startDay);
  const now = periodKey(cur);
  const past = [1, 2, 3].map((k) => now - k);
  const lines = [];
  for (const t of txs || []) {
    if (t.type === 'income' || isTransfer(t) || isCardCharge(t) || t.spread === 'year' || !(Number(t.amount) > 0)) continue;
    const k = periodKey(periodOf(t.tx_date, startDay));
    if (k !== now && !past.includes(k)) continue;
    lines.push({ t, k, a: Number(t.amount), day: parseDate(t.tx_date).d });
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
  // Newest first, so a group is named after its latest line.
  const older = lines.filter((x) => x.k !== now).sort((p, q) => q.k - p.k || String(q.t.tx_date).localeCompare(String(p.t.tx_date)));
  for (const x of older) {
    if (used.has(x)) continue;
    const payee = (o) => {
      const a = String(o.t.description || '').trim(), b = String(x.t.description || '').trim();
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
    const twice = older.some((o) => months.has(o.k) && near(o.a, x.a) && !group.includes(o) && payee(o));
    if ((months.size < 2 && !marked) || group.length > months.size || twice || no.has(notFixedKey(x.t))) continue;
    // This month: the same payee about the same sum, any day.
    const here = lines.find((o) => o.k === now && !used.has(o) && near(o.a, x.a) && payee(o));
    if (here) used.add(here);
    const byMonth = [...group].sort((p, q) => q.k - p.k);
    const latest = here ? here.a : byMonth[0].a;
    const prev = here ? byMonth[0].a : byMonth[1] ? byMonth[1].a : null;
    const day = median(group.map((o) => o.day));
    out.push({
      description: String(x.t.description || '').replace(/\(תשלום[^)]*\)/, '').trim() || 'בלי תיאור',
      category_id: x.t.category_id || null,
      amount: round(latest),
      before: prev != null && Math.abs(latest - prev) >= Math.max(5, prev * 0.03) ? round(prev) : null,
      day,
      paid: !!here,
      next: here ? isoDate(dateInPeriod(periodAdd(cur, 1), day, startDay)) : isoDate(dateInPeriod(cur, day, startDay)),
      months: months.size + (here ? 1 : 0)
    });
  }
  out.sort((p, q) => q.amount - p.amount);
  const monthly = round(out.reduce((s, r) => s + r.amount, 0));
  return { items: out, monthly, yearly: round(monthly * 12), left: round(out.filter((r) => !r.paid).reduce((s, r) => s + r.amount, 0)), rises: out.filter((r) => r.before != null && r.amount > r.before) };
}

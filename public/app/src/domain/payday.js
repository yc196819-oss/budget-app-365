// A salary paid a few days early belongs to the month it pays for. When its
// day falls on Shabbat or a holiday, the salary of the 10th comes on the 8th
// (or that of the 1st on the 30th): by its date it would make one month
// look twice as rich and the next one in the red. Pure.
//
// Such a line keeps its date; it gets count_date, the first day of the
// month it is counted in (money.js and period.js count by it).

import { periodOf, periodKey, periodAdd, periodBounds } from './period.js';
import { parseDate } from './money.js';
import { samePayeeStrict } from './home.js';

const DAY = 86400000;
const EARLY = 4; // at most this many days before the month starts
const USUAL = 6; // the payer's usual day: within the first days of a month
const at = (iso) => { const d = parseDate(iso); return new Date(d.y, d.m, d.d); };
const near = (a, b) => Math.abs(a - b) <= Math.max(a, b) * 0.3;

// Map of line id -> count_date ('YYYY-MM-DD'): income lines paid up to 4
// days before the household's month starts, from a payer who usually pays
// in the first days of the month, when the month after has no payment of
// its own from that payer.
export function earlyIncome(txs, startDay = 1) {
  const out = new Map();
  const inc = (txs || []).filter((t) => t && t.id && t.type === 'income' && t.nature !== 'refund' && t.tx_date && String(t.description || '').trim() && Number(t.amount) > 0)
    .sort((a, b) => (a.tx_date < b.tx_date ? 1 : -1));
  const keyOf = (t) => (out.has(t.id) ? periodKey(periodOf(out.get(t.id), startDay)) : periodKey(periodOf(t.tx_date, startDay)));
  const dayIn = (t) => (at(t.tx_date) - periodBounds(periodOf(t.tx_date, startDay), startDay).start) / DAY;
  // Newest first: a later early line is moved before an earlier one is checked.
  for (const t of inc) {
    const next = periodAdd(periodOf(t.tx_date, startDay), 1);
    const b = periodBounds(next, startDay);
    const before = Math.round((b.start - at(t.tx_date)) / DAY);
    if (before < 1 || before > EARLY) continue;
    const same = inc.filter((o) => o !== t && samePayeeStrict(o.description, t.description));
    if (!same.some((o) => dayIn(o) < USUAL)) continue;
    if (same.some((o) => keyOf(o) === periodKey(next) && near(Number(o.amount), Number(t.amount)))) continue;
    out.set(t.id, b.from);
  }
  return out;
}

// The lines, with count_date on the early ones (the rest as they are).
export function withPayday(txs, startDay = 1) {
  const early = earlyIncome(txs, startDay);
  return early.size ? txs.map((t) => (early.has(t.id) ? { ...t, count_date: early.get(t.id) } : t)) : txs;
}

// The date a line is counted by.
export const countDate = (t) => t.count_date || t.tx_date;

// The day the household's main salary comes in, to offer "start the month on
// that day": the income payer with the most money over the last 3 full
// months, paid in at least 2 of them; the middle of its days. Only a day
// from 5 to 28 (around the 1st, the calendar month already fits). null
// otherwise.
export function salaryDay(txs, today = new Date()) {
  const from = new Date(today.getFullYear(), today.getMonth() - 3, 1);
  const to = new Date(today.getFullYear(), today.getMonth(), 1);
  const inc = (txs || []).filter((t) => t.type === 'income' && t.nature !== 'refund' && String(t.description || '').trim() && Number(t.amount) > 0)
    .filter((t) => { const d = at(t.tx_date); return d >= from && d < to; });
  const groups = [];
  for (const t of inc) {
    const g = groups.find((x) => samePayeeStrict(x.desc, t.description));
    if (g) { g.lines.push(t); g.total += Number(t.amount); } else groups.push({ desc: t.description, lines: [t], total: Number(t.amount) });
  }
  const main = groups.filter((g) => new Set(g.lines.map((t) => String(t.tx_date).slice(0, 7))).size >= 2).sort((a, b) => b.total - a.total)[0];
  if (!main) return null;
  const days = main.lines.map((t) => parseDate(t.tx_date).d).sort((a, b) => a - b);
  const d = days[Math.floor(days.length / 2)];
  return d >= 5 && d <= 28 ? d : null;
}

// The household's budget month. Many families count the month from a day of
// their own (the day the credit card is charged, or the salary comes in):
// with start day 10, "this month" is 10.11 to 9.12. Start day 1 is the
// calendar month, so every function here gives the calendar answer for it.
// A period is named by the month it starts in: { y, m } (m from 0).
// No DOM, no network.

import { parseDate, isoDate } from './money.js';

const dim = (y, m) => new Date(y, m + 1, 0).getDate();

// A start day the app can use: a whole number from 1 to 28, else 1.
export function startDayOf(v) {
  const n = Math.round(Number(v));
  return n >= 1 && n <= 28 ? n : 1;
}

// The period a date (an ISO 'YYYY-MM-DD' string or a Date) belongs to.
export function periodOf(date, startDay = 1) {
  const d = typeof date === 'string' ? parseDate(date) : { y: date.getFullYear(), m: date.getMonth(), d: date.getDate() };
  if (d.d >= startDay) return { y: d.y, m: d.m };
  const p = new Date(d.y, d.m - 1, 1);
  return { y: p.getFullYear(), m: p.getMonth() };
}

// A number that grows by one each period: to compare and step periods.
export const periodKey = ({ y, m }) => y * 12 + m;
export function periodAdd({ y, m }, k) {
  const p = new Date(y, m + k, 1);
  return { y: p.getFullYear(), m: p.getMonth() };
}

// First day of the period, the day after its last day, and its length.
export function periodBounds({ y, m }, startDay = 1) {
  const start = new Date(y, m, Math.min(startDay, dim(y, m)));
  const n = periodAdd({ y, m }, 1);
  const end = new Date(n.y, n.m, Math.min(startDay, dim(n.y, n.m)));
  return { start, end, days: Math.round((end - start) / 86400000), from: isoDate(start), until: isoDate(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1)) };
}

// Which day of its period `today` is (the first day is 1), and how many days the period has.
export function dayOfPeriod(today, startDay = 1) {
  const b = periodBounds(periodOf(today, startDay), startDay);
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return { day: Math.round((t - b.start) / 86400000) + 1, days: b.days };
}

// The date in period p that falls on day-of-month `d` (a payment that comes
// "on the 5th" falls in the second calendar month of a 10-to-9 period).
export function dateInPeriod({ y, m }, d, startDay = 1) {
  const mo = d >= startDay ? { y, m } : periodAdd({ y, m }, 1);
  return new Date(mo.y, mo.m, Math.min(d, dim(mo.y, mo.m)));
}

// How much of a transaction belongs to period p. Like monthShare: a line
// marked spread='year' is split over 12 periods starting with its own.
export function periodShare(tx, p, startDay = 1) {
  const amount = Number(tx.amount) || 0;
  const diff = periodKey(p) - periodKey(periodOf(tx.count_date || tx.tx_date, startDay));
  if (tx.spread === 'year') return diff >= 0 && diff < 12 ? amount / 12 : 0;
  return diff === 0 ? amount : 0;
}

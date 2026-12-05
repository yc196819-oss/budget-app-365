// Budget and goal suggestions from the household's own numbers. Pure.
// Nothing here is a national average or a rule of thumb about other
// families: only what this household really spent and kept.

import { categoryRows, monthShare } from './money.js';
import { periodOf, dayOfPeriod, periodShare } from './period.js';

const roundTo = (n, step) => Math.round(n / step) * step;

// The last `n` whole months before today that have any expense at all (a
// month before the first upload would pull every average down).
// startDay: the household's months (period.js); each then carries s.
export function pastMonths(txs, today, n = 3, startDay = 1) {
  const out = [];
  const cur = periodOf(today, startDay);
  for (let back = 1; back <= 12 && out.length < n; back++) {
    const d = new Date(cur.y, cur.m - back, 1);
    const mo = startDay > 1 ? { y: d.getFullYear(), m: d.getMonth(), s: startDay } : { y: d.getFullYear(), m: d.getMonth() };
    if (txs.some((t) => t.type !== 'income' && monthShare(t, mo) > 0)) out.push(mo);
  }
  return out;
}

// Per top category: the monthly average over those months, and the total.
// byFixed: the part of each average that is fixed payments (rent, a loan).
export function averages({ txs, categories, today, n = 3, startDay = 1 }) {
  const months = pastMonths(txs, today, n, startDay);
  const byCat = new Map();
  const byFixed = new Map();
  if (!months.length) return { months, byCat, byFixed, total: 0 };
  for (const r of categoryRows(txs, categories, [], months)) {
    if (r.id) byCat.set(r.id, r.spent / months.length);
  }
  for (const r of categoryRows(txs.filter((t) => t.nature === 'fixed'), categories, [], months)) {
    if (r.id && r.spent > 0) byFixed.set(r.id, r.spent / months.length);
  }
  const total = [...byCat.values()].reduce((s, v) => s + v, 0);
  return { months, byCat, byFixed, total };
}

// A budget a little under what is really spent: the average less 5%,
// rounded to ₪50 (₪10 under ₪200). Never 0 for a category with spending.
// fixed: the fixed payments in that average. They are not cut (the rent
// will not be 5% less), so the budget is never under them.
export function suggestBudget(avg, cut = 0.05, fixed = 0) {
  const a = Number(avg) || 0;
  const f = Math.min(Math.max(0, Number(fixed) || 0), a);
  const v = f + (a - f) * (1 - cut);
  if (v <= 0) return 0;
  const step = v < 200 ? 10 : 50;
  const r = Math.max(10, roundTo(v, step));
  return r < f ? Math.ceil(f / step) * step : r;
}

// How far into the month today is, 0..1 (startDay: the day the household's month starts).
export function monthPace(today, startDay = 1) {
  const { day, days } = dayOfPeriod(today, startDay);
  return Math.min(1, day / days);
}

// Where the month stands against the budgets that are set: spent, planned,
// where they "should" be by today, and the category furthest over its pace.
export function paceOf({ txs, categories, budgets, today, startDay = 1 }) {
  const mo = periodOf(today, startDay);
  const pace = monthPace(today, startDay);
  const share = (t, p) => periodShare(t, p, startDay);
  const rows = categoryRows(txs, categories, budgets, [mo], share).filter((r) => r.id && r.budget > 0);
  // A fixed payment (the mortgage on the 15th) is paid in full on its day:
  // it is not "ahead of the pace", only what is left of the budget is spread.
  const fixedOf = new Map(categoryRows(txs.filter((t) => t.nature === 'fixed'), categories, [], [mo], share).map((r) => [r.id, r.spent]));
  const planned = rows.reduce((s, r) => s + r.budget, 0);
  const spent = rows.reduce((s, r) => s + r.spent, 0);
  let worst = null;
  let expected = 0;
  for (const r of rows) {
    const fixed = Math.min(fixedOf.get(r.id) || 0, r.budget);
    const due = fixed + (r.budget - fixed) * pace;
    expected += due;
    const ahead = r.spent - due;
    if (ahead > 0 && (!worst || ahead > worst.ahead)) worst = { id: r.id, name: r.name, ahead };
  }
  const state = !planned ? 'none' : spent > planned ? 'over' : spent > expected * 1.1 ? 'ahead' : 'ok';
  return { pace, planned, spent, expected, state, worst };
}

// What was left at the end of a month, on average: income less expenses,
// over the same months as the averages. null without income lines.
export function averageLeft(txs, months) {
  if (!months.length) return null;
  let income = 0;
  let spent = 0;
  for (const t of txs) {
    const v = months.reduce((s, mo) => s + monthShare(t, mo), 0);
    if (!v) continue;
    if (t.type === 'income') income += v; else spent += v;
  }
  if (!income) return null;
  return (income - spent) / months.length;
}

// Whole months from today until a goal's date (at least 1).
export function monthsUntil(dateIso, today) {
  const [y, m] = String(dateIso).split('-').map(Number);
  return Math.max(1, (y - today.getFullYear()) * 12 + (m - 1 - today.getMonth()));
}

// How much to put aside each month to reach a goal in time.
export function monthlyFor({ target, saved = 0, date, today }) {
  const left = Math.max(0, (Number(target) || 0) - (Number(saved) || 0));
  if (!left || !date) return 0;
  return Math.ceil(left / monthsUntil(date, today) / 10) * 10;
}

// An emergency fund: three months of this household's own expenses.
export function emergencyTarget(totalAvg) {
  return totalAvg > 0 ? roundTo(totalAvg * 3, 100) : 0;
}

// A date `months` from today, on the first of that month.
export function dateIn(months, today) {
  const d = new Date(today.getFullYear(), today.getMonth() + months, 1);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01';
}

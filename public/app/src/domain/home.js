// Pure logic for the Home screen: this month's budget and pace, a forecast
// for the end of the month, what is coming up, cash in the bank and what
// needs attention. No DOM, no network.

import { transferPairs } from './transfers.js';
import { linesToAsk } from './moves.js';
import { isoDate, parseDate, sameMerchant, merchantKey, categoryRows, totalsFor } from './money.js';
import { bestDuplicate, isCardCharge, samePayee, installmentOf } from './statement.js';
import { coverage } from './recurring.js';
import { LOAN, MORTGAGE } from './loanWords.js';
import { subsToShow, knownKey, renewKey, lateKey } from './subs.js';
import { loanQuestion } from './loanAsk.js';
import { money } from './format.js';
import { priceRises } from './rises.js';
import { periodOf, periodKey, periodAdd, periodBounds, dayOfPeriod, dateInPeriod, periodShare } from './period.js';

export function daysInMonth(y, m) {
  return new Date(y, m + 1, 0).getDate();
}

const isExpense = (t) => t.type !== 'income';
const sum = (list, f = (x) => x) => list.reduce((s, x) => s + f(x), 0);
const dm = (iso) => { const d = parseDate(iso); return d.d + '.' + (d.m + 1); };

// The same recurring line: same merchant, or, for lines without a usable
// description, the same category.
function sameLine(a, b) {
  if (a.type !== b.type) return false;
  if (merchantKey(a.description) && merchantKey(b.description)) return sameMerchant(a.description, b.description);
  return !!a.category_id && a.category_id === b.category_id;
}

// Fixed lines of last month that have not shown up yet this month: they are
// expected on the same day of the month. startDay: the day the household's
// month starts (1 = the calendar month; see period.js).
export function expectedFixed(txs, today, startDay = 1) {
  const cur = periodOf(today, startDay);
  const inP = (t, p) => periodKey(periodOf(t.count_date || t.tx_date, startDay)) === periodKey(p);
  const prev = txs.filter((t) => t.nature === 'fixed' && t.spread !== 'year' && inP(t, periodAdd(cur, -1)));
  const now = txs.filter((t) => inP(t, cur));
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const out = [];
  // Tracks of a loan or a mortgage: each is a charge of its own, matched one
  // to one with this month's (one that came does not stand for the other).
  const pool = now.filter((t) => LOAN.test(t.description));
  for (const t of prev) {
    // The last payment of a purchase in installments: nothing comes after it.
    const inst = installmentOf(t.description);
    if (inst && inst.n >= inst.of) continue;
    if (LOAN.test(t.description)) {
      const i = pool.findIndex((n) => sameLine(n, t) && Math.abs(Number(n.amount) - Number(t.amount)) <= Number(t.amount) * 0.15);
      if (i >= 0) { pool.splice(i, 1); continue; }
    } else {
      if (now.some((n) => sameLine(n, t))) continue;
      if (out.some((o) => sameLine(o, t))) continue;
    }
    const on = dateInPeriod(cur, parseDate(t.tx_date).d, startDay);
    // A payment whose day already passed may just be late; still expected this month.
    out.push({ date: isoDate(on < t0 ? t0 : on), day: on.getDate(), description: t.description, category_id: t.category_id, amount: Number(t.amount) || 0, type: t.type, late: on < t0 });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

// Words that say what kind of payment a line is, not who gets it.
const KIND_WORDS = new Set(['העברה', 'העברת', 'תשלום', 'תשלומים', 'הוראת', 'קבע', 'מעשרות', 'מעשר', 'תרומה', 'תרומות', 'חיוב', 'זיכוי', 'בעמ', 'חברת', 'חברה', 'בית', 'של', 'עבור', 'משיכת', 'מזומן', 'משכורת', 'משכורות', 'שכר', 'קצבת', 'קצבה']);
const sk = (w) => w.replace(/[וי]/g, '');
// Kept per description, like merchantKey (asked again and again per pair).
const PAYEE_WORDS = new Map();
function payeeWords(d) {
  const s = String(d || '');
  let w = PAYEE_WORDS.get(s);
  if (w === undefined) {
    w = Object.freeze(payeeWordsOf(s));
    if (PAYEE_WORDS.size > 20000) PAYEE_WORDS.clear();
    PAYEE_WORDS.set(s, w);
  }
  return w;
}
function payeeWordsOf(d) {
  return String(d || '').replace(/["'׳״]/g, '').replace(/[^\u05D0-\u05EAa-zA-Z ]/g, ' ').trim().split(/\s+/)
    .map((w) => (w.length > 3 && w[0] === 'ל' ? w.slice(1) : w))
    .filter((w) => w.length >= 3 && !KIND_WORDS.has(w));
}
// Two lines to the same payee: a word that names who gets the money is the
// same ("דייויס" / "דיוויס לטיפולים"), not only the kind of payment
// ("העברה לנועה" / "העברה לדני" are two payees). A line with only kind
// words falls back to samePayee.
export function samePayeeStrict(a, b) {
  const A = payeeWords(a), B = payeeWords(b);
  if (!A.length || !B.length) return samePayee(a, b);
  return A.some((x) => B.some((y) => sk(x).length >= 2 && sk(x) === sk(y)));
}

// Big payments that came every month lately (in at least 2 of the last 3
// full months, about the same sum, in the same category) and not yet this
// month: rent, a loan, a monthly donation written by hand. Not only lines
// marked "fixed": many families never mark them. Each: { category_id,
// description, amount, day }.
export function recurringComing(txs, today, { min = 300, skip = [], startDay = 1 } = {}) {
  const now = periodKey(periodOf(today, startDay));
  const months = [1, 2, 3].map((k) => now - k);
  const near = (a, b) => Math.abs(a - b) <= Math.max(a, b) * 0.12;
  const byCat = new Map();
  for (const t of txs) {
    if (!isExpense(t) || !t.category_id || t.spread === 'year' || !(Number(t.amount) >= min)) continue;
    const d = parseDate(t.tx_date);
    const k = periodKey(periodOf(t.tx_date, startDay));
    if (!months.includes(k) && k !== now) continue;
    if (!byCat.has(t.category_id)) byCat.set(t.category_id, []);
    byCat.get(t.category_id).push({ t, k, a: Number(t.amount), day: d.d });
  }
  const out = [];
  const covered = coverage(txs);
  for (const [cat, list] of byCat) {
    const past = list.filter((x) => x.k !== now).sort((p, q) => q.k - p.k);
    const used = new Set();
    for (const x of past) {
      if (used.has(x)) continue;
      // The same payee too (a vacation in one month and a car rental in the
      // next are not one monthly payment); a line without a description can
      // still be the rent written by hand.
      const payee = (o) => !String(o.t.description || '').trim() || !String(x.t.description || '').trim() || samePayeeStrict(o.t.description, x.t.description);
      // And about the same day of the month: a payment has its day; a big
      // shopping trip on the 14th and on the 27th is not one.
      const sameDay = (o) => { const d = Math.abs(o.day - x.day); return Math.min(d, 31 - d) <= 7; };
      const group = past.filter((o) => !used.has(o) && near(o.a, x.a) && payee(o) && sameDay(o));
      const inMonths = new Set(group.map((o) => o.k));
      group.forEach((o) => used.add(o));
      // Once a month (many purchases of the same sum, like the supermarket, are not a monthly payment).
      if (inMonths.size < 2 || group.length > inMonths.size) continue;
      // Missing from a full month whose lines are here: it stopped (the last
      // month), or it comes every two months (the one between).
      const gone = (k) => {
        const p = periodAdd(periodOf(today, startDay), k - now);
        return !inMonths.has(k) && covered(x.t, isoDate(dateInPeriod(p, x.day, startDay)), periodBounds(p, startDay).until);
      };
      if (gone(now - 1) || (inMonths.has(now - 3) && gone(now - 2))) continue;
      const amounts = group.map((o) => o.a).sort((p, q) => p - q);
      const amount = amounts[Math.floor(amounts.length / 2)];
      // Already here this month (about the same sum, same category and payee:
      // two kindergartens of the same price are two payments), or already
      // expected as a fixed line.
      if (list.some((o) => o.k === now && near(o.a, amount) && payee(o))) continue;
      if (skip.some((f) => f.category_id === cat && near(Number(f.amount) || 0, amount))) continue;
      const days = group.map((o) => o.day).sort((p, q) => p - q);
      out.push({ category_id: cat, description: x.t.description || '', amount, day: days[Math.floor(days.length / 2)] });
    }
  }
  return out.sort((p, q) => q.amount - p.amount);
}

// The 3 full months (periods) before this one.
const lastThree = (today, startDay) => { const cur = periodOf(today, startDay); return [3, 2, 1].map((k) => periodAdd(cur, -k)); };

// Average spending of the last 3 full months, everything.
function avgMonthExpense(txs, today, startDay = 1) {
  const vals = lastThree(today, startDay).map((mo) => sum(txs.filter(isExpense), (t) => periodShare(t, mo, startDay))).filter((v) => v > 0);
  return vals.length ? sum(vals) / vals.length : 0;
}

// Average variable spending of the last 3 full months (before this one).
function avgVariable(txs, today, startDay = 1) {
  const vals = lastThree(today, startDay).map((mo) => sum(txs.filter((t) => isExpense(t) && t.nature !== 'fixed'), (t) => periodShare(t, mo, startDay)));
  const used = vals.filter((v) => v > 0);
  return used.length ? sum(used) / used.length : 0;
}

// Bank accounts whose lines stopped: a line in the last 60 days, and none in
// the last 14 (a current account has lines every week or two). Its month is
// missing what went out since. Accounts only for card charges are left out
// (their lines are the card charges, not counted anyway). Each: { account,
// name, last: 'YYYY-MM-DD' }, the oldest first.
export function staleAccounts(txs, accounts, today) {
  const ago = (n) => isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - n));
  const out = [];
  for (const a of accounts || []) {
    if (!a || !a.id || a.cards_only) continue;
    const last = txs.reduce((d, t) => (t.account_id === a.id && !t.card_id && t.tx_date > d ? t.tx_date : d), '');
    if (last && last >= ago(60) && last <= ago(14)) out.push({ account: a, name: a.name || a.bank_name || 'חשבון הבנק', last });
  }
  return out.sort((p, q) => (p.last < q.last ? -1 : 1));
}

// smart: also count the big monthly payments that have not come yet this
// month (recurringComing) as already spoken for, and say when the month's
// lines look missing (the statement not uploaded yet).
// startDay: the day the household's month starts (period.js); with 10, "this
// month" on 1.12 is 10.11 to 9.12.
// accounts (smart): the household's bank accounts, to say which one has no
// lines lately (its statement not uploaded): see staleAccounts.
export function monthPlan({ txs, budgets, today, smart = false, startDay = 1, accounts = [] }) {
  const mo = periodOf(today, startDay);
  const { day, days: dim } = dayOfPeriod(today, startDay);
  const share = (t) => periodShare(t, mo, startDay);
  const exp = txs.filter(isExpense);
  const spent = sum(exp, share);
  const variableSpent = sum(exp.filter((t) => t.nature !== 'fixed'), share);
  const incomeSoFar = sum(txs.filter((t) => t.type === 'income'), share);
  const budget = sum(budgets, (b) => Number(b.monthly_amount) || 0);
  const coming = expectedFixed(txs, today, startDay);
  const fixedExpenseLeft = sum(coming.filter(isExpense), (t) => t.amount);
  const fixedIncomeLeft = sum(coming.filter((t) => t.type === 'income'), (t) => t.amount);

  // Pace of variable spending, leaning on the last 3 months early in the
  // month when a few days say little.
  const avg = avgVariable(txs, today, startDay);
  const w = day / dim;
  const pace = (variableSpent / day) * dim;
  const variableProjected = Math.max(variableSpent, avg > 0 ? w * pace + (1 - w) * avg : pace);
  // Still coming this month: fixed lines, and (smart) the big monthly payments.
  const recurring = smart ? recurringComing(txs, today, { skip: coming.filter(isExpense), startDay }) : [];
  const recurringLeft = sum(recurring, (t) => t.amount);
  // (A monthly payment still to come is not variable spending: not counted twice.)
  const projectedExpense = spent + fixedExpenseLeft + recurringLeft + Math.max(0, variableProjected - variableSpent - recurringLeft);
  const projectedIncome = incomeSoFar + fixedIncomeLeft;

  const remaining = budget - spent - (smart ? fixedExpenseLeft + recurringLeft : 0);
  const daysLeft = dim - day + 1;
  // The month looks missing its lines: a week and more in, and less than a
  // third of what usually goes out by this day of the month.
  const usual = avgMonthExpense(txs, today, startDay);
  const stale = smart && day >= 8 ? staleAccounts(txs, accounts, today) : [];
  const looksPartial = smart && (stale.length > 0 || (day >= 8 && usual > 0 && spent < usual * (day / dim) * 0.33));
  const lastLine = smart ? exp.reduce((d, t) => (share(t) > 0 && t.spread !== 'year' && t.tx_date > d ? t.tx_date : d), '') : '';
  return {
    smart,
    recurring,
    recurringLeft,
    committedLeft: smart ? fixedExpenseLeft + recurringLeft : 0,
    looksPartial,
    stale,
    lastLine: lastLine || null,
    month: mo,
    startDay,
    // From and until (ISO dates), to say which days "this month" is.
    from: periodBounds(mo, startDay).from,
    until: periodBounds(mo, startDay).until,
    budget,
    hasBudget: budget > 0,
    spent,
    variableSpent,
    remaining,
    daysLeft,
    perDayLeft: budget > 0 ? Math.max(0, remaining - (smart ? 0 : fixedExpenseLeft)) / daysLeft : 0,
    // What fits in the next 7 days (today included) to end the month within
    // the budget: the daily amount times 7. Null when a week or less is left
    // (then it is just "left to spend") or nothing is left.
    weekLeft: budget > 0 && daysLeft > 7 && remaining > 0 ? Math.round((Math.max(0, remaining - (smart ? 0 : fixedExpenseLeft)) / daysLeft) * 7) : null,
    spentPct: budget > 0 ? Math.min(100, Math.round((spent / budget) * 100)) : 0,
    dayPct: Math.round((day / dim) * 100),
    avgVariable: avg,
    incomeSoFar,
    fixedExpenseLeft,
    fixedIncomeLeft,
    projectedExpense,
    projectedIncome,
    projectedEnd: projectedIncome - projectedExpense,
    // Without income data the end-of-month number means nothing.
    canForecast: projectedIncome > 0
  };
}

// ── cards and cash ─────────────────────────────────────────────────────

function billingDate(y, m, billingDay) {
  return new Date(y, m, Math.min(billingDay, daysInMonth(y, m)));
}

// Card purchases are charged on the card's billing day for the cycle
// before it. What is not charged yet: purchases from the start of the month
// of the last billing date that already passed (an estimate).
// said: card charges the household told the advisor (card_pending rows).
// The latest amount said for this card since its last billing day counts
// when it is more than the card's transactions show (the statement is not
// uploaded yet); after the billing day it counts for nothing.
export function cardCycle(card, txs, today, said = []) {
  const day = Number(card.billing_day) || 10;
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let last = billingDate(today.getFullYear(), today.getMonth(), day);
  if (last > t0) last = billingDate(today.getFullYear(), today.getMonth() - 1, day);
  let next = billingDate(today.getFullYear(), today.getMonth(), day);
  if (next < t0) next = billingDate(today.getFullYear(), today.getMonth() + 1, day);
  const since = isoDate(new Date(last.getFullYear(), last.getMonth(), 1));
  const nextCycleEnd = isoDate(new Date(next.getFullYear(), next.getMonth(), 0));
  const mine = txs.filter((t) => t.card_id === card.id && isExpense(t) && t.tx_date >= since);
  const fromTxs = sum(mine, (t) => Number(t.amount) || 0);
  const told = (said || []).filter((p) => p.card_id === card.id && String(p.said_at || '').slice(0, 10) >= isoDate(last)).sort((a, b) => (a.said_at < b.said_at ? 1 : -1))[0] || null;
  const toldAmount = told ? Number(told.amount) || 0 : 0;
  return {
    id: card.id,
    name: card.name,
    last: isoDate(last),
    next: isoDate(next),
    daysSinceLast: Math.round((t0 - last) / 86400000),
    pending: Math.max(fromTxs, toldAmount),
    fromTxs,
    told: toldAmount > fromTxs ? { amount: toldAmount, at: told.said_at } : null,
    // What the next charge will be: the purchases of the month before it.
    nextAmount: sum(mine.filter((t) => t.tx_date <= nextCycleEnd), (t) => Number(t.amount) || 0)
  };
}

// A charge told without its card: counted too (the money will go), for 35
// days, until it is attached to a card.
export function unassignedCharges(said = [], today) {
  const from = isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 35));
  return (said || []).filter((p) => !p.card_id && String(p.said_at || '').slice(0, 10) >= from);
}

// What moved in an account after its balance was typed in: the account's
// own lines dated after that day (income in, expenses out), and a card
// charged from it since then whose charge line is not uploaded yet (the
// purchases of the month before the billing day). The balance plus moved
// is the estimate of the balance today.
function movedSince(a, linked, txs, today) {
  const upd = String(a.balance_updated_at || '').slice(0, 10);
  if (!upd) return { net: 0, charged: 0 };
  const lines = txs.filter((t) => t.account_id === a.id && !t.card_id && t.tx_date > upd && t.tx_date <= isoDate(today));
  const net = sum(lines, (t) => (t.type === 'income' ? 1 : -1) * (Number(t.amount) || 0));
  let charged = 0;
  for (const c of linked) {
    const cyc = cardCycle(c, txs, today);
    if (cyc.last <= upd) continue;
    const [ly, lm, ld] = cyc.last.split('-').map(Number);
    const near = (t) => Math.abs((new Date(ly, lm - 1, ld) - parseDateObj(t.tx_date)) / 86400000) <= 4;
    if (lines.some((t) => t.type !== 'income' && isCardCharge(t) && near(t))) continue;
    const from = isoDate(new Date(ly, lm - 2, 1)), to = isoDate(new Date(ly, lm - 1, 0));
    charged += sum(txs.filter((t) => t.card_id === c.id && isExpense(t) && t.tx_date >= from && t.tx_date <= to), (t) => Number(t.amount) || 0);
  }
  return { net, charged };
}
const parseDateObj = (iso) => { const d = parseDate(iso); return new Date(d.y, d.m, d.d); };

export function cashNow(accounts, cards, txs, today, said = []) {
  const withBalance = accounts.filter((a) => a.balance !== null && a.balance !== undefined && a.balance !== '');
  if (!withBalance.length) return { known: false };
  const typed = sum(withBalance, (a) => Number(a.balance) || 0);
  const ids = new Set(withBalance.map((a) => a.id));
  // Cards that are not linked to any account are assumed to be paid from these accounts.
  const linked = cards.filter((c) => !c.bank_account_id || ids.has(c.bank_account_id));
  // A balance typed in days ago: what moved in the account since then.
  let since = 0;
  withBalance.forEach((a, i) => {
    const mine = linked.filter((c) => c.bank_account_id === a.id || (!c.bank_account_id && i === 0));
    const m = movedSince(a, mine, txs, today);
    since += m.net - m.charged;
  });
  since = Math.round(since * 100) / 100;
  const balance = typed + since;
  const cycles = linked.map((c) => cardCycle(c, txs, today, said));
  const loose = sum(unassignedCharges(said, today), (p) => Number(p.amount) || 0);
  const pending = sum(cycles, (c) => c.pending) + loose;
  // Bought already but not in the lines yet (told to the advisor): the
  // forecast must not expect this money to be spent again this month.
  const toldExtra = sum(cycles, (c) => (c.told ? c.told.amount - c.fromTxs : 0)) + loose;
  const updated = withBalance.map((a) => a.balance_updated_at).filter(Boolean).sort()[0] || null;
  return { known: true, balance, typed, since, pending, toldExtra, free: balance - pending, updatedAt: updated };
}

// ── upcoming and attention ─────────────────────────────────────────────

// Fixed lines due in the next `days` days. Each fixed line comes again a
// month after the last time it came, also when that is next month (on
// 25.11 the rent of 1.12 is due in a week). A line whose day passed without
// it is late: shown today, for up to a month, then taken as stopped.
export function fixedDue(txs, today, days = 14) {
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const until = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + days);
  const lastOf = [];
  const fixed = txs.filter((t) => t.nature === 'fixed' && t.spread !== 'year' && t.tx_date <= isoDate(t0)).sort((a, b) => (a.tx_date < b.tx_date ? 1 : -1));
  for (const t of fixed) if (!lastOf.some((o) => sameLine(o, t))) lastOf.push(t);
  const out = [];
  for (const t of lastOf) {
    const d = parseDate(t.tx_date);
    const on = new Date(d.y, d.m + 1, Math.min(d.d, daysInMonth(d.y + Math.floor((d.m + 1) / 12), (d.m + 1) % 12)));
    if (on > until || (t0 - on) / 86400000 > 31) continue;
    const late = on < t0;
    out.push({ date: isoDate(late ? t0 : on), day: on.getDate(), description: t.description, category_id: t.category_id, amount: Number(t.amount) || 0, type: t.type, late });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function upcoming({ txs, cards, today, days = 14 }) {
  const from = isoDate(today);
  const until = isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days));
  const items = fixedDue(txs, today, days)
    .map((t) => ({ date: t.date, label: dm(t.date), title: t.description, detail: t.type === 'income' ? 'הכנסה קבועה' : 'הוצאה קבועה', amount: t.type === 'income' ? t.amount : -t.amount }));
  for (const c of cards) {
    const cyc = cardCycle(c, txs, today);
    if (cyc.next < from || cyc.next > until) continue;
    items.push({ date: cyc.next, label: dm(cyc.next), title: c.name, detail: 'חיוב אשראי', amount: cyc.nextAmount ? -cyc.nextAmount : null });
  }
  return items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// Months before this one that ended in the red, counted back from last month.
// startDay: the household's months (period.js), as everywhere else.
export function minusStreak(txs, today, startDay = 1) {
  let n = 0;
  const cur = periodOf(today, startDay);
  for (let i = 1; i <= 12; i++) {
    const p = periodAdd(cur, -i);
    const mo = startDay > 1 ? { ...p, s: startDay } : p;
    const tot = totalsFor(txs, [mo]);
    if (tot.income === 0 && tot.expense === 0) break;
    if (tot.net < 0) n++; else break;
  }
  return n;
}

// Pairs of lines from the last 45 days that look like the same payment.
export function suspectedDuplicates(txs, today) {
  const since = isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 45));
  const recent = txs.filter((t) => t.tx_date >= since && isExpense(t)).sort((a, b) => (a.tx_date < b.tx_date ? -1 : 1));
  const out = [];
  for (let i = 0; i < recent.length; i++) {
    const t = recent[i];
    const hit = bestDuplicate({ ...t, date: t.tx_date, amount: Number(t.amount), type: t.type || 'expense' }, recent.slice(0, i));
    if (hit && hit.score >= 85) out.push({ tx: t, of: hit.tx });
  }
  return out;
}

const MONTH_WORDS = ['חודש אחד', 'חודשיים', '3 חודשים', '4 חודשים', '5 חודשים', '6 חודשים'];

// At most `limit` items, most important first. Each has an action:
// { to: 'money-cats' | 'money' | 'plans' | 'import' | 'tx', id? }
// A credit card's monthly charge from the bank statement, in a month whose
// card purchases are also here: the same money counted twice. Pure.
// Card purchases are lines tied to a card, marked as paid by credit, or
// imported from another file that is not itself a bank statement (a file
// holding a card's monthly charge is one). Many people save a card's
// statement without choosing the card, so the card alone is not enough.
export function doubleCardCharges(txs) {
  const bankFiles = new Set(txs.filter((t) => t.import_id && !t.card_id && isCardCharge(t)).map((t) => t.import_id));
  const month = (t) => String(t.tx_date).slice(0, 7);
  // The charge pays the previous month's purchases (or the same month's).
  const prev = (k) => { const [y, m] = k.split('-').map(Number); const d = new Date(Date.UTC(y, m - 2, 1)); return d.toISOString().slice(0, 7); };
  const charges = txs.filter((t) => !t.card_id && isCardCharge(t));
  const cardLike = (t, charge) => t.type !== 'income' && t !== charge && !isCardCharge(t)
    && (t.card_id || t.payment_method === 'credit' || (t.import_id && t.import_id !== charge.import_id && !bankFiles.has(t.import_id)));
  return charges.filter((c) => {
    const k = month(c);
    const p = prev(k);
    let total = 0;
    for (const t of txs) { const m = month(t); if ((m === k || m === p) && cardLike(t, c)) total += Number(t.amount) || 0; }
    return total >= Number(c.amount) * 0.5;
  });
}

// The same two lines, whichever came first.
export const dupePair = (d) => [d.tx.id, d.of.id].sort().join('|');

export function attention({ txs, categories, budgets, cards, today, plan, limit = 3, dupeOk = new Set(), transferDays = 2, startDay = 1, loans = [], properties = [] }) {
  const items = [];
  // Counted twice: it changes every number in the app, so it comes first.
  const twice = doubleCardCharges(txs);
  if (twice.length) {
    const total = sum(twice, (t) => Number(t.amount) || 0);
    items.push({ kind: 'cardtwice', tone: 'danger', title: (twice.length === 1 ? 'חיוב כרטיס אשראי אחד נספר פעמיים' : twice.length + ' חיובי כרטיס אשראי נספרים פעמיים'),
      detail: 'החיוב החודשי של הכרטיס מהבנק (' + money(total) + ' בסך הכול), וגם כל הקניות שלו מהפירוט של הכרטיס. כדאי להשאיר רק את הקניות.',
      action: { label: 'להוריד את הכפילות', to: 'cardtwice', ids: twice.map((t) => t.id) } });
  }
  // Money moved between the household's own accounts, counted as spent and
  // as earned: asked about, never marked on its own.
  const no = new Set([...dupeOk].filter((k) => String(k).startsWith('t:')).map((k) => k.slice(2)));
  const moves = transferPairs(txs, { no, days: transferDays });
  if (moves.length) {
    const total = sum(moves, (p) => p.amount);
    items.push({ kind: 'transfer', tone: 'accent', title: moves.length === 1 ? 'העברה בין החשבונות שלכם?' : moves.length + ' העברות בין החשבונות שלכם?',
      detail: money(total) + (moves.length === 1 ? '' : ' בסך הכול') + ' יצאו מחשבון אחד שלכם ונכנסו לחשבון אחר שלכם. כרגע הם נספרים גם כהוצאה וגם כהכנסה.',
      action: { label: 'לבדוק', to: 'transfers' } });
  }
  // Money in from Bit, and money to or from an investment: asked, one at a
  // time, until the household says what it was.
  const asked = new Set([...dupeOk].filter((k) => String(k).startsWith('a:')).map((k) => k.slice(2)));
  const ask = linesToAsk(txs, { categories, no: asked, today });
  if (ask.bit.length) {
    const t = ask.bit[0];
    items.push({ kind: 'bit', tone: 'accent', title: money(t.amount) + ' נכנסו מביט. מה זה?', detail: (ask.bit.length > 1 ? 'ועוד ' + (ask.bit.length - 1) + ' כאלה. ' : '') + 'אם זה החזר על הוצאה, זו לא הכנסה. כרגע זה נספר כהכנסה.', action: { label: 'לבחור', to: 'ask', id: t.id, kind: 'bit' } });
  }
  if (ask.invest.length) {
    const t = ask.invest[0];
    const inn = t.type === 'income';
    items.push({ kind: 'invest', tone: 'accent', title: inn ? money(t.amount) + ' מהשקעה: משיכה או רווח?' : money(t.amount) + ' להשקעה: הפקדה?', detail: inn ? 'משיכה מההשקעה היא הכסף שלכם שעבר לבנק, לא הכנסה.' : 'הפקדה להשקעה היא כסף שלכם שעבר להשקעה, לא הוצאה.', action: { label: 'לבדוק', to: 'ask', id: t.id, kind: 'invest' } });
  }
  // The household's month (from its start day).
  const mo = periodOf(today, startDay);
  const share = (t, p) => periodShare(t, p, startDay);

  const streak = minusStreak(txs, today, startDay);
  if (streak >= 2) {
    items.push({ kind: 'streak', tone: 'danger', title: MONTH_WORDS[Math.min(streak, 6) - 1] + ' ברציפות במינוס', detail: plan.canForecast && plan.projectedEnd < 0 ? 'ובקצב הנוכחי גם החודש ייגמר במינוס של כ-' + money(-plan.projectedEnd) + '.' : 'כדאי לראות איפה אפשר לצמצם.', action: { label: 'לאן הלך הכסף', to: 'money-cats' } });
  } else if (plan.canForecast && plan.projectedEnd < 0) {
    items.push({ kind: 'pace', tone: 'danger', title: 'בקצב הזה החודש ייגמר במינוס', detail: 'של כ-' + money(-plan.projectedEnd) + ', לפי ההוצאות עד עכשיו והתשלומים הקבועים שעוד יגיעו.', action: { label: 'לאן הלך הכסף', to: 'money-cats' } });
  }

  for (const c of cards) {
    const cyc = cardCycle(c, txs, today);
    // The charge pays for the month before it: once that month's purchases
    // are in from the card's statement, there is nothing to ask for.
    const [ly, lm] = cyc.last.split('-').map(Number);
    const from = isoDate(new Date(ly, lm - 2, 1)), to = isoDate(new Date(ly, lm - 1, 0));
    const uploaded = txs.some((t) => t.card_id === c.id && t.source === 'import' && t.tx_date >= from && t.tx_date <= to);
    if (cyc.daysSinceLast <= 5 && !uploaded) {
      items.push({ kind: 'bill', tone: 'accent', title: c.name + ' ירד ב-' + dm(cyc.last), detail: 'העלו את הפירוט שלו, כדי שהחודש יראה את כל ההוצאות האמיתיות.', action: { label: 'להעלות פירוט', to: 'import' } });
    }
  }

  // Near the budget only by fixed payments (the mortgage is the housing
  // budget): nothing to watch, so not said. Over it still is.
  const fixedOf = new Map(categoryRows(txs.filter((t) => t.nature === 'fixed'), categories, [], [mo], share).map((r) => [r.id, r.spent]));
  const over = categoryRows(txs, categories, budgets, [mo], share).filter((r) => r.budget > 0 && r.spent >= r.budget * 0.9 && (r.over || r.spent - (fixedOf.get(r.id) || 0) > 0.5)).sort((a, b) => b.spent / b.budget - a.spent / a.budget);
  for (const r of over.slice(0, 2)) {
    items.push(r.over
      ? { kind: 'over', tone: 'danger', title: 'חריגה ב' + r.name, detail: 'הוצאתם ' + money(r.spent) + ' מתוך ' + money(r.budget) + ' שתוכננו לחודש.', action: { label: 'לפירוט', to: 'money-cats' } }
      : { kind: 'near', tone: 'warn', title: r.name + ': ' + Math.round((r.spent / r.budget) * 100) + '% מהתקציב', detail: 'נשארו ' + money(r.budget - r.spent) + ' עד סוף החודש.', action: { label: 'לפירוט', to: 'money-cats' } });
  }

  // A pair the household said is two real purchases is not asked about again.
  const dupes = suspectedDuplicates(txs, today).filter((d) => !dupeOk.has(dupePair(d)));
  if (dupes.length) {
    const d = dupes[dupes.length - 1];
    items.push({ kind: 'dupe', tone: 'warn', title: 'חיוב כפול ב' + d.tx.description + '?', detail: money(d.tx.amount) + ' ב-' + dm(d.of.tx_date) + ' ושוב ב-' + dm(d.tx.tx_date) + '.', action: { label: 'לבדוק', to: 'tx', id: d.tx.id }, second: { label: 'שתיהן נכונות, להשאיר', to: 'dupe-ok', key: dupePair(d) } });
  }

  // A recurring payment that got dearer (the household can say it knows).
  const rise = priceRises(txs, today).find((r) => !dupeOk.has(r.key));
  if (rise) {
    items.push({ kind: 'rise', tone: 'warn', rise, title: rise.name + ' התייקר', detail: 'מ-' + money(rise.from) + ' ל-' + money(rise.to) + ' בחודש, ' + money(rise.perYear) + ' יותר בשנה.',
      action: { label: 'לבדוק מה השתנה', to: 'tx', id: rise.tx.id }, second: { label: 'ידוע לי', to: 'dupe-ok', key: rise.key, toast: 'נשמר. לא נזכיר את ההתייקרות הזו שוב.' } });
  }

  const loose = txs.filter((t) => !t.category_id && share(t, mo) > 0);
  if (loose.length) {
    items.push({ kind: 'loose', tone: 'accent', title: loose.length === 1 ? 'תנועה אחת בלי קטגוריה' : loose.length + ' תנועות בלי קטגוריה', detail: 'בלי קטגוריה הן לא נספרות בתקציב של אף קטגוריה.', action: loose.length === 1 ? { label: 'לסווג', to: 'tx', id: loose[0].id } : { label: 'לסווג את כולן', to: 'sort' } });
  }
  const out = items.slice(0, limit);
  // A payment that looks like a loan or a mortgage: asked about, one at a time.
  // Second in line and on top of the limit: it is seen, and pushes nothing out.
  const debt = loanQuestion(txs, { categories, loans, properties, today, answers: dupeOk });
  if (debt) {
    const mortgage = MORTGAGE.test(debt.description);
    out.splice(1, 0, { kind: 'debt', tone: 'accent', debt, title: mortgage ? 'זו משכנתא?' : 'זו הלוואה?', detail: money(debt.amount) + ' יורדים כל חודש, כבר ' + (debt.months === 2 ? 'חודשיים' : debt.months + ' חודשים') + '.', action: { label: mortgage ? 'משכנתא' : 'הלוואה', to: 'debt', debt, as: mortgage ? 'mortgage' : 'loan' },
      second: { label: mortgage ? 'הלוואה' : 'משכנתא', to: 'debt', debt, as: mortgage ? 'loan' : 'mortgage' }, third: { label: 'משהו אחר', to: 'debt', debt, as: 'other' } });
    // Nothing in the line says a lender (a transfer to a person): no guess.
    if (!debt.lender) Object.assign(out[out.findIndex((a) => a.kind === 'debt')], { title: 'מה התשלום הזה?', action: { label: 'לבחור מה זה', to: 'debt', debt, as: 'what' }, second: { label: 'לא לשאול', to: 'debt-skip', debt }, third: null });
  }
  // A subscription: one card, on top of the limit too. One question at a
  // time: it waits while a loan is asked about, unless it is being charged
  // after it was cancelled.
  const s = subsToShow(txs, { answers: dupeOk, today })[0];
  if (s && (!debt || s.state === 'late')) out.splice(1, 0, subCard(s));
  return out;
}

const KNOWN_SUB = 'נשמר. לא נשאל על המנוי הזה שוב.';
function subCard(s) {
  const cancel = (label) => ({ label, to: 'sub', sub: s });
  const ok = (label, key, event, toast) => ({ label, to: 'sub-ok', key, event, toast });
  if (s.state === 'late') return { kind: 'sub', tone: 'danger', sub: s, title: 'ביטלתם, ועדיין מחייבים', detail: s.name + ' · ביטלתם ב-' + dm(s.cancelled), side: 'ירדו שוב ב-' + dm(s.line.tx_date), action: cancel('להודעה נוספת'), second: ok('זה בסדר', lateKey(s), 'sub_late_ok', 'נשמר. לא נזכיר את החיוב הזה שוב.') };
  if (s.state === 'renew') return { kind: 'sub', tone: 'warn', sub: s, title: 'מנוי שנתי מתחדש ' + (s.days === 0 ? 'היום' : s.days === 1 ? 'מחר' : 'בעוד ' + s.days + ' ימים'), detail: s.name + ' · ב-' + dm(s.next), side: 'לפי החיוב בשנה שעברה', action: ok('להשאיר', renewKey(s), 'sub_keep', 'נשמר. נזכיר שוב לפני החידוש הבא.'), second: cancel('רוצה לבטל') };
  // One charge so far: a month or a whole year, nobody knows yet.
  const side = s.monthly ? 'בחודש, ' + money(s.amount * 12) + ' בשנה' : s.amount < 150 ? 'אם זה כל חודש: ' + money(s.amount * 12) + ' בשנה' : 'חיוב ראשון, אולי לשנה שלמה';
  return { kind: 'sub', tone: 'accent', sub: s, title: 'מנוי חדש: ' + s.name, detail: 'חיוב ראשון ב-' + dm(s.first), side, action: ok('מוכר לי', knownKey(s), 'sub_known', KNOWN_SUB), second: cancel('רוצה לבטל') };
}

// The top categories of the month, for "where did the money go".
export function topCategories(txs, categories, budgets, today, n = 3, startDay = 1) {
  const rows = categoryRows(txs, categories, budgets, [periodOf(today, startDay)], (t, p) => periodShare(t, p, startDay)).filter((r) => r.spent > 0);
  const total = sum(rows, (r) => r.spent);
  return { total, rows: rows.slice(0, n).map((r) => ({ ...r, share: total ? Math.round((r.spent / total) * 100) : 0 })) };
}

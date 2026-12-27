// Pure logic for the advisor: the data summary sent with a question (the
// same shape the current app sends, so the server prompt understands it),
// parsing the reply, and conversation helpers. No DOM, no network.

import { parseBalance } from './balanceCard.js';
import { MONTH_NAMES, monthShare, monthsBack, merchantKey, monthName, monthSpan } from './money.js';
import { parseList } from './shopList.js';
import { monthPlan } from './home.js';
import { householdForecast, verdict } from './forecast.js';
import { openLoans, loanPlan } from './assets.js';
import { isCardCharge } from './statement.js';
import { cardLabel } from './cards.js';

const round = Math.round;
const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);

// The server asks the model to end with this marker and 2-3 follow-ups.
export const SUGG_MARK = '@@הצעות:';

export function parseReply(raw) {
  const s = String(raw || '');
  const [body, sugg] = s.split(SUGG_MARK);
  // Anything after another "@@" marker (e.g. the current app's fix commands) is not shown.
  const text = body.split('@@')[0].trim();
  const suggestions = sugg ? sugg.split('|').map((x) => x.replace(/@@.*$/s, '').trim()).filter(Boolean).slice(0, 3) : [];
  return { text, suggestions };
}

// What the advisor gets: six months of income and spending, categories with
// their trend, budgets against spending, goals, decisions the household
// already made (memories), the forecast and the screen the person is on.
export function buildSummary({ txs, categories, budgets, goals = [], installments = [], income = [], sharedDecisions = [], accounts = [], cards = [], cardPending = [], dupeOk = [], loans = [], investments = [], userId, userName, memories = [], today = new Date(), screen = 'home', monthStartDay = 1 }) {
  // The household's months (from the day its month starts).
  const months = monthsBack(today, 6, monthStartDay);
  const label = (mo) => (mo.s > 1 ? monthName(mo) + ' (' + monthSpan(mo) + ')' : MONTH_NAMES[mo.m] + ' ' + mo.y);
  const cur = months[months.length - 1];
  const exp = txs.filter((t) => t.type !== 'income');
  const roots = categories.filter((c) => !c.parent_id && c.kind !== 'income');
  const byParent = (id) => categories.filter((c) => c.parent_id === id);
  const inCat = (t, c) => t.category_id === c.id;
  const last6Months = months.map((mo) => {
    const income = sum(txs.filter((t) => t.type === 'income'), (t) => monthShare(t, mo));
    const expense = sum(exp, (t) => monthShare(t, mo));
    return { month: label(mo), income: round(income), expense: round(expense), balance: round(income - expense) };
  });
  const categorySpendingHistory = roots.map((c) => {
    const monthlyAmounts = months.map((mo) => ({ month: label(mo), amount: round(sum(exp.filter((t) => inCat(t, c)), (t) => monthShare(t, mo))) }));
    const total6Months = sum(monthlyAmounts, (x) => x.amount);
    if (total6Months <= 0) return null;
    // The average month: of the 5 full months (this month is not over yet).
    const full = monthlyAmounts.slice(0, -1);
    const subcategoriesThisMonth = byParent(c.id)
      .map((s) => ({ subcategory: s.name, amount: round(sum(exp.filter((t) => t.subcategory_id === s.id), (t) => monthShare(t, cur))) }))
      .filter((x) => x.amount > 0);
    return { category: c.name, monthlyAmounts, total6Months, avgMonthly: round(sum(full, (x) => x.amount) / full.length), subcategoriesThisMonth };
  }).filter(Boolean).sort((a, b) => b.total6Months - a.total6Months);
  const personalCategoryBreakdown = roots
    .map((c) => ({ category: c.name, amountThisMonth: round(sum(exp.filter((t) => inCat(t, c) && t.created_by === userId), (t) => monthShare(t, cur))) }))
    .filter((x) => x.amountThisMonth > 0)
    .sort((a, b) => b.amountThisMonth - a.amountThisMonth);
  const budgetsVsActual = budgets.map((b) => {
    const c = categories.find((x) => x.id === b.category_id);
    return c ? { category: c.name, monthlyBudget: Number(b.monthly_amount) || 0, spentSoFarThisMonth: round(sum(exp.filter((t) => inCat(t, c)), (t) => monthShare(t, cur))) } : null;
  }).filter(Boolean);
  const savingsGoals = goals.map((g) => ({ name: g.name, target: Number(g.target_amount) || 0, saved: Number(g.saved_amount) || 0, targetDate: g.target_date || null }));
  const plan = monthPlan({ txs, budgets, today, startDay: monthStartDay });
  // The very forecast Plans shows (same months, loans paid back, card
  // charges told, deposits to investments), so the numbers agree.
  const fc = householdForecast({ txs, goals, installments, loans, categories, budgets, income, accounts, cards, cardPending, monthStartDay, dupeOk }, today);
  const v = verdict(fc);
  const detail = spendingDetail({ txs, categories, today });
  const year = yearTotals({ txs, categories, today, startDay: monthStartDay });
  return {
    userName: userName || '',
    currentMonth: label(cur),
    screen,
    last6Months,
    categorySpendingHistory,
    personalCategoryBreakdown,
    budgetsVsActual,
    // Spending by card and by how it was paid ("how much on credit cards?").
    spendingByPaymentMethod: byPaymentMethod({ txs, cards, accounts, today, startDay: monthStartDay }),
    savingsGoals,
    memories: memories.slice(0, 30).map((m) => m.text),
    // What the household said it expects to earn each month (0 = not set).
    // Purchases the couple is deciding on together (title, amount, status).
    sharedDecisions,
    expectedMonthlyIncome: round((Array.isArray(income) ? income : []).reduce((s, l) => s + (Number(l && l.amount) || 0), 0)),
    thisMonth: { from: plan.from, until: plan.until, budget: round(plan.budget), spent: round(plan.spent), projectedEnd: plan.canForecast ? round(plan.projectedEnd) : null, daysLeft: plan.daysLeft },
    // Each coming month with its lines, so the advisor can say where a number
    // comes from (the same lines as Plans → the coming months).
    comingMonths: { verdict: v.title, startsFromFreeMoneyNow: fc.hasBalance, months: fc.months.map((m) => ({ month: m.name, net: round(m.net), ...(fc.hasBalance ? { endBalance: round(m.end) } : {}), lines: m.lines.map((l) => ({ what: l.label, amount: round(l.amount) })) })) },
    // The expected income lines, one per person (what the forecast uses).
    incomeLines: (Array.isArray(income) ? income : []).map((l) => ({ label: l.label || '', amount: round(Number(l.amount) || 0) })),
    // Where the money goes, by business: so "which subscriptions?" or "why
    // is food up?" can be answered from the real lines.
    ...detail,
    // The last 12 months by sub-category and by business ("how much on fuel
    // this year?", "how much at that supermarket?"): the same numbers as the
    // category sheet and the search summary.
    last12Months: year,
    accounts: accounts.map((a) => ({ name: a.name, balance: a.balance ?? null })),
    cards: cards.map((c) => ({ name: c.name, billingDay: c.billing_day || null, limit: c.credit_limit ?? null })),
    loans: openLoans(loans, today).map((l) => { const p = loanPlan(l, today); return { with: l.counterparty, amount: p.left, direction: l.direction === 'tome' ? 'owed_to_us' : 'we_owe', ...(p.plan ? { monthly: p.monthly, payments_left: p.count - p.paid } : {}) }; }),
    installments: installments.map((i) => ({ what: i.description, total: Number(i.total_amount) || 0, payments: Number(i.payments_count) || 0, first: i.first_payment || null })),
    investmentsTotal: round(investments.reduce((s, x) => s + (Number(x.current_value ?? x.value ?? x.amount) || 0), 0))
  };
}

// Spending by how it was paid, month by month: each credit card, the
// bank's monthly card charge (a card whose own statement was not loaded),
// standing orders, cash, checks, transfers, each bank account, and what is
// not known. A line's card is the sure sign of credit; "credit" alone is
// the default of every manual and imported line, so without a card it
// counts as not known. Averages are of full months (not this month), so
// the advisor does not have to work them out. Pure.
const PAID_NAMES = { cash: 'מזומן', standing_order: 'הוראת קבע', check: "צ'ק", transfer: 'העברה' };
export function byPaymentMethod({ txs, cards = [], accounts = [], today = new Date(), months: n = 6, startDay = 1 }) {
  // The household's months, named as in last6Months (so "November" is one thing).
  const months = monthsBack(today, n, startDay);
  const name = (mo) => (mo.s > 1 ? monthName(mo) + ' (' + monthSpan(mo) + ')' : MONTH_NAMES[mo.m] + ' ' + mo.y);
  const full = months.slice(0, -1).slice(-3);
  const cardBy = new Map((cards || []).map((c) => [c.id, c]));
  const accBy = new Map((accounts || []).map((a) => [a.id, a]));
  const lines = new Map();
  const put = (key, what, kind, t) => {
    if (!lines.has(key)) lines.set(key, { what, kind, amounts: months.map(() => 0) });
    const l = lines.get(key);
    months.forEach((mo, i) => { l.amounts[i] += monthShare(t, mo); });
  };
  for (const t of txs || []) {
    if (t.type === 'income') continue;
    const card = t.card_id && cardBy.get(t.card_id);
    if (t.card_id) put('card:' + t.card_id, card ? 'כרטיס אשראי ' + cardLabel(card).replace(/[\u2066\u2069]/g, '') : 'כרטיס אשראי שנמחק', 'credit_card', t);
    else if (isCardCharge(t)) put('bank_card_charge', 'חיוב חודשי של כרטיס אשראי מדף הבנק', 'credit_card', t);
    else if (PAID_NAMES[t.payment_method]) put(t.payment_method, PAID_NAMES[t.payment_method], 'other', t);
    else if (t.account_id) put('acc:' + t.account_id, 'מחשבון הבנק ' + ((accBy.get(t.account_id) || {}).name || ''), 'other', t);
    else put('unknown', 'לא ידוע באיזה אמצעי (בלי כרטיס)', 'unknown', t);
  }
  const avg = (amounts) => round(sum(full.map((mo) => months.indexOf(mo)), (i) => amounts[i]) / (full.length || 1));
  const out = [...lines.values()].filter((l) => l.amounts.some((a) => a > 0)).map((l) => ({ what: l.what.trim(), kind: l.kind, monthly: l.amounts.map(round), avgFullMonths: avg(l.amounts) }));
  const credit = out.filter((l) => l.kind === 'credit_card');
  const creditAmounts = months.map((_mo, i) => sum(credit, (l) => l.monthly[i]));
  // For a household that said to count lines without a card as credit.
  const unknown = out.find((l) => l.kind === 'unknown');
  const withUnknown = unknown ? creditAmounts.map((a, i) => a + unknown.monthly[i]) : null;
  return {
    months: months.map((mo, i) => name(mo) + (i === months.length - 1 ? ' (עד היום)' : '')),
    avgOf: full.map(name).join(', '),
    allCreditCards: { monthly: creditAmounts, avgFullMonths: avg(creditAmounts) },
    ...(withUnknown ? { creditCardsWithUnknown: { monthly: withUnknown, avgFullMonths: avg(withUnknown) } } : {}),
    lines: out.sort((a, b) => b.avgFullMonths - a.avgFullMonths || b.monthly.at(-1) - a.monthly.at(-1))
  };
}

// The businesses behind the spending (last 3 months), what repeats every
// month (subscriptions, fixed bills), and the latest lines. Pure.
// 12 months, by sub-category (and categories without one) and by business. Pure.
export function yearTotals({ txs, categories, today = new Date(), startDay = 1 }) {
  const months = monthsBack(today, 12, startDay);
  const byId = new Map((categories || []).map((c) => [c.id, c]));
  const exp = (txs || []).filter((t) => t.type !== 'income');
  const share = (t) => months.reduce((s, mo) => s + monthShare(t, mo), 0);
  const subs = new Map();
  const shops = new Map();
  for (const t of exp) {
    const v = share(t);
    if (!(v > 0)) continue;
    const cat = byId.get(t.category_id);
    const sub = byId.get(t.subcategory_id);
    const k = (cat ? cat.name : 'ללא קטגוריה') + (sub ? ' ← ' + sub.name : '');
    subs.set(k, (subs.get(k) || 0) + v);
    const m = (merchantKey(t.description) || '').split(' ')[0];
    if (m && m.length >= 3) { const g = shops.get(m) || { total: 0, charges: 0 }; g.total += v; g.charges++; shops.set(m, g); }
  }
  return {
    byCategory: [...subs].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([what, total]) => ({ what, total: round(total), avgMonthly: round(total / 12) })),
    byBusiness: [...shops].sort((a, b) => b[1].total - a[1].total).slice(0, 30).map(([business, g]) => ({ business, total: round(g.total), charges: g.charges }))
  };
}

export function spendingDetail({ txs, categories, today = new Date(), top = 20, recent = 30 }) {
  const since = new Date(today.getFullYear(), today.getMonth() - 3, today.getDate()).toISOString().slice(0, 10);
  const name = new Map((categories || []).map((c) => [c.id, c.name]));
  const exp = (txs || []).filter((t) => t.type !== 'income' && String(t.tx_date) >= since);
  const groups = new Map();
  for (const t of exp) {
    const k = merchantKey(t.description) || String(t.description || '').slice(0, 20);
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, { merchant: String(t.description || '').slice(0, 40), category: name.get(t.subcategory_id) || name.get(t.category_id) || null, total: 0, count: 0, months: new Set(), amounts: [] });
    const g = groups.get(k);
    g.total += Number(t.amount) || 0; g.count++; g.months.add(String(t.tx_date).slice(0, 7)); g.amounts.push(Number(t.amount) || 0);
  }
  const all = [...groups.values()];
  const topMerchants = all.sort((a, b) => b.total - a.total).slice(0, top)
    // "2 charges of 450" (not "900 twice"): each charge is spelled out.
    .map((g) => ({ merchant: g.merchant, category: g.category, total3Months: round(g.total), charges: g.count, eachCharge: g.count > 1 && Math.max(...g.amounts) - Math.min(...g.amounts) <= 1 ? round(g.amounts[0]) : null }));
  // Charged in 3 different months at about the same amount: a subscription or a fixed bill.
  const recurring = all.filter((g) => g.months.size >= 3 && Math.max(...g.amounts) - Math.min(...g.amounts) <= Math.max(5, Math.min(...g.amounts) * 0.15))
    .sort((a, b) => b.total - a.total).slice(0, 15)
    .map((g) => ({ merchant: g.merchant, category: g.category, monthly: round(g.total / g.months.size) }));
  const recentTransactions = [...(txs || [])].sort((a, b) => String(b.tx_date).localeCompare(String(a.tx_date))).slice(0, recent)
    .map((t) => ({ date: String(t.tx_date).slice(5), what: String(t.description || '').slice(0, 30), amount: round(Number(t.amount) || 0), type: t.type === 'income' ? 'income' : 'expense', category: name.get(t.subcategory_id) || name.get(t.category_id) || null }));
  return { topMerchants, recurring, recentTransactions };
}

// Questions to start with, per screen.
const STARTERS = {
  home: ['כמה אני יכול להוציא היום?', 'למה החודש יקר יותר?', 'מה הכי דחוף לטפל בו?'],
  money: ['איפה אפשר לקצץ החודש?', 'מה השתנה לעומת החודש שעבר?', 'יש מנויים שכדאי לבטל?'],
  together: ['אפשר להרשות את מה שמחכה לאישור?', 'מה הכי חשוב לקנות קודם?', 'איך מחליטים בלי לריב?'],
  plans: ['היעדים שלנו ריאליים?', 'איך סוגרים את הפער החודשי?', 'כמה לחסוך לחגים?'],
  assets: ['כדאי להחזיר הלוואה מוקדם?', 'דמי הניהול שלנו סבירים?', 'כמה כסף לשמור בעו״ש?']
};
export function starters(screen) {
  return STARTERS[screen] || STARTERS.home;
}

const SCREEN_NAMES = { home: 'בית', money: 'כסף', together: 'ביחד', plans: 'יעדים', assets: 'נכסים' };
export function newTitle(firstMessage, screen, today = new Date()) {
  const t = String(firstMessage || '').trim().replace(/\s+/g, ' ');
  const short = t.length > 40 ? t.slice(0, 38) + '…' : t;
  return (short || 'ייעוץ ' + (SCREEN_NAMES[screen] || '')) + ' — ' + today.getDate() + '.' + (today.getMonth() + 1);
}

// Messages from advisor_messages rows; conversations from before the
// per-message table keep theirs in advisor_conversations.messages.
// Saved after a question the person stopped before it was answered: the
// question shows as stopped, and neither goes to the AI again.
export const STOP_MARK = '@@נעצר';
// Saved when the advisor changed something from the conversation (the lines
// as they were shown), and when one of them was undone. Not shown as
// messages and never sent to the AI; the report and the reopened
// conversation say what it changed.
export const UPDATE_MARK = '@@עודכן:';
export const UNDO_MARK = '@@בוטל:';
const isMark = (m) => m.role === 'ai' && /^@@(עודכן|בוטל):/.test(String(m.text || ''));
const readMark = (t, mark) => { try { const v = JSON.parse(String(t).slice(mark.length)); return Array.isArray(v) ? v.map(String) : [String(v)]; } catch (_e) { return []; } };

// What the conversation changed in the app, in order, with what was undone.
export function appliedFrom(rows) {
  const out = [];
  for (const m of rows || []) {
    const t = String((m && m.text) || '');
    if (!m || m.role !== 'ai') continue;
    if (t.startsWith(UPDATE_MARK)) readMark(t, UPDATE_MARK).forEach((text) => out.push({ text, undone: false }));
    else if (t.startsWith(UNDO_MARK)) readMark(t, UNDO_MARK).forEach((text) => { const hit = out.find((x) => x.text === text && !x.undone); if (hit) hit.undone = true; });
  }
  return out;
}
export const updateMark = (lines) => UPDATE_MARK + JSON.stringify(lines);
export const undoMark = (line) => UNDO_MARK + JSON.stringify([line]);

export function normalizeMessages(rows, legacy, ownerId) {
  const list = (rows && rows.length ? rows : (Array.isArray(legacy) ? legacy.filter((m) => !m.pending).map((m) => ({ ...m, author_id: m.author_id || ownerId })) : []));
  const stoppedAt = new Set();
  list.forEach((m, i) => { if (m.role === 'ai' && String(m.text || '').trim() === STOP_MARK) for (let j = i - 1; j >= 0; j--) if (list[j].role === 'user') { stoppedAt.add(j); break; } });
  return list
    .map((m, i) => (stoppedAt.has(i) ? { ...m, stopped: true } : m))
    .filter((m) => !(m.role === 'ai' && String(m.text || '').trim() === STOP_MARK) && !isMark(m))
    .filter((m) => m.role === 'user' || m.role === 'ai' || m.role === 'advice')
    // With when it was written, if known: the advisor's numbers are as of then.
    .map((m) => ({
      ...(m.role === 'advice'
        ? { id: m.id, role: 'ai', text: adviceText(m.data), author_id: m.author_id }
        : { id: m.id, role: m.role, text: m.role === 'ai' ? parseReply(m.text).text : String(m.text || ''), author_id: m.author_id }),
      // A shopping list the advisor wrote shows again as a list.
      ...(m.role === 'ai' && parseList(m.text) ? { list: parseList(m.text) } : {}),
      // So does a balance.
      ...(m.role === 'ai' && parseBalance(m.text) ? { balance: parseBalance(m.text) } : {}),
      ...(m.created_at ? { created_at: m.created_at } : {}),
      ...(m.stopped ? { stopped: true } : {})
    }));
}

// The first "analysis" message of the current app is structured; shown as text.
export function adviceText(d) {
  if (!d || typeof d !== 'object') return '';
  const parts = [d.headline];
  if (Array.isArray(d.strengths) && d.strengths.length) parts.push('מה טוב: ' + d.strengths.join(' · '));
  if (Array.isArray(d.concerns) && d.concerns.length) parts.push('מה מדאיג: ' + d.concerns.join(' · '));
  if (Array.isArray(d.tips) && d.tips.length) parts.push('מה לעשות: ' + d.tips.join(' · '));
  return parts.filter(Boolean).join('\n');
}

// History sent with a question: user and advisor turns only (not a
// question the person stopped).
export function historyFor(messages, memberName) {
  return messages.filter((m) => (m.role === 'user' || m.role === 'ai') && !m.stopped).map((m) => ({ role: m.role, text: m.text, author: m.role === 'user' ? memberName(m.author_id) : undefined }));
}

// Server-sent events: "data: {...}\n\n" chunks -> objects. Returns the rest.
export function parseSse(buffer) {
  const events = [];
  let rest = buffer;
  let i;
  while ((i = rest.indexOf('\n\n')) >= 0) {
    const chunk = rest.slice(0, i);
    rest = rest.slice(i + 2);
    const line = chunk.split('\n').find((l) => l.startsWith('data: '));
    if (!line) continue;
    try { events.push(JSON.parse(line.slice(6))); } catch (_err) { /* keep-alive */ }
  }
  return { events, rest };
}

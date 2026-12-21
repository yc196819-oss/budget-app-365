// "Is this a loan?": a payment that comes every month and may be a loan or a
// mortgage the household never wrote down. Asked once, one payment at a
// time; nothing is saved as a loan until they say so. Pure.
//
// A payment is asked about after 4 months in a row, or after 2 when the line
// itself says "הלוואה" or "משכנתא". A month whose statement was not uploaded
// does not break the run (and does not count). One that stopped is not asked.
//
// What the household answered is kept with its other answers (dupe_ok):
//   'ln:<business>|<sum>'               asked and answered
//   'll:<business>|<sum>|YYYY-MM-DD'    "don't know now": ask again from that day
//   'fk:<kind>|<business>|<sum>'        what it is (subs, rent, …)
//   'fe:<business>|<sum>|YYYY-MM'       the month of its last payment

import { merchantKey, isGeneric, isoDate, parseDate } from './money.js';
import { INVEST, isRefund } from './moves.js';
import { isTransfer } from './transfers.js';
import { isCardCharge, installmentOf } from './statement.js';
import { LOAN, MORTGAGE, notFixedKey, coverage } from './recurring.js';

export const PLAIN_MONTHS = 4;
export const SAID_MONTHS = 2;
const MIN = 300;
const LOOK_BACK = 13;

// Lines (or categories) that already say what they are, and it is no loan.
const KNOWN = /שכירות|שכר דירה|שכ["״]?ד|(?:^|\s)גן(?:\s|$)|גני|מעון|צהרון|משפחתון|לימוד|חינוך|בית ספר|ישיב|סמינר|אולפנ|תלמוד|אוניברסיט|מכלל|חוג|ביטוח|הראל|הפניקס|מגדל|מנורה|איילון|כלל(?:ית)?(?:\s|$)|מכבי|מאוחדת|לאומית|בריאות|רפוא|טיפול|חשמל|תאגיד|(?:^|\s)מים(?:\s|$)|ארנונה|עיריי|מועצה|(?:^|\s)גז(?:\s|$)|ועד בית|סלולר|תקשורת|אינטרנט|בזק|פרטנר|סלקום|פלאפון|מנוי|כושר|תרומ|צדק|מעשר|פנסי|גמל|השתלמות|חיסכון|השקע|אוכל|סופר|מסעד|דלק|קניות|ביגוד|פנאי|בילוי|חופש/;

const near = (a, b, p) => Math.abs(a - b) <= Math.max(a, b) * p;
const round = (n) => Math.round(n * 100) / 100;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const ymOf = (t) => { const d = parseDate(t.tx_date); return d.y * 12 + d.m; };
const dayIn = (k, d) => isoDate(new Date(Math.floor(k / 12), k % 12, Math.min(d, new Date(Math.floor(k / 12), (k % 12) + 1, 0).getDate())));
const lastIn = (k) => dayIn(k, 31);

// ── answers ─────────────────────────────────────────────────────────────
const tail = (item) => merchantKey(item.description).slice(0, 45) + '|' + Math.round(item.amount);
export const answeredKey = (item) => 'ln:' + tail(item);
export const laterKey = (item, today) => 'll:' + tail(item) + '|' + isoDate(new Date(today.getFullYear(), today.getMonth() + 1, Math.min(today.getDate(), 28)));
export const kindKey = (item, kind) => 'fk:' + kind + '|' + tail(item);
export const endsKey = (item, ym) => 'fe:' + tail(item) + '|' + ym;

// The sum of a loan linked to the index moves a little, so an answer holds
// for the same business at about the same sum.
const sameItem = (rest, item) => {
  const [who, sum] = rest.split('|');
  return who === merchantKey(item.description).slice(0, 45) && near(Number(sum), item.amount, 0.2);
};
function silenced(item, answers, today) {
  const now = isoDate(today);
  for (const a of answers) {
    const s = String(a);
    if (s.startsWith('ln:') && sameItem(s.slice(3), item)) return true;
    if (s.startsWith('ll:') && sameItem(s.slice(3), item) && s.slice(-10) > now) return true;
  }
  return false;
}
// The month ('YYYY-MM') the household said this payment ends, or null.
export function endOf(item, answers) {
  const hits = [...(answers || [])].map(String).filter((s) => s.startsWith('fe:') && sameItem(s.slice(3), item)).map((s) => s.slice(-7)).sort();
  return hits.pop() || null;
}

// ── the question ────────────────────────────────────────────────────────
// How many months in a row, ending now. null when the payment stopped.
function run(byMonth, day, covered, line, now) {
  let n = 0;
  for (let k = now; k > now - LOOK_BACK; k--) {
    if (byMonth.has(k)) { n++; continue; }
    // This month's may still come.
    if (k === now) continue;
    if (!covered(line, dayIn(k, day), lastIn(k))) continue;
    return n || null;
  }
  return n || null;
}

function known(loans, item) {
  const key = merchantKey(item.description);
  return (loans || []).some((l) => l.direction !== 'tome' && (Number(l.monthly_amount) > 0
    ? near(Number(l.monthly_amount), item.amount, 0.12)
    : merchantKey(l.counterparty) === key));
}

// Every payment to ask about, the biggest first:
// { description, amount, day, months, ids, line, category_id, next }.
export function loanQuestions(txs, { categories = [], loans = [], today = new Date(), answers = new Set() } = {}) {
  const now = today.getFullYear() * 12 + today.getMonth();
  const catName = new Map(categories.map((c) => [c.id, c.name || '']));
  const covered = coverage(txs);
  const groups = new Map();
  for (const t of txs || []) {
    if (!t || t.type === 'income' || !(Number(t.amount) > 0) || t.spread === 'year') continue;
    const k = ymOf(t);
    if (k > now || k <= now - LOOK_BACK) continue;
    const d = String(t.description || '');
    if (isTransfer(t) || isRefund(t) || isCardCharge(t) || INVEST.test(d)) continue;
    const said = LOAN.test(d);
    if (!said) {
      if (installmentOf(d)) continue;
      // A loan comes off the bank account, not a card; and a line (or its
      // category) that says what it is needs no question.
      if (t.card_id || isGeneric(d) || merchantKey(d).length < 3) continue;
      if (KNOWN.test(d + ' ') || KNOWN.test((catName.get(t.subcategory_id) || '').replace('שכירות / משכנתא', '')) || KNOWN.test(catName.get(t.category_id) || '')) continue;
    }
    if (answers.has(notFixedKey(t))) continue;
    const key = merchantKey(d);
    if (!groups.has(key)) groups.set(key, { said, mortgage: MORTGAGE.test(d), lines: [] });
    groups.get(key).lines.push(t);
  }
  const out = [];
  for (const g of groups.values()) {
    const lines = g.lines.sort((a, b) => String(b.tx_date).localeCompare(String(a.tx_date)));
    // A mortgage is one, whatever its tracks. Otherwise each sum is a payment
    // of its own (two loans at the same bank).
    const parts = [];
    if (g.mortgage) parts.push(lines);
    else for (const t of lines) {
      const p = parts.find((q) => near(Number(q[0].amount), Number(t.amount), 0.12));
      if (p) p.push(t); else parts.push([t]);
    }
    for (const part of parts) {
      const day = median(part.map((t) => parseDate(t.tx_date).d));
      const byMonth = new Map();
      for (const t of part) {
        let k = ymOf(t);
        // The 30th that was charged on the 1st, or the 1st on the 31st.
        const off = parseDate(t.tx_date).d - day;
        if (!g.mortgage && Math.abs(off) > 20) k += off < 0 ? -1 : 1;
        byMonth.set(k, [...(byMonth.get(k) || []), t]);
      }
      const sums = [...byMonth.entries()].sort((a, b) => b[0] - a[0]).map(([k, l]) => ({ k, n: l.length, sum: l.reduce((s, t) => s + Number(t.amount), 0) }));
      const per = Math.max(...sums.map((s) => s.n));
      if (per > 1 && !g.said) continue;
      const months = run(byMonth, day, covered, part[0], now);
      if (!months || months < (g.said ? SAID_MONTHS : PLAIN_MONTHS)) continue;
      // The newest month with all its tracks (this month may have only one yet).
      const latest = sums[0].n < per && sums[1] ? sums[1] : sums[0];
      if (!(latest.sum >= MIN)) continue;
      // About the same day each month: a monthly bill, not a shop.
      if (!g.said && part.some((t) => { const x = Math.abs(parseDate(t.tx_date).d - day); return Math.min(x, 31 - x) > 7; })) continue;
      const item = { description: String(part[0].description || '').trim(), amount: round(latest.sum), day, months, ids: part.map((t) => t.id), line: part[0], category_id: part[0].category_id || null, said: g.said };
      let next = dayIn(byMonth.has(now) ? now + 1 : now, day);
      if (next <= isoDate(today)) next = dayIn(now + 1, day);
      item.next = next;
      if (known(loans, item) || silenced(item, answers, today)) continue;
      out.push(item);
    }
  }
  // Those that say so first, then by the sum.
  return out.sort((a, b) => b.said - a.said || b.amount - a.amount);
}
export const loanQuestion = (txs, opts) => loanQuestions(txs, opts)[0] || null;

// ── the answer ──────────────────────────────────────────────────────────
// The loans row: what is left now, paid down from the next payment on.
export function loanRow(item, left, kind, today = new Date()) {
  const name = item.description.slice(0, 80);
  const word = kind === 'mortgage' ? 'משכנתא' : 'הלוואה';
  return {
    direction: 'iowe', counterparty: LOAN.test(name) ? name : word + ' · ' + name, amount: left, loan_date: isoDate(today), settled: false,
    note: null, monthly_amount: item.amount, first_payment: item.next
  };
}

// The month ('YYYY-MM') of the last payment, when n are left.
export function endMonth(item, n) {
  const d = parseDate(item.next);
  return isoDate(new Date(d.y, d.m + n - 1, 1)).slice(0, 7);
}

// "Something else": what it is, and the words of a category that fits it.
export const KINDS = [
  { key: 'rent', title: 'שכר דירה', re: /שכירות|שכר דירה/, wide: /דיור/ },
  { key: 'school', title: 'גן או לימודים', re: /(?:^|\s)גן(?:\s|$)|גנים|לימוד|חינוך|מעון/ },
  { key: 'ins', title: 'ביטוח', re: /ביטוח/ },
  { key: 'give', title: 'תרומה', re: /תרומ|צדק|מעשר/ },
  { key: 'subs', title: 'מנוי', re: /מנוי/ },
  { key: 'invest', title: 'חיסכון או השקעה' },
  { key: 'parts', title: 'קנייה בתשלומים' },
  { key: 'not', title: 'זה לא תשלום קבוע' }
];
// The household's own category for a kind: { category_id, subcategory_id, name } or null.
export function categoryFor(kind, categories) {
  const k = KINDS.find((x) => x.key === kind);
  if (!k || !k.re) return null;
  const mine = (categories || []).filter((c) => (c.kind || 'expense') === 'expense');
  const hit = mine.find((c) => k.re.test(c.name || '')) || (k.wide && mine.find((c) => k.wide.test(c.name || '')));
  return hit ? { category_id: hit.parent_id || hit.id, subcategory_id: hit.parent_id ? hit.id : null, name: hit.name } : null;
}

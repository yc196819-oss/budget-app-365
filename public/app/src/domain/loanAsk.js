// "Is this a loan?": a payment that comes every month and may be a loan or a
// mortgage the household never wrote down. Asked once, one payment at a
// time; nothing is saved as a loan until they say so. Pure.
//
// A payment is asked about after 4 months in a row, or after 2 when the line
// itself says "הלוואה" or "משכנתא". A month whose statement was not uploaded
// does not break the run (and does not count). One that stopped is not asked.
//
// What the household answered is kept with its other answers (dupe_ok):
//   'ln:<business>|<sum>|<day>'         asked and answered
//   'll:<business>|<sum>|<day>|YYYY-MM-DD'    "don't know now": ask again from that day
//   'fk:<kind>|<business>|<sum>|<day>'  what it is (subs, rent, …)
//   'fe:<business>|<sum>|<day>|YYYY-MM'      the month of its last payment

import { merchantKey, isGeneric, isoDate, parseDate } from './money.js';
import { INVEST, isRefund } from './moves.js';
import { isTransfer } from './transfers.js';
import { isCardCharge, installmentOf } from './statement.js';
import { monthlyFromNote } from './assets.js';
import { mortgageView } from './property.js';
import { notFixedKey, coverage } from './recurring.js';
import { LOAN, MORTGAGE, LENDER } from './loanWords.js';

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
// The business: two words are enough, but a line that says "loan" needs more
// ("החזר הלוואה בנק אלף" and "החזר הלוואה בנק בית" are two banks).
const nameOf = (d) => {
  const two = merchantKey(d);
  if (!LOAN.test(d)) return two;
  return String(d || '').toLowerCase().replace(/[0-9]+/g, ' ').replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 6).join(' ') || two;
};
const who = (d) => nameOf(d).slice(0, 45).trim();
const tail = (item) => who(item.description) + '|' + Math.round(item.amount) + '|' + item.day;
export const answeredKey = (item) => 'ln:' + tail(item);
export const laterKey = (item, today) => 'll:' + tail(item) + '|' + isoDate(new Date(today.getFullYear(), today.getMonth() + 1, Math.min(today.getDate(), 28)));
export const kindKey = (item, kind) => 'fk:' + kind + '|' + tail(item);
export const endsKey = (item, ym) => 'fe:' + tail(item) + '|' + ym;

// A key read back: { type, kind, who, sum, day (null in the first keys), date }.
function readKey(key) {
  const type = String(key).slice(0, 2);
  if (!/^(ln|ll|fk|fe):/.test(String(key))) return null;
  const parts = String(key).slice(3).split('|');
  const kind = type === 'fk' ? parts.shift() : null;
  const date = /^\d{4}-/.test(parts[parts.length - 1]) ? parts.pop() : null;
  return { type, kind, who: parts[0], sum: Number(parts[1]), day: parts[2] ? Number(parts[2]) : null, date };
}
const dayGap = (a, b) => { const x = Math.abs(a - b); return Math.min(x, 31 - x); };
// The sum of a loan linked to the index moves a little, so an answer holds
// for the same business at about the same sum, about the same day.
const fits = (k, item) => (k.who === who(item.description) || k.who === merchantKey(item.description).slice(0, 45))
  && near(k.sum, item.amount, 0.2) && (k.day == null || item.day == null || MORTGAGE.test(item.description) || dayGap(k.day, item.day) <= 7);
// Each answer (or loan written down) is about one payment: the nearest sum
// among those it fits and that no other one took.
function match(items, list, ok, sumOf) {
  const taken = new Set();
  for (const one of list) {
    const best = items.filter((it) => !taken.has(it) && ok(one, it)).sort((a, b) => Math.abs(a.amount - sumOf(one)) - Math.abs(b.amount - sumOf(one)))[0];
    if (best) taken.add(best);
  }
  return taken;
}
// The month ('YYYY-MM') the household said this payment ends, or null.
export function endOf(item, answers) {
  const hits = [...(answers || [])].map(readKey).filter((k) => k && k.type === 'fe' && fits(k, item)).map((k) => k.date).sort();
  return hits.pop() || null;
}

// ── the question ────────────────────────────────────────────────────────
// Two loans of about the same sum on the same day (900 and 950): the bigger
// one of each month, and the smaller one. Equal sums stay one payment.
function twins(lines) {
  const by = new Map();
  for (const t of lines) by.set(ymOf(t), [...(by.get(ymOf(t)) || []), t]);
  const full = [...by.values()].filter((l) => l.length === 2);
  if (full.length < 2 || [...by.values()].some((l) => l.length > 2)) return [lines];
  if (!full.every(([a, b]) => Math.abs(a.amount - b.amount) > 1)) return [lines];
  const top = median(full.map((l) => Math.max(...l.map((t) => Number(t.amount))))), low = median(full.map((l) => Math.min(...l.map((t) => Number(t.amount)))));
  const big = lines.filter((t) => { const pair = by.get(ymOf(t)); return pair.length === 2 ? Number(t.amount) === Math.max(...pair.map((x) => Number(x.amount))) : Math.abs(t.amount - top) < Math.abs(t.amount - low); });
  return [big, lines.filter((t) => !big.includes(t))];
}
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

// A loan already written down: the very same payment, whatever its name, or
// about the same one with a word of its name ("הלוואה" itself is no name).
const PLAIN = /^(הלוו?א(ה|ות|ת)|משכנתא|החזר|פי?רעון|תשלום|בנק|loan|mortgage|של|חודשי)$/i;
const words = (d) => nameOf(d).split(' ').filter((w) => w.length >= 3 && !PLAIN.test(w));
const shareWord = (a, b) => { const B = new Set(words(b)); return words(a).some((w) => B.has(w)); };
// The same business by name, for a loan and a line.
export const sameName = (a, b) => shareWord(a, b) || nameOf(a) === nameOf(b);
const loanSum = (l) => Number(l.monthly_amount) || monthlyFromNote(l.note) || 0;
function isLoan(l, item) {
  const m = loanSum(l);
  if (!m) return shareWord(l.counterparty, item.description) || nameOf(l.counterparty) === nameOf(item.description);
  return near(m, item.amount, 0.03) || (near(m, item.amount, 0.15) && shareWord(l.counterparty, item.description));
}
// The owner's mortgage, written with an apartment.
const isHomeLoan = (p, item) => { const m = mortgageView(p && p.mortgage); return !!m && MORTGAGE.test(item.description) && near(m.payment, item.amount, 0.15); };

// Every payment to ask about, the biggest first:
// { description, amount, day, months, ids, line, category_id, next }.
export function loanQuestions(txs, opts = {}) {
  // properties: the owner's apartments; null while they load (then a
  // mortgage waits, it may be written there).
  const { loans = [], properties = [], today = new Date(), answers = new Set() } = opts;
  const items = monthlyPayments(txs, opts);
  const now = isoDate(today);
  const keys = [...answers].map(readKey).filter((k) => k && (k.type === 'ln' || (k.type === 'll' && k.date > now)));
  const quiet = match(items, keys, fits, (k) => k.sum);
  const rest = items.filter((it) => !quiet.has(it));
  const open = loans.filter((l) => l.direction !== 'tome');
  const written = match(rest, open, isLoan, loanSum);
  return rest.filter((it) => !written.has(it) && (properties ? !properties.some((p) => isHomeLoan(p, it)) : !MORTGAGE.test(it.description)));
}

// What was answered about the payment a line belongs to, to change it later:
// { item, keys, loan, title }, or null when nothing was.
export function answerOf(tx, txs, opts = {}) {
  const answers = [...(opts.answers || [])];
  const nf = notFixedKey(tx);
  const items = monthlyPayments(txs, { ...opts, answers: new Set() });
  const item = items.find((it) => it.ids.includes(tx.id));
  if (!item) return null;
  const mine = answers.filter((a) => { const k = readKey(a); return k && match(items, [k], fits, (x) => x.sum).has(item); });
  if (!mine.some((a) => /^l[nl]:/.test(a))) return null;
  const loan = (opts.loans || []).find((l) => l.direction !== 'tome' && isLoan(l, item)) || null;
  const kind = mine.map(readKey).map((k) => k.kind).find(Boolean) || (answers.includes(nf) ? 'not' : null);
  const title = loan ? (MORTGAGE.test(loan.counterparty) ? 'משכנתא' : 'הלוואה')
    : kind ? (KINDS.find((k) => k.key === kind) || {}).title
    : !mine.some((a) => a.startsWith('ln:')) ? 'לא ידוע כרגע'
    : MORTGAGE.test(item.description) ? 'משכנתא' : 'תשלום קבוע';
  return { item, keys: [...mine, ...(answers.includes(nf) ? [nf] : [])], loan, title };
}

// The payments that may be a loan, answered or not.
function monthlyPayments(txs, { categories = [], today = new Date(), answers = new Set() } = {}) {
  const now = today.getFullYear() * 12 + today.getMonth();
  const catName = new Map(categories.map((c) => [c.id, c.name || '']));
  const covered = coverage(txs);
  const groups = new Map();
  for (const t of txs || []) {
    if (!t || t.type === 'income' || !(Number(t.amount) > 0) || t.spread === 'year') continue;
    const k = ymOf(t);
    if (k > now || k <= now - LOOK_BACK) continue;
    const d = String(t.description || '');
    if (isTransfer(t) || isRefund(t) || isCardCharge(t)) continue;
    const said = LOAN.test(d);
    if (!said) {
      if (installmentOf(d) || INVEST.test(d)) continue;
      // A loan comes off the bank account, not a card; and a line (or its
      // category) that says what it is needs no question.
      if (t.card_id || isGeneric(d) || merchantKey(d).length < 3) continue;
      if (KNOWN.test(d + ' ') || KNOWN.test((catName.get(t.subcategory_id) || '').replace('שכירות / משכנתא', '')) || KNOWN.test(catName.get(t.category_id) || '')) continue;
    }
    if (answers.has(notFixedKey(t))) continue;
    const key = nameOf(d);
    if (!groups.has(key)) groups.set(key, { said, mortgage: MORTGAGE.test(d), lines: [] });
    groups.get(key).lines.push(t);
  }
  const out = [];
  for (const g of groups.values()) {
    const lines = g.lines.sort((a, b) => String(b.tx_date).localeCompare(String(a.tx_date)));
    // A mortgage is one, whatever its tracks. Otherwise each sum on its own
    // day is a payment of its own (two loans at the same bank).
    const parts = [];
    if (g.mortgage) {
      // Without a sum that came once: paying part of it back early, a fee.
      const steady = lines.filter((t) => lines.some((o) => ymOf(o) !== ymOf(t) && near(Number(o.amount), Number(t.amount), 0.2)));
      if (steady.length) parts.push(steady);
    } else {
      for (const t of lines) {
        const p = parts.find((q) => near(Number(q[0].amount), Number(t.amount), g.said ? 0.2 : 0.12) && dayGap(parseDate(q[0].tx_date).d, parseDate(t.tx_date).d) <= 7);
        if (p) p.push(t); else parts.push([t]);
      }
      if (g.said) for (const p of [...parts]) parts.splice(parts.indexOf(p), 1, ...twins(p));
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
      // The same business on other days of those months: a shop or a helper.
      if (!g.said && parts.some((q) => q !== part && near(Number(q[0].amount), Number(part[0].amount), 0.12))) continue;
      const months = run(byMonth, day, covered, part[0], now);
      if (!months || months < (g.said ? SAID_MONTHS : PLAIN_MONTHS)) continue;
      // The newest month with all its tracks (this month may have only one yet).
      const latest = sums[0].n < per && sums[1] ? sums[1] : sums[0];
      if (!(latest.sum >= MIN)) continue;
      // About the same day each month: a monthly bill, not a shop.
      if (!g.said && part.some((t) => { const x = Math.abs(parseDate(t.tx_date).d - day); return Math.min(x, 31 - x) > 7; })) continue;
      const lender = g.said || LENDER.test(part[0].description);
      const item = { lender, description: String(part[0].description || '').trim(), amount: round(latest.sum), day, months, ids: part.map((t) => t.id), line: part[0], category_id: part[0].category_id || null, said: g.said };
      let next = dayIn(byMonth.has(now) ? now + 1 : now, day);
      if (next <= isoDate(today)) next = dayIn(now + 1, day);
      item.next = next;
      out.push(item);
    }
  }
  // Those that say so first, then by the sum.
  return out.sort((a, b) => b.said - a.said || b.lender - a.lender || b.amount - a.amount);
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

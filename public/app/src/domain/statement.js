import { INVEST } from './moves.js';
import { LOAN } from './loanWords.js';
// Pure logic for importing a card or bank statement. No DOM, no network.
// An imported item looks like:
//   { key, date: 'YYYY-MM-DD', description, amount: >0, type: 'expense'|'income',
//     category_id, subcategory_id, auto: 'history'|'ai'|null, dupe: 'likely'|'maybe'|null, dupeOf, include }

import { isoDate, guessCategory, sameMerchant } from './money.js';
import { fixChargeDay } from './repair.js';

// ── cells ──────────────────────────────────────────────────────────────

const clean = (v) => String(v == null ? '' : v).replace(/[‎‏‪-‮]/g, '').replace(/\s+/g, ' ').trim();

// "₪1,234.50", "-12", "12.00-" (trailing minus), "(12)", 1234.5 -> number, or null
export function parseAmount(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  // A minus sign may come as the typographic one (−) or a dash (–) from
  // Excel or a bank's site.
  let s = clean(v).replace(/[₪$€]|ש"ח|ש״ח|NIS|ILS/gi, '').replace(/\s/g, '').replace(/[\u2212\u2012\u2013\u2014\uFE63\uFF0D]/g, '-');
  if (!s) return null;
  // A decimal comma ("12,5", "1234,50"): one or two digits after the only comma.
  if (/^[-+(]?\d+,\d{1,2}[-)]?$/.test(s)) s = s.replace(',', '.');
  let sign = 1;
  if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1); }
  if (s.endsWith('-')) { sign = -sign; s = s.slice(0, -1); }
  if (s.startsWith('-')) { sign = -sign; s = s.slice(1); }
  if (s.startsWith('+')) s = s.slice(1);
  if (!/^\d{1,3}(,\d{3})*(\.\d+)?$|^\d+(\.\d+)?$/.test(s)) return null;
  return sign * Number(s.replace(/,/g, ''));
}

// Excel stores dates as days since 1899-12-30.
function fromExcelSerial(n) {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}

function validYmd(y, m, d) {
  const dt = new Date(y, m - 1, d);
  return y >= 2000 && y <= 2100 && dt.getMonth() === m - 1 && dt.getDate() === d;
}

// "15/08/2026", "15.8.26", "2026-08-15", 46249 (Excel) -> "2026-08-15", or null
export function normalizeDate(v) {
  if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(clean(v))) {
    const n = Number(v);
    return n > 32000 && n < 80000 ? fromExcelSerial(n) : null;
  }
  const s = clean(v);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return validYmd(+m[1], +m[2], +m[3]) ? m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0') : null;
  // A time after the date ("15/08/2026 10:23") is left out.
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})(?:,?\s+\d{1,2}:\d{2}(?::\d{2})?)?$/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return validYmd(y, +m[2], +m[1]) ? y + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : null;
  }
  return null;
}

// ── CSV ────────────────────────────────────────────────────────────────

export function parseCsv(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0];
  const delim = ['\t', ';', ','].reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ',');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => clean(c)));
}

// ── statement tables ───────────────────────────────────────────────────
// Card companies export a table with a header row somewhere below a title.
// Some files hold several tables (one per card or per month), each with its
// own header, so the header is looked for again on every row.

const DATE_WORDS = ['תאריך עסקה', 'תאריך רכישה', 'תאריך העסקה', 'תאריך ערך', 'תאריך', 'date'];
// Banks name the line's text differently: "תיאור התנועה" (Leumi, Discount),
// "פרטים" / "הפעולה" (Hapoalim), "סוג תנועה" (Mizrahi), and "תאור" without
// the yod (some banks write it so).
const DESC_WORDS = ['שם בית העסק', 'שם בית עסק', 'בית העסק', 'בית עסק', 'שם העסק', 'תיאור', 'תאור', 'פרטים', 'הפעולה', 'סוג תנועה', 'סוג הפעולה', 'description', 'details', 'merchant'];
const CHARGE_WORDS = ['סכום חיוב', 'סכום לחיוב', 'סכום החיוב', 'סכום בש"ח', 'סכום בש״ח', 'סכום'];
const DEBIT_WORDS = ['חובה'];
const CREDIT_WORDS = ['זכות'];
const AMOUNT_WORDS = ['amount'];
const CARD_COL_WORDS = ['4 ספרות', 'ספרות אחרונות', 'מספר כרטיס', 'כרטיס'];
// Card files say an installment payment in a notes column ("הערות" at Max
// and Cal, "פירוט נוסף" at Isracard), and some give the charge date apart.
const NOTE_WORDS = ['הערות', 'פירוט נוסף', 'הערה'];
const CHARGE_DATE_WORDS = ['תאריך חיוב', 'מועד חיוב'];
// "תשלום 3 מתוך 12", "3 מתוך 12", "תשלום 3 מ-12", "3/12".
const NOTE_INSTALLMENT = /(?:תשלום\s*)?(\d{1,3})\s*(?:מתוך|מ-|\/)\s*(\d{1,3})/;
const SKIP_ROW = /סה"כ|סה״כ|סך הכל|total|יתרה/i;

function findCol(header, words) {
  for (const w of words) {
    const i = header.findIndex((h) => h === w.toLowerCase());
    if (i >= 0) return i;
  }
  for (const w of words) {
    const i = header.findIndex((h) => h.includes(w.toLowerCase()));
    if (i >= 0) return i;
  }
  return -1;
}

export function detectHeader(row) {
  const header = row.map((c) => clean(c).toLowerCase());
  if (header.filter(Boolean).length < 3) return null;
  const date = findCol(header, DATE_WORDS);
  const desc = findCol(header, DESC_WORDS);
  // Prefer the charged amount (in shekels) over the original transaction amount.
  const charge = findCol(header, CHARGE_WORDS);
  const amount = charge >= 0 ? charge : findCol(header, AMOUNT_WORDS);
  const debit = findCol(header, DEBIT_WORDS);
  const credit = findCol(header, CREDIT_WORDS);
  if (date < 0 || desc < 0 || date === desc) return null;
  // A second text column, for a line whose first is empty (Hapoalim leaves
  // "פרטים" empty on a plain transfer; "הפעולה" still says "העברה").
  const desc2 = header.findIndex((h, i) => i !== desc && i !== date && h && DESC_WORDS.some((w) => h.includes(w.toLowerCase())));
  if (amount < 0 && debit < 0) return null;
  // One bank column for both ("זכות/חובה"): a signed amount, minus = money out.
  const extra = { card: findCol(header, CARD_COL_WORDS), note: findCol(header, NOTE_WORDS), chargeDate: findCol(header, CHARGE_DATE_WORDS) };
  if (extra.chargeDate === date) extra.chargeDate = -1;
  if (debit >= 0 && debit === credit) return { date, desc, desc2, amount: -1, debit: -1, credit: -1, signed: debit, ...extra };
  return { date, desc, desc2, amount, debit, credit, ...extra };
}

export function rowsToTransactions(rows) {
  const out = [];
  let cols = null;
  // The card a table belongs to: from a title above it ("לכרטיס 4821"), or
  // from the card column of each line.
  let titled = null;
  for (const row of rows) {
    const header = detectHeader(row);
    if (header) { cols = header; continue; }
    const line = row.map(clean).join(' ');
    const title = line.match(/כרטיס[^\d]{0,20}(\d{4})(?!\d)/);
    if (title && !normalizeDate(row[cols ? cols.date : 0])) { titled = title[1]; continue; }
    if (!cols) continue;
    const description = clean(row[cols.desc]) || (cols.desc2 >= 0 ? clean(row[cols.desc2]) : '');
    const date = normalizeDate(row[cols.date]);
    if (!date || !description || SKIP_ROW.test(description)) continue;
    let value;
    if (cols.signed >= 0) { const v = parseAmount(row[cols.signed]); value = v ? -v : null; }
    else if (cols.debit >= 0 || cols.credit >= 0) {
      const debit = cols.debit >= 0 ? parseAmount(row[cols.debit]) : null;
      const credit = cols.credit >= 0 ? parseAmount(row[cols.credit]) : null;
      if (debit) value = Math.abs(debit);
      else if (credit) value = -Math.abs(credit);
      else value = cols.amount >= 0 ? parseAmount(row[cols.amount]) : null;
    } else value = parseAmount(row[cols.amount]);
    if (!value) continue;
    // On a card statement a charge is positive and a refund is negative.
    const digits = cols.card >= 0 ? String(clean(row[cols.card])).replace(/\D/g, '').slice(-4) : '';
    const card4 = digits.length === 4 ? digits : titled;
    // An installment payment: labelled "(תשלום 3 מתוך 12)" like the AI path,
    // and dated by its charge (the purchase date is months back, and every
    // payment would look like a duplicate of the one before).
    const noteText = cols.note >= 0 ? clean(row[cols.note]) : '';
    const nm = noteText.match(NOTE_INSTALLMENT);
    const inst = installmentOf(description) || (nm && +nm[1] >= 1 && +nm[1] <= +nm[2] && +nm[2] > 1 ? { n: +nm[1], of: +nm[2] } : null);
    let when = date;
    if (inst) {
      const charged = cols.chargeDate >= 0 ? normalizeDate(row[cols.chargeDate]) : null;
      if (charged) when = charged;
      else if (inst.n > 1 && !installmentOf(description)) { const [y, m, d] = date.split('-').map(Number); const t = new Date(y, m - 1 + inst.n - 1, 1); when = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(Math.min(d, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate())).padStart(2, '0'); }
    }
    out.push({ date: when, description: inst ? withInstallment(description, inst) : description, amount: Math.round(Math.abs(value) * 100) / 100, type: value < 0 ? 'income' : 'expense', ...(card4 ? { card4 } : {}) });
  }
  return out;
}

// ── categories ─────────────────────────────────────────────────────────

export function rootOf(id, byId) {
  let c = byId.get(id);
  for (let i = 0; c && c.parent_id && i < 10; i++) c = byId.get(c.parent_id);
  return c || null;
}

// The category tree as text for the AI prompt, so it picks real ids.
export function categoryTreeText(categories) {
  const kids = new Map();
  for (const c of categories) {
    if (!c.parent_id) continue;
    if (!kids.has(c.parent_id)) kids.set(c.parent_id, []);
    kids.get(c.parent_id).push(c);
  }
  const walk = (c, depth) => ['  '.repeat(depth) + '- ' + c.name + ' (id:' + c.id + ')', ...(kids.get(c.id) || []).flatMap((k) => walk(k, depth + 1))];
  const roots = (kind) => categories.filter((c) => !c.parent_id && (kind === 'income' ? c.kind === 'income' : c.kind !== 'income'));
  return 'קטגוריות הוצאה:\n' + roots('expense').flatMap((c) => walk(c, 0)).join('\n')
    + '\n\nקטגוריות הכנסה:\n' + roots('income').flatMap((c) => walk(c, 0)).join('\n');
}

// Keeps only ids of this household's categories. A sub-category given as
// category_id becomes the sub-category of its root.
export function cleanCategory(type, category_id, subcategory_id, byId) {
  let cat = category_id ? byId.get(category_id) : null;
  let sub = subcategory_id ? byId.get(subcategory_id) : null;
  if (cat && cat.parent_id) { sub = sub || cat; cat = rootOf(cat.id, byId); }
  if (!cat && sub) cat = rootOf(sub.id, byId);
  if (cat && (cat.kind === 'income') !== (type === 'income')) { cat = null; sub = null; }
  if (sub && (!cat || rootOf(sub.id, byId)?.id !== cat.id || sub.id === cat.id)) sub = null;
  return { category_id: cat ? cat.id : null, subcategory_id: sub ? sub.id : null };
}

export function importPrompt(categories, today) {
  return 'חלץ את כל התנועות מהפירוט הבא (כרטיס אשראי או חשבון בנק). תאריך היום: ' + isoDate(today) + '. '
    + 'לכל תנועה בחר קטגוריה מהרשימה, ברמה הכי ספציפית שקיימת. השאר את שם בית העסק מלא כפי שהוא מופיע. '
    + 'זיכוי או החזר הם type "income". אל תכלול שורות סיכום. '
    + 'כלול כל שורת עסקה, גם כששם בית העסק או הפרטים נשברים לכמה שורות, וגם הוראות קבע, העברות (BIT, פייבוקס) ועמלות. שתי שורות זהות הן שתי עסקאות. '
    + 'date הוא תאריך העסקה עצמה (עמודת "תאריך עסקה" או "תאריך רכישה"), לא תאריך החיוב של הכרטיס ("תאריך חיוב", שהוא אותו יום לכל השורות). '
    + 'amount הוא הסכום בשקלים שחויב (עמודת "סכום ₪" או "סכום חיוב"), לא הסכום המקורי במטבע זר ולא סכום העסקה המלא. '
    + 'בעסקה בתשלומים ("תשלום 3 מתוך 14"): installment הוא {"n":3,"of":14}, ו-date הוא מועד החיוב של התשלום הזה, לא תאריך העסקה המקורי. '
    + 'אם בפירוט כמה כרטיסים, card הוא 4 הספרות האחרונות של הכרטיס שהשורה שייכת אליו.\n\n' + categoryTreeText(categories)
    + '\n\nאם בקטע הזה אין עסקאות (דף סיכום, פרטי לקוח), החזר [] בלבד.'
    + '\n\nהחזר JSON בלבד, בלי markdown, מערך:\n[{"date":"YYYY-MM-DD","description":"...","amount":מספר חיובי,"type":"expense"|"income","category_id":"id של קטגוריית השורש או null","subcategory_id":"id של תת-קטגוריה או null","installment":{"n":מספר,"of":מספר} או null,"card":"1234" או null}]';
}

export function categorizePrompt(categories) {
  return 'לפניך רשימת בתי עסק מפירוט אשראי, שורה לכל אחד: מספר | תיאור | סכום | סוג. '
    + 'בחר לכל אחד קטגוריה מהרשימה, ברמה הכי ספציפית שקיימת. אם לא ברור, החזר null.\n\n' + categoryTreeText(categories)
    + '\n\nהחזר JSON בלבד, בלי markdown, מערך:\n[{"i":מספר,"category_id":"id של קטגוריית השורש או null","subcategory_id":"id של תת-קטגוריה או null"}]';
}

export function categorizeText(items) {
  return items.map((t, i) => i + ' | ' + t.description + ' | ' + t.amount + ' | ' + (t.type === 'income' ? 'הכנסה' : 'הוצאה')).join('\n');
}

// "תשלום 3 מתוך 14" in a description -> { n: 3, of: 14 }, else null.
const INSTALLMENT = /\(?\s*תשלום\s*(\d{1,3})\s*מתוך\s*(\d{1,3})\s*\)?/;
export function installmentOf(description) {
  const m = String(description || '').match(INSTALLMENT);
  return m && +m[1] >= 1 && +m[1] <= +m[2] ? { n: +m[1], of: +m[2] } : null;
}
// One label at the end, whatever the AI wrote: "בורדו (תשלום 3 מתוך 14)".
function withInstallment(description, inst) {
  if (!inst) return description;
  return (description.replace(INSTALLMENT, ' ').replace(/\s+/g, ' ').trim() || 'תשלום') + ' (תשלום ' + inst.n + ' מתוך ' + inst.of + ')';
}

// What the AI returned for a whole statement -> clean items.
export function fromAi(list, categories) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return (Array.isArray(list) ? list : [])
    .map((t) => {
      const type = t && t.type === 'income' ? 'income' : 'expense';
      const amount = Math.round(Math.abs(Number(t && t.amount) || 0) * 100) / 100;
      const date = normalizeDate(t && t.date);
      const cat = cleanCategory(type, t && t.category_id, t && t.subcategory_id, byId);
      const description = clean(t && t.description) || 'ייבוא';
      const n = Number(t && t.installment && t.installment.n), of = Number(t && t.installment && t.installment.of);
      const inst = Number.isInteger(n) && Number.isInteger(of) && n >= 1 && n <= of && of <= 360 ? { n, of } : installmentOf(description);
      const card4 = String((t && t.card) || '').replace(/\D/g, '');
      return { date, description: withInstallment(description, inst), amount, type, ...cat, auto: cat.category_id ? 'ai' : null, ...(card4.length === 4 ? { card4 } : {}) };
    })
    .filter((t) => t.amount > 0 && t.date);
}

// One line per merchant that still needs a category: what is sent to the AI.
export function waitingMerchants(items, limit = 200) {
  const out = [];
  for (const t of items) {
    if (t.category_id || out.some((o) => o.type === t.type && sameMerchant(o.description, t.description))) continue;
    out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

// Applies the AI's [{ i, category_id, subcategory_id }] (i indexes `sent`) to
// every waiting line of the same merchant.
export function applyAiCategories(items, sent, answers, categories) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const picks = [];
  for (const a of Array.isArray(answers) ? answers : []) {
    const t = sent[Number(a && a.i)];
    if (!t) continue;
    const cat = cleanCategory(t.type, a.category_id, a.subcategory_id, byId);
    if (cat.category_id) picks.push({ t, cat });
  }
  return items.map((it) => {
    if (it.category_id) return it;
    const p = picks.find(({ t }) => t.type === it.type && sameMerchant(t.description, it.description));
    return p ? { ...it, ...p.cat, auto: 'ai' } : it;
  });
}

// Lines whose words say what they are, for the household's own category of
// that name (an investment platform, securities, a fund: "השקעות"). Only
// lines still waiting; what the household chose always wins.
export function categorizeByWords(items, categories) {
  const invest = (categories || []).find((c) => !c.parent_id && (c.kind || 'expense') === 'expense' && /השקע/.test(c.name || ''));
  if (!invest) return items;
  return items.map((t) => (!t.category_id && t.type !== 'income' && INVEST.test(String(t.description || '')) && !LOAN.test(String(t.description || '')) ? { ...t, category_id: invest.id, subcategory_id: null, auto: 'words' } : t));
}

// What this household chose for the same merchant before wins over anything else.
export function categorizeFromHistory(items, history) {
  const byType = { expense: history.filter((t) => t.type !== 'income'), income: history.filter((t) => t.type === 'income') };
  return items.map((t) => {
    const g = guessCategory(t.description, byType[t.type]);
    return g ? { ...t, category_id: g.category_id, subcategory_id: g.subcategory_id, auto: 'history' } : t;
  });
}

// A business the household marked as a fixed payment (rent, a loan): its
// new lines come in fixed too.
export function fixedFromHistory(items, history) {
  const fixed = (history || []).filter((t) => t.nature === 'fixed');
  if (!fixed.length) return items;
  return items.map((t) => (t.nature !== 'fixed' && fixed.some((h) => (h.type === 'income') === (t.type === 'income') && sameMerchant(h.description, t.description)) ? { ...t, nature: 'fixed' } : t));
}

// Choosing a category for one line also fills the other lines of the same
// merchant that are still waiting.
export function setItemCategory(items, key, category_id, subcategory_id) {
  const target = items.find((t) => t.key === key);
  if (!target) return items;
  return items.map((t) => {
    if (t.key === key) return { ...t, category_id, subcategory_id, auto: null };
    if (!t.category_id && t.type === target.type && sameMerchant(t.description, target.description)) return { ...t, category_id, subcategory_id, auto: null };
    return t;
  });
}

// ── duplicates ─────────────────────────────────────────────────────────
// Same type and amount within 3 days, scored up by same day and a shared
// word. "Likely" (starts unchecked) needs the same day and a similar name:
// the same amount at a different shop the same day is only "maybe". Two
// payments of one installment deal (3 of 14 vs 1 of 14) are never the same.

const dupNorm = (s) => String(s || '').replace(/\(?\s*תשלום\s*\d+\s*מתוך\s*\d+\s*\)?/g, ' ').replace(/["'׳״().,:\-_/\\]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

export function similarText(a, b) {
  const A = dupNorm(a);
  const B = dupNorm(b);
  if (!A || !B) return false;
  if (A === B || A.includes(B) || B.includes(A)) return true;
  // The merchant's own name (its first real word) must match: a shared town
  // or mall ("AFI BRASOV") does not make ZARA and STRADIVARIUS the same.
  const wa = A.split(' '), wb = B.split(' ');
  const fa = nameWord(wa), fb = nameWord(wb);
  return (!!fa && wb.includes(fa)) || (!!fb && wa.includes(fb));
}

// The same payee written two ways ("לייבוביץ" / "ליבוביץ"): the first word,
// without the vowel letters ו and י, is the same, and both are real words
// (4 letters or more). Then the regular similarity.
const skeleton = (w) => w.replace(/[וי]/g, '');
const firstWord = (d) => (String(d || '').replace(/[^\u05D0-\u05EAa-zA-Z ]/g, ' ').trim().split(/\s+/)[0] || '');
export function samePayee(a, b) {
  if (similarText(a, b)) return true;
  const A = firstWord(a), B = firstWord(b);
  if (A.length < 4 || B.length < 4) return false;
  const sa = skeleton(A), sb = skeleton(B);
  return sa.length >= 2 && sa === sb;
}
const STOP = new Set(['בע', 'בעמ', 'ltd', 'inc', 'the', 'www', 'com']);
const nameWord = (words) => words.find((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w)) || null;

function dayDiff(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round(Math.abs(Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / 86400000);
}

export function bestDuplicate(item, pool) {
  let best = null;
  for (const ex of pool) {
    if ((ex.type || 'expense') !== item.type) continue;
    if (Math.abs(Number(ex.amount) - item.amount) > 0.01) continue;
    const date = ex.tx_date || ex.date;
    if (!date) continue;
    const dd = dayDiff(date, item.date);
    if (dd > 3) continue;
    const a = installmentOf(ex.description), b = installmentOf(item.description);
    if (a && b && (a.n !== b.n || a.of !== b.of)) continue;
    const similar = similarText(ex.description, item.description);
    const score = Math.min(similar ? 100 : 74, 50 + (dd === 0 ? 25 : dd === 1 ? 15 : 5) + (similar ? 10 : 0));
    if (score >= 60 && (!best || score > best.score)) best = { tx: ex, score };
  }
  return best;
}

// A bank statement's monthly charge of a credit card ("מקס", "כאל", "חיוב
// כרטיס אשראי"): the purchases themselves come from the card's statement, so
// counting this line too counts the same money twice. Card fees ("דמי
// כרטיס") and small amounts are left alone, and so is a loan from a card
// company ("כאל הלוואה"): it is not the month's purchases.
const CARD_CO = /(^|[^א-תa-z])(מקס|max|כאל|cal|ישראכרט|isracard|לאומי\s*קארד|אמריקן\s*אקספרס|אמקס|amex|דיינרס|diners|ויזה|visa|מסטרקארד|mastercard)([^א-תa-z]|$)/i;
const CARD_WORDS = /חיוב\s*(ב)?כרטיס|כרטיס(י)?\s*אשראי|חיובי\s*אשראי|חיוב\s*אשראי/;
export function isCardCharge(t) {
  if (!t || t.type === 'income' || !(Number(t.amount) >= 150)) return false;
  const d = String(t.description || '');
  if (/דמי|עמלה|ריבית/.test(d) || LOAN.test(d)) return false;
  return CARD_CO.test(d) || CARD_WORDS.test(d);
}

// A card's statement being saved, and the bank's monthly charge for those
// same purchases already saved: the money would count twice. Returns the
// saved bank charges these purchases cover (same month or the month before
// the charge, at least half its amount), to take out when saving. Pure.
export function coveredCharges(items, history) {
  const month = (d) => String(d).slice(0, 7);
  const prev = (k) => { const [y, m] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7); };
  const byMonth = new Map();
  for (const t of items) if (t.include !== false && t.type !== 'income' && !isCardCharge(t)) byMonth.set(month(t.date), (byMonth.get(month(t.date)) || 0) + (Number(t.amount) || 0));
  return (history || []).filter((h) => !h.card_id && isCardCharge(h)).filter((h) => {
    const k = month(h.tx_date);
    return (byMonth.get(k) || 0) + (byMonth.get(prev(k)) || 0) >= Number(h.amount) * 0.5;
  });
}

// Flags lines that already exist in the household (likely ones start
// unchecked). The same line twice in one file is usually two real charges
// (two train tickets), so it is only "maybe" and stays checked.
export function flagDuplicates(items, existing, { fromCard = false } = {}) {
  const seen = [];
  return items.map((t) => {
    // In a bank statement (not a card's), a card's monthly charge starts unchecked.
    if (!fromCard && isCardCharge(t)) { seen.push(t); return { ...t, dupe: null, dupeOf: null, cardCharge: true, include: false }; }
    const old = bestDuplicate(t, existing);
    const twin = old ? null : bestDuplicate(t, seen);
    const hit = old || twin;
    const dupe = old ? (old.score >= 75 ? 'likely' : 'maybe') : twin ? 'maybe' : null;
    seen.push(t);
    return { ...t, dupe, dupeOf: hit ? { date: hit.tx.tx_date || hit.tx.date, description: hit.tx.description || '' } : null, include: dupe !== 'likely' };
  });
}

// ── installment deals ──────────────────────────────────────────────────
// A payment line ("רהיטים (תשלום 3 מתוך 14)", dated by its charge) tells the
// whole deal: 14 payments of this amount, the first one 2 months earlier.
// Imported lines create the deal, or correct its first payment date, so the
// forecast counts every payment still to come (installments table).

const baseName = (d) => String(d || '').replace(INSTALLMENT, ' ').replace(/\s+/g, ' ').trim();
function monthsBack(iso, k) {
  const [y, m, d] = iso.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 - k, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return first.getUTCFullYear() + '-' + String(first.getUTCMonth() + 1).padStart(2, '0') + '-' + String(Math.min(d, last)).padStart(2, '0');
}

// rows: transactions being saved; existing: the household's installments.
// Returns { create: [installment], update: [{ id, first_payment }] }.
export function installmentDeals(rows, existing = []) {
  const create = [], update = [];
  for (const r of rows) {
    const inst = r.type === 'income' ? null : installmentOf(r.description);
    if (!inst || !r.tx_date || !(r.amount > 0)) continue;
    const name = baseName(r.description);
    const first_payment = monthsBack(r.tx_date, inst.n - 1);
    const total_amount = Math.round(r.amount * inst.of * 100) / 100;
    const same = (d) => Number(d.payments_count) === inst.of && similarText(d.description, name)
      && Math.abs(Number(d.total_amount) / inst.of - r.amount) <= Math.max(1, r.amount * 0.02);
    if (create.some(same)) continue;
    const hit = existing.find(same);
    if (hit) { if (hit.first_payment !== first_payment && !update.some((u) => u.id === hit.id)) update.push({ id: hit.id, first_payment }); continue; }
    create.push({ description: name, total_amount, payments_count: inst.of, first_payment, category_id: r.subcategory_id || r.category_id || null });
  }
  return { create, update };
}

// ── whole flow ─────────────────────────────────────────────────────────

export function withKeys(items) {
  return items.map((t, i) => ({ ...t, key: 'i' + i }));
}

// The lines of a file, ready for review: dates fixed when the whole file
// carries the card's charge day, then duplicates flagged. A line that is
// already here with its real date starts unchecked.
export function prepare(items, history, opts) {
  // A shopping expense (from "סיימתי לקנות") is not a reason to leave a
  // card's line out: the line is saved, and the household is asked which
  // of the two to keep (see shopTwins).
  // A payment from the phone is matched to a card's file by its card, amount
  // and day, not by its name (see domain/wallet.js).
  history = (history || []).filter((t) => t.source !== 'shop' && !(opts && opts.fromCard && t.source === 'wallet'));
  const { items: fixed } = fixChargeDay(items, history);
  return flagDuplicates(withKeys(fixed), history, opts).map((t) => (t.dupeHere
    ? { ...t, dupe: 'likely', dupeOf: t.dupeHere, include: false }
    : t));
}

export function summary(items) {
  const chosen = items.filter((t) => t.include);
  return {
    found: items.length,
    chosen: chosen.length,
    auto: chosen.filter((t) => t.category_id).length,
    byRule: chosen.filter((t) => t.auto === 'rule').length,
    waiting: chosen.filter((t) => !t.category_id).length,
    likely: items.filter((t) => t.dupe === 'likely').length,
    maybe: items.filter((t) => t.dupe === 'maybe' && !t.wallet).length,
    wallet: items.filter((t) => t.wallet).length,
    cardCharges: items.filter((t) => t.cardCharge).length,
    chargeDay: (items.find((t) => t.chargeDay) || {}).chargeDay || null,
    movedTo: (items.find((t) => t.chargeDay) || {}).date || null,
    moved: items.filter((t) => t.chargeDay).length,
    expense: chosen.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0),
    income: chosen.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0),
    from: chosen.reduce((m, t) => (!m || t.date < m ? t.date : m), null),
    to: chosen.reduce((m, t) => (!m || t.date > m ? t.date : m), null)
  };
}

// The rows to insert into `transactions`. A line goes on the card whose last
// 4 digits the statement showed for it; otherwise on the card chosen for the
// whole file, so the card's charge can be estimated.
export function toRows(items, { cardId = null, cards = [], fromCard = false } = {}) {
  const byLast4 = new Map(cards.filter((c) => c.last4).map((c) => [String(c.last4), c.id]));
  return items.filter((t) => t.include).map((t) => {
    const card = (t.card4 && byLast4.get(t.card4)) || cardId;
    return {
      type: t.type,
      amount: t.amount,
      description: t.description,
      tx_date: t.date,
      category_id: t.category_id || null,
      subcategory_id: t.subcategory_id || null,
      nature: t.nature === 'fixed' ? 'fixed' : 'variable',
      spread: 'month',
      source: 'pdf',
      // A card's purchases are marked as such even when no card was chosen,
      // so the bank's monthly charge for them is never counted as well.
      ...(card ? { card_id: card, payment_method: 'credit' } : fromCard && !isCardCharge(t) ? { payment_method: 'credit' } : {})
    };
  });
}

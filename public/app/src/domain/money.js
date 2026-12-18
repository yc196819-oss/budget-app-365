// Pure money logic for the Money screen. No DOM, no network.
// A transaction row (from Supabase `transactions`) looks like:
//   { id, type: 'expense'|'income', amount: >0, tx_date: 'YYYY-MM-DD', description,
//     category_id, subcategory_id, nature: 'fixed'|'variable', spread: 'month'|'year', created_by }
// count_date (not saved, see payday.js): a salary paid early is counted in
// the month it pays for; months count a line by it when it is there.

export const MONTH_NAMES = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const WEEKDAYS = ['יום א׳', 'יום ב׳', 'יום ג׳', 'יום ד׳', 'יום ה׳', 'יום ו׳', 'שבת'];

export function parseDate(s) {
  const [y, m, d] = String(s || '').split('-').map(Number);
  return { y, m: m - 1, d };
}

export function isoDate(date) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

// A month is { y, m } (m from 0), and may carry s: the day the household's
// month starts (see period.js). With s = 10, { y: 2026, m: 10, s: 10 } is
// 10.11 to 9.12. Without s (or s = 1) it is the calendar month.

// Which month a date belongs to, as one number (y * 12 + m), counting the
// days before the start day s in the month before.
function monthKeyOf(iso, s = 1) {
  const d = parseDate(iso);
  return d.y * 12 + d.m - (d.d < (s || 1) ? 1 : 0);
}

// The n months ending with the month of `today`, oldest first: [{ y, m }]
// (startDay > 1: the household's months, each with s).
export function monthsBack(today, n, startDay = 1) {
  const out = [];
  const shift = startDay > 1 && today.getDate() < startDay ? 1 : 0;
  for (let i = n - 1; i >= 0; i--) {
    const dt = new Date(today.getFullYear(), today.getMonth() - i - shift, 1);
    out.push(startDay > 1 ? { y: dt.getFullYear(), m: dt.getMonth(), s: startDay } : { y: dt.getFullYear(), m: dt.getMonth() });
  }
  return out;
}

const dm = (y, m, d) => { const t = new Date(y, m, d); return t.getDate() + '.' + (t.getMonth() + 1); };

// A household month by its days: "10.11 עד 9.12".
export function monthSpan({ y, m, s }) {
  return dm(y, m, s) + ' עד ' + dm(y, m + 1, s - 1);
}

// Several household months, with the years: "מ-10.1.26 עד 9.1.27".
export function monthsSpan(first, last) {
  const f = new Date(first.y, first.m, first.s), l = new Date(last.y, last.m + 1, last.s - 1);
  const dmy = (t) => t.getDate() + '.' + (t.getMonth() + 1) + '.' + String(t.getFullYear()).slice(2);
  return 'מ-' + dmy(f) + ' עד ' + dmy(l);
}

// The calendar month most of its days fall in (the start month up to a
// start day of 15, else the next one): its name on a short label.
function mainMonth({ y, m, s }) {
  if (!(s > 15)) return { y, m };
  const t = new Date(y, m + 1, 1);
  return { y: t.getFullYear(), m: t.getMonth() };
}
export const monthName = (mo) => MONTH_NAMES[mainMonth(mo).m];
export const monthShort = (mo) => monthName(mo).slice(0, 3);

export function monthLabel(mo) {
  return mo.s > 1 ? monthSpan(mo) : MONTH_NAMES[mo.m] + ' ' + mo.y;
}

export function inMonth(tx, { y, m, s }) {
  return monthKeyOf(tx.count_date || tx.tx_date, s) === y * 12 + m;
}

// How much of a transaction belongs to month y/m. A transaction marked
// spread='year' is split evenly over 12 months starting with its own month
// (same rule as the current app).
export function monthShare(tx, { y, m, s }) {
  const amount = Number(tx.amount) || 0;
  const diff = y * 12 + m - monthKeyOf(tx.count_date || tx.tx_date, s);
  if (tx.spread === 'year') return diff >= 0 && diff < 12 ? amount / 12 : 0;
  return diff === 0 ? amount : 0;
}

export function totalsFor(txs, months) {
  let expense = 0;
  let income = 0;
  for (const tx of txs) {
    for (const mo of months) {
      const v = monthShare(tx, mo);
      if (!v) continue;
      if (tx.type === 'income') income += v; else expense += v;
    }
  }
  return { expense, income, net: income - expense };
}

// The year strip of the report: each month's totals, whether it has no
// lines at all (before the first upload: not "+0"), and whether it is this
// month (not over yet). red / full: months in the red out of the full
// months that have lines (this month and empty ones are not counted).
// months: oldest first, the last one is this month.
export function yearStrip(txs, months) {
  const rows = months.map((mo, i) => {
    const t = totalsFor(txs, [mo]);
    return { mo, ...t, empty: t.income === 0 && t.expense === 0, current: i === months.length - 1 };
  });
  const full = rows.filter((r) => !r.empty && !r.current);
  return { rows, full: full.length, red: full.filter((r) => r.net < 0).length };
}

// "שופרסל דיל 1234 ת"א" and "שופרסל דיל" are the same merchant.
// Kept per description: a family with 5,000 lines asks for the same few
// hundred names thousands of times on every screen (it was the slowest
// part of opening "כסף").
const MERCHANT_KEYS = new Map();
export function merchantKey(description) {
  const d = String(description || '');
  let k = MERCHANT_KEYS.get(d);
  if (k === undefined) {
    k = merchantKeyOf(d);
    if (MERCHANT_KEYS.size > 20000) MERCHANT_KEYS.clear();
    MERCHANT_KEYS.set(d, k);
  }
  return k;
}
function merchantKeyOf(description) {
  return String(description || '')
    .toLowerCase()
    .replace(/[0-9]+/g, ' ')
    .replace(/[^\p{L}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 2)
    .join(' ');
}

// A line that names only how it was paid, not what for: a Bit or PayBox
// payment, a bank transfer. Each such line is something else, so it is
// never "the same merchant" as another (one category for one Bit payment is
// not the category of every Bit payment).
const GENERIC = /^(bit|ביט|paybox|pay box|פייבוקס|פיי בוקס|העברה|העברה ב ?bit|העברה בביט|העברה ב ?paybox|העברה לאחר|העברה מ|העברת כספים|העברה בנקאית|הוראת קבע|משיכת מזומן|משיכה מכספומט|כספומט|מזומן|הפקדה|זיכוי|חיוב)$/i;
export function isGeneric(description) {
  const d = String(description || '');
  const k = merchantKey(d.replace(/בנה["״]?פ/g, ' '));
  if (!k || GENERIC.test(k)) return true;
  // "העברה ב BIT", "BIT העברה": a payment channel and nothing else.
  return /bit|ביט|paybox|פייבוקס/i.test(d) && k.split(' ').every((w) => /^(bit|ביט|paybox|פייבוקס|העברה|ב|בביט|לביט)$/i.test(w));
}

// Same merchant when one key is a word-prefix of the other:
// "ארומה" matches "ארומה תל", but "קפה לנדוור" does not match "קפה גרג".
export function sameMerchant(a, b) {
  if (isGeneric(a) || isGeneric(b)) return false;
  const ka = merchantKey(a);
  const kb = merchantKey(b);
  if (!ka || !kb) return false;
  const [short, long] = ka.length <= kb.length ? [ka, kb] : [kb, ka];
  return long === short || long.startsWith(short + ' ');
}

export function topCategoryId(tx, categoriesById) {
  const c = categoriesById.get(tx.category_id);
  if (c && c.parent_id) return c.parent_id;
  return tx.category_id || null;
}

export function filterTxs(txs, { query = '', filter = 'all', categoriesById = new Map() } = {}) {
  const q = query.trim().toLowerCase();
  return txs.filter((tx) => {
    if (filter === 'expense' && tx.type === 'income') return false;
    if (filter === 'income' && tx.type !== 'income') return false;
    if (filter === 'fixed' && tx.nature !== 'fixed') return false;
    if (!q) return true;
    const cat = categoriesById.get(tx.category_id);
    const sub = categoriesById.get(tx.subcategory_id);
    // Also with punctuation and digits as spaces, so "בי פי" finds "בי.פי".
    const loose = (v) => String(v || '').toLowerCase().replace(/[0-9]+/g, ' ').replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    const lq = loose(q);
    return [tx.description, cat && cat.name, sub && sub.name].some((s) => String(s || '').toLowerCase().includes(q) || (lq && loose(s).includes(lq)));
  });
}

function sortKey(tx) {
  return String(tx.tx_date || '') + String(tx.created_at || '');
}

// Newest day first; inside a day, newest first.
export function groupByDay(txs) {
  const map = new Map();
  for (const tx of [...txs].sort((a, b) => (sortKey(a) < sortKey(b) ? 1 : -1))) {
    if (!map.has(tx.tx_date)) map.set(tx.tx_date, []);
    map.get(tx.tx_date).push(tx);
  }
  return [...map.entries()].map(([date, items]) => ({ key: date, date, items, net: netOf(items) }));
}

// Newest month first.
export function groupByMonth(txs, months) {
  return [...months].reverse()
    .map((mo) => {
      const items = txs.filter((tx) => inMonth(tx, mo)).sort((a, b) => (sortKey(a) < sortKey(b) ? 1 : -1));
      return { key: mo.y + '-' + mo.m, month: mo, items, net: netOf(items) };
    })
    .filter((g) => g.items.length);
}

function netOf(items) {
  return items.reduce((s, tx) => s + (tx.type === 'income' ? 1 : -1) * (Number(tx.amount) || 0), 0);
}

export function dayLabel(iso, today) {
  const { y, m, d } = parseDate(iso);
  const date = new Date(y, m, d);
  const base = WEEKDAYS[date.getDay()] + ', ' + d + '.' + (m + 1);
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diff = Math.round((t - date) / 86400000);
  if (diff === 0) return 'היום · ' + base;
  if (diff === 1) return 'אתמול · ' + base;
  return base;
}

// Spending per top-level expense category for the given months, against the
// monthly budget × number of months. Biggest first.
// share: how much of a line belongs to a month (a household whose month
// starts on another day passes period.js's periodShare).
export function categoryRows(txs, categories, budgets, months, share = monthShare) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const spent = new Map();
  let uncategorized = 0;
  for (const tx of txs) {
    if (tx.type === 'income') continue;
    const v = months.reduce((s, mo) => s + share(tx, mo), 0);
    if (!v) continue;
    const top = topCategoryId(tx, byId);
    if (!top || !byId.has(top)) { uncategorized += v; continue; }
    spent.set(top, (spent.get(top) || 0) + v);
  }
  const budgetOf = new Map(budgets.map((b) => [b.category_id, Number(b.monthly_amount) || 0]));
  const rows = categories
    .filter((c) => !c.parent_id && c.kind !== 'income')
    .map((c) => {
      const s = spent.get(c.id) || 0;
      const b = (budgetOf.get(c.id) || 0) * months.length;
      return { id: c.id, name: c.name, icon: c.icon || '', spent: s, budget: b, over: b > 0 && s > b, pct: b > 0 ? Math.min(100, Math.round((s / b) * 100)) : 0 };
    })
    .filter((r) => r.spent > 0 || r.budget > 0)
    .sort((a, b) => b.spent - a.spent);
  if (uncategorized > 0) rows.push({ id: null, name: 'בלי קטגוריה', icon: '', spent: uncategorized, budget: 0, over: false, pct: 0 });
  return rows;
}

// "46 קפה בארומה", "קפה 46", "₪1,200 מוסך" -> { amount, description }
export function parseQuickAdd(text) {
  const s = String(text || '');
  const m = s.match(/(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/);
  if (!m) return null;
  const amount = Number(m[1].replace(/,/g, '') + (m[2] ? '.' + m[2] : ''));
  const description = (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length))
    .replace(/[₪]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!amount || amount <= 0 || !description) return null;
  return { amount, description };
}

// The category last used for the same merchant, if any.
export function guessCategory(description, history) {
  if (!merchantKey(description)) return null;
  const hit = [...history]
    .sort((a, b) => (sortKey(a) < sortKey(b) ? 1 : -1))
    .find((tx) => tx.category_id && sameMerchant(tx.description, description));
  return hit ? { category_id: hit.category_id, subcategory_id: hit.subcategory_id || null } : null;
}

// What this household adds most often, for one-tap adding: [{ description, amount, category_id, subcategory_id, count }]
export function frequentMerchants(txs, today, limit = 4) {
  const since = isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 90));
  const groups = new Map();
  for (const tx of txs) {
    if (tx.type === 'income' || tx.nature === 'fixed' || String(tx.tx_date) < since) continue;
    const key = merchantKey(tx.description);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tx);
  }
  return [...groups.values()]
    .filter((g) => g.length >= 2)
    .sort((a, b) => b.length - a.length)
    .slice(0, limit)
    .map((g) => {
      const amounts = g.map((t) => Number(t.amount)).sort((a, b) => a - b);
      const latest = [...g].sort((a, b) => (sortKey(a) < sortKey(b) ? 1 : -1))[0];
      return { description: latest.description, amount: amounts[Math.floor(amounts.length / 2)], category_id: latest.category_id || null, subcategory_id: latest.subcategory_id || null, count: g.length };
    });
}

// Other transactions from the same merchant that a category change should also apply to.
export function sameMerchantIds(tx, txs) {
  return txs.filter((t) => t.id !== tx.id && t.type === tx.type && sameMerchant(t.description, tx.description)).map((t) => t.id);
}

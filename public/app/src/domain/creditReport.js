// "Only credit": the spending on the credit cards, without the fixed
// charges. Rent, kindergarten and the mortgage do not change from month to
// month; what a family can really cut is what it buys on the cards. This is
// the categories of those purchases, how much went on each card, and the
// same point in the month before. Pure: no DOM, no network.

import { categoryRows, monthShare, isoDate, merchantKey, topCategoryId } from './money.js';
import { isCardCharge } from './statement.js';
import { cardLabel } from './cards.js';

const round = (n) => Math.round(n * 100) / 100;

// A purchase on a card: it has a card, or it came from a card's statement
// file with no card chosen (no bank account, paid "credit"). A line typed in
// by hand with no card is not counted: the database marks every line
// 'credit' unless told otherwise, so that alone says nothing.
export function isCreditLine(t) {
  if (!t || t.type === 'income' || isCardCharge(t)) return false;
  if (t.card_id) return true;
  return !t.account_id && t.payment_method === 'credit' && (t.source === 'pdf' || t.source === 'ai-file' || t.source === 'wallet');
}

// The month before a household month ({ y, m, s }).
function monthBefore({ y, m, s }) {
  const d = new Date(y, m - 1, 1);
  return s ? { y: d.getFullYear(), m: d.getMonth(), s } : { y: d.getFullYear(), m: d.getMonth() };
}

// First day of a household month.
const startOf = ({ y, m, s }) => new Date(y, m, Math.min(s || 1, new Date(y, m + 1, 0).getDate()));

// months: the months shown (one month, or the last 12). today: to tell
// whether the month shown is still running; then it is compared with the
// month before up to the same day, not with all of it.
export function creditReport({ txs = [], cards = [], categories = [], months = [], today = new Date() } = {}) {
  const credit = txs.filter(isCreditLine);
  const share = (t) => months.reduce((s, mo) => s + monthShare(t, mo), 0);
  const lines = credit.filter((t) => t.nature !== 'fixed');
  const fixedLines = credit.filter((t) => t.nature === 'fixed' && share(t) > 0);

  const rows = categoryRows(lines, categories, [], months).filter((r) => r.spent > 0);
  const total = round(rows.reduce((s, r) => s + r.spent, 0));

  // Each card, biggest first. Lines from a card's file with no card: one row.
  const cardBy = new Map((cards || []).map((c) => [c.id, c]));
  const byCard = new Map();
  for (const t of lines) {
    const v = share(t);
    if (!v) continue;
    const key = t.card_id || '';
    byCard.set(key, (byCard.get(key) || 0) + v);
  }
  const perCard = [...byCard].map(([id, amount]) => ({
    id: id || null,
    label: id ? (cardBy.has(id) ? cardLabel(cardBy.get(id)) : 'כרטיס שנמחק') : 'כרטיס לא ידוע',
    amount: round(amount)
  })).sort((a, b) => b.amount - a.amount);

  // The month before, for one month only.
  let prev = null;
  if (months.length === 1) {
    const mo = months[0];
    const before = monthBefore(mo);
    const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const start = startOf(mo);
    const n = new Date(mo.y, mo.m + 1, 1);
    const running = t0 >= start && t0 < startOf({ y: n.getFullYear(), m: n.getMonth(), s: mo.s });
    // Same point in the month before: as many days in as today is.
    const days = Math.round((t0 - start) / 86400000);
    const b = startOf(before);
    const until = running ? isoDate(new Date(b.getFullYear(), b.getMonth(), b.getDate() + days)) : null;
    const prevLines = lines.filter((t) => !until || String(t.tx_date) <= until);
    const prevRows = categoryRows(prevLines, categories, [], [before]);
    const prevBy = new Map(prevRows.map((r) => [r.id, r.spent]));
    const prevTotal = round(prevRows.reduce((s, r) => s + r.spent, 0));
    for (const r of rows) r.prev = round(prevBy.get(r.id) || 0);
    prev = { month: before, total: prevTotal, until, diff: round(total - prevTotal), running };
  }

  const watch = months.length === 1 ? watchList({ lines, categories, rows, month: months[0] }) : null;

  return {
    total,
    monthly: months.length > 1 ? round(total / months.length) : total,
    rows,
    perCard,
    prev,
    watch,
    fixed: { count: fixedLines.length, amount: round(fixedLines.reduce((s, t) => s + share(t), 0)) },
    any: credit.length > 0
  };
}

// A way to spend less, by the category's name (the family names its own
// categories, so this goes by words in the name).
const TIPS = [
  [/מזון|סופר|אוכל|מכולת|קניות/, 'לכתוב רשימה לפני שיוצאים לסופר, ולהשוות מחירים בלשונית "קניות".'],
  [/מסעד|בילוי|פנאי|קפה|יציאות|בחוץ/, 'לקבוע מראש כמה יציאות בחודש, ולבשל בבית בשאר הערבים.'],
  [/רכב|דלק|תחבורה|חניה/, 'לרכז סידורים לנסיעה אחת, ולבדוק הנחות דלק של המועדון או הכרטיס.'],
  [/ביגוד|הלבשה|נעל|אופנה/, 'לקנות רק מה שתכננתם, ולחכות יומיים לפני קנייה שלא תכננתם.'],
  [/מנוי|תקשורת|סלולר|אינטרנט|טלוויזיה/, 'לעבור על המנויים ולבטל את מה שלא משתמשים בו.'],
  [/ילד|צעצוע|חוג/, 'לקבוע סכום קבוע לחודש לפינוקים ולצעצועים.'],
  [/בריאות|פארם|תרופ/, 'לבדוק מה מקבלים בהנחה דרך קופת החולים לפני שקונים בפארם.'],
  [/מתנ|אירוע|שמח/, 'לקבוע מראש סכום קבוע לכל מתנה.'],
  [/בית|דיור|ריהוט|חשמל|כלי/, 'לפני קנייה גדולה לבית: לחכות שבוע ולבדוק אם היא באמת צריכה להיות החודש.'],
  [/קניות אונליין|אונליין|אמזון|עלי/, 'להשאיר קניות באינטרנט בעגלה יום אחד לפני שמשלמים.']
];
export function savingTip(name) {
  const hit = TIPS.find(([re]) => re.test(String(name || '')));
  return hit ? hit[1] : 'לקבוע תקרה לקטגוריה הזו, ולבדוק באמצע החודש כמה נשאר.';
}

const nice = (n) => Math.max(50, Math.round(n / 50) * 50);

// "For next month, watch out": the categories where the card purchases of
// this month went above the family's own average of the 3 months before
// (by at least ₪100 and 15%), biggest rise first, up to 3; a category with
// no card purchases before (isNew, often a one-off) gets no goal. Each: by how
// much, the business most of it went to, a goal for next month (the average)
// and a tip. When nothing went up: a goal to cut 10% in the biggest one, so
// there is always one thing to work on. Months with no card purchases at all
// (before the first card file) are not averaged in.
function watchList({ lines, categories, rows, month }) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const catOf = (t) => { const top = topCategoryId(t, byId); return top && byId.has(top) ? top : null; };
  const before = [1, 2, 3].map((k) => { const d = new Date(month.y, month.m - k, 1); return { y: d.getFullYear(), m: d.getMonth(), ...(month.s ? { s: month.s } : {}) }; });
  const sums = new Map();
  let withData = 0;
  for (const mo of before) {
    let any = false;
    for (const t of lines) {
      const v = monthShare(t, mo);
      if (!v) continue;
      any = true;
      const top = catOf(t);
      sums.set(top, (sums.get(top) || 0) + v);
    }
    if (any) withData++;
  }
  if (!withData || !rows.length) return { items: [], goal: null, months: withData };
  const avgOf = (id) => (sums.get(id) || 0) / withData;
  const items = rows
    .map((r) => ({ r, avg: avgOf(r.id) }))
    .filter(({ r, avg }) => r.spent - avg >= Math.max(100, avg * 0.15))
    .sort((a, b) => (b.r.spent - b.avg) - (a.r.spent - a.avg))
    .slice(0, 3)
    .map(({ r, avg }) => {
      // The business most of this month's money in the category went to.
      const shops = new Map();
      for (const t of lines) {
        const v = monthShare(t, month);
        if (!v || catOf(t) !== r.id) continue;
        const k = merchantKey(t.description);
        if (!k) continue;
        const g = shops.get(k) || { name: String(t.description || '').replace(/\s*\d{3,}.*$/, '').trim(), amount: 0, times: 0 };
        g.amount += v; g.times++;
        shops.set(k, g);
      }
      const shop = [...shops.values()].sort((a, b) => b.amount - a.amount)[0] || null;
      return {
        id: r.id, name: r.name, spent: round(r.spent), avg: round(avg), over: round(r.spent - avg),
        goal: nice(avg), isNew: avg < 50, tip: savingTip(r.name),
        shop: shop && shop.amount >= r.spent * 0.3 ? { name: shop.name, amount: round(shop.amount), times: shop.times } : null
      };
    })
    // A habit that grew comes before something new this month (often a one-off).
    .sort((a, b) => Number(a.isNew) - Number(b.isNew));
  const big = rows[0];
  const cut = big ? nice(big.spent * 0.9) : 0;
  const goal = items.length || !big || big.spent - cut < 50 ? null : { id: big.id, name: big.name, spent: round(big.spent), goal: cut, save: round(big.spent - cut), tip: savingTip(big.name) };
  return { items, goal, months: withData };
}

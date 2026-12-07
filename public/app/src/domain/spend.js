// How much went on one thing over the last 12 months: a category, a
// sub-category, or a business. Pure.
import { monthShare, merchantKey, MONTH_NAMES, isGeneric } from './money.js';

const isExpense = (t) => t.type !== 'income';

// What each month cost, for the transactions that match.
export function monthlySeries(txs, months, match = () => true) {
  const mine = (txs || []).filter((t) => isExpense(t) && match(t));
  return months.map((mo) => Math.round(mine.reduce((s, t) => s + monthShare(t, mo), 0)));
}

// The year at a glance: total, a month on average, the dearest month.
export function spendStats(series, months) {
  const total = series.reduce((s, v) => s + v, 0);
  let top = -1;
  series.forEach((v, i) => { if (v > 0 && (top < 0 || v > series[top])) top = i; });
  return {
    total,
    avg: months.length ? Math.round(total / months.length) : 0,
    topIndex: top,
    topMonth: top >= 0 ? MONTH_NAMES[months[top].m] : null
  };
}

// The words to search for "every purchase at this place": the chain's name
// (its first word), so "שופרסל דיל" and "שופרסל אקספרס" both count.
// A first word that says what kind of place it is, not which one ("מסעדת
// הדסון" and "מסעדת שושנה" are two restaurants; "שכר דירה" is not a shop
// called "שכר"): then the first two words.
const KIND_FIRST = new Set(['שכר', 'מסעדת', 'מסעדה', 'מסעדות', 'קפה', 'בית', 'חברת', 'חברה', 'עיריית', 'מועצה', 'מועצת', 'תשלום', 'תשלומי', 'ביטוח', 'דמי', 'ועד', 'קופת', 'מרכז', 'חנות', 'מכולת', 'סופר', 'מספרת', 'פיצה', 'פיצריה', 'גן', 'מעון', 'צהרון', 'מרפאת', 'מרפאה', 'משכורת', 'הוראת', 'החזר', 'מנוי', 'אגרת', 'קניון', 'תחנת']);
export function chainQuery(description) {
  // (All "Bit" payments are not one shop.)
  if (isGeneric(description)) return '';
  const key = merchantKey(description);
  const [first = '', second = ''] = key.split(' ');
  if (KIND_FIRST.has(first)) return second ? first + ' ' + second : '';
  return first.length >= 3 ? first : key;
}

// The transactions behind one period (a month, or the 12 months), newest
// first: what a category's sheet lists under the bars.
export function periodTxs(txs, periodMonths, match = () => true) {
  return (txs || []).filter((t) => isExpense(t) && match(t) && periodMonths.some((mo) => monthShare(t, mo) > 0))
    .sort((a, b) => (a.tx_date < b.tx_date ? 1 : -1));
}

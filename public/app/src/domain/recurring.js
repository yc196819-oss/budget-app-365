// Payments that come every month, found in the lines themselves: most
// families never mark the rent or the phone bill as "fixed", and lines from
// a file come in "variable". A business charged once a month, in at least
// 3 of the last 4 months, about the same sum (within 15%) on about the same
// day (within 5 days), still charged this month or last, is taken as fixed.
// The household can say no (the key 'nf:' + the business). Pure.
//
// Such a line keeps nature 'variable' in the database; it gets nature
// 'fixed' and auto_fixed: true here, so every screen counts it as fixed.

import { merchantKey, isGeneric, parseDate } from './money.js';
import { isRefund } from './moves.js';


const ym = (iso) => String(iso).slice(0, 7);
const monthKey = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
const median = (v) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

export const notFixedKey = (t) => 'nf:' + (t.type === 'income' ? 'in:' : '') + merchantKey(t.description);

// Lines that say they are a loan or a mortgage. A mortgage with two tracks
// is charged twice in the same month, so "once a month" does not hold there.
export const MORTGAGE = /משכנת|mortgage/i;
export const LOAN = /הלוו?א(?:ה|ות|ת)|משכנת|\bloan\b|mortgage/i;

// Does the household have lines from this line's own source (the same card,
// the same bank account, or by hand) between two dates? If not, a payment
// missing there is a statement not uploaded yet, not a payment that stopped.
const sourceOf = (t) => (t.card_id ? 'c' + t.card_id : t.account_id ? 'a' + t.account_id : 'n');
export function coverage(txs) {
  const by = new Map();
  for (const t of txs || []) {
    const s = sourceOf(t);
    if (!by.has(s)) by.set(s, new Set());
    by.get(s).add(String(t.tx_date).slice(0, 10));
  }
  return (t, from, to) => [...(by.get(sourceOf(t)) || [])].some((d) => d >= from && d <= to);
}

// The keys ('nf:' + type + business) of the businesses found as fixed.
export function recurringKeys(txs, today = new Date(), no = new Set()) {
  const last4 = new Set([0, 1, 2, 3].map((i) => monthKey(new Date(today.getFullYear(), today.getMonth() - i, 1))));
  const recent = new Set([0, 1].map((i) => monthKey(new Date(today.getFullYear(), today.getMonth() - i, 1))));
  const groups = new Map();
  for (const t of txs || []) {
    if (!t || t.nature === 'fixed' || isRefund(t) || t.spread === 'year' || !(Number(t.amount) > 0) || !last4.has(ym(t.tx_date))) continue;
    if (isGeneric(t.description) || merchantKey(t.description).length < 3) continue;
    const key = notFixedKey(t);
    if (no.has(key)) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  const out = new Set();
  for (const [key, list] of groups) {
    const months = new Map();
    for (const t of list) months.set(ym(t.tx_date), [...(months.get(ym(t.tx_date)) || []), t]);
    // Once a month (a shop visited twice in a month is a shop, not a payment).
    if (months.size < 3 || ![...months.keys()].some((m) => recent.has(m))) continue;
    if ([...months.values()].some((l) => l.length > 1)) {
      // A loan or a mortgage in a few tracks: the same number of charges
      // every month (this month may still be missing some), the same total.
      if (!LOAN.test(list[0].description)) continue;
      const cur = monthKey(today);
      const full = [...months.entries()].filter(([m, l]) => m !== cur || l.length >= Math.max(...[...months.values()].map((x) => x.length))).map(([, l]) => l);
      const totals = full.map((l) => l.reduce((s, t) => s + Number(t.amount), 0));
      const mid = median(totals);
      if (full.length >= 2 && full.every((l) => l.length === full[0].length) && totals.every((a) => Math.abs(a - mid) <= mid * 0.15)) out.add(key);
      continue;
    }
    const amounts = list.map((t) => Number(t.amount));
    const mid = median(amounts);
    if (amounts.some((a) => Math.abs(a - mid) > mid * 0.15)) continue;
    const days = list.map((t) => parseDate(t.tx_date).d);
    const md = median(days);
    if (days.some((d) => { const x = Math.abs(d - md); return Math.min(x, 31 - x) > 5; })) continue;
    out.add(key);
  }
  return out;
}

// The lines, with the found ones marked fixed (auto_fixed: true).
export function withRecurring(txs, today = new Date(), no = new Set()) {
  const keys = recurringKeys(txs, today, no);
  if (!keys.size) return txs;
  return txs.map((t) => (t.nature !== 'fixed' && !isRefund(t) && t.spread !== 'year' && keys.has(notFixedKey(t)) ? { ...t, nature: 'fixed', auto_fixed: true } : t));
}

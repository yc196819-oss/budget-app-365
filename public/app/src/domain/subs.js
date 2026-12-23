// Subscriptions: one that started, a yearly one about to renew, and one that
// was cancelled and is still charged. One card at a time on home; the app
// itself cancels nothing and sends nothing. Pure.
//
// Only a line whose name is a known service (subNames.js), or a payment the
// household said is a subscription (loanAsk.js, 'fk:subs|…').
//
// What the household answered is kept with its other answers (dupe_ok):
//   'sk:<service>|<sum>'             it knows this one
//   'sy:<service>|<sum>|YYYY-MM-DD'  keeps it at this renewal
//   'sc:<service>|<sum>|YYYY-MM-DD'  cancelled that day: watch its charges
//   'so:<line id>'                   this late charge is fine

import { merchantKey, isoDate, parseDate } from './money.js';
import { isRefund } from './moves.js';
import { isTransfer } from './transfers.js';
import { serviceOf } from './subNames.js';

// A statement is uploaded weeks after the charge, so "new" is not "today":
// the card says when it was charged.
const NEW_DAYS = 45;
const RENEW_DAYS = 14;
// The business has 3 working days to stop, and a charge can be on its way.
const GRACE_DAYS = 7;
const LATE_DAYS = 60;

const near = (a, b, p = 0.12) => Math.abs(a - b) <= Math.max(a, b) * p;
const num = (t) => Number(t.amount);
const gap = (a, b) => { const x = parseDate(a), y = parseDate(b); return Math.round((Date.UTC(y.y, y.m, y.d) - Date.UTC(x.y, x.m, x.d)) / 864e5); };
const sourceOf = (t) => (t.card_id ? 'c' + t.card_id : t.account_id ? 'a' + t.account_id : 'n');
const tail = (s) => s.who.slice(0, 40) + '|' + Math.round(s.amount);

export const knownKey = (s) => 'sk:' + tail(s);
export const renewKey = (s) => 'sy:' + tail(s) + '|' + s.next;
export const cancelKey = (s, today) => 'sc:' + tail(s) + '|' + isoDate(today);
export const lateKey = (s) => 'so:' + s.line.id;

const readKey = (key) => { const p = String(key).slice(3).split('|'); return { type: String(key).slice(0, 2), who: p[0], sum: Number(p[1]), date: p[2] || null }; };
const about = (k, s) => k.who === s.who.slice(0, 40) && near(k.sum, s.amount, 0.2);

// The lines of one business, apart by their sums when it charges several in
// a month (three subscriptions through one app store). Newest first.
export function splitBySum(lines) {
  const parts = [];
  for (const t of [...lines].sort((a, b) => String(b.tx_date).localeCompare(String(a.tx_date)))) {
    const p = parts.filter((q) => near(num(q[0]), num(t)) && gap(t.tx_date, q[q.length - 1].tx_date) >= 20)
      .sort((a, b) => Math.abs(num(a[0]) - num(t)) - Math.abs(num(b[0]) - num(t)))[0];
    if (p) p.push(t); else parts.push([t]);
  }
  return parts;
}

// Every subscription found: { who, name, store, lines (newest first), line,
// amount, first }.
export function subscriptions(txs, answers = new Set()) {
  const said = new Set([...answers].filter((k) => String(k).startsWith('fk:subs|')).map((k) => String(k).split('|')[1]));
  const groups = new Map();
  for (const t of txs || []) {
    if (!t || t.type === 'income' || !(num(t) > 0) || isTransfer(t) || isRefund(t)) continue;
    const key = merchantKey(t.description);
    const s = serviceOf(t.description) || (said.has(key.slice(0, 45)) ? { id: null, store: false } : null);
    if (!s) continue;
    const who = s.id || key;
    if (!who) continue;
    if (!groups.has(who)) groups.set(who, { who, store: s.store, lines: [] });
    groups.get(who).lines.push(t);
  }
  const out = [];
  for (const g of groups.values()) {
    for (const lines of splitBySum(g.lines)) {
      const line = lines[0];
      out.push({ who: g.who, store: g.store, name: String(line.description || '').replace(/\(תשלום[^)]*\)/, '').trim().slice(0, 40), lines, line, amount: num(line), first: lines[lines.length - 1].tx_date });
    }
  }
  return out;
}

// What to show now, the most pressing first:
//   { state: 'late',  …, cancelled }   charged after it was cancelled
//   { state: 'renew', …, next, days }  a yearly one, two weeks ahead
//   { state: 'new',   …, monthly }     (monthly: charged twice already)
export function subsToShow(txs, { answers = new Set(), today = new Date() } = {}) {
  const now = isoDate(today);
  const keys = [...answers].map(String).filter((k) => /^s[kyc]:/.test(k)).map(readKey);
  const okLines = new Set([...answers].map(String).filter((k) => k.startsWith('so:')).map((k) => k.slice(3)));
  const subs = subscriptions(txs, answers);
  const firstOf = new Map();
  for (const t of txs || []) { const s = sourceOf(t); if (!firstOf.has(s) || t.tx_date < firstOf.get(s)) firstOf.set(s, t.tx_date); }

  const late = [], renew = [], fresh = [];
  for (const s of subs) {
    if (s.line.tx_date > now) continue;
    const mine = keys.filter((k) => about(k, s));
    const cancelled = mine.filter((k) => k.type === 'sc').map((k) => k.date).sort().pop() || null;
    const age = gap(s.line.tx_date, now);
    if (cancelled) {
      if (gap(cancelled, s.line.tx_date) > GRACE_DAYS && age <= LATE_DAYS && !okLines.has(s.line.id)) late.push({ ...s, state: 'late', cancelled });
      continue;
    }
    // Yearly: a year since the last charge, and none in between. (One that
    // came every month and stopped did not stop to become yearly.)
    if (!s.store) {
      const d = parseDate(s.line.tx_date);
      const next = isoDate(new Date(d.y + 1, d.m, d.d));
      const days = gap(now, next);
      const before = s.lines[1];
      const yearly = !before || gap(before.tx_date, s.line.tx_date) > 300;
      // Not when the same service is charged since at another sum.
      const moved = subs.some((o) => o !== s && o.who === s.who && o.line.tx_date > s.line.tx_date);
      if (yearly && !moved && s.amount >= 30 && days >= 0 && days <= RENEW_DAYS && !mine.some((k) => k.type === 'sy' && k.date === next)) renew.push({ ...s, state: 'renew', next, days });
    }
    // New: nothing before it, on a card or an account known well before.
    const monthly = s.lines.length > 1;
    if (gap(s.first, now) > NEW_DAYS + (s.store ? 31 : 0) || age > NEW_DAYS) continue;
    if (s.store && !monthly) continue;
    if (gap(firstOf.get(sourceOf(s.line)), s.first) < 60) continue;
    if (mine.some((k) => k.type === 'sk')) continue;
    // The same service charged before at another sum: its price changed.
    if (subs.some((o) => o !== s && o.who === s.who && o.first < s.first && !o.lines.some((t) => t.tx_date >= s.first) && gap(o.line.tx_date, s.first) <= 400)) continue;
    fresh.push({ ...s, state: 'new', monthly });
  }
  const byDate = (a, b) => b.line.tx_date.localeCompare(a.line.tx_date);
  return [...late.sort(byDate), ...renew.sort((a, b) => a.days - b.days), ...fresh.sort(byDate)];
}

// A subscription's price as the business writes it: 49.90, 320.
export const priceOf = (n) => (Number.isInteger(Number(n)) ? Number(n).toLocaleString('en-US') : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

// The message to the business. After a late charge it says so.
const dmy = (iso) => iso.split('-').reverse().map(Number).join('.');
export function cancelText(s, today = new Date()) {
  return s.state === 'late'
    ? 'שלום, ביטלתי את המנוי שלי ב-' + dmy(s.cancelled) + ', ובכל זאת חויבתי שוב ב-' + dmy(s.line.tx_date) + ' (' + priceOf(s.amount) + ' ש"ח). אבקש להפסיק את החיובים, להחזיר את הסכום ולאשר בכתב. תודה.'
    : 'שלום, אני מבקש/ת לבטל את המנוי שלי ולהפסיק את החיובים החל מהיום, ' + dmy(isoDate(today)) + '. אשמח לאישור בכתב. תודה.';
}

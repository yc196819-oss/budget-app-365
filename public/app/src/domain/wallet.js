// Payments that came from the phone (Google Wallet) and the card statement
// that shows them again a few weeks later. The statement's line is left out,
// and the expense that is already here is marked as confirmed by it. Pure:
// no DOM, no network.
//
// The names cannot be relied on: Wallet writes a business in English and the
// statement in Hebrew. The amount, the card and the day can.

import { similarText, installmentOf } from './statement.js';

export const WALLET = 'wallet';
const DAYS = 3;
const CHARGE_DAYS = 45;
const FOREIGN = /\((?:\$|€|£)[\d,.]+\)$/;

const cents = (n) => Math.round(Math.abs(Number(n) || 0) * 100);
const at = (iso) => Date.parse(String(iso).slice(0, 10) + 'T12:00:00Z') / 86400000;

// How well a statement line fits a payment from the phone: null when it
// does not, else lower is better.
function fit(t, w, { card, digits }) {
  const name = similarText(w.description, t.description);
  // Confirmed by a statement before: only that very line, uploaded again.
  if (w.original) return w.original.tx_date === t.date && cents(w.original.amount) === cents(t.amount) && w.original.description === t.description ? -1 : null;
  // Another card. (The digits of a card not in the app: also another one.)
  if (w.card_id && (card ? card !== w.card_id : digits)) return null;
  const inst = installmentOf(t.description);
  if (inst && inst.n !== 1) return null;
  const gap = at(t.date) - at(w.tx_date);
  // Wallet says the whole price, the statement one payment of it, dated by
  // its charge.
  const amount = inst ? t.amount * inst.of : t.amount;
  const off = Math.abs(amount - Number(w.amount));
  // A purchase in foreign currency was counted at the day's rate; the card
  // charges its own.
  const foreign = FOREIGN.test(w.description || '');
  if (off > (foreign ? Number(w.amount) * 0.06 : inst ? Math.max(1, inst.of * 0.05) : 0.001)) return null;
  // A file whose lines all carried the charge day: the day says little.
  const late = !!(t.chargeDay || inst);
  const days = t.chargeDay ? at(t.chargeDay) - at(w.tx_date) : gap;
  if (late ? days < -DAYS || days > CHARGE_DAYS : Math.abs(days) > DAYS) return null;
  // An amount that is only close is not enough without the business's name.
  if (foreign && !name) return null;
  return Math.abs(days) + (name ? 0 : 10) + off / 100;
}

// Marks the lines that are payments from the phone (t.wallet) and leaves
// them out. One payment stands for one line: two coffees at the same price,
// one from the phone, stay two. Run again when the card of the file changes.
// Only for a card's file: in a bank account's, a payment with the same
// amount is a possible duplicate like any other line (see flagDuplicates).
export function flagWallet(items, txs, { cardId = null, cards = [], fromCard = false } = {}) {
  const list = items.map((t) => (t.wallet ? { ...t, wallet: null, include: true } : t));
  const paid = (txs || []).filter((w) => w.source === WALLET && w.type === 'expense');
  if (!paid.length || !(fromCard || cardId)) return list;
  const byLast4 = new Map(cards.filter((c) => c.last4).map((c) => [String(c.last4), c.id]));
  const pairs = [];
  list.forEach((t, i) => {
    if (t.type === 'income' || t.saved || t.cardCharge || t.dupe === 'likely') return;
    const card = (t.card4 && byLast4.get(t.card4)) || (t.card4 ? null : cardId);
    for (const w of paid) {
      const score = fit(t, w, { card, digits: !!t.card4 });
      if (score !== null) pairs.push({ i, w, score });
    }
  });
  pairs.sort((a, b) => a.score - b.score || a.i - b.i);
  const used = new Set();
  for (const { i, w } of pairs) {
    if (list[i].wallet || used.has(w.id)) continue;
    used.add(w.id);
    list[i] = { ...list[i], include: false, wallet: { id: w.id, date: w.tx_date, description: w.description || '', amount: Number(w.amount) } };
  }
  return list;
}

// What saving the file changes in the payments themselves: each keeps what
// the statement said about it (so the same file again finds it), and takes
// the amount really charged. rows: the statement's own rows for these lines
// (toRows), by the same order. Returns [{ id, patch, before }].
export function confirmations(items, rows, txs) {
  const byId = new Map((txs || []).map((t) => [t.id, t]));
  const out = [];
  items.forEach((t, i) => {
    const w = byId.get(t.wallet && t.wallet.id);
    if (!w || w.original) return;
    const r = rows[i];
    const inst = installmentOf(t.description);
    const patch = { original: { tx_date: r.tx_date, amount: r.amount, description: r.description, card_id: r.card_id || null, account_id: null } };
    if (cents(w.amount) !== cents(r.amount)) patch.amount = r.amount;
    // One payment of a deal: named and dated as such, like the next ones.
    if (inst) { patch.description = r.description; patch.tx_date = r.tx_date; }
    if (!w.card_id && r.card_id) patch.card_id = r.card_id;
    out.push({ id: w.id, patch, before: Object.fromEntries(Object.keys(patch).map((k) => [k, w[k] ?? null])) });
  });
  return out;
}

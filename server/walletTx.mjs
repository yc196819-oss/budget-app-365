// A payment notification from the phone (see server/capture.js) → the
// expense it becomes. Pure: the server loads the household's rows, saves
// what this returns. The category comes from the household's own rules, then
// what it chose for the same business before, then plain words; what is still
// missing is asked from the AI by the server, after the expense is saved.

import { applyRules } from '../public/app/src/domain/rules.js';
import { categorizeFromHistory, categorizeByWords, fixedFromHistory, bestDuplicate } from '../public/app/src/domain/statement.js';
import { activeCards } from '../public/app/src/domain/cards.js';

export const SOURCE = 'wallet';
const MAX_AMOUNT = 1000000;
const REPEAT_MS = 2 * 60 * 1000;
const TYPED_MS = 3 * 60 * 60 * 1000;

// Only the notification's own words are checked, never the title: that is
// the business's name.
const DECLINED = /declin|not approved|unsuccessful|failed|couldn.t|נדח|נכשל|לא אושר|לא הושל/i;
const REFUND = /refund|revers|cancel|החזר|זיכוי|זוכ|בוטל/i;

// Why a notification is not an expense, or null when it is one.
//   declined, refund: the money did not go out (or came back)
//   unread: no amount with its currency, or no card digits (an offer, a
//     boarding pass, "the card was added")
export function whyNot({ body, parsed } = {}) {
  const p = parsed || {};
  if (DECLINED.test(body || '')) return 'declined';
  if (REFUND.test(body || '')) return 'refund';
  if (!(p.amount > 0) || p.amount >= MAX_AMOUNT || !p.currency || !p.last4) return 'unread';
  return null;
}

// The same words again within two minutes: the phone repeated itself.
export function isRepeat(note, others) {
  const at = new Date(note.received_at).getTime();
  return (others || []).some((o) => o.id !== note.id && (o.title || '') === (note.title || '') && (o.body || '') === (note.body || '')
    && Math.abs(at - new Date(o.received_at).getTime()) <= REPEAT_MS);
}

const SIGN = { USD: '$', EUR: '€', GBP: '£' };

// The expense. date: the day in Israel; rate: shekels for one unit of a
// foreign currency (the card's own charge may differ a little: the
// statement's amount replaces it, see domain/wallet.js).
export function toExpense({ parsed, date, rate = 1, cards = [], rules = [], history = [], categories = [] }) {
  const foreign = parsed.currency !== 'ILS';
  const amount = Math.round(parsed.amount * (foreign ? rate : 1) * 100) / 100;
  const name = String(parsed.merchant || 'תשלום בטלפון').slice(0, 100);
  const description = foreign ? name + ' (' + SIGN[parsed.currency] + parsed.amount.toFixed(2) + ')' : name;
  // Two cards with the same digits: not known which, so none.
  const hits = activeCards(cards).filter((c) => String(c.last4 || '') === parsed.last4);
  const card = hits.length === 1 ? hits[0] : null;
  let item = { type: 'expense', description, amount };
  item = applyRules([item], rules)[0];
  if (!item.category_id) item = categorizeFromHistory([item], history)[0];
  if (!item.category_id) item = categorizeByWords([item], categories)[0];
  item = fixedFromHistory([item], history)[0];
  return {
    type: 'expense',
    amount,
    description,
    tx_date: date,
    category_id: item.category_id || null,
    subcategory_id: item.subcategory_id || null,
    nature: item.nature === 'fixed' ? 'fixed' : 'variable',
    spread: 'month',
    source: SOURCE,
    payment_method: 'credit',
    ...(card ? { card_id: card.id, account_id: card.bank_account_id || null } : {})
  };
}

// The payment is already in the budget: its line came from a card's
// statement (same amount and card, a day apart or a similar name), or a person wrote it
// down that same day, in the last three hours.
export function alreadyIn(row, txs, now = Date.now()) {
  return (txs || []).some((t) => {
    if (t.type !== 'expense' || t.source === SOURCE || Math.abs(Number(t.amount) - row.amount) > 0.001) return false;
    if (t.import_id) return (!t.card_id || !row.card_id || t.card_id === row.card_id) && !!bestDuplicate({ ...row, date: row.tx_date }, [t]);
    const age = now - new Date(t.created_at).getTime();
    return t.tx_date === row.tx_date && age >= 0 && age <= TYPED_MS;
  });
}

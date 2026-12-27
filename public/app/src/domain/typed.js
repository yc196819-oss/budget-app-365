// Amounts typed into a form. People type them the way they see them in the
// bank's app or on a statement: "12,000", "₪ 8,400.50", "12,000 ש״ח",
// "45 אלף", "3,200-" (an overdraft, trailing minus), "−3,200" (a typographic minus
// pasted from a site). Pure.

import { parseAmount } from './statement.js';

// A number, or null for an empty box. NaN when something is written that is
// not an amount, so a form can say so instead of saving 0 or nothing.
export function typedAmount(v) {
  let s = String(v == null ? '' : v).replace(/ש["״]?ח|שקלים|שקל/g, ' ').trim();
  // Only a sign so far (the "במינוס" button before the digits): nothing yet.
  if (!s || /^[-−]$/.test(s)) return null;
  // "45 אלף" is 45,000.
  const k = s.match(/^([\d.,]+)\s*(?:אלף|K)$/i);
  if (k) { const n = parseAmount(k[1]); return n === null ? NaN : n * 1000; }
  const n = parseAmount(s);
  return n === null ? NaN : n;
}

// Is what is in the box fine to save? An empty box is (when allowed).
export const amountOk = (v, { negative = false, empty = true } = {}) => {
  const n = typedAmount(v);
  if (n === null) return empty;
  return Number.isFinite(n) && (negative || n >= 0);
};

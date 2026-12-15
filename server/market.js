// Turning a quote's price into shekels. Yahoo gives each quote in its own
// currency, and some markets quote in the minor unit: Tel Aviv in agorot
// (ILA), London in pence (GBp / GBX), Johannesburg in cents (ZAc). Kept
// apart from the server so it can be tested without the network; the app has
// the same rules in public/app/src/domain/assets.js (quoteRate).

const MINOR = { ILA: 'ILS', GBX: 'GBP', ZAC: 'ZAR' };

// { code, factor }: the major currency and what one quoted unit is in it.
function quoteCurrency(cur) {
  const raw = String(cur || 'USD').trim();
  if (raw === 'GBp') return { code: 'GBP', factor: 0.01 };
  if (raw === 'ZAc') return { code: 'ZAR', factor: 0.01 };
  const up = raw.toUpperCase();
  if (MINOR[up]) return { code: MINOR[up], factor: 0.01 };
  return { code: up, factor: 1 };
}

// The currencies (other than the shekel and the dollar, which the server
// already has) whose rate to the shekel is needed for these quotes.
function fxNeeded(quotes) {
  const out = new Set();
  for (const q of Object.values(quotes || {})) {
    if (!q || q.error) continue;
    const { code } = quoteCurrency(q.currency);
    if (code !== 'ILS' && code !== 'USD' && /^[A-Z]{3}$/.test(code)) out.add(code);
  }
  return [...out];
}

// Shekels for one quoted unit, or null when the rate is not known (better no
// live value than a wrong one).
function rateFor(currency, usdIls, fx = {}) {
  const { code, factor } = quoteCurrency(currency);
  const base = code === 'ILS' ? 1 : code === 'USD' ? Number(usdIls) : Number(fx && fx[code]);
  return base > 0 ? base * factor : null;
}

module.exports = { quoteCurrency, fxNeeded, rateFor };

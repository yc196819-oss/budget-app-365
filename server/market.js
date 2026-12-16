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

// ── benchmarks: "what if the same deposits had gone into an index" ──────
// Only these, so the endpoint can't be used to fetch anything else. The
// price index, without dividends (Yahoo has no total-return series for
// these); the app says so.
const BENCHMARKS = {
  sp500: { symbol: '^GSPC', label: 'S&P 500', currency: 'USD' },
  ta125: { symbol: '^TA125.TA', label: 'ת״א 125', currency: 'ILS' }
};

// Yahoo's chart JSON (interval=1mo) → [{ m: 'YYYY-MM', c }], one close a
// month, oldest first; months without a close are skipped.
function parseMonthly(json) {
  const r = json && json.chart && json.chart.result && json.chart.result[0];
  if (!r || !Array.isArray(r.timestamp)) return [];
  const closes = (r.indicators && r.indicators.quote && r.indicators.quote[0] && r.indicators.quote[0].close) || [];
  const byMonth = new Map();
  r.timestamp.forEach((t, i) => {
    const c = Number(closes[i]);
    if (!(c > 0)) return;
    const d = new Date(t * 1000);
    byMonth.set(d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'), c);
  });
  return [...byMonth].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([m, c]) => ({ m, c }));
}

module.exports = { quoteCurrency, fxNeeded, rateFor, BENCHMARKS, parseMonthly };

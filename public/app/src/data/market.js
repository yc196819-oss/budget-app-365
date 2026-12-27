import { useEffect, useState } from 'preact/hooks';
import { api } from '../lib/api.js';
import { readLocal, writeLocal } from '../lib/storage.js';
import { withLastKnown, keepLastKnown } from '../domain/assets.js';

// The last good prices (public market prices only, nothing of the
// household's), so a day the quotes server is down shows the last known
// worth, marked as such, instead of 0 for every investment with a symbol.
const LAST_KEY = 'market:last';
const readLast = () => { try { return JSON.parse(readLocal(LAST_KEY, 'null')); } catch (_e) { return null; } };

// Live prices for investments that have a symbol, through our own server
// (it fetches the quotes and the USD/ILS rate). Cached for 5 minutes.
const cache = new Map();

export function useMarket(symbols) {
  const key = symbols.slice().sort().join(',');
  const [state, setState] = useState(() => (cache.get(key) || {}).data || null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!key) { setState(null); return; }
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 5 * 60 * 1000) { setState(hit.data); return; }
    let alive = true;
    api('/api/market/quotes?symbols=' + encodeURIComponent(key))
      .then((raw) => {
        const data = withLastKnown(raw, readLast());
        writeLocal(LAST_KEY, JSON.stringify(keepLastKnown(raw, readLast())));
        cache.set(key, { data, at: Date.now() });
        if (alive) { setState(data); setError(null); }
      })
      .catch((err) => {
        if (!alive) return;
        const last = withLastKnown(null, readLast());
        if (last) setState(last);
        setError(err.message || 'market data unavailable');
      });
    return () => { alive = false; };
  }, [key]);
  return { market: state, error };
}

// Ten years of monthly closes of the benchmark indexes (S&P 500, TA-125) and
// of the dollar, for "what if the same deposits went into an index". Once per
// visit: the server keeps them for 12 hours.
let benchCache = null;
export function useBenchmarks(enabled) {
  const [state, setState] = useState(benchCache);
  useEffect(() => {
    if (!enabled || benchCache) return undefined;
    let alive = true;
    api('/api/market/history?b=sp500,ta125')
      .then((data) => { benchCache = data; if (alive) setState(data); })
      .catch(() => { /* no comparison then */ });
    return () => { alive = false; };
  }, [enabled]);
  return state;
}

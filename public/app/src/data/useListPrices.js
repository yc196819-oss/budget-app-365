import { useEffect, useRef, useState } from 'preact/hooks';
import { searchPricesRecent, getKosherPref, getArea, getClubs, getChainsShown } from './prices.js';
import { listCost } from '../domain/prices.js';
import { readLocal } from '../lib/storage.js';

// Prices on the list itself, once the family has set up the comparison (its
// kashrut chosen): the cheapest chain and each open thing's price there.
// Each name is looked up once (a mark or an amount does not search again,
// and the comparison opened from here uses the same answer);
// a quiet moment after the list changes, not on every letter.
// Returns null (nothing to show), { setup: true } (not set up yet) or listCost's answer.
export function useListPrices(hid, open, on = true) {
  const [out, setOut] = useState(null);
  const ctx = useRef(null);
  const names = [...new Set(open.map((i) => i.name))].sort().join('|');
  const shape = open.map((i) => i.id + ':' + (i.qty || '') + ':' + (i.barcode || '')).join('§');
  useEffect(() => {
    if (!on || !hid) return undefined;
    let live = true;
    const t = setTimeout(async () => {
      try {
        if (!ctx.current) {
          const pref = await getKosherPref(hid);
          if (!pref) { if (live) setOut({ setup: true }); return; }
          const [area, clubs, shown] = await Promise.all([getArea(hid).catch(() => null), getClubs(hid).catch(() => []), getChainsShown(hid).catch(() => [])]);
          ctx.current = { pref, area, clubs: new Set(clubs), shown };
        }
        if (!open.length) { if (live) setOut(null); return; }
        const catalog = await searchPricesRecent(open.map((i) => i.name));
        if (!live) return;
        const { pref, area, clubs, shown } = ctx.current;
        setOut(listCost(open, catalog, { area, pref, clubs, shown, strict: readLocal('price:strict:' + hid, '') === '1' }));
      } catch (_e) { if (live) setOut(null); }
    }, 600);
    return () => { live = false; clearTimeout(t); };
  }, [hid, on, names, shape]);
  // The comparison's settings changed (in the price panel): asked again.
  const reset = () => { ctx.current = null; };
  return [out, reset];
}

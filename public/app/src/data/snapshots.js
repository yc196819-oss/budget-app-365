import { useEffect, useState } from 'preact/hooks';
import { sb } from '../lib/supabase.js';

// The investments' worth night by night (investment_snapshots, written by the
// server's nightly run), for the long-term view's chart. Two years back at
// most: one row a night stays under the API's 1,000-row page.
const cache = new Map(); // hid -> rows

export function useSnapshots(hid) {
  const [state, setState] = useState(() => ({ status: hid && cache.has(hid) ? 'ready' : 'idle', rows: (hid && cache.get(hid)) || [] }));
  useEffect(() => {
    if (!hid) return undefined;
    if (cache.has(hid)) { setState({ status: 'ready', rows: cache.get(hid) }); return undefined; }
    let alive = true;
    setState({ status: 'loading', rows: [] });
    const now = new Date();
    const from = new Date(now.getFullYear() - 2, now.getMonth(), now.getDate()).toISOString().slice(0, 10);
    sb.from('investment_snapshots').select('snap_date,total_ils,detail').eq('household_id', hid).gte('snap_date', from).order('snap_date', { ascending: true })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) { setState({ status: 'error', rows: [] }); return; }
        cache.set(hid, data || []);
        setState({ status: 'ready', rows: data || [] });
      }, () => { if (alive) setState({ status: 'error', rows: [] }); });
    return () => { alive = false; };
  }, [hid]);
  return state;
}

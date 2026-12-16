import { useEffect, useState } from 'preact/hooks';
import { sb } from '../lib/supabase.js';
import { saveRow, snapshot as household } from './household.js';
import { applyTrade, openingTrade, position } from '../domain/portfolio.js';

// Buys and sells of the household's investments (table investment_trades),
// loaded when the long-term view opens. Saving a trade also keeps the
// investment's units and cost (average cost) in step, so everything else on
// the screen stays as it is.
const state = { hid: null, status: 'idle', list: [] };
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

async function load(hid) {
  Object.assign(state, { hid, status: 'loading', list: [] });
  emit();
  const { data, error } = await sb.from('investment_trades').select('id,investment_id,trade_date,side,units,price,fx,fees,note').eq('household_id', hid).order('trade_date', { ascending: true });
  if (state.hid !== hid) return;
  Object.assign(state, error ? { status: 'error', list: [] } : { status: 'ready', list: data || [] });
  emit();
}

export function useTrades(hid) {
  const [s, set] = useState(() => ({ ...state }));
  useEffect(() => { const fn = () => set({ ...state }); listeners.add(fn); return () => listeners.delete(fn); }, []);
  useEffect(() => { if (hid && (state.hid !== hid || state.status === 'idle')) load(hid); }, [hid]);
  return hid && s.hid === hid ? s : { status: 'idle', list: [] };
}

// Saves one trade. The first trade of an investment that already holds units
// first writes the position it had (openingTrade), so its history is whole.
// Returns { realized } (the gain booked by a sale) or throws.
export async function saveTrade(inv, trade, fx) {
  const hid = household().hid;
  const mine = state.list.filter((t) => t.investment_id === inv.id);
  const rows = [];
  if (!mine.length) { const open = openingTrade(inv, fx); if (open) rows.push(open); }
  const before = mine.length ? position(mine) : { units: Number(inv.units) || 0, cost: Number(inv.cost) || 0 };
  const next = applyTrade(before, trade);
  if (next.error) throw new Error(next.error);
  rows.push({ investment_id: inv.id, ...trade });
  const { data, error } = await sb.from('investment_trades').insert(rows.map((r) => ({ ...r, household_id: hid }))).select('id,investment_id,trade_date,side,units,price,fx,fees,note');
  if (error) throw error;
  state.list = [...state.list, ...(data || [])].sort((a, b) => (a.trade_date < b.trade_date ? -1 : a.trade_date > b.trade_date ? 1 : 0));
  emit();
  await saveRow('investments', { id: inv.id, units: Math.round(next.units * 1e6) / 1e6, cost: Math.round(next.cost * 100) / 100 });
  return { realized: next.realized };
}

export async function deleteTrade(inv, id) {
  const { error } = await sb.from('investment_trades').delete().eq('id', id).eq('household_id', household().hid);
  if (error) throw error;
  state.list = state.list.filter((t) => t.id !== id);
  emit();
  const pos = position(state.list.filter((t) => t.investment_id === inv.id));
  await saveRow('investments', { id: inv.id, units: Math.round(pos.units * 1e6) / 1e6, cost: Math.round(pos.cost * 100) / 100 });
}

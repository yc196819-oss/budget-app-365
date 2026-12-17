import { useEffect, useState } from 'preact/hooks';
import { sb } from '../lib/supabase.js';
import { saveRow, snapshot as household } from './household.js';
import { openingTrade, tradeChange } from '../domain/portfolio.js';

// Buys and sells of the household's investments (table investment_trades),
// loaded when the long-term view opens. Saving a trade also keeps the
// investment's units and cost (average cost) in step, so everything else on
// the screen stays as it is.
const COLS = 'id,investment_id,trade_date,side,units,price,fx,fees,note,created_at';
const state = { hid: null, status: 'idle', list: [] };
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

async function load(hid) {
  Object.assign(state, { hid, status: 'loading', list: [] });
  emit();
  const { data, error } = await sb.from('investment_trades').select(COLS).eq('household_id', hid).order('trade_date', { ascending: true }).order('created_at', { ascending: true });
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

// A trade that would leave a sale with more units than were held on its day.
// broken: { trade, held }; own: that sale is the trade being written.
export class TradeOrderError extends Error {
  constructor(broken, own = false) { super('too-many'); this.broken = broken; this.own = own; }
}

// The investment's trades as they stand, or, before the first one, the
// position it had (openingTrade), so a sale is measured against it.
function tradesOf(inv, fx) {
  const mine = state.list.filter((t) => t.investment_id === inv.id);
  if (mine.length) return { mine, opening: null };
  const opening = openingTrade(inv, fx);
  return { mine: opening ? [opening] : [], opening };
}

// Saves one trade. All the investment's trades are played again by date, so
// a trade written late (a sale from before the last buy) books the gain and
// leaves the cost it really did on its day. Throws TradeOrderError when a
// sale, this one or a later one, would sell more than was held on its day.
// Returns { realized } (the gain booked by a sale) or throws.
export async function saveTrade(inv, trade, fx) {
  const hid = household().hid;
  if (!(Number(trade.units) > 0) || !(Number(trade.price) > 0)) throw new Error('missing');
  const { mine, opening } = tradesOf(inv, fx);
  const row = { investment_id: inv.id, ...trade };
  const change = tradeChange(mine, { add: [row] });
  if (change.broken.length) throw new TradeOrderError(change.broken[0], change.broken[0].trade === row);
  const rows = opening ? [opening, row] : [row];
  const { data, error } = await sb.from('investment_trades').insert(rows.map((r) => ({ ...r, household_id: hid }))).select(COLS);
  if (error) throw error;
  state.list = [...state.list, ...(data || [])].sort((a, b) => (a.trade_date < b.trade_date ? -1 : a.trade_date > b.trade_date ? 1 : 0));
  emit();
  await saveRow('investments', { id: inv.id, units: Math.round(change.pos.units * 1e6) / 1e6, cost: Math.round(change.pos.cost * 100) / 100 });
  return { realized: change.realized };
}

// Deletes one trade, unless a later sale would then sell more than was held
// (deleting a buy it relied on): then TradeOrderError, and nothing changes.
export async function deleteTrade(inv, id) {
  const mine = state.list.filter((t) => t.investment_id === inv.id);
  const change = tradeChange(mine, { drop: [id] });
  if (change.broken.length) throw new TradeOrderError(change.broken[0]);
  const { error } = await sb.from('investment_trades').delete().eq('id', id).eq('household_id', household().hid);
  if (error) throw error;
  state.list = state.list.filter((t) => t.id !== id);
  emit();
  await saveRow('investments', { id: inv.id, units: Math.round(change.pos.units * 1e6) / 1e6, cost: Math.round(change.pos.cost * 100) / 100 });
}

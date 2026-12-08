import { sb } from '../lib/supabase.js';
import { useEffect, useState } from 'preact/hooks';

// The household's shopping list, shared and live: what one adds shows for the
// other within a second. Finished shoppings stay (cleared_at) for 120 days,
// for "the previous list" and "what you usually buy".
const DAYS = 120;
const COLS = 'id,name,qty,aisle,done,added_by,created_at,done_at,cleared_at,barcode,trip_id,list_id';

export async function loadShopping(hid) {
  const since = new Date(Date.now() - DAYS * 86400000).toISOString();
  const get = (cols) => sb.from('shopping_items').select(cols).eq('household_id', hid)
    .or('cleared_at.is.null,cleared_at.gte.' + since).order('created_at', { ascending: true }).limit(2000);
  let { data, error } = await get(COLS);
  // Before the prices update reaches the database there is no barcode column:
  // the list still loads, without the chosen products.
  if (error && /barcode/.test(String(error.message || ''))) ({ data, error } = await get(COLS.replace(',barcode', '').replace(',trip_id', '').replace(',list_id', '')));
  if (error) throw error;
  return data || [];
}

export async function addItems(hid, items, listId = null) {
  if (!items.length) return [];
  const rows = items.map((i) => ({ household_id: hid, name: i.name, qty: i.qty || null, aisle: i.aisle || 'other', ...(listId ? { list_id: listId } : {}) }));
  if (listId) touchList(listId);
  let { data, error } = await sb.from('shopping_items').insert(rows).select(COLS);
  if (error && /barcode/.test(String(error.message || ''))) ({ data, error } = await sb.from('shopping_items').insert(rows).select(COLS.replace(',barcode', '').replace(',trip_id', '').replace(',list_id', '')));
  if (error) throw error;
  return data || [];
}

export async function setDone(id, done) {
  const { error } = await sb.from('shopping_items').update({ done, done_at: done ? new Date().toISOString() : null }).eq('id', id);
  if (error) throw error;
}

export async function removeItem(id) {
  const { error } = await sb.from('shopping_items').delete().eq('id', id);
  if (error) throw error;
}

// "Finished shopping": what was bought leaves the list (and is remembered);
// what was not bought stays for next time.
export async function finishShopping(hid) {
  const { error } = await sb.from('shopping_items').update({ cleared_at: new Date().toISOString() })
    .eq('household_id', hid).eq('done', true).is('cleared_at', null);
  if (error) throw error;
}

export async function setArea(hid, area) {
  const { error } = await sb.from('households').update({ shop_area: String(area || '').trim().slice(0, 60) || null }).eq('id', hid);
  if (error) throw error;
}
export async function getArea(hid) {
  const { data } = await sb.from('households').select('shop_area').eq('id', hid).maybeSingle();
  return (data && data.shop_area) || '';
}

// The list, kept fresh: loaded once, then every change by anyone in the
// household arrives live.
export function useShopping(hid) {
  const [state, setState] = useState({ status: 'loading', items: [] });
  const reload = () => loadShopping(hid).then((items) => setState({ status: 'ready', items })).catch((e) => setState((s) => ({ ...s, status: s.items.length ? 'ready' : 'error', error: e.message })));
  useEffect(() => {
    if (!hid) return undefined;
    reload();
    if (!sb.channel) return undefined;
    let t = null;
    const soon = () => { clearTimeout(t); t = setTimeout(reload, 250); };
    const ch = sb.channel('shopping:' + hid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_items', filter: 'household_id=eq.' + hid }, soon)
      .subscribe();
    return () => { clearTimeout(t); try { sb.removeChannel(ch); } catch (_e) { /* closed */ } };
  }, [hid]);
  // Changes made here show at once, before the server answers.
  const patch = (fn) => setState((s) => ({ ...s, items: fn(s.items) }));
  return { ...state, reload, patch };
}

// A ready cart made this home's own by the advisor (its usual buying), as
// the advisor's list JSON; the app checks it (parseList) before showing it.
export async function personalCart(cart, usual, onList, request = '') {
  const { api } = await import('../lib/api.js');
  const j = await api('/api/ai/shop-cart', { method: 'POST', body: { cart, usual, onList, request } });
  return j && j.list ? j.list : null;
}

// A recipe (a link, its text or a photo) read by the advisor into its
// ingredients: { title, servings, items }. The photo is made smaller first
// and is not kept.
export async function readRecipe({ url = '', text = '', file = null } = {}) {
  const { api } = await import('../lib/api.js');
  let image = null;
  if (file) { const { shrinkImage } = await import('./feedback.js'); image = await shrinkImage(file, 1024 * 1024); }
  const j = await api('/api/ai/recipe', { method: 'POST', body: { url: url || undefined, text: text || undefined, image: image || undefined } });
  return j && j.recipe ? j.recipe : null;
}

// ── lists ──
const LCOLS = 'id,name,kind,created_at,updated_at,archived_at';
export async function loadLists(hid) {
  const { data, error } = await sb.from('shopping_lists').select(LCOLS).eq('household_id', hid).is('archived_at', null).order('created_at', { ascending: true });
  if (error) return null; // before the table: one list, as before
  return data || [];
}
export async function createList(hid, name, kind = null) {
  const { data, error } = await sb.from('shopping_lists').insert({ household_id: hid, name, kind }).select(LCOLS).single();
  if (error) throw error;
  return data;
}
export async function renameList(id, name) {
  const { error } = await sb.from('shopping_lists').update({ name, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}
// A list no longer needed: hidden (its items stay in the history).
export async function archiveList(id) {
  const { error } = await sb.from('shopping_lists').update({ archived_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}
// "למחוק את הרשימה": the list is hidden and what is still on it is removed.
// Things already bought and saved ("סיימתי לקנות") stay in the history, so
// "מה שאתם קונים בדרך כלל" and past shopping trips do not change.
export async function deleteList(id, itemIds = []) {
  if (itemIds.length) {
    const { error } = await sb.from('shopping_items').delete().in('id', itemIds);
    if (error) throw error;
  }
  await archiveList(id);
}
// The undo of deleteList: the list is back (its items are added again by the caller).
export async function restoreList(id) {
  const { error } = await sb.from('shopping_lists').update({ archived_at: null, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}
function touchList(id) {
  sb.from('shopping_lists').update({ updated_at: new Date().toISOString() }).eq('id', id).then(() => {}, () => {});
}

// A thing on the list, corrected: its name and amount (and the department
// its new name belongs to).
export async function updateItem(id, patch) {
  const { error } = await sb.from('shopping_items').update(patch).eq('id', id);
  if (error) throw error;
}

// "להזמין לרשימה": links to this household's shopping list for someone
// without an account (made, listed and cancelled by anyone in the household).
const call = async (...a) => (await import('../lib/api.js')).api(...a);
export const listInvites = (hid) => call('/api/shop/invites?hid=' + encodeURIComponent(hid));
export const makeInvite = (hid, label) => call('/api/shop/invites', { method: 'POST', body: { hid, label } });
// "אני בדרך לסופר": tells the others in the household. Answers { reached, others }.
export const onMyWay = (hid) => call('/api/shop/on-my-way', { method: 'POST', body: { hid } });
// Someone added to the list: if another in the home is on the way, the server tells them.
export const toldAdded = (hid, names) => call('/api/shop/added', { method: 'POST', body: { hid, names } }).catch(() => {});
export const cancelInvite = (hid, id) => call('/api/shop/invites/' + encodeURIComponent(id) + '?hid=' + encodeURIComponent(hid), { method: 'DELETE' });

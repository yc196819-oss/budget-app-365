import { sb } from '../lib/supabase.js';
import { api } from '../lib/api.js';
import { certLevel, isCert, searchTerm, chainHe, looser, score } from '../domain/prices.js';
import { barcodeForms } from '../domain/receipts.js';
import { CONFIG } from '../config.js';
import { readLocal, writeLocal } from '../lib/storage.js';

// A guest by a shopping link (no account): searches go through the server
// with the link's secret, and the choices stay in this browser.
let GUEST = null;
export function setGuest(token) { GUEST = token || null; }
export const isGuest = () => !!GUEST;
export async function guestCall(path, body, method = null) {
  const res = await fetch(CONFIG.apiBase + '/api/guest/shop/' + encodeURIComponent(GUEST) + path, { method: method || (body ? 'POST' : 'GET'), headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'request failed (' + res.status + ')');
  return json;
}
export const guestCheck = () => guestCall('');
const gGet = (k, fb) => { try { return JSON.parse(readLocal('guest:' + k, '')) ?? fb; } catch (_e) { return fb; } };
const gSet = (k, v) => writeLocal('guest:' + k, JSON.stringify(v));

// Prices for the shopping list: matched in our own catalog first (one call
// for the whole list), and only what is missing is asked of the price
// service through the server.

// The products by barcode (for a receipt's lines): { [barcode]: product },
// in the same shape as searchPrices' products. Read only.
// A store's short code ("2292999") is also asked as the full barcode
// ("7290002292999"), and the answer is kept under the code as printed.
// chain: the receipt's chain (its own produce codes are its alone).
export async function pricesByBarcode(codes, chain = null) {
  const printed = [...new Set((codes || []).map((c) => String(c || '').replace(/\D/g, '')).filter((c) => c.length >= 4 && c.length <= 14))].slice(0, 200);
  if (!printed.length || GUEST) return {};
  const asked = new Map();
  for (const c of printed) for (const b of barcodeForms(c, chain)) if (!asked.has(b)) asked.set(b, c);
  const { data, error } = await sb.rpc('price_by_barcodes', { p_barcodes: [...asked.keys()] });
  if (error) throw error;
  const out = {};
  for (const r of data || []) {
    const p = { ...r, names: String(r.names || '').split(' | ').filter(Boolean), offers: (r.offers || []).map((o) => (o && o.chain_name ? { ...o, chain_name: chainHe(o.chain_name) } : o)) };
    out[r.barcode] = p;
    const c = asked.get(r.barcode);
    // (The chain's own produce code before the shared one.)
    if (c && (!out[c] || /^98\d{12}$/.test(r.barcode))) out[c] = p;
  }
  return out;
}

// The products for every item on the list, as { [typed name]: [products] }.
// Items per request: 15 take ~3 seconds in the database at most (40 took
// ~8, the limit of a signed-in request).
const PART = 15;
export async function searchPrices(names) {
  const list = [...new Set(names.map((n) => String(n || '').trim()).filter(Boolean))].slice(0, 300);
  if (!list.length) return {};
  // Searched as the chains write it ("ביצה" as "ביצים"), each term once, and
  // kept under the name on the list.
  const terms = [...new Set(list.map(searchTerm))];
  // A long list in parts of 15, four at a time: one huge request could pass
  // the database's time limit, and a part that fails is asked once more.
  const ask = async (part) => {
    for (let tries = 0; ; tries++) {
      const { data, error } = GUEST ? await guestCall('/search', { queries: part }).then((j) => ({ data: j.rows, error: null }), (e) => ({ data: null, error: e })) : await sb.rpc('price_search', { p_queries: part });
      if (!error) return data || [];
      if (tries >= 1) throw error;
    }
  };
  const found = new Map(terms.map((t) => [t, []]));
  const run = async (list, into) => {
    const ps = [];
    for (let i = 0; i < list.length; i += PART) ps.push(list.slice(i, i + PART));
    for (let i = 0; i < ps.length; i += 4) {
      const got = await Promise.all(ps.slice(i, i + 4).map(ask));
      got.forEach((rows, k) => {
        const part = ps[i + k];
        for (const r of rows) {
          const term = into(part[r.q - 1]);
          if (term) found.get(term).push({ ...r, by: part[r.q - 1], names: String(r.names || '').split(' | ').filter(Boolean), offers: (r.offers || []).map((o) => (o && o.chain_name ? { ...o, chain_name: chainHe(o.chain_name) } : o)) });
        }
      });
    }
  };
  await run(terms, (t) => t);
  // What found nothing as written ("חלות לשבת", "קולה 1.5 ליטר שישייה"):
  // once more, looser, for the item as it was written.
  const again = new Map();
  // (Also what found only other things: "חצאי אפרסק בסירופ" found
  // products none of which has all its words and a price; 2026-12-17.)
  // (Those others are dropped: none of them is the item.)
  for (const t of terms) { if (!found.get(t).some((r) => score(t, r) > 0 && (r.offers || []).some((o) => o && o.price > 0))) { const l = looser(t); if (l && !again.has(l)) { again.set(l, t); found.set(t, []); } } }
  if (again.size) { try { await run([...again.keys()], (l) => again.get(l)); } catch (_e) { /* the first answers stand */ } }
  return Object.fromEntries(list.map((n) => [n, found.get(searchTerm(n)) || []]));
}

// The same names asked again within ten minutes (the list's prices, then the
// comparison opened from it) are answered from the first answer, not searched
// again. fresh: true searches anyway (after new prices were fetched).
// A name already being searched (the list's prices still on their way when
// the comparison opens) waits for that search instead of asking again.
const RECENT = new Map(); // name -> { rows, at }
const PENDING = new Map(); // name -> the search it is in
const RECENT_MS = 10 * 60 * 1000;
export async function searchPricesRecent(names, { fresh = false } = {}) {
  const now = Date.now();
  const list = [...new Set(names.map((n) => String(n || '').trim()).filter(Boolean))];
  const want = fresh ? list : list.filter((n) => !(RECENT.has(n) && now - RECENT.get(n).at < RECENT_MS) && !PENDING.has(n));
  const waits = fresh ? [] : [...new Set(list.filter((n) => !want.includes(n) && PENDING.has(n)).map((n) => PENDING.get(n)))];
  if (want.length) {
    const run = searchPrices(want).then((got) => { for (const n of want) RECENT.set(n, { rows: got[n] || [], at: now }); });
    for (const n of want) PENDING.set(n, run);
    try { await run; } finally { for (const n of want) if (PENDING.get(n) === run) PENDING.delete(n); }
  }
  await Promise.all(waits.map((w) => w.catch(() => {})));
  return Object.fromEntries(list.map((n) => [n, (RECENT.get(n) || {}).rows || []]));
}

// Ask the service for items with nothing in our catalog; then check on it.
// (A guest does not send the price service looking: the catalog only.)
export const fetchPrices = (hid, queries) => (GUEST ? Promise.resolve({}) : api('/api/prices/fetch', { method: 'POST', body: { hid, queries } }));
export const fetchStatus = (runId) => api('/api/prices/fetch/' + encodeURIComponent(runId));

// The household's kashrut: the certifiers it relies on (a list), "any" for
// no preference, or null when not chosen yet (a level from before asks again).
export async function getKosherPref(hid) {
  if (GUEST) { const k = gGet('kosher', null); return Array.isArray(k) ? k.filter(isCert) : k === 'any' ? 'any' : null; }
  const { data } = await sb.from('price_prefs').select('kosher,certs').eq('household_id', hid).maybeSingle();
  if (!data) return null;
  const certs = (data.certs || []).filter(isCert);
  if (certs.length) return certs;
  return data.kosher === 'any' ? 'any' : null;
}
export async function setKosherPref(hid, pref) {
  if (GUEST) { gSet('kosher', Array.isArray(pref) && pref.length ? pref.filter(isCert) : 'any'); return; }
  const certs = Array.isArray(pref) ? pref.filter(isCert) : [];
  const kosher = !certs.length ? 'any' : certs.every((c) => certLevel(c) === 'regular') ? 'regular' : 'mehadrin';
  const { error } = await sb.from('price_prefs').upsert({ household_id: hid, kosher, certs, updated_at: new Date().toISOString() }, { onConflict: 'household_id' });
  if (error) throw error;
}
// The chains whose customers club or credit card the family has
// ('rami-levy:club', 'shufersal:card'): their deals count for them. Before the
// database has the column, none.
export async function getClubs(hid) {
  if (GUEST) return (gGet('clubs', []) || []).filter((c) => /^[a-z0-9-]{1,40}:(club|card)$/.test(c));
  const { data, error } = await sb.from('price_prefs').select('clubs').eq('household_id', hid).maybeSingle();
  if (error || !data) return [];
  return (data.clubs || []).filter((c) => /^[a-z0-9-]{1,40}:(club|card)$/.test(c));
}
// Chains open on Shabbat the family brought back into its comparison.
export async function getChainsShown(hid) {
  if (GUEST) return (gGet('chains', []) || []).filter((c) => /^[a-z0-9-]{1,40}$/.test(c));
  const { data, error } = await sb.from('price_prefs').select('chains_shown').eq('household_id', hid).maybeSingle();
  if (error || !data) return [];
  return (data.chains_shown || []).filter((c) => /^[a-z0-9-]{1,40}$/.test(c));
}
export async function setChainsShown(hid, chains) {
  const list = [...new Set((chains || []).filter((c) => /^[a-z0-9-]{1,40}$/.test(c)))].slice(0, 40);
  if (GUEST) { gSet('chains', list); return; }
  const { error } = await sb.from('price_prefs').upsert({ household_id: hid, chains_shown: list, updated_at: new Date().toISOString() }, { onConflict: 'household_id' });
  if (error) throw error;
}
export async function setClubs(hid, clubs) {
  const list = [...new Set((clubs || []).filter((c) => /^[a-z0-9-]{1,40}:(club|card)$/.test(c)))].slice(0, 80);
  if (GUEST) { gSet('clubs', list); return; }
  const { error } = await sb.from('price_prefs').upsert({ household_id: hid, clubs: list, updated_at: new Date().toISOString() }, { onConflict: 'household_id' });
  if (error) throw error;
}
// This household's word on a product: the certifier its package shows (one
// per household).
export async function voteKosher(hid, barcode, cert) {
  if (GUEST) return;
  const { error } = await sb.from('kosher_votes').upsert({ household_id: hid, barcode, cert, level: certLevel(cert) }, { onConflict: 'barcode,household_id' });
  if (error) throw error;
}
// Where the family lives, and the branch found near it at each chain.
export async function getArea(hid) {
  if (GUEST) return null;
  const [{ data: a }, { data: s }] = await Promise.all([
    sb.from('household_area').select('city_code,city,hood,max_km,lat,lon').eq('household_id', hid).maybeSingle(),
    sb.from('household_stores').select('chain,chain_name,store_id,name,address,city,km,kind,lat,lon').eq('household_id', hid)
  ]);
  return a ? { ...a, stores: s || [] } : null;
}
// `point`: the family's location, already rounded on the phone (or none).
export const setArea = (hid, city_code, hood, max_km = 5, point = null) => api('/api/prices/area', { method: 'POST', body: { hid, city_code, hood, max_km, ...(point ? { lat: point.lat, lon: point.lon } : {}) } });
// How many chains are near a settlement at each distance, 0 to 10 km.
export const findReach = (code, point = null) => api('/api/prices/reach?city_code=' + encodeURIComponent(code) + (point ? '&lat=' + point.lat + '&lon=' + point.lon : ''));
// The settlement at a (rounded) location, for "use my location".
export const placeAt = (point) => api('/api/prices/place-at?lat=' + point.lat + '&lon=' + point.lon);
export const findPlaces = (q) => api('/api/prices/places?q=' + encodeURIComponent(q));
// The product picked for a line on the list.
export async function pickProduct(itemId, barcode) {
  if (GUEST) return;
  const { error } = await sb.from('shopping_items').update({ barcode }).eq('id', itemId);
  if (error) throw error;
}

// The owner: a first catalog, and products waiting for a kashrut word.
export const productImages = (barcodes) => (GUEST ? guestCall('/images', { barcodes }) : api('/api/prices/images', { method: 'POST', body: { barcodes } }));
export const loadStart = () => api('/api/admin/prices/load', { method: 'POST', body: {} });
export const loadState = () => api('/api/admin/prices/load');
export const seedStart = (part) => api('/api/admin/prices/seed', { method: 'POST', body: { part } });
export const seedStatus = (runId) => api('/api/admin/prices/seed/' + encodeURIComponent(runId));
export const kosherList = (q = '') => api('/api/admin/kosher' + (q ? '?q=' + encodeURIComponent(q) : ''));
export const kosherConfirm = (barcodes, cert) => api('/api/admin/kosher', { method: 'POST', body: { barcodes, cert } });
// Kashrut from the open product database for the most common products.
export const kosherOpenState = () => api('/api/admin/kosher/open');
export const kosherOpenStart = (limit = 200) => api('/api/admin/kosher/open', { method: 'POST', body: { limit } });
// The list of common food products whose kashrut is unknown, to fill in.
export const kosherTodo = (limit = 2000) => api('/api/admin/kosher/todo?limit=' + limit);
// The owner's kashrut review ("כשרות" in the owner's dashboard).
const KR = '/api/admin/kashrut';
export const kashrutList = ({ view = 'todo', q = '', offset = 0 } = {}) => api(KR + '?view=' + encodeURIComponent(view) + '&offset=' + offset + (q ? '&q=' + encodeURIComponent(q) : ''));
export const kashrutDetail = (barcode) => api(KR + '/' + encodeURIComponent(barcode));
export const kashrutAddSource = (barcode, source) => api(KR + '/' + encodeURIComponent(barcode) + '/source', { method: 'POST', body: source });
export const kashrutVerify = (barcode, sourceId, note) => api(KR + '/' + encodeURIComponent(barcode) + '/verify', { method: 'POST', body: { source_id: sourceId, note } });
export const kashrutMissing = (barcode, note) => api(KR + '/' + encodeURIComponent(barcode) + '/missing', { method: 'POST', body: { note } });
// Every food product still waiting, to fill in outside the app.
// The file of everything still waiting: built on the server in the background.
export const kashrutFileStatus = () => api('/api/admin/kashrut-file');
export const kashrutFileStart = () => api('/api/admin/kashrut-file', { method: 'POST' });
export const kashrutFileGet = (name) => api('/api/admin/kashrut-file/' + encodeURIComponent(name));

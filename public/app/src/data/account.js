import { sb } from '../lib/supabase.js';
import { api } from '../lib/api.js';
import { track } from '../lib/telemetry.js';
import { load } from './household.js';

// Everything of the household that this person can see (RLS decides), plus
// their own settings. A table that fails is listed, not silently dropped.
const HOUSEHOLD_TABLES = ['transactions', 'categories', 'category_budgets', 'bank_accounts', 'credit_cards', 'goals', 'installments', 'loans', 'investments', 'trips', 'shared_decisions', 'decision_messages', 'decision_votes', 'advisor_memories', 'card_pending', 'memberships'];
const PAGE = 1000;

async function all(table, col, value) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb.from(table).select('*').eq(col, value).range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE) return rows;
  }
}

export async function exportAll(hid, userId) {
  track('export');
  const out = { exported_at: new Date().toISOString(), household_id: hid, tables: {}, failed: [] };
  const jobs = HOUSEHOLD_TABLES.map((t) => [t, 'household_id', hid]).concat([['user_settings', 'user_id', userId]]);
  await Promise.all(jobs.map(async ([t, col, v]) => {
    try { out.tables[t] = await all(t, col, v); } catch (_e) { out.failed.push(t); }
  }));
  return out;
}

export async function binItems(hid) {
  const { data, error } = await sb.from('recycle_bin').select('id,tbl,data,removed_at')
    .eq('household_id', hid).is('restored_at', null).is('batch', null)
    .gte('removed_at', new Date(Date.now() - 30 * 86400000).toISOString())
    .order('removed_at', { ascending: false }).limit(200);
  if (error) throw error;
  return data || [];
}

export async function restore(id, hid, userId) {
  track('restore');
  const { error } = await sb.rpc('restore_from_bin', { p_id: id });
  if (error) throw error;
  await load(hid, userId, { force: true });
}

// "Start over": the owner only. The server sends the code and does the removal.
export async function myRole(userId) {
  const { data } = await sb.from('memberships').select('role').eq('user_id', userId).limit(1);
  return (data && data[0] && data[0].role) || null;
}
export function startOverCode() { return api('/api/household/start-over/code', { method: 'POST', body: {} }); }
export function startOver(code, confirm) { return api('/api/household/start-over', { method: 'POST', body: { code, confirm } }); }

// What one "start over" removed, as one line in the recycle bin.
export async function binBatches(hid) {
  const { data, error } = await sb.rpc('bin_batches', { p_household: hid });
  if (error || !Array.isArray(data)) return [];
  return data.filter((b) => b && b.batch);
}
export async function restoreBatch(batch, hid, userId) {
  track('restore');
  const { error } = await sb.rpc('restore_batch', { p_batch: batch });
  if (error) throw error;
  await load(hid, userId, { force: true });
}

// The owner's numbers; anyone else gets "not allowed", and sees nothing.
export async function adminStats() {
  try { return await api('/api/admin/stats'); } catch (_e) { return null; }
}

// The one invitation back to people who stopped before the end of sign-up.
export async function adminReengage() {
  try { return await api('/api/admin/reengage'); } catch (_e) { return null; }
}
// Who got which email, when, whether they clicked it, and who asked to stop.
export const mailHistory = () => api('/api/admin/mail/history');
export function sendReengage(campaign = 'start', { test = false, limit } = {}) {
  return api('/api/admin/reengage', { method: 'POST', body: { campaign, test, ...(limit ? { limit } : {}) } });
}

// Who came in today, what they did, and how each one is doing.
export async function adminToday() {
  try { return await api('/api/admin/today'); } catch (_e) { return undefined; }
}
// One person's email, only when the owner asks (by their label).
export async function adminEmail(who) {
  try { return (await api('/api/admin/email?who=' + encodeURIComponent(who))).email || ''; } catch (_e) { return ''; }
}

// A question about the numbers (only totals are sent to the AI).
export const adminAsk = (q, stats) => api('/api/admin/ask', { method: 'POST', body: { q, stats } });

export async function adminLive() {
  try { return await api('/api/admin/live'); } catch (_e) { return null; }
}

export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// The monthly summary by email: only for whoever said yes. null = not asked yet.
export async function monthlyMailChoice(userId) {
  const { data, error } = await sb.from('mail_prefs').select('monthly').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data ? data.monthly === true : null;
}
export async function monthlyMailOn(userId) { return (await monthlyMailChoice(userId)) === true; }
export async function setMonthlyMail(userId, on) {
  const { error } = await sb.from('mail_prefs').upsert({ user_id: userId, monthly: !!on, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
}
// The weekly summary by email (Sunday evening): only for whoever turned it on.
// Throws before the database has the column, so the switch stays hidden.
export async function weeklyMailOn(userId) {
  const { data, error } = await sb.from('mail_prefs').select('weekly').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return !!(data && data.weekly === true);
}
export async function setWeeklyMail(userId, on) {
  const { error } = await sb.from('mail_prefs').upsert({ user_id: userId, weekly: !!on, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
}
// The owner: the monthly email to themselves, or to everyone who has not had it.
export const priceReach = () => api('/api/admin/prices/reach');
export const priceService = () => api('/api/admin/prices/service');
export const priceSample = (input) => api('/api/admin/prices/sample', { method: 'POST', body: input ? { input } : {} });
export const priceRun = (runId) => api('/api/admin/prices/sample/' + encodeURIComponent(runId));
export const testMonthlyMail = () => api('/api/admin/monthly-mail/test', { method: 'POST' });
export const sendMonthlyMail = () => api('/api/admin/monthly-mail/send', { method: 'POST' });

// The demo household (owner only): a session for a new tab, and its data
// rebuilt up to today.
export const demoSession = () => api('/api/admin/demo/session', { method: 'POST', body: {} });
export const demoRefresh = () => api('/api/admin/demo/refresh', { method: 'POST', body: {} });

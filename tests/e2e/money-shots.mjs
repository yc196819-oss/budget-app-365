// Opens a made-up household from tests/fixtures/money-households.mjs in the
// app (fake Supabase), for the money rounds' tests and screenshots.
import { mockSupabase, signIn, collectErrors } from './helpers.mjs';
import { CATEGORIES, buildTxs, todayOf } from '../fixtures/money-households.mjs';

export async function openMoneyHousehold(browser, server, h, hash = '#/home', { width = 390, height = 900, dark = false, setup = () => {}, axe = false } = {}) {
  // axe: the accessibility check is a script added to the page, so the page's CSP is skipped.
  const page = await browser.newPage({ viewport: { width, height }, colorScheme: dark ? 'dark' : 'light', ...(axe ? { bypassCSP: true, reducedMotion: 'reduce' } : {}) });
  const today = todayOf(h);
  await page.clock.setFixedTime(new Date(today.getFullYear(), today.getMonth(), today.getDate(), 10));
  const hid = 'h1';
  const db = {
    hid,
    tables: {
      transactions: buildTxs(h).map((t) => ({ household_id: hid, created_by: 'u1', created_at: t.tx_date + 'T10:00:00Z', ...t })),
      categories: CATEGORIES.map((c) => ({ ...c, household_id: hid, kind: c.id.startsWith('c-salary') || c.id === 'c-other-in' ? 'income' : 'expense' })),
      category_budgets: (h.budgets || []).map((b) => ({ household_id: hid, ...b })),
      memberships: [{ household_id: hid, user_id: 'u1', display_name: 'משפחת ' + h.key, role: 'owner', created_at: '2026-01-01' }],
      bank_accounts: (h.accounts || []).map((a) => ({ household_id: hid, ...a })),
      credit_cards: (h.cards || []).map((c) => ({ household_id: hid, ...c })),
      dupe_ok: [], goals: [], installments: (h.installments || []).map((i) => ({ household_id: hid, ...i })), loans: (h.loans || []).map((l) => ({ household_id: hid, ...l })),
      households: [{ id: hid, name: 'בית', people: h.people || 3, income_expectations: [], month_start_day: h.startDay || 1 }]
    }
  };
  setup(db);
  const errors = collectErrors(page);
  await mockSupabase(page, db);
  await signIn(page, server.base);
  await page.goto(server.base + '/app/' + hash);
  return { page, db, errors };
}

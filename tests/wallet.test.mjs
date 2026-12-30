import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { whyNot, isRepeat, toExpense, alreadyIn } from '../server/walletTx.mjs';
import { flagWallet, confirmations } from '../public/app/src/domain/wallet.js';
import { prepare, toRows, summary } from '../public/app/src/domain/statement.js';
import { withoutSaved } from '../public/app/src/domain/sources.js';
const require = createRequire(import.meta.url);
const { parseWallet } = require('../server/capture');
const walletSaver = require('../server/walletSave');
const { parseImport } = require('../server/importParse');

const CARDS = [{ id: 'c1', name: 'כרטיס א', last4: '4821', bank_account_id: 'a1' }, { id: 'c2', name: 'כרטיס ב', last4: '1234', bank_account_id: 'a1' }];
const CATS = [{ id: 'food', name: 'אוכל', parent_id: null, kind: 'expense' }, { id: 'cafe', name: 'מסעדות', parent_id: 'food', kind: 'expense' }];
const note = (title, body, o = {}) => ({ id: 'n1', received_at: '2026-11-10T10:00:00Z', title, body, parsed: parseWallet({ title, text: body }), transaction_id: null, ...o });

// ── from a notification to an expense ──

test('a payment is an expense; a refusal, a refund and an offer are not', () => {
  assert.equal(whyNot(note('CORNER DINER', '₪3.00 with Example Card ••4821')), null);
  assert.equal(whyNot(note('CORNER DINER', '₪3.00 declined with Example Card ••4821')), 'declined');
  assert.equal(whyNot(note('CORNER DINER', 'התשלום נדחה ₪3.00 כרטיס 4821')), 'declined');
  assert.equal(whyNot(note('CORNER DINER', '₪3.00 refund to Example Card ••4821')), 'refund');
  assert.equal(whyNot(note('Google Wallet', 'Save ₪20 on your next ride')), 'unread');
  assert.equal(whyNot(note('Google Wallet', 'הכרטיס נוסף בהצלחה')), 'unread');
  // The business's name is never read as a refusal.
  assert.equal(whyNot(note('Failed Bakery', '₪3.00 with Example Card ••4821')), null);
});

test('the expense: the card by its digits, the category by rule, then by the last choice', () => {
  const p = parseWallet({ title: 'CORNER DINER', text: '₪3.00 with Example Card ••4821' });
  const base = { parsed: p, date: '2026-11-10', cards: CARDS, categories: CATS };
  const plain = toExpense(base);
  assert.deepEqual(plain, { type: 'expense', amount: 3, description: 'CORNER DINER', tx_date: '2026-11-10', category_id: null, subcategory_id: null, nature: 'variable', spread: 'month', source: 'wallet', payment_method: 'credit', card_id: 'c1', account_id: 'a1' });
  const history = [{ type: 'expense', description: 'Corner Diner', category_id: 'food', subcategory_id: 'cafe', tx_date: '2026-10-01' }];
  assert.equal(toExpense({ ...base, history }).subcategory_id, 'cafe');
  const rules = [{ type: 'expense', match: 'corner diner', category_id: 'gifts', subcategory_id: null }];
  assert.equal(toExpense({ ...base, history, rules }).category_id, 'gifts');
  // Digits of no card, or of two: no card is guessed.
  assert.equal(toExpense({ ...base, cards: [] }).card_id, undefined);
  assert.equal(toExpense({ ...base, cards: [...CARDS, { id: 'c3', last4: '4821' }] }).card_id, undefined);
});

test('a purchase in dollars is counted in shekels, and says so', () => {
  const p = parseWallet({ title: 'Book Shop', text: '$12.00 with Example Card ••4821' });
  const r = toExpense({ parsed: p, date: '2026-11-10', rate: 3.5, cards: CARDS });
  assert.equal(r.amount, 42);
  assert.equal(r.description, 'Book Shop ($12.00)');
});

test('the same notification again within two minutes is a repeat; later it is another purchase', () => {
  const n = note('A', '₪3.00 with X ••4821');
  assert.equal(isRepeat(n, [n]), false);
  assert.equal(isRepeat(n, [{ ...n, id: 'n0', received_at: '2026-11-10T09:59:10Z' }]), true);
  assert.equal(isRepeat(n, [{ ...n, id: 'n0', received_at: '2026-11-10T09:50:00Z' }]), false);
  assert.equal(isRepeat(n, [{ ...n, id: 'n0', title: 'B', received_at: '2026-11-10T09:59:10Z' }]), false);
});

test('already written down: typed the same day a moment ago, or from a statement', () => {
  const row = { type: 'expense', amount: 18, description: 'CAFE', tx_date: '2026-11-10', card_id: 'c1' };
  const now = Date.parse('2026-11-10T10:00:00Z');
  const typed = { type: 'expense', amount: 18, description: 'קפה', tx_date: '2026-11-10', source: 'manual', created_at: '2026-11-10T09:30:00Z' };
  assert.equal(alreadyIn(row, [typed], now), true);
  assert.equal(alreadyIn(row, [{ ...typed, created_at: '2026-11-10T03:00:00Z' }], now), false);
  assert.equal(alreadyIn(row, [{ ...typed, amount: 19 }], now), false);
  assert.equal(alreadyIn(row, [{ ...typed, source: 'wallet' }], now), false, 'two coffees from the phone are two');
  const filed = { ...typed, import_id: 'i1', source: 'pdf', card_id: 'c1', created_at: '2026-11-01T00:00:00Z' };
  assert.equal(alreadyIn(row, [filed], now), true);
  assert.equal(alreadyIn(row, [{ ...filed, card_id: 'c2' }], now), false);
});

// ── the server's part, on a made-up database ──

function fakeDb(tables) {
  const from = (name) => {
    const rows = tables[name] || (tables[name] = []);
    const q = { f: [], op: 'select' };
    const run = () => {
      const hit = rows.filter((r) => q.f.every((fn) => fn(r)));
      if (q.op === 'insert') {
        if (q.row.id && rows.some((r) => r.id === q.row.id)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
        rows.push({ ...q.row });
        return { data: [q.row], error: null };
      }
      if (q.op === 'update') { hit.forEach((r) => Object.assign(r, q.row)); return { data: hit, error: null }; }
      return { data: q.r ? hit.slice(q.r[0], q.r[1] + 1) : hit, error: null };
    };
    const api = {
      select: () => api, order: () => api, limit: () => api,
      insert: (row) => { q.op = 'insert'; q.row = row; return api; },
      update: (row) => { q.op = 'update'; q.row = row; return api; },
      eq: (k, v) => { q.f.push((r) => r[k] === v); return api; },
      gte: (k, v) => { q.f.push((r) => r[k] >= v); return api; },
      lte: (k, v) => { q.f.push((r) => r[k] <= v); return api; },
      is: (k, v) => { q.f.push((r) => (r[k] ?? null) === v); return api; },
      range: (a, b) => { q.r = [a, b]; return api; },
      then: (ok, bad) => Promise.resolve().then(run).then(ok, bad)
    };
    return api;
  };
  return { from };
}
function world(n, { ai = null, rate = null } = {}) {
  const H = { household_id: 'h1' };
  const t = { captured_notifications: [{ ...n, ...H, status: 'logged' }], transactions: [], credit_cards: CARDS.map((c) => ({ ...c, ...H })), category_rules: [], categories: CATS.map((c) => ({ ...c, ...H })) };
  const errors = [];
  const asked = [];
  const save = walletSaver({
    db: fakeDb(t),
    ilsRate: async () => rate,
    israelDateOf: (x) => new Date(new Date(x).getTime() + 2 * 3600000).toISOString().slice(0, 10),
    report: (e) => errors.push(e),
    parseList: parseImport,
    askAi: async (q) => { asked.push(q); if (ai instanceof Error) throw ai; return ai; }
  });
  return { t, errors, asked, save, note: t.captured_notifications[0] };
}

test('a payment is saved once, linked to its notification, and the AI fills the category', async () => {
  const w = world(note('CORNER DINER', '₪3.00 with Example Card ••4821', { received_at: '2026-11-10T22:30:00Z' }), { ai: '[{"i":0,"category_id":"food","subcategory_id":"cafe"}]' });
  const before = { ...w.note };
  const r = await w.save(before, 'h1', 'u1');
  assert.equal(w.t.transactions.length, 1);
  const tx = w.t.transactions[0];
  assert.equal(tx.id, r.id);
  assert.equal(tx.tx_date, '2026-11-11', 'half past midnight in Israel is the next day');
  assert.deepEqual([tx.household_id, tx.created_by, tx.category_id, tx.subcategory_id, tx.card_id], ['h1', 'u1', 'food', 'cafe', 'c1']);
  assert.equal(w.note.status, 'created');
  assert.equal(w.note.transaction_id, r.id);
  assert.doesNotMatch(w.asked[0].text, /4821/, 'the card is not sent to the AI');
  // The same notification again (the link was lost on the way): still one.
  await w.save(before, 'h1', 'u1', { asked: true });
  assert.equal(w.t.transactions.length, 1);
  assert.deepEqual(w.errors, []);
});

test('no AI, or a failing one: the expense is saved and waits for a category', async () => {
  for (const ai of [null, new Error('down')]) {
    const w = world(note('CORNER DINER', '₪3.00 with Example Card ••4821'), { ai });
    assert.ok((await w.save(w.note, 'h1', 'u1')).id);
    assert.equal(w.t.transactions[0].category_id, null);
    assert.equal(w.note.status, 'created');
  }
});

test('what is not an expense keeps its reason, and can be added by hand', async () => {
  const w = world(note('CORNER DINER', '₪3.00 refund to Example Card ••4821'));
  assert.deepEqual(await w.save(w.note, 'h1', 'u1'), { why: 'refund' });
  assert.equal(w.t.transactions.length, 0);
  assert.equal(w.note.status, 'ignored');
  assert.equal(w.note.parsed.why, 'refund');
  assert.ok((await w.save(w.note, 'h1', 'u1', { asked: true })).id);
  assert.equal(w.t.transactions.length, 1);
  // With no amount there is nothing to add.
  const x = world(note('Google Wallet', 'הכרטיס נוסף'));
  assert.deepEqual(await x.save(x.note, 'h1', 'u1', { asked: true }), { why: 'unread' });
});

test('dollars with no rate to be had are not guessed', async () => {
  const w = world(note('Book Shop', '$12.00 with Example Card ••4821'));
  assert.deepEqual(await w.save(w.note, 'h1', 'u1'), { why: 'rate' });
  assert.equal(w.t.transactions.length, 0);
  assert.equal(w.note.status, 'failed');
});

// ── the card's statement later ──

const paid = (o = {}) => ({ id: 'w1', type: 'expense', source: 'wallet', amount: 45.9, description: 'CORNER DINER', tx_date: '2026-11-10', card_id: 'c1', account_id: 'a1', created_at: '2026-11-10T10:00:00Z', ...o });
const line = (o = {}) => ({ date: '2026-11-10', description: 'מסעדת הפינה', amount: 45.9, type: 'expense', card4: '4821', category_id: 'food', ...o });
const read = (lines, txs, o = {}) => flagWallet(prepare(lines, txs, { fromCard: true }), txs, { cards: CARDS, fromCard: true, ...o });

test('the statement has the business in Hebrew: known by amount, card and day, and left out', () => {
  const items = read([line(), line({ amount: 80, description: 'אחר' })], [paid()]);
  assert.equal(items[0].wallet.id, 'w1');
  assert.equal(items[0].include, false);
  assert.ok(!items[1].wallet);
  assert.equal(items[1].include, true);
  const s = summary(items);
  assert.deepEqual([s.wallet, s.likely, s.maybe, s.chosen], [1, 0, 0, 1]);
  assert.ok(read([line({ date: '2026-11-13' })], [paid()])[0].wallet, 'three days later');
});

test('not the same purchase: another card, another amount, four days, a refund', () => {
  for (const o of [{ card4: '1234' }, { card4: '9999' }, { amount: 45.8 }, { date: '2026-11-14' }, { type: 'income' }]) {
    const [t] = read([line(o)], [paid()]);
    assert.ok(!t.wallet && t.include, JSON.stringify(o));
  }
});

test('two coffees at one price, one paid by phone: only one is left out', () => {
  const items = read([line(), line()], [paid()]);
  assert.equal(items.filter((t) => t.wallet).length, 1);
  assert.equal(items.filter((t) => t.include).length, 1);
  assert.equal(read([line(), line()], [paid(), paid({ id: 'w2' })]).filter((t) => t.wallet).length, 2);
});

test('the lines do not say the card: the one chosen for the file counts, and changing it marks again', () => {
  const items = read([line({ card4: undefined })], [paid()], { cardId: 'c1' });
  assert.ok(items[0].wallet);
  const other = flagWallet(items, [paid()], { cards: CARDS, fromCard: true, cardId: 'c2' });
  assert.equal(other[0].wallet, null);
  assert.equal(other[0].include, true);
});

test('a bank account file is left to the regular duplicates check', () => {
  const items = flagWallet(prepare([line({ card4: undefined })], [paid()], { fromCard: false }), [paid()], { cards: CARDS });
  assert.ok(!items[0].wallet);
  assert.equal(items[0].dupe, 'maybe');
});

const confirm = (items, txs) => {
  const mine = items.filter((t) => t.wallet && !t.include);
  return confirmations(mine, toRows(mine.map((t) => ({ ...t, include: true })), { cards: CARDS, fromCard: true }), txs);
};

test('confirmed by the statement: the same file again finds it, another line does not', () => {
  const [c] = confirm(read([line()], [paid()]), [paid()]);
  assert.equal(c.id, 'w1');
  assert.equal(c.patch.amount, undefined);
  assert.equal(c.patch.description, undefined, 'the name stays as it was');
  assert.deepEqual(c.before, { original: null });
  const done = { ...paid(), ...c.patch };
  assert.ok(read([line()], [done])[0].wallet);
  assert.ok(!read([line({ date: '2026-11-11' })], [done])[0].wallet);
  assert.deepEqual(confirm(read([line()], [done]), [done]), []);
  // And the last check before saving knows it too.
  assert.deepEqual(withoutSaved(toRows([{ ...line(), include: true }], { cards: CARDS, fromCard: true }), [done]), []);
});

test('dollars: the amount really charged replaces the estimate, only with the same name', () => {
  const w = paid({ amount: 42, description: 'Book Shop ($12.00)' });
  const [t] = read([line({ amount: 43.1, description: 'BOOK SHOP LONDON' })], [w]);
  assert.ok(t.wallet);
  assert.equal(confirm([t], [w])[0].patch.amount, 43.1);
  assert.ok(!read([line({ amount: 43.1, description: 'אחר' })], [w])[0].wallet);
  assert.ok(!read([line({ amount: 60, description: 'BOOK SHOP LONDON' })], [w])[0].wallet);
});

test('paid in installments: the whole price from the phone becomes the first payment', () => {
  const w = paid({ amount: 1200 });
  const [t] = read([line({ amount: 300, date: '2026-12-10', description: 'רהיטי הפינה (תשלום 1 מתוך 4)' })], [w]);
  assert.ok(t.wallet);
  const { patch } = confirm([t], [w])[0];
  assert.deepEqual([patch.amount, patch.tx_date, patch.description], [300, '2026-12-10', 'רהיטי הפינה (תשלום 1 מתוך 4)']);
  assert.ok(!read([line({ amount: 300, date: '2026-12-10', description: 'רהיטי הפינה (תשלום 2 מתוך 4)' })], [w])[0].wallet);
});

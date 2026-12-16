import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recurringList, fixedHistory } from '../public/app/src/domain/fixedList.js';

let n = 0;
const tx = (o) => ({ id: 'r' + (++n), type: 'expense', amount: 100, spread: 'month', nature: 'variable', category_id: 'c', ...o });
const TODAY = new Date(2026, 10, 12); // 12.11.2026

test('monthly payments: rent, the phone and a rise; the supermarket and a one-off are not', () => {
  const txs = [
    // Rent on the 1st, every month, this month too.
    ...['2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01'].map((d) => tx({ description: 'העברה לדוד כהן שכירות', amount: 4200, tx_date: d, category_id: 'home' })),
    // The phone on the 20th: went up last month, not yet this month.
    tx({ description: 'פרטנר תקשורת', amount: 59.9, tx_date: '2026-08-20' }),
    tx({ description: 'פרטנר תקשורת', amount: 59.9, tx_date: '2026-09-20' }),
    tx({ description: 'פרטנר תקשורת', amount: 64.9, tx_date: '2026-10-21' }),
    // The supermarket: many times a month.
    ...['2026-09-03', '2026-09-10', '2026-09-17', '2026-10-03', '2026-10-10', '2026-10-17'].map((d) => tx({ description: 'שופרסל דיל', amount: 400, tx_date: d })),
    // A one-off.
    tx({ description: 'איקאה', amount: 2300, tx_date: '2026-10-08' }),
    // A card bill on the bank statement: its purchases are counted, not it.
    ...['2026-09-10', '2026-10-10'].map((d) => tx({ description: 'ישראכרט חיוב חודשי', amount: 3100, tx_date: d })),
    // Income is not a charge.
    ...['2026-09-10', '2026-10-10'].map((d) => tx({ type: 'income', description: 'משכורת', amount: 15000, tx_date: d }))
  ];
  const r = recurringList(txs, TODAY);
  assert.deepEqual(r.items.map((i) => i.description), ['העברה לדוד כהן שכירות', 'פרטנר תקשורת']);
  const [rent, phone] = r.items;
  assert.equal(rent.paid, true);
  assert.equal(rent.next, '2026-12-01');
  assert.equal(rent.before, null);
  assert.equal(phone.paid, false);
  assert.equal(phone.next, '2026-11-20');
  assert.equal(phone.amount, 64.9);
  assert.equal(phone.before, 59.9);
  assert.equal(r.monthly, 4264.9);
  assert.equal(r.yearly, 51178.8);
  assert.equal(r.left, 64.9);
  assert.deepEqual(r.rises.map((i) => i.description), ['פרטנר תקשורת']);
});

test('a line marked fixed last month counts even when it is new', () => {
  const r = recurringList([tx({ description: 'גן ילדים', amount: 1800, tx_date: '2026-10-05', nature: 'fixed' })], TODAY);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].next, '2026-11-05');
});

test('the month starting on the 10th: "this month" is 10.11 to 9.12', () => {
  const txs = ['2026-08-12', '2026-09-12', '2026-10-12'].map((d) => tx({ description: 'הראל ביטוח', amount: 210, tx_date: d }));
  const r = recurringList(txs, TODAY, { startDay: 10 });
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].paid, false);
  assert.equal(r.items[0].next, '2026-11-12');
});

test('nothing monthly: an empty list and zero totals', () => {
  assert.deepEqual(recurringList([], TODAY), { items: [], monthly: 0, yearly: 0, left: 0, rises: [] });
});

test('the family has the last word: a fixed line counts from one month, "not fixed" is left out', async () => {
  const { notFixedKey } = await import('../public/app/src/domain/recurring.js');
  const gym = tx({ description: 'הולמס פלייס', amount: 249, tx_date: '2026-10-05', nature: 'fixed' });
  const club = ['2026-08-15', '2026-09-15', '2026-10-15'].map((d) => tx({ description: 'מועדון ספורט אלון', amount: 120, tx_date: d }));
  const all = recurringList([gym, ...club], TODAY);
  assert.deepEqual(all.items.map((r) => r.description).sort(), ['הולמס פלייס', 'מועדון ספורט אלון']);
  const no = new Set([notFixedKey(club[0])]);
  assert.deepEqual(recurringList([gym, ...club], TODAY, { no }).items.map((r) => r.description), ['הולמס פלייס']);
});

test('price history: 12 months per payment, oldest first, the badge map and a line marked by hand', () => {
  const rent = ['2025-12-01', '2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01']
    .map((d, i) => tx({ description: 'העברה לדוד כהן שכירות', amount: i < 7 ? 4000 : 4200, tx_date: d }));
  const phone = ['2026-09-20', '2026-10-21'].map((d, i) => tx({ description: 'פרטנר תקשורת', amount: i ? 64.9 : 59.9, tx_date: d }));
  const shop = tx({ description: 'שופרסל דיל', amount: 400, tx_date: '2026-10-03' });
  const kinder = tx({ description: 'גן ילדים', amount: 1800, tx_date: '2026-11-05', nature: 'fixed' });
  const txs = [...rent, ...phone, shop, kinder];
  const r = recurringList(txs, TODAY);
  const h = fixedHistory(txs, r.items, TODAY);
  assert.equal(h.months.length, 12);
  assert.deepEqual([h.months[0].m, h.months[11].m], [11, 10]); // Dec 2025 .. Nov 2026
  const ri = r.items.findIndex((i) => i.description.includes('שכירות'));
  const pi = r.items.findIndex((i) => i.description === 'פרטנר תקשורת');
  assert.deepEqual(h.series[ri], [4000, 4000, 4000, 4000, 4000, 4000, 4000, 4200, 4200, 4200, 4200, 4200]);
  assert.deepEqual(h.series[pi], [null, null, null, null, null, null, null, null, null, 59.9, 64.9, null]);
  assert.equal(h.total[11], 4200);
  // Every rent line has the badge, even those older than three months.
  assert.ok(rent.every((t) => h.byTx.get(t.id) === ri));
  assert.equal(h.byTx.get(phone[0].id), pi);
  assert.equal(h.byTx.has(shop.id), false);
  // Marked fixed this month, not yet a monthly payment: a badge with no chart.
  assert.equal(h.byTx.get(kinder.id), -1);
});

test('price history: the same payee at another price (a one-off fine) is not the payment', () => {
  const rent = ['2026-08-01', '2026-09-01', '2026-10-01'].map((d) => tx({ description: 'עיריית חיפה ארנונה', amount: 600, tx_date: d }));
  const fine = tx({ description: 'עיריית חיפה ארנונה', amount: 2500, tx_date: '2026-10-14' });
  const r = recurringList([...rent, fine], TODAY);
  const h = fixedHistory([...rent, fine], r.items, TODAY);
  assert.equal(h.byTx.has(fine.id), false);
  assert.deepEqual(h.series[0].slice(-4), [600, 600, 600, null]);
});

test('price history: a salary marked fixed gets no "fixed payment" badge', () => {
  const pay = tx({ type: 'income', description: 'משכורת', amount: 15000, tx_date: '2026-11-10', nature: 'fixed' });
  const h = fixedHistory([pay], [], TODAY);
  assert.equal(h.byTx.has(pay.id), false);
});

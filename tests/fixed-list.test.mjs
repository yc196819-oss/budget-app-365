import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recurringList } from '../public/app/src/domain/fixedList.js';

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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withMissed } from '../public/app/src/domain/loanPaid.js';
import { loanPlan } from '../public/app/src/domain/assets.js';
import { forecast } from '../public/app/src/domain/forecast.js';

// All names and sums are made up.
const TODAY = new Date(2026, 11, 21); // 21.12.2026
let n = 0;
const tx = (description, amount, tx_date, o = {}) => ({ id: 'p' + (++n), type: 'expense', nature: 'variable', spread: 'month', account_id: 'a1', category_id: null, description, amount, tx_date, ...o });
const pay = (months, amount = 1000, d = 'הלוואה בנק דוגמה', o = {}) => months.map((m) => tx(d, amount, `2026-${String(m).padStart(2, '0')}-10`, o));
// The account's other lines: its statement is in.
const rest = (months) => months.map((m) => tx('מכולת דוגמה', 90, `2026-${String(m).padStart(2, '0')}-28`));
const loan = (o = {}) => ({ id: 'l1', direction: 'iowe', counterparty: 'הלוואה בנק דוגמה', amount: 12000, monthly_amount: 1000, first_payment: '2026-09-10', settled: false, ...o });
const plan = (txs, l = loan(), today = TODAY) => loanPlan(withMissed([l], txs, today)[0], today);

test('every payment came: as before', () => {
  const p = plan([...pay([9, 10, 11, 12]), ...rest([9, 10, 11])]);
  assert.deepEqual([p.left, p.paid, p.missed, p.last.getMonth(), p.last.getFullYear()], [8000, 4, 0, 7, 2027]);
});

test('one did not come: the balance stays, and the end moves a month', () => {
  const p = plan([...pay([9, 11, 12]), ...rest([9, 10, 11])]);
  assert.deepEqual([p.left, p.paid, p.missed], [9000, 3, 1]);
  assert.deepEqual([p.last.getMonth(), p.last.getFullYear()], [8, 2027]);
  assert.deepEqual([p.next.getMonth(), p.nextAmount], [0, 1000]);
});

test('not known is not missed: no statement, a payment never seen, a cash loan, one only just due', () => {
  assert.equal(plan([...pay([9, 11, 12]), ...rest([9])]).left, 8000, 'October was not uploaded');
  assert.equal(plan(rest([9, 10, 11, 12])).left, 8000);
  const fresh = plan([...pay([9, 10, 11]), ...rest([9, 10, 11]), tx('מכולת דוגמה', 50, '2026-12-14')]);
  assert.equal(fresh.left, 8000, 'the 10th, seen until the 14th');
  assert.equal(plan([...pay([9, 11, 12]), ...rest([9, 10, 11])], loan({ direction: 'tome' })).left, 8000);
});

test('a mortgage in two tracks, and two loans at one bank', () => {
  const tracks = [...pay([9, 10, 11, 12], 600, 'משכנתא בנק דוגמה'), ...pay([9, 10, 11, 12], 400, 'משכנתא בנק דוגמה'), ...rest([9, 10, 11])];
  assert.equal(plan(tracks, loan({ counterparty: 'משכנתא בנק דוגמה' })).missed, 0);
  const two = [...pay([9, 10, 11, 12], 900), ...pay([9, 11, 12], 950), ...rest([9, 10, 11])];
  const [a, b] = withMissed([loan({ monthly_amount: 900 }), loan({ id: 'l2', monthly_amount: 950 })], two, TODAY);
  assert.deepEqual([a.missed, b.missed], [undefined, [1]]);
});

// ── the forecast ────────────────────────────────────────────────────────
const fixed = (txs, loans, answers) => forecast({ txs, loans, answers, today: TODAY }).months.slice(1).map((m) => (m.lines.find((l) => l.kind === 'fixed') || { amount: 0 }).amount);
const rent = pay([9, 10, 11, 12], 3000, 'שכר דירה דוגמה', { nature: 'fixed' });
const line = pay([9, 10, 11, 12], 1000, 'הלוואה בנק דוגמה', { nature: 'fixed' });

test('a loan with two payments left is out of the forecast after the second', () => {
  assert.deepEqual(fixed([...rent, ...line], []), [-4000, -4000, -4000, -4000, -4000]);
  const l = loan({ amount: 6000 }); // the last one: February 2027
  assert.deepEqual(fixed([...rent, ...line], [l]), [-4000, -4000, -3000, -3000, -3000]);
  const m = forecast({ txs: [...rent, ...line], loans: [l], today: TODAY }).months[3];
  assert.match(m.lines.find((x) => x.kind === 'fixed').label, /בלי הלוואה בנק דוגמה, שנגמר ב-02\/2027/);
  assert.deepEqual(fixed([...rent, ...line], [loan({ amount: 60000 })]), [-4000, -4000, -4000, -4000, -4000]);
});

test('still charged after the last payment (interest): it is not taken out', () => {
  assert.deepEqual(fixed([...rent, ...line], [loan({ amount: 3000 })]), [-4000, -4000, -4000, -4000, -4000]);
});

test('another payment of the same sum is not the loan; one of two loans ends; a purchase the household said ends', () => {
  assert.deepEqual(fixed(rent, [loan({ amount: 12000, monthly_amount: 3000 })]), [-3000, -3000, -3000, -3000, -3000]);
  const second = pay([9, 10, 11, 12], 1300, 'הלוואה בנק דוגמה', { nature: 'fixed' });
  assert.deepEqual(fixed([...line, ...second], [loan({ amount: 6000 })]), [-2300, -2300, -1300, -1300, -1300]);
  const parts = pay([9, 10, 11, 12], 400, 'רהיטי דוגמה', { nature: 'fixed' });
  assert.deepEqual(fixed([...rent, ...parts], [], new Set(['fe:רהיטי דוגמה|400|10|2027-01'])), [-3400, -3000, -3000, -3000, -3000]);
});

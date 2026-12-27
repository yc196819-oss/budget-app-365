import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { loanQuestion, loanQuestions, loanRow, answeredKey, laterKey, kindKey, endsKey, endMonth, endOf, categoryFor, answerOf } from '../public/app/src/domain/loanAsk.js';
import { recurringKeys, withRecurring, notFixedKey } from '../public/app/src/domain/recurring.js';
import { recurringList } from '../public/app/src/domain/fixedList.js';
import { attention, expectedFixed, monthPlan } from '../public/app/src/domain/home.js';
import { isCardCharge } from '../public/app/src/domain/statement.js';
import { loanPlan, openLoans } from '../public/app/src/domain/assets.js';

// All names and sums are made up.
const TODAY = new Date(2026, 11, 21); // 21.12.2026
let n = 0;
const tx = (o) => ({ id: 'q' + (++n), type: 'expense', nature: 'variable', spread: 'month', account_id: 'a1', category_id: null, ...o });
const monthly = (description, amount, months, day = 10, o = {}) => months.map((m, i) => tx({ description, amount: Array.isArray(amount) ? amount[i] : amount, tx_date: `2026-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`, ...o }));
// The account's other lines at the end of each month: its statement is here.
const full = (months, o = {}) => months.map((m) => tx({ description: 'מכולת השכונה ' + 'אבגדהוזחטיכל'[m - 1], amount: 40 + m * m * 9, tx_date: `2026-${String(m).padStart(2, '0')}-28`, ...o }));
const ask = (txs, o = {}) => loanQuestion(txs, { today: TODAY, ...o });

test('no word that says so: after 4 months in a row, not after 3', () => {
  assert.equal(ask(monthly('דוגמה פיננסים', 1200, [10, 11, 12])), null);
  const q = ask(monthly('דוגמה פיננסים', 1200, [9, 10, 11, 12]));
  assert.equal(q.months, 4);
  assert.equal(q.amount, 1200);
  assert.equal(q.day, 10);
  assert.equal(q.next, '2027-01-10');
});

test('the line says "הלוואה" or "משכנתא": after 2 months', () => {
  assert.equal(ask(monthly('הלוואה בנק דוגמה', 900, [12])), null);
  assert.equal(ask(monthly('הלוואה בנק דוגמה', 900, [11, 12])).months, 2);
  assert.equal(ask(monthly('החזר משכנתא דוגמה', 4000, [11, 12])).months, 2);
});

test('in a row: a month without the payment breaks it, a month without a statement does not', () => {
  const lines = monthly('דוגמה פיננסים', 1200, [7, 8, 10, 11, 12]);
  // September's lines are here and the payment is not among them.
  assert.equal(ask([...lines, ...full([9])]), null);
  // Nothing from September: the statement was not uploaded. It does not count either.
  assert.equal(ask(lines).months, 5);
  // Another account's September says nothing about this one.
  assert.equal(ask([...lines, ...full([9], { account_id: 'a2' })]).months, 5);
});

test('a loan that ended is not asked about; one not charged yet this month is', () => {
  assert.equal(ask([...monthly('הלוואה בנק דוגמה', 900, [6, 7, 8, 9]), ...full([10, 11])]), null);
  const q = ask([...monthly('הלוואה בנק דוגמה', 900, [9, 10, 11], 25), ...full([9, 10, 11])]);
  assert.equal(q.months, 3);
  assert.equal(q.next, '2026-12-25');
});

test('what already says what it is gets no question', () => {
  const four = [9, 10, 11, 12];
  const categories = [{ id: 'edu', name: 'חינוך' }, { id: 'home', name: 'בית ודיור' }, { id: 'rent', name: 'שכירות / משכנתא', parent_id: 'home' }];
  for (const d of ['שכר דירה לוי', 'גן פרפר', 'ביטוח דוגמה', 'ארנונה', 'חברת החשמל', 'מנוי דוגמה', 'תרומה לעמותה', 'העברה', 'הפקדה לפיקדון']) assert.equal(ask(monthly(d, 1200, four), { categories }), null, d);
  assert.equal(ask(monthly('דוגמה בעמ', 1200, four, 10, { category_id: 'edu' }), { categories }), null, 'its category');
  // "Rent / mortgage" is exactly what we do not know.
  assert.ok(ask(monthly('דוגמה בעמ', 1200, four, 10, { category_id: 'home', subcategory_id: 'rent' }), { categories }));
  assert.equal(ask(monthly('דוגמה בעמ', 1200, four, 10, { card_id: 'c1' })), null, 'on a card');
  assert.equal(ask(monthly('דוגמה בעמ', 80, four)), null, 'small');
  assert.equal(ask(four.flatMap((m, i) => monthly(`רהיטי דוגמה (תשלום ${i + 3} מתוך 10)`, 400, [m]))), null, 'in installments');
  assert.equal(ask([...monthly('דוגמה בעמ', 400, four, 5), ...monthly('דוגמה בעמ', 410, four, 19)]), null, 'twice a month: a shop');
});

test('a mortgage in two tracks is one question about both; two loans at one bank are two', () => {
  const two = [...monthly('משכנתא בנק דוגמה', [3000, 3010, 3020, 3030], [9, 10, 11, 12]), ...monthly('משכנתא בנק דוגמה', 2000, [9, 10, 11, 12])];
  const q = loanQuestions(two, { today: TODAY });
  assert.equal(q.length, 1);
  assert.equal(q[0].amount, 5030);
  assert.equal(q[0].ids.length, 8);
  // Only one of the tracks came so far this month: still the whole sum.
  assert.equal(ask(two.slice(0, -1)).amount, 5020);
  const loans = [...monthly('הלוואה בנק דוגמה', 900, [11, 12]), ...monthly('הלוואה בנק דוגמה', 500, [11, 12], 15)];
  assert.deepEqual(loanQuestions(loans, { today: TODAY }).map((x) => x.amount), [900, 500]);
});

test('the 1st that was charged on the 31st is still that month\'s payment', () => {
  const lines = [...monthly('דוגמה פיננסים', 1200, [9, 10, 12], 1), tx({ description: 'דוגמה פיננסים', amount: 1200, tx_date: '2026-10-31' })];
  assert.equal(ask([...lines, ...full([9, 10, 11])]).months, 4);
});

test('a loan already written down, or answered, is not asked about again', () => {
  const lines = monthly('דוגמה פיננסים', 1200, [9, 10, 11, 12]);
  const q = ask(lines);
  assert.equal(ask(lines, { loans: [{ direction: 'iowe', counterparty: 'הבנק', amount: 20000, monthly_amount: 1200 }] }), null);
  assert.ok(ask(lines, { loans: [{ direction: 'tome', counterparty: 'אחי', amount: 20000, monthly_amount: 1200 }] }), 'a debt owed to them is another thing');
  assert.equal(ask(lines, { answers: new Set([answeredKey(q)]) }), null);
  assert.equal(ask(lines, { answers: new Set([notFixedKey(lines[0])]) }), null);
  // "Don't know now": quiet for a month.
  const later = new Set([laterKey(q, TODAY)]);
  assert.equal(ask(lines, { answers: later }), null);
  assert.ok(loanQuestion([...lines, ...monthly('דוגמה פיננסים', 1200, [12]).map((t) => ({ ...t, tx_date: '2027-01-10' }))], { today: new Date(2027, 0, 21), answers: later }));
  // Every key fits the table's limit (3 to 80 letters).
  const long = { ...q, description: 'א'.repeat(60) + ' ' + 'ב'.repeat(60), amount: 123456 };
  for (const k of [answeredKey(long), laterKey(long, TODAY), kindKey(long, 'school'), endsKey(long, '2027-03')]) assert.ok(k.length >= 3 && k.length <= 80, k);
});

test('the loan that is saved: what is left, from the next payment', () => {
  const q = ask(monthly('דוגמה פיננסים', 1200, [9, 10, 11, 12]));
  const row = loanRow(q, 28800, 'loan', TODAY);
  assert.equal(row.counterparty, 'הלוואה · דוגמה פיננסים');
  assert.equal(row.direction, 'iowe');
  const p = loanPlan(row, TODAY);
  assert.deepEqual([p.count, p.paid, p.left, p.last.getFullYear(), p.last.getMonth()], [24, 0, 28800, 2028, 11]);
  assert.equal(openLoans([row], TODAY).length, 1);
  assert.equal(ask(monthly('דוגמה פיננסים', 1200, [9, 10, 11, 12]), { loans: [row] }), null);
});

test('on home: one question at a time, with three answers', () => {
  const txs = [...monthly('הלוואה בנק דוגמה', 900, [11, 12]), ...monthly('משכנתא בנק דוגמה', 4000, [11, 12])];
  const plan = monthPlan({ txs, budgets: [], today: TODAY });
  const items = attention({ txs, categories: [], budgets: [], cards: [], today: TODAY, plan, limit: 20 }).filter((a) => a.kind === 'debt');
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'זו משכנתא?');
  assert.deepEqual([items[0].action.as, items[0].second.as, items[0].third.as], ['mortgage', 'loan', 'other']);
});

test('a category that fits "something else"', () => {
  const cats = [{ id: 'home', name: 'בית ודיור' }, { id: 'rent', name: 'שכירות / משכנתא', parent_id: 'home' }, { id: 'edu', name: 'חינוך' }, { id: 'inc', name: 'ביטוח לאומי', kind: 'income' }];
  assert.deepEqual(categoryFor('rent', cats), { category_id: 'home', subcategory_id: 'rent', name: 'שכירות / משכנתא' });
  assert.equal(categoryFor('school', cats).category_id, 'edu');
  assert.equal(categoryFor('ins', cats), null, 'not an income category');
  assert.equal(categoryFor('parts', cats), null);
});

// ── the monthly payments themselves ─────────────────────────────────────
test('a mortgage charged twice a month is a fixed payment, and each track is expected on its own', () => {
  const t = [...monthly('משכנתא בנק דוגמה', 3000, [9, 10, 11]), ...monthly('משכנתא בנק דוגמה', 2000, [9, 10, 11], 12)];
  assert.equal(recurringKeys(t, TODAY).size, 1);
  const fixed = withRecurring(t, TODAY);
  assert.deepEqual(expectedFixed(fixed, TODAY).map((x) => x.amount).sort(), [2000, 3000]);
  const one = withRecurring([...t, ...monthly('משכנתא בנק דוגמה', 3000, [12])], TODAY);
  assert.deepEqual(expectedFixed(one, TODAY).map((x) => x.amount), [2000]);
  // Two tracks of about the same size: one payment, their sum.
  const same = [...monthly('משכנתא בנק דוגמה', 2500, [9, 10, 11, 12]), ...monthly('משכנתא בנק דוגמה', 2400, [9, 10, 11, 12])];
  assert.deepEqual(recurringList(same, TODAY).items.map((i) => i.amount), [4900]);
  // A shop twice a month is still a shop.
  assert.equal(recurringKeys([...monthly('מכולת דוגמה', 300, [9, 10, 11]), ...monthly('מכולת דוגמה', 300, [9, 10, 11], 24)], TODAY).size, 0);
});

test('a purchase in installments: the month it ends, a year without what is over, nothing after the last one', () => {
  const buy = (from, of, months) => months.flatMap((m, i) => monthly(`רהיטי דוגמה (תשלום ${from + i} מתוך ${of})`, 400, [m]));
  const r = recurringList(buy(3, 10, [9, 10, 11, 12]), TODAY); // 6 of 10 this month
  assert.equal(r.items[0].ends, '2027-04');
  assert.equal(r.items[0].left, 4);
  assert.equal(r.yearly, 1600);
  const notYet = recurringList(buy(3, 10, [9, 10, 11]), TODAY);
  assert.deepEqual([notYet.items[0].ends, notYet.items[0].left], ['2027-04', 5]);
  assert.equal(recurringList(buy(8, 10, [9, 10, 11]), TODAY).items.length, 0, 'the last one was in November');
  const done = withRecurring(buy(8, 10, [9, 10, 11]), TODAY);
  assert.equal(expectedFixed(done, TODAY).length, 0);
  // Two shops in installments are two purchases.
  const other = [9, 10, 11].flatMap((m, i) => monthly(`מוצרי חשמל דוגמא (תשלום ${i + 1} מתוך 12)`, 410, [m]));
  assert.equal(recurringList([...buy(3, 10, [9, 10, 11]), ...other], TODAY).items.length, 2);
  // Without a label, as the household said.
  const plain = monthly('דוגמה פיננסים', 1200, [9, 10, 11, 12]);
  const q = ask(plain);
  const key = endsKey(q, endMonth(q, 3));
  assert.equal(endOf(q, new Set([key])), '2027-03');
  assert.equal(recurringList(plain, TODAY, { no: new Set([key]) }).items[0].ends, '2027-03');
});

test('a bill every two months: half of it a month, and only in its month', () => {
  const water = monthly('תאגיד דוגמה', [250, 230, 260], [7, 9, 11]);
  const rest = full([7, 8, 9, 10, 11]);
  const r = recurringList([...water, ...rest], TODAY);
  const w = r.items.find((i) => i.description === 'תאגיד דוגמה');
  assert.deepEqual([w.every, w.amount, w.next, w.paid], [2, 260, '2027-01-10', false]);
  assert.equal(r.monthly, 130);
  assert.equal(r.left, 0);
});

test('a payment that stopped is not expected; one whose statement is missing still is', () => {
  const gym = monthly('חדר כושר דוגמה', 200, [8, 9, 10]);
  assert.equal(recurringList([...gym, ...full([8, 9, 10, 11])], TODAY).items.length, 0);
  assert.equal(recurringList([...gym, ...full([8, 9, 10])], TODAY).items.length, 1);
  // It came last month at another price: not stopped.
  assert.equal(recurringList([...gym, ...monthly('חדר כושר דוגמה', 250, [11]), ...full([11])], TODAY).items.length, 1);
});

test('the usage events are known to the server', () => {
  const { EVENTS } = createRequire(import.meta.url)('../server/ops.js');
  for (const e of ['debt_loan', 'debt_mortgage', 'debt_later', 'debt_other', 'debt_skip', 'debt_change']) assert.ok(EVENTS.includes(e), e);
});

// ── found in the review of the first version ────────────────────────────
const sums = (txs, o = {}) => loanQuestions(txs, { today: TODAY, ...o }).map((i) => i.amount).sort((a, b) => a - b);

test('a sum paid once on top (paying back early) is not part of the monthly payment', () => {
  const t = monthly('משכנתא בנק דוגמה', 4000, [9, 10, 11, 12]);
  assert.deepEqual(sums([...t, ...monthly('משכנתא בנק דוגמה', 50000, [12], 15)]), [4000]);
  assert.deepEqual(sums([...monthly('הלוואה בנק דוגמה', 900, [9, 10, 11, 12]), ...monthly('הלוואה בנק דוגמה', 7000, [12], 15)]), [900]);
});

test('two loans at one bank are two questions, and one answer quiets one of them', () => {
  const near = [...monthly('הלוואה בנק דוגמה', 900, [10, 11, 12]), ...monthly('הלוואה בנק דוגמה', 950, [10, 11, 12])];
  assert.deepEqual(sums(near), [900, 950]);
  const [first, second] = loanQuestions(near, { today: TODAY });
  assert.deepEqual(sums(near, { answers: new Set([answeredKey(first)]) }), [second.amount]);
  assert.deepEqual(sums(near, { answers: new Set([answeredKey(first), answeredKey(second)]) }), []);
  assert.deepEqual(sums(near, { loans: [{ direction: 'iowe', counterparty: 'הלוואה בנק דוגמה', monthly_amount: 950 }] }), [900]);
  // The same sum on two days; two banks behind the same first words.
  assert.deepEqual(sums([...monthly('הלוואה בנק דוגמה', 900, [10, 11, 12], 2), ...monthly('הלוואה בנק דוגמה', 900, [10, 11, 12], 15)]), [900, 900]);
  assert.deepEqual(sums([...monthly('החזר הלוואה בנק אלף', 900, [10, 11, 12]), ...monthly('החזר הלוואה בנק בית', 910, [10, 11, 12])]), [900, 910]);
});

test('answers kept by the first version still hold', () => {
  const t = monthly('החזר הלוואה בנק אלף', 900, [10, 11, 12]);
  for (const k of ['ln:החזר הלוואה|900', 'll:החזר הלוואה|900|2027-01-20']) assert.deepEqual(sums(t, { answers: new Set([k]) }), [], k);
  assert.deepEqual(sums(t, { answers: new Set(['ll:החזר הלוואה|900|2026-12-20']) }), [900]);
  assert.equal(endOf(ask(t), new Set(['fe:החזר הלוואה|900|2027-03'])), '2027-03');
});

test('the ways banks and card companies write a loan; the month\'s card bill is still a card bill', () => {
  for (const d of ['כאל הלוואה', 'מקס הלוואה', 'ישראכרט מימון', 'מיטב הלוואות', 'הלוואה גמל להשקעה', 'פרעון הלואות', 'הלו. 12345', 'משכנ. 5521', 'טפחות משכ']) assert.equal(sums(monthly(d, 1200, [10, 11, 12])).length, 1, d);
  assert.equal(sums(monthly('מימון ישיר', 1200, [10, 11, 12], 10, { card_id: 'c1' })).length, 1, 'on a card');
  assert.equal(isCardCharge(tx({ description: 'כאל הלוואה', amount: 1200, tx_date: '2026-12-10' })), false);
  assert.equal(isCardCharge(tx({ description: 'כאל', amount: 1200, tx_date: '2026-12-10' })), true);
  for (const d of ['משכורת עובד דוגמה', 'שמשכה דוגמה', 'הלוך ושוב הסעות']) assert.equal(sums(monthly(d, 1200, [11, 12])).length, 0, d);
});

test('another loan of about the same sum does not hide this one', () => {
  const t = monthly('דוגמה פיננסים', 1200, [9, 10, 11, 12]);
  assert.deepEqual(sums(t, { loans: [{ direction: 'iowe', counterparty: 'הלוואה בנק אחר', monthly_amount: 1100 }] }), [1200]);
  assert.deepEqual(sums(t, { loans: [{ direction: 'iowe', counterparty: 'הלוואה מהבנק', monthly_amount: 1200 }] }), []);
  assert.deepEqual(sums(t, { loans: [{ direction: 'iowe', counterparty: 'דוגמה פיננסים', monthly_amount: 1100 }] }), []);
  assert.deepEqual(sums(t, { loans: [{ direction: 'tome', counterparty: 'דוגמה פיננסים', monthly_amount: 1200 }] }), [1200]);
});

test('no lender in the line: an open question, no guess', () => {
  const card = (d) => attention({ txs: monthly(d, 1500, [9, 10, 11, 12]), categories: [], budgets: [], cards: [], today: TODAY, plan: {} }).find((a) => a.kind === 'debt');
  const open = card('העברה לדוד דוגמה');
  assert.deepEqual([open.title, open.action.as, open.second.to, open.third], ['מה התשלום הזה?', 'what', 'debt-skip', null]);
  assert.equal(card('דוגמה פיננסים').title, 'זו הלוואה?');
});

test('the owner\'s mortgage written with an apartment is not asked about; it waits until they load', () => {
  const t = [...monthly('משכנתא בנק דוגמה', 3000, [10, 11, 12]), ...monthly('הלוואה בנק דוגמה', 900, [10, 11, 12])];
  const homes = [{ mortgage: { balance: 500000, rate: 4, months: 240, payment: 3050 } }];
  assert.deepEqual(sums(t), [900, 3000]);
  assert.deepEqual(sums(t, { properties: homes }), [900]);
  assert.deepEqual(sums(t, { properties: null }), [900]);
  assert.deepEqual(sums(t, { properties: [{ mortgage: null }] }), [900, 3000]);
});

test('an answer can be found from a line and changed', () => {
  const t = monthly('דוגמה פיננסים', 1200, [9, 10, 11, 12]);
  const q = ask(t);
  const of = (keys, loans = []) => answerOf(t[1], t, { today: TODAY, answers: new Set(keys), loans });
  assert.equal(of([]), null);
  assert.equal(of([answeredKey(q), kindKey(q, 'subs')]).title, 'מנוי');
  assert.equal(of([answeredKey(q)]).title, 'תשלום קבוע');
  assert.equal(of([laterKey(q, TODAY)]).title, 'לא ידוע כרגע');
  const no = of([answeredKey(q), notFixedKey(t[0])]);
  assert.equal(no.title, 'זה לא תשלום קבוע');
  assert.equal(no.keys.length, 2);
  assert.equal(of([answeredKey(q)], [{ direction: 'iowe', counterparty: 'הלוואה · דוגמה פיננסים', monthly_amount: 1200 }]).title, 'הלוואה');
});

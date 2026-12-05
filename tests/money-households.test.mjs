// The money rounds: made-up households (tests/fixtures/money-households.mjs)
// run through the money screens' logic. One test per round.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOUSEHOLDS, CATEGORIES, buildTxs, todayOf } from './fixtures/money-households.mjs';
import { upcoming, monthPlan, attention, cashNow } from '../public/app/src/domain/home.js';
import { paceOf } from '../public/app/src/domain/goals.js';
import { buildSummary } from '../public/app/src/domain/advisor.js';
import { householdForecast } from '../public/app/src/domain/forecast.js';
import { parseCsv, rowsToTransactions } from '../public/app/src/domain/statement.js';

test('round 1: late in the month, next month\'s rent and salary are "in the next two weeks"', () => {
  const h = HOUSEHOLDS.levi;
  const out = upcoming({ txs: buildTxs(h), cards: [], today: todayOf(h) });
  assert.deepEqual(out.map((u) => [u.label, u.title, u.amount]), [['1.12', 'שכר דירה', -5200], ['1.12', 'משכורת', 14000], ['3.12', 'גן ילדים', -2300]]);
  // A payment that did not come on its day is still shown (late), today.
  const late = buildTxs({ ...h, today: '2026-11-02' }).filter((t) => !(t.description === 'שכר דירה' && t.tx_date === '2026-11-01'));
  const l = upcoming({ txs: late, cards: [], today: new Date(2026, 10, 2) });
  assert.deepEqual(l.find((u) => u.title === 'שכר דירה'), { date: '2026-11-02', label: '2.11', title: 'שכר דירה', detail: 'הוצאה קבועה', amount: -5200 });
  // A payment that stopped more than a month ago is not.
  const stopped = buildTxs(h).filter((t) => !(t.description === 'גן ילדים' && t.tx_date >= '2026-10-01'));
  assert.equal(upcoming({ txs: stopped, cards: [], today: todayOf(h) }).some((u) => u.title === 'גן ילדים'), false);
});

test('round 2: the mortgage paid on its day is not "ahead of the pace" nor "100% of the budget"', () => {
  const h = HOUSEHOLDS.mizrahi;
  const txs = buildTxs(h), today = todayOf(h);
  const pace = paceOf({ txs, categories: CATEGORIES, budgets: h.budgets, today, startDay: h.startDay });
  assert.equal(pace.state, 'ok');
  assert.equal(pace.worst.name, 'רכב'); // fuel 350 of 800 on day 7: the variable spending that is ahead
  const plan = monthPlan({ txs, budgets: h.budgets, today, startDay: h.startDay });
  const items = attention({ txs, categories: CATEGORIES, budgets: h.budgets, cards: [], today, plan, startDay: h.startDay, limit: 9 });
  assert.equal(items.some((i) => i.kind === 'near' && i.title.startsWith('דיור')), false);
  // A mortgage that went up past its budget is still said.
  const up = txs.map((t) => (t.description === 'משכנתא' && t.tx_date === '2026-11-15' ? { ...t, amount: 6400 } : t));
  const items2 = attention({ txs: up, categories: CATEGORIES, budgets: h.budgets, cards: [], today, plan, startDay: h.startDay, limit: 9 });
  assert.ok(items2.some((i) => i.kind === 'over' && i.title === 'חריגה בדיור'));
});

test('round 3: a bank file with times after the dates and a typographic minus keeps every line', () => {
  // Household 3 (Ben David, Beer Sheva) saves its bank's lines from a spreadsheet app.
  const csv = [
    'תאריך;תיאור;סכום',
    '01/11/2026 08:12;משכורת עיריית באר שבע;−11,850.00',
    '03/11/2026 00:00;ויקטורי;412,90',
    '05/11/2026, 14:05;חשמל;380',
    '07/11/2026 09:30:11;החזר ויקטורי;–45,50'
  ].join('\n');
  const out = rowsToTransactions(parseCsv(csv));
  assert.deepEqual(out.map((t) => [t.date, t.description, t.amount, t.type]), [
    ['2026-11-01', 'משכורת עיריית באר שבע', 11850, 'income'],
    ['2026-11-03', 'ויקטורי', 412.9, 'expense'],
    ['2026-11-05', 'חשמל', 380, 'expense'],
    ['2026-11-07', 'החזר ויקטורי', 45.5, 'income']
  ]);
});

test('round 4: the advisor gets the same coming months as Plans (month from the 10th, a loan paid back)', () => {
  const h = HOUSEHOLDS.shapira;
  const data = { txs: buildTxs(h), categories: CATEGORIES, budgets: [], goals: [], installments: [], loans: h.loans, accounts: h.accounts, cards: [], cardPending: [], income: [], monthStartDay: h.startDay };
  const today = todayOf(h);
  const plans = householdForecast(data, today);
  const s = buildSummary({ ...data, userId: 'u1', userName: 'דנה', today });
  assert.deepEqual(s.comingMonths.months.map((m) => m.month), plans.months.map((m) => m.name));
  assert.equal(s.comingMonths.months[0].month, 'נובמבר (10.11 עד 9.12)');
  assert.deepEqual(s.comingMonths.months.map((m) => m.endBalance), plans.months.map((m) => Math.round(m.end)));
  assert.ok(s.comingMonths.months[1].lines.some((l) => l.what.startsWith('החזר חוב: אח')));
  // The average month leaves out this month, which is not over yet (4 trips of 800 a month).
  assert.equal(s.categorySpendingHistory.find((c) => c.category === 'מזון').avgMonthly, 3200);
});

test('round 5: with the month from the 10th, a payment on the 5th or the 2nd is in the month it really falls in', () => {
  const h = HOUSEHOLDS.dahan;
  const fc = householdForecast({ txs: buildTxs(h), categories: CATEGORIES, loans: h.loans, installments: h.installments, monthStartDay: h.startDay }, todayOf(h));
  const pick = (i, kind) => fc.months[i].lines.filter((l) => l.kind === kind).map((l) => [l.label, Math.round(l.amount)]);
  // This month is 10.11 to 9.12: the loan's payment of 5.12 and the last payment of 2.12.
  assert.deepEqual(pick(0, 'debt'), [['החזר חוב: יוסי (תשלום 2 מתוך 3)', 1000]]);
  assert.deepEqual(pick(0, 'installment'), [['תשלומים: מכונת כביסה', -1000]]);
  // 10.12 to 9.1: the loan's last payment (5.1), and no more washing machine.
  assert.deepEqual(pick(1, 'debt'), [['החזר חוב: יוסי (תשלום 3 מתוך 3)', 1000]]);
  assert.deepEqual(pick(1, 'installment'), []);
  assert.deepEqual(pick(2, 'debt'), []);
});

test('round 6: "כמה נכנס בחודש?" is filled in from what came in lately', async () => {
  const { incomeHint } = await import('../public/app/src/domain/guide.js');
  const h = HOUSEHOLDS.shapira;
  assert.equal(incomeHint(buildTxs(h), todayOf(h), h.startDay), 19000);
  // Two salaries, one with a bonus month: the middle month, to the nearest 100.
  const m = HOUSEHOLDS.mizrahi;
  const txs = buildTxs({ ...m, today: '2026-12-12' }).map((t) => (t.description === 'משכורת אלביט' && t.tx_date === '2026-10-10' ? { ...t, amount: 22430 } : t));
  assert.equal(incomeHint(txs, new Date(2026, 11, 12), m.startDay), 25000);
  // Refunds are not income; one month of income is not enough to say.
  assert.equal(incomeHint([{ type: 'income', amount: 500, nature: 'refund', tx_date: '2026-10-03' }, { type: 'income', amount: 9000, tx_date: '2026-11-01' }], new Date(2026, 11, 4)), null);
});

test('round 7: the suggested budget keeps the rent whole and cuts only what changes', async () => {
  const { averages, suggestBudget } = await import('../public/app/src/domain/goals.js');
  const h = HOUSEHOLDS.shapira;
  const avg = averages({ txs: buildTxs(h), categories: CATEGORIES, today: todayOf(h), startDay: h.startDay });
  // The household's own months (from the 10th), the 3 before this one.
  assert.deepEqual(avg.months.map((m) => [m.m, m.s]), [[9, 10], [8, 10], [7, 10]]);
  assert.equal(avg.byCat.get('c-home'), 6500);
  assert.equal(avg.byFixed.get('c-home'), 6500);
  // Before: 6,500 less 5% = 6,200, under the rent: "חריגה בדיור" every month.
  assert.equal(suggestBudget(avg.byCat.get('c-home'), 0.05, avg.byFixed.get('c-home')), 6500);
  assert.equal(suggestBudget(avg.byCat.get('c-food'), 0.05, avg.byFixed.get('c-food')), 3050);
  // A rent of 4,830 with 1,000 of repairs: the rent stays, the repairs get the cut.
  assert.equal(suggestBudget(5830, 0.05, 4830), 5800);
  assert.equal(suggestBudget(5830, 0.1, 4830), 5750);
  // Rounding never takes it under the rent.
  assert.equal(suggestBudget(4830, 0.05, 4830), 4850);
});

test('round 8: a salary paid early (Friday 30.10 for 1.11) counts in November, not twice in October', async () => {
  const { withPayday, earlyIncome } = await import('../public/app/src/domain/payday.js');
  const { totalsFor, inMonth } = await import('../public/app/src/domain/money.js');
  const { minusStreak } = await import('../public/app/src/domain/home.js');
  const h = HOUSEHOLDS.katz;
  const raw = buildTxs(h);
  const txs = withPayday(raw, h.startDay);
  const early = [...earlyIncome(raw, h.startDay)];
  assert.equal(early.length, 1);
  assert.equal(raw.find((t) => t.id === early[0][0]).tx_date, '2026-10-30');
  assert.equal(early[0][1], '2026-11-01');
  // Before: October 31,900 in and November 9,500 in (in the red); after: 20,700 each.
  assert.equal(totalsFor(raw, [{ y: 2026, m: 9 }]).income, 31900);
  assert.equal(totalsFor(raw, [{ y: 2026, m: 10 }]).income, 9500);
  assert.equal(totalsFor(txs, [{ y: 2026, m: 9 }]).income, 20700);
  assert.equal(totalsFor(txs, [{ y: 2026, m: 10 }]).income, 20700);
  // The home's month: November's income so far is both salaries, and the
  // hospital's is not "still coming" again.
  const plan = monthPlan({ txs, budgets: [], today: todayOf(h) });
  assert.equal(plan.incomeSoFar, 20700);
  assert.equal(plan.fixedIncomeLeft, 0);
  // The line keeps its own date in the list, and shows in November's list.
  const line = txs.find((t) => t.id === early[0][0]);
  assert.equal(line.tx_date, '2026-10-30');
  assert.ok(inMonth(line, { y: 2026, m: 10 }));
  // Next month the household is not "two months in the red".
  const dec = withPayday(buildTxs({ ...h, today: '2026-12-15' }), 1);
  assert.equal(minusStreak(dec, new Date(2026, 11, 15)), 0);
  // With the month from the 10th: a salary of the 10th paid on the 8th.
  const m = HOUSEHOLDS.mizrahi;
  const mr = buildTxs({ ...m, today: '2026-11-20', moved: [{ description: 'משכורת אלביט', from: '2026-10-10', to: '2026-10-08' }] });
  assert.deepEqual([...earlyIncome(mr, 10).values()], ['2026-10-10']);
  // A payer who always pays on the 9th is not early (the 9th is its day).
  const nine = buildTxs({ key: 'n', today: '2026-11-20', income: [{ description: 'קצבת ילדים', amount: 300, day: 9 }] });
  assert.equal(earlyIncome(nine, 10).size, 0);
});

test('round 10: a balance typed 3 weeks ago moves with the lines uploaded since, and the card charged since', () => {
  const h = HOUSEHOLDS.ohana;
  const cash = cashNow(h.accounts, h.cards, buildTxs(h), todayOf(h));
  // Since 1.11: rent −4,000 (5.11), salary +12,000 (9.11), and the card's
  // charge of 10.11 for October's purchases, 4 × 750 = −3,000 (not uploaded).
  assert.equal(cash.typed, 9000);
  assert.equal(cash.since, 5000);
  assert.equal(cash.balance, 14000);
  // Still to go out: November's purchases (3.11, 12.11).
  assert.equal(cash.pending, 1500);
  assert.equal(cash.free, 12500);
  // Before: 9,000 − 1,500 = 7,500, three weeks old. Once the charge line is
  // uploaded it is not taken off twice.
  const withCharge = [...buildTxs(h), { id: 'ch', type: 'expense', amount: 3000, tx_date: '2026-11-10', description: 'כרטיסי אשראי לישראל ויזה', account_id: 'a1', nature: 'variable' }];
  assert.equal(cashNow(h.accounts, h.cards, withCharge, todayOf(h)).balance, 14000);
  // A balance typed today: nothing moved.
  assert.equal(cashNow([{ ...h.accounts[0], balance_updated_at: '2026-11-20T07:00:00Z' }], h.cards, buildTxs(h), todayOf(h)).since, 0);
});

test('round 11: the year report counts only full months with lines, and marks this month', async () => {
  const { yearStrip, monthsBack } = await import('../public/app/src/domain/money.js');
  const h = HOUSEHOLDS.katz; // lines from July; today 20.11
  const strip = yearStrip(buildTxs(h), monthsBack(todayOf(h), 12));
  assert.equal(strip.rows.filter((r) => r.empty).length, 6);
  assert.equal(strip.rows[11].current, true);
  // Before: "0 מתוך 12 חודשים במינוס", with "+0" on 6 empty months.
  assert.equal(strip.full, 5);
  assert.equal(strip.red, 0);
});

test('round 12: a business marked as a fixed payment: its new imported lines come in fixed', async () => {
  const { fixedFromHistory, toRows } = await import('../public/app/src/domain/statement.js');
  const h = HOUSEHOLDS.biton;
  // Before: no payment is marked fixed, so "the next two weeks" on 24.11 has only the salary.
  const raw = buildTxs(h);
  assert.deepEqual(upcoming({ txs: raw, cards: [], today: todayOf(h) }).map((u) => u.title), ['משכורת']);
  // The household marks the rent (every line of it) as fixed in the line's sheet.
  const marked = raw.map((t) => (t.description === 'שכר דירה אבי מימון' ? { ...t, nature: 'fixed' } : t));
  assert.deepEqual(upcoming({ txs: marked, cards: [], today: todayOf(h) }).map((u) => [u.label, u.title]), [['1.12', 'שכר דירה אבי מימון'], ['1.12', 'משכורת']]);
  // December's bank file: the rent comes in fixed, the supermarket does not.
  const items = [
    { key: 'i0', date: '2026-12-01', description: 'שכר דירה אבי מימון', amount: 3600, type: 'expense', include: true },
    { key: 'i1', date: '2026-12-06', description: 'שופרסל', amount: 580, type: 'expense', include: true }
  ];
  const rows = toRows(fixedFromHistory(items, marked));
  assert.deepEqual(rows.map((r) => [r.description, r.nature]), [['שכר דירה אבי מימון', 'fixed'], ['שופרסל', 'variable']]);
});

test('round 13: payments that come every month are found as fixed without marking them', async () => {
  const { recurringKeys, withRecurring } = await import('../public/app/src/domain/recurring.js');
  const h = HOUSEHOLDS.amar;
  // The phone bill moves a little: 99, 104, 97...
  const raw = buildTxs(h).map((t, i) => (t.description === 'פרטנר תקשורת' ? { ...t, amount: [99, 104, 97, 101, 99][i % 5] } : t));
  assert.ok(raw.every((t) => t.type === 'income' || t.nature !== 'fixed'));
  const keys = [...recurringKeys(raw, todayOf(h))].sort();
  // Rent, phone, gym (and the salary): not the market four times a month, not the dinner.
  assert.deepEqual(keys, ['nf:הולמס פלייס', 'nf:פרטנר תקשורת', 'nf:שכר דירה'].sort());
  const txs = withRecurring(raw, todayOf(h));
  // Before: "the next two weeks" on 26.11 had only the salary; after: the rent too.
  assert.deepEqual(upcoming({ txs: raw, cards: [], today: todayOf(h) }).map((u) => u.title), ['משכורת']);
  assert.deepEqual(upcoming({ txs, cards: [], today: todayOf(h) }).map((u) => u.title), ['שכר דירה רחוב הרצל', 'משכורת']);
  // The household said the gym is not fixed: it stays variable.
  const no = withRecurring(raw, todayOf(h), new Set(['nf:הולמס פלייס']));
  assert.ok(no.filter((t) => t.description === 'הולמס פלייס').every((t) => t.nature === 'variable' && !t.auto_fixed));
  assert.ok(no.filter((t) => t.description === 'פרטנר תקשורת').every((t) => t.nature === 'fixed' && t.auto_fixed));
});

test('round 14: "every purchase at this place" is the place, not every restaurant or "שכר"', async () => {
  const { chainQuery } = await import('../public/app/src/domain/spend.js');
  const { filterTxs } = await import('../public/app/src/domain/money.js');
  // Before: "מסעדת הדסון" -> "מסעדת" (every restaurant), "שכר דירה ..." -> "שכר".
  assert.equal(chainQuery('מסעדת הדסון'), 'מסעדת הדסון');
  assert.equal(chainQuery('שכר דירה אבי מימון'), 'שכר דירה');
  assert.equal(chainQuery('עיריית ירושלים ארנונה'), 'עיריית ירושלים');
  assert.equal(chainQuery('חברת החשמל'), 'חברת החשמל');
  assert.equal(chainQuery('מסעדת'), '');
  // Chains as before.
  assert.equal(chainQuery('שופרסל דיל 1234'), 'שופרסל');
  assert.equal(chainQuery('רמי לוי שיווק השקמה'), 'רמי');
  const txs = buildTxs(HOUSEHOLDS.amar).concat([{ id: 'x', type: 'expense', amount: 300, description: 'מסעדת שושנה', tx_date: '2026-11-20' }]);
  const hudson = filterTxs(txs, { query: chainQuery('מסעדת הדסון') });
  assert.equal(hudson.length, 4);
  assert.ok(hudson.every((t) => t.description === 'מסעדת הדסון'));
});

test('round 15: a yearly payment spread over 12 months: October is not a disaster', async () => {
  const { totalsFor } = await import('../public/app/src/domain/money.js');
  const { forecast } = await import('../public/app/src/domain/forecast.js');
  const h = HOUSEHOLDS.peretz;
  const raw = buildTxs(h);
  const spread = raw.map((t) => (t.description === 'הראל ביטוח רכב שנתי' ? { ...t, spread: 'year' } : t));
  // Before: October 6,070 out, 3,600 of it one line; after: 2,770 (300 a month of it).
  assert.equal(totalsFor(raw, [{ y: 2026, m: 9 }]).expense, 6070);
  assert.equal(totalsFor(spread, [{ y: 2026, m: 9 }]).expense, 2770);
  // November so far: arnona, two trips and its 300.
  assert.equal(totalsFor(spread, [{ y: 2026, m: 10 }]).expense, 2120);
  // The forecast does not count it in the regular month.
  const fc = forecast({ txs: spread, today: todayOf(h) });
  assert.ok(fc.base.variable < 2000);
  assert.equal(fc.skipped.length, 0);
  // Before, it was a "big one-time expense" left out of the forecast.
  assert.deepEqual(forecast({ txs: raw, today: todayOf(h) }).skipped.map((t) => t.description), ['הראל ביטוח רכב שנתי']);
});

test('round 16: the salary comes on the 10th: the app offers to start the month on the 10th', async () => {
  const { salaryDay } = await import('../public/app/src/domain/payday.js');
  // Calendar month, main salary on the 10th (and a small one on the 1st).
  const h = { ...HOUSEHOLDS.mizrahi, startDay: 1, today: '2026-12-05' };
  assert.equal(salaryDay(buildTxs(h), todayOf(h)), 10);
  // Salaries on the 1st: the calendar month fits, nothing offered.
  assert.equal(salaryDay(buildTxs(HOUSEHOLDS.katz), todayOf(HOUSEHOLDS.katz)), null);
  // One month of salary is not a habit yet.
  assert.equal(salaryDay(buildTxs({ ...h, months: 1 }), todayOf(h)), null);
});

test('round 17: "months in the red" counts the household\'s own months', async () => {
  const { minusStreak } = await import('../public/app/src/domain/home.js');
  // The Mor family (made up): month from the 10th, salary 10,000 on the 10th,
  // rent 9,000 on the 12th, and a 3,000 car repair on the 5th of Nov and Dec.
  const L = (d, amount, type, description) => ({ id: d + description, tx_date: d, amount, type, description, category_id: type === 'income' ? 'c-inc' : 'c-home', household_id: 'h' });
  const txs = [
    L('2026-10-10', 10000, 'income', 'משכורת'), L('2026-11-10', 10000, 'income', 'משכורת'), L('2026-12-10', 10000, 'income', 'משכורת'),
    L('2026-10-12', 9000, 'expense', 'שכר דירה'), L('2026-11-12', 9000, 'expense', 'שכר דירה'),
    L('2026-11-05', 3000, 'expense', 'מוסך'), L('2026-12-05', 3000, 'expense', 'מוסך'),
  ];
  const today = new Date(2026, 11, 12);
  // Its own months (10.10–9.11 and 10.11–9.12) each spent 12,000 of 10,000:
  // two months in a row in the red, so home shows the red card (needs 2).
  assert.equal(minusStreak(txs, today, 10), 2);
  // Before, it counted calendar months: October looked fine, so only 1 and no card.
  assert.equal(minusStreak(txs, today), 1);
  const items = attention({ txs, budgets: [], categories: [], cards: [], today, startDay: 10, plan: monthPlan({ txs, budgets: [], categories: [], today, startDay: 10 }) });
  assert.ok(items.some((x) => x.kind === 'streak'));
});

test('round 18: the advisor\'s "how much on the card" uses the same months as everything else', () => {
  const h = HOUSEHOLDS.avraham;
  const s = buildSummary({ txs: buildTxs(h), categories: CATEGORIES, budgets: [], cards: h.cards, today: todayOf(h), monthStartDay: h.startDay });
  const pm = s.spendingByPaymentMethod;
  // The same month names as last6Months ("נובמבר (10.11 עד 9.12)").
  assert.deepEqual(pm.months.map((m) => m.replace(' (עד היום)', '')), s.last6Months.map((m) => m.month));
  // Their November: 300 + 1,200 + 1,200 + the 4,000 laptop = 6,700 on the card
  // (before: calendar November, 2,700, while last6Months said 12,500 spent).
  const nov = pm.months.length - 2;
  assert.equal(pm.allCreditCards.monthly[nov], 6700);
  assert.equal(s.last6Months[nov].expense, 5800 + 6700);
});

test('round 19: a bank file with one "זכות/חובה" column: the salary is income, not an expense', () => {
  // The Ben-David family (made up) exports from a bank whose file has one
  // signed column for money in and out.
  const csv = [
    'תאריך,יום ערך,תיאור התנועה,₪ זכות/חובה,₪ יתרה,אסמכתה',
    '01/11/2026,01/11/2026,משכורת חברת הדר,"11,500.00","14,200.00",1001',
    '03/11/2026,03/11/2026,הוראת קבע ועד בית,-250.00,"13,950.00",1002',
    '05/11/2026,05/11/2026,העברה לבעל הדירה,"-4,800.00","9,150.00",1003',
  ].join('\n');
  const out = rowsToTransactions(parseCsv(csv));
  assert.equal(out.length, 3);
  // Before: all 3 were expenses (11,500 of salary counted as spending).
  assert.deepEqual(out.map((t) => [t.type, t.amount]), [['income', 11500], ['expense', 250], ['expense', 4800]]);
});

test('round 20: two kindergartens of the same price: paying one does not hide the other', async () => {
  const { recurringComing } = await import('../public/app/src/domain/home.js');
  // The Malka family (made up): twins in two kindergartens, 2,300 each,
  // one paid on the 3rd and the other on the 15th.
  const h = { key: 'malka', today: '2026-11-10', months: 3, income: [{ description: 'משכורת', amount: 21000, day: 1 }],
    fixed: [{ description: 'גן שושנים', amount: 2300, day: 3, category_id: 'c-kids', marked: false },
      { description: 'גן הדקל', amount: 2300, day: 15, category_id: 'c-kids', marked: false }] };
  const coming = recurringComing(buildTxs(h), todayOf(h));
  // Before: גן שושנים was paid on 3.11, "about the same sum in the same
  // category", so גן הדקל was taken as paid too: 0 still coming.
  assert.deepEqual(coming.map((r) => [r.description, r.amount, r.day]), [['גן הדקל', 2300, 15]]);
});

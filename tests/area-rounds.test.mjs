// Shabbat 2026-12-18/19: 15 rounds on areas not tested before. Each round is
// a made-up household (names and sums invented) and what it found.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { typedAmount, amountOk } from '../public/app/src/domain/typed.js';
import { agoText } from '../public/app/src/domain/portfolio.js';

test('round 1 (investments, the "Nahari" family): amounts are read the way people type them', () => {
  assert.equal(typedAmount('12,000 ש״ח'), 12000);
  assert.equal(typedAmount('12000 ש"ח'), 12000);
  assert.equal(typedAmount('100 שח'), 100);
  assert.equal(typedAmount('₪ 8,400.50'), 8400.5);
  assert.equal(typedAmount('$1,234.5'), 1234.5);
  assert.equal(typedAmount('45 אלף'), 45000);
  assert.equal(typedAmount('3,200-'), -3200);
  assert.equal(typedAmount('−3,200'), -3200);
  assert.equal(typedAmount(''), null);
  assert.ok(Number.isNaN(typedAmount('בערך מאה')));
  assert.equal(amountOk(''), true);
  assert.equal(amountOk('', { empty: false }), false);
  assert.equal(amountOk('בערך'), false);
  assert.equal(amountOk('-50'), false);
  assert.equal(amountOk('-50', { negative: true }), true);
});

test('round 1: a value a month and a half old is "לפני חודש", not "לפני 1 חודשים"', () => {
  assert.equal(agoText(45), 'עודכן לפני חודש');
  assert.equal(agoText(60), 'עודכן לפני חודשיים');
  assert.equal(agoText(120), 'עודכן לפני 4 חודשים');
});

import { investmentValue, withLastKnown, keepLastKnown, summary } from '../public/app/src/domain/assets.js';
import { freshness } from '../public/app/src/domain/portfolio.js';

test('round 2 (investments, the "Tamir" family): a day without live prices shows the last known worth, not 0', () => {
  const inv = { id: 'x', name: 'קרן סל בדויה', asset_type: 'מניות/ETF', symbol: 'SPY', units: 10, currency: 'USD', cost: 15000, current_value: 0 };
  const good = { usdIls: 3.6, fx: {}, fetchedAt: '2026-12-10T08:00:00Z', quotes: { SPY: { symbol: 'SPY', price: 500, currency: 'USD', changePct: 0.4 } } };
  const kept = keepLastKnown(good, null);
  assert.equal(kept.quotes.SPY.price, 500);
  // Before: the server down meant 0 for the investment and for net worth.
  assert.equal(investmentValue(inv, null).value, 0);
  const down = withLastKnown(null, kept);
  const v = investmentValue(inv, down);
  assert.equal(v.value, 18000);
  assert.equal(v.live, false);
  assert.equal(v.lastKnown, true);
  assert.equal(summary({ investments: [inv], market: down, today: new Date(2026, 11, 18) }).invest, 18000);
  assert.deepEqual(freshness(inv, v, new Date(2026, 11, 18)), { days: 8, stale: false });
  // One symbol missed by the server: the kept price fills it in, the rest stay live.
  const partial = withLastKnown({ usdIls: 3.7, quotes: { SPY: { symbol: 'SPY', error: 'timeout' }, QQQ: { symbol: 'QQQ', price: 400, currency: 'USD' } } }, kept);
  assert.equal(investmentValue(inv, partial).value, 18000);
  assert.equal(investmentValue({ ...inv, symbol: 'QQQ' }, partial).live, true);
  // A fresh answer replaces the kept price; errors never do.
  assert.equal(keepLastKnown({ usdIls: 3.7, quotes: { SPY: { error: 'x' } } }, kept).quotes.SPY.price, 500);
  assert.equal(withLastKnown(null, null), null);
});

import { feeCost, isPension, isGemel, retirement } from '../public/app/src/domain/longterm.js';

test('round 3 (pension, the "Shaked" family): each fund is held to its own fee cap; a provident fund is not a pension', () => {
  const T = 'פנסיה/השתלמות';
  // A study fund at 0.7% of the balance is legal (cap 1.05%): before, it was told it is over the pension cap.
  const study = feeCost({ name: 'קרן השתלמות בדויה', asset_type: T, current_value: 85000, fee_balance: 0.7 });
  assert.equal(study.overMax, false);
  assert.equal(study.cap.label, 'לקרן השתלמות');
  assert.equal(feeCost({ name: 'קרן השתלמות בדויה', asset_type: T, current_value: 85000, fee_balance: 1.2 }).overMax, true);
  // A pension fund keeps its own cap (0.5%).
  assert.equal(feeCost({ name: 'קרן פנסיה בדויה', asset_type: T, current_value: 200000, fee_balance: 0.7 }).overMax, true);
  // "קופת גמל להשקעה" shares the type, but pays no pension.
  const gemel = { name: 'קופת גמל להשקעה בדויה', asset_type: T, current_value: 50000, fee_balance: 0.8, retire_year: 2050 };
  assert.equal(isGemel(gemel), true);
  assert.equal(isPension(gemel), false);
  assert.equal(retirement(gemel, new Date(2026, 11, 18)), null);
  assert.equal(feeCost(gemel).vsDefault, undefined);
  assert.equal(feeCost(gemel).overMax, false);
  assert.equal(isPension({ name: 'קרן פנסיה וגמל בדויה', asset_type: T }), true);
});

import { accountFlows, withAccount, propertyView } from '../public/app/src/domain/property.js';

test('round 4 (property, the "Golan" family): an apartment account opened last month is that month, not a third of it', () => {
  const today = new Date('2026-12-18T10:00:00Z');
  const tx = [
    { account_id: 'apt', type: 'income', amount: 4800, description: 'העברה מ דייר בדוי', tx_date: '2026-11-02' },
    { account_id: 'apt', type: 'expense', amount: 420, description: 'ארנונה עירייה בדויה', tx_date: '2026-11-06' },
    { account_id: 'apt', type: 'income', amount: 4800, description: 'העברה מ דייר בדוי', tx_date: '2026-12-02' }
  ];
  const f = accountFlows(tx, 'apt', { today });
  // Before: { months: 1, income: 1600, expense: 140 }, and the screen said "average of 1 months".
  assert.deepEqual(f, { months: 1, income: 4800, expense: 420, mortgage: 0 });
  assert.equal(propertyView(withAccount({ rented: true, value: 1500000 }, f), today).cashMonth, 4380);
  // Lines from two months back with a quiet month between: two months, the quiet one counts.
  const g = accountFlows([{ account_id: 'apt', type: 'income', amount: 5000, description: 'דייר', tx_date: '2026-10-03' }], 'apt', { today });
  assert.deepEqual(g, { months: 2, income: 2500, expense: 0, mortgage: 0 });
});

import { monthlyFromNote, loanPlan } from '../public/app/src/domain/assets.js';

test('round 5 (loans, the "Azulay" family): a monthly payment written only in the note is found', () => {
  assert.equal(monthlyFromNote('1,450 בחודש עד 2029'), 1450);
  assert.equal(monthlyFromNote('₪800 לחודש'), 800);
  assert.equal(monthlyFromNote('800 ש״ח לחודש'), 800);
  assert.equal(monthlyFromNote('החזר חודשי של 1,200'), 1200);
  assert.equal(monthlyFromNote('הלוואה מההורים'), null);
  assert.equal(monthlyFromNote(null), null);
  // What it becomes: 42,000 left at 1,450 a month is 29 payments.
  const p = loanPlan({ amount: 42000, monthly_amount: 1450, first_payment: '2027-01-10' }, new Date(2026, 11, 18));
  assert.equal(p.count, 29);
  assert.equal(p.left, 42000);
});

import { rowsToTransactions } from '../public/app/src/domain/statement.js';

test('round 7 (bank import, the "Ben-Haim" family): Mizrahi-style, "תאור" and Hapoalim-style empty details', () => {
  // "סוג תנועה" is the text column: before, no header was found and nothing came in.
  const miz = rowsToTransactions([
    ['תאריך', 'סוג תנועה', 'זכות', 'חובה', 'יתרה', 'אסמכתא', 'תאריך ערך'],
    ['01/12/2026', 'משכורת חברה בדויה', '12,500.00', '', '15,200.00', '111', '01/12/2026'],
    ['03/12/2026', 'הו"ק חשמל', '', '380.20', '14,819.80', '222', '03/12/2026']
  ]);
  assert.deepEqual(miz.map((t) => [t.description, t.amount, t.type]), [['משכורת חברה בדויה', 12500, 'income'], ['הו"ק חשמל', 380.2, 'expense']]);
  // "תאור" without the yod.
  assert.equal(rowsToTransactions([['תאריך', 'תאור', 'אסמכתא', 'חובה', 'זכות', 'יתרה'], ['02/12/26', 'כאל חיוב', '5', '2,100.00', '', '9,000']]).length, 1);
  // An empty "פרטים" falls back to "הפעולה": the transfer is not dropped.
  const hap = rowsToTransactions([
    ['תאריך', 'הפעולה', 'פרטים', 'אסמכתא', 'חובה', 'זכות', "יתרה בש''ח"],
    ['04/12/2026', 'העברה', '', '9', '500', '', '1000'],
    ['05/12/2026', 'כרטיס דביט', 'שופרסל בדוי', '9', '120', '', '880']
  ]);
  assert.deepEqual(hap.map((t) => t.description), ['העברה', 'שופרסל בדוי']);
});

import { installmentDeals } from '../public/app/src/domain/statement.js';

test('round 8 (card import, the "Levi-Sasson" family): an installment payment from a card file is dated by its charge and labelled', () => {
  const max = rowsToTransactions([
    ['תאריך עסקה', 'שם בית העסק', 'קטגוריה', '4 ספרות אחרונות של כרטיס האשראי', 'סוג עסקה', 'סכום חיוב', 'מטבע חיוב', 'סכום עסקה מקורי', 'מטבע עסקה מקורי', 'תאריך חיוב', 'הערות'],
    ['15-06-2026', 'רהיטים בדויים', 'ריהוט', '4821', 'תשלומים', '250', '₪', '3000', '₪', '10-12-2026', 'תשלום 6 מתוך 12'],
    ['03-12-2026', 'סופר בדוי', 'מזון', '4821', 'רגילה', '180.5', '₪', '180.5', '₪', '10-12-2026', '']
  ]);
  // Before: dated 2026-06-15 (half a year back) with no label, so each month's payment looked like last month's duplicate.
  assert.deepEqual(max.map((t) => [t.date, t.description]), [['2026-12-10', 'רהיטים בדויים (תשלום 6 מתוך 12)'], ['2026-12-03', 'סופר בדוי']]);
  // No charge-date column: the purchase date moved on by the payments made.
  const isra = rowsToTransactions([
    ['תאריך רכישה', 'שם בית עסק', 'סכום עסקה', 'מטבע מקור', 'סכום חיוב', 'מטבע לחיוב', 'מספר שובר', 'פירוט נוסף'],
    ['20/09/26', 'מחשבים בדויים', '3600', '₪', '300', '₪', '1', 'תשלום 4 מתוך 12']
  ]);
  assert.deepEqual(isra.map((t) => [t.date, t.description, t.amount]), [['2026-12-20', 'מחשבים בדויים (תשלום 4 מתוך 12)', 300]]);
  // And it becomes an installment deal the forecast counts.
  const deals = installmentDeals(max.map((t) => ({ ...t, tx_date: t.date })), []);
  assert.equal(deals.create.length, 1);
});

import { findPurchase } from '../public/app/src/domain/decisions.js';

test('round 10 (together, the "Ohayon" couple): the rent of the same sum is not the approved sofa', () => {
  const card = { id: 'd1', title: 'ספה חדשה לסלון', amount: 4500, created_at: '2026-12-01T10:00:00Z', category_id: 'home' };
  const txs = [
    { id: 'rent-nov', type: 'expense', amount: 4500, tx_date: '2026-11-01', description: 'שכר דירה בדוי' },
    { id: 'rent-dec', type: 'expense', amount: 4500, tx_date: '2026-12-01', description: 'שכר דירה בדוי' },
    { id: 'fixed', type: 'expense', amount: 4450, tx_date: '2026-12-02', description: 'הוראת קבע בדויה', nature: 'fixed' },
    { id: 'other-cat', type: 'expense', amount: 4520, tx_date: '2026-12-03', description: 'טיסה בדויה', category_id: 'travel' }
  ];
  // Before: the December rent was offered as "נראה שזה נקנה".
  assert.equal(findPurchase(card, txs), null);
  const sofa = { id: 'sofa', type: 'expense', amount: 4390, tx_date: '2026-12-09', description: 'רהיטי ספה בדויים' };
  const near = { id: 'near', type: 'expense', amount: 4500, tx_date: '2026-12-08', description: 'חנות בדויה' };
  assert.equal(findPurchase(card, [...txs, near, sofa]).id, 'sofa', 'a word from the title wins over an exact sum');
  assert.equal(findPurchase(card, [...txs, near]).id, 'near');
});

import { detectTrips, placeOf } from '../public/app/src/domain/trips.js';

test('round 11 (trips, the "Dahan-Elkayam" family): a Saturday at the mall is not a trip to the US', () => {
  const mall = [
    { id: 'm1', type: 'expense', amount: 240, tx_date: '2026-11-06', description: 'TOYS R US' },
    { id: 'm2', type: 'expense', amount: 180, tx_date: '2026-11-06', description: 'FOX HOME' },
    { id: 'm3', type: 'expense', amount: 320, tx_date: '2026-11-07', description: 'CASTRO' },
    { id: 'm4', type: 'expense', amount: 60, tx_date: '2026-11-07', description: 'PLUG IN' }
  ];
  // Before: "חופשה בארה״ב 2026", 4 lines.
  assert.deepEqual(detectTrips(mall), []);
  assert.equal(placeOf({ description: 'DO IT' }), null);
  // Real places with the same codes still count.
  assert.equal(placeOf({ description: 'WALMART ORLANDO US' }), 'ארה״ב');
  assert.equal(placeOf({ description: 'CARREFOUR MILANO IT' }), 'איטליה');
  assert.equal(placeOf({ description: 'MEGA IMAGE RO' }), 'רומניה');
  const trip = detectTrips([
    { id: 'a', type: 'expense', amount: 300, tx_date: '2026-10-01', description: 'TARGET ORLANDO US' },
    { id: 'b', type: 'expense', amount: 120, tx_date: '2026-10-02', description: 'DENNYS KISSIMMEE US' },
    { id: 'c', type: 'expense', amount: 80, tx_date: '2026-10-03', description: 'PUBLIX MARKET US' }
  ]);
  assert.equal(trip.length, 1);
  assert.equal(trip[0].country, 'ארה״ב');
});

import { authErrorText } from '../public/app/src/domain/authErrors.js';

test('round 13 (auth, the new user "Dana"): sign-in errors in plain Hebrew, by code or by message', () => {
  assert.equal(authErrorText({ code: 'invalid_credentials', message: 'Invalid login credentials' }, 'x').text, 'האימייל או הסיסמה לא נכונים');
  assert.equal(authErrorText({ message: 'Email not confirmed' }, 'x').unconfirmed, true);
  // Before these all said "ההרשמה נכשלה. נסו שוב." with no reason.
  assert.match(authErrorText({ code: 'weak_password', message: 'Password should be at least 6 characters.' }, 'x').text, /חלשה/);
  assert.match(authErrorText({ message: 'Unable to validate email address: invalid format' }, 'x').text, /לא נראית תקינה/);
  assert.match(authErrorText({ message: 'Email rate limit exceeded' }, 'x').text, /חכו כמה דקות/);
  assert.match(authErrorText({ message: 'For security purposes, you can only request this after 45 seconds.' }, 'x').text, /חכו דקה/);
  assert.match(authErrorText({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' }, 'x').text, /אין חיבור/);
  assert.equal(authErrorText({ message: 'something new' }, 'ההרשמה נכשלה. נסו שוב.').text, 'ההרשמה נכשלה. נסו שוב.');
});

import { toCsv, txRows, TX_COLUMNS, TX_HEADERS } from '../public/app/src/domain/exporting.js';
import { parseCsv } from '../public/app/src/domain/statement.js';

test('round 14 (profile → my data, the "Hadad" family): the exported sheet reads in Hebrew, and comes back the same', () => {
  const cats = [{ id: 'f', name: 'אוכל' }, { id: 's', name: 'משכורת' }];
  const txs = [
    { tx_date: '2026-12-01', type: 'income', amount: 11800, description: 'משכורת חברה בדויה', category_id: 's', nature: 'fixed', source: 'pdf', payment_method: 'transfer' },
    { tx_date: '2026-12-03', type: 'expense', amount: 412.9, description: 'סופר בדוי', category_id: 'f', nature: 'variable', source: 'manual', payment_method: 'credit' }
  ];
  const csv = toCsv(txRows(txs, cats), TX_COLUMNS, TX_HEADERS);
  const rows = parseCsv(csv);
  assert.deepEqual(rows[0].slice(0, 4), ['תאריך', 'תיאור', 'חובה (הוצאה)', 'זכות (הכנסה)']);
  assert.deepEqual(rows[1].slice(0, 6), ['2026-12-03', 'סופר בדוי', '412.9', '', 'אוכל', '']);
  assert.ok(rows[2].includes('קבוע') && rows[2].includes('העברה'));
  // Before: one "amount" column, so summing it added the salary to the spending,
  // and uploading the file back turned the salary into an expense.
  const back = rowsToTransactions(rows);
  assert.deepEqual(back.map((t) => [t.date, t.amount, t.type]), [['2026-12-03', 412.9, 'expense'], ['2026-12-01', 11800, 'income']]);
});

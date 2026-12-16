// Stage 5 of the investments upgrade: pension fees and study-fund dates. Made-up numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { project, feeCost, studyLiquidity, monthsText, hasFeeColumns, hasRetireColumn, retirement, PENSION_FACTOR, isStudyFund, isPension } from '../public/app/src/domain/longterm.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, a + ' ≉ ' + b);

test('project: no fees and no return keeps the money; fees cost what they say', () => {
  near(project({ balance: 1000, monthly: 100, years: 1, yearlyReturn: 0 }).end, 2200);
  const d = project({ balance: 0, monthly: 100, feeDeposit: 2, years: 1, yearlyReturn: 0 });
  near(d.fees, 24);
  near(d.end, 1176);
  const b = project({ balance: 100000, feeBalance: 0.5, years: 1, yearlyReturn: 0 });
  assert.ok(b.fees > 498 && b.fees < 500, String(b.fees));
});

test('fee cost: a yearly figure, 20 years, and the gap to the default funds for a pension', () => {
  const c = feeCost({ name: 'קרן פנסיה בדויה', asset_type: 'פנסיה/השתלמות', current_value: 240000, monthly_deposit: 3000, fee_deposit: 2, fee_balance: 0.3 });
  near(c.year, 240000 * 0.003 + 36000 * 0.02);
  assert.equal(c.years, 20);
  assert.ok(c.vsDefault > 20000, 'paying 2% / 0.3% instead of 1% / 0.22% over 20 years: ' + c.vsDefault);
  assert.equal(c.overMax, false);
  // Already cheaper than the default funds: no gap.
  assert.equal(feeCost({ name: 'פנסיה בדויה', current_value: 1000, fee_deposit: 0.5, fee_balance: 0.1 }).vsDefault, 0);
  // A study fund is not compared to the pension default.
  assert.equal(feeCost({ name: 'קרן השתלמות בדויה', asset_type: 'פנסיה/השתלמות', current_value: 1000, fee_balance: 0.7 }).vsDefault, undefined);
  assert.equal(feeCost({ name: 'x', current_value: 5 }), null);
  assert.equal(feeCost({ name: 'פנסיה', fee_deposit: 7, fee_balance: 0.1 }).overMax, true);
});

test('study fund: tax-free six years after it opened', () => {
  const today = new Date(2026, 11, 15);
  const a = studyLiquidity({ name: 'קרן השתלמות בדויה', buy_date: '2021-09-01' }, today);
  assert.equal(a.liquid, false);
  assert.equal(a.monthsLeft, 9);
  assert.equal(a.date.getFullYear(), 2027);
  assert.equal(studyLiquidity({ name: 'קרן השתלמות בדויה', buy_date: '2019-01-01' }, today).liquid, true);
  assert.equal(studyLiquidity({ name: 'קרן פנסיה', buy_date: '2019-01-01' }, today), null);
  assert.equal(studyLiquidity({ name: 'קרן השתלמות' }, today), null);
});

test('words and kinds', () => {
  assert.equal(monthsText(1), 'חודש');
  assert.equal(monthsText(2), 'חודשיים');
  assert.equal(monthsText(9), '9 חודשים');
  assert.equal(monthsText(14), 'שנה וחודשיים');
  assert.equal(monthsText(36), '3 שנים');
  assert.equal(isStudyFund({ asset_type: 'פנסיה/השתלמות', name: 'קרן השתלמות' }), true);
  assert.equal(isStudyFund({ asset_type: 'פנסיה/השתלמות', name: 'מגדל מקפת' }), false, 'the shared type alone is not a study fund');
  assert.equal(isPension({ asset_type: 'פנסיה/השתלמות', name: 'מגדל' }), true);
  assert.equal(hasFeeColumns([{ id: 1, fee_balance: null }]), true);
  assert.equal(hasFeeColumns([{ id: 1 }]), false);
  assert.equal(hasFeeColumns([]), false);
});

test('retirement: the fund at the retirement year and the monthly pension it buys', () => {
  const today = new Date(2026, 11, 16);
  const fund = { name: 'קרן פנסיה בדויה', asset_type: 'פנסיה/השתלמות', current_value: 240000, monthly_deposit: 3000, fee_deposit: 1, fee_balance: 0.22, retire_year: 2046 };
  const r = retirement(fund, today);
  assert.equal(r.year, 2046);
  assert.equal(r.years, 20);
  near(r.end, project({ balance: 240000, monthly: 3000, feeDeposit: 1, feeBalance: 0.22, years: 20 }).end);
  near(r.pension, r.end / PENSION_FACTOR);
  assert.ok(r.pension > 5000 && r.pension < 9000, String(r.pension));
  // Higher fees, smaller pension.
  assert.ok(retirement({ ...fund, fee_deposit: 6, fee_balance: 0.5 }, today).pension < r.pension);
  // Retiring this year: what is there now.
  near(retirement({ ...fund, retire_year: 2026 }, today).end, 240000);
  assert.equal(retirement({ ...fund, retire_year: 2020 }, today), null, 'already past');
  assert.equal(retirement({ ...fund, retire_year: null }, today), null);
  assert.equal(retirement({ ...fund, name: 'קרן השתלמות בדויה', retire_year: 2046 }, today), null, 'not a pension');
  assert.equal(hasRetireColumn([{ retire_year: null }]), true);
  assert.equal(hasRetireColumn([{ fee_balance: 1 }]), false);
});

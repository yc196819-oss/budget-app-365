// Pension and study funds: what the management fees cost, and when a study
// fund can be taken out tax-free. Pure logic: no DOM, no network.
//
// Israeli rules used here (as of 2026, see the PR for sources):
// - A pension fund may charge up to 6% of each deposit and 0.5% a year of
//   the balance. The default funds chosen by the state (2024–2028 tender)
//   charge at most 1% of deposits and 0.22% of the balance: a fair yardstick.
// - A study fund (קרן השתלמות) can be withdrawn without tax six years after
//   it was opened.

const num = (v) => Number(v) || 0;
export const PENSION_MAX = { deposit: 6, balance: 0.5 };
// A study fund, a provident fund (קופת גמל) and managers' insurance may
// charge up to 4% of each deposit and 1.05% a year of the balance.
export const GEMEL_MAX = { deposit: 4, balance: 1.05 };
export const DEFAULT_FUND = { deposit: 1, balance: 0.22 };
export const PROJECTION_YEARS = 20;
export const ASSUMED_RETURN = 0.04; // a year, after inflation-ish: only to compare fees

// The app has one type for both ("פנסיה/השתלמות"), so the name tells them apart.
export const isStudyFund = (inv) => /השתלמות/.test(String(inv.name || ''));
// A provident fund ("קופת גמל", "גמל להשקעה") is not a pension: it pays no
// monthly pension, so no pension forecast and no pension fee yardstick,
// even though it shares the type "פנסיה/השתלמות".
export const isGemel = (inv) => !isStudyFund(inv) && /גמל/.test(String(inv.name || '')) && !/פנסי/.test(String(inv.name || ''));
export const isPension = (inv) => !isStudyFund(inv) && !isGemel(inv) && /פנסי|ביטוח מנהלים/.test(String(inv.name || '') + ' ' + String(inv.asset_type || ''));
// The legal fee cap for this kind of fund, and its name for the message.
export function feeCap(inv) {
  if (isPension(inv) && !/ביטוח מנהלים/.test(String(inv.name || ''))) return { ...PENSION_MAX, label: 'לקרן פנסיה' };
  if (isStudyFund(inv)) return { ...GEMEL_MAX, label: 'לקרן השתלמות' };
  if (/ביטוח מנהלים/.test(String(inv.name || ''))) return { ...GEMEL_MAX, label: 'לביטוח מנהלים' };
  return { ...GEMEL_MAX, label: 'לקופת גמל' };
}

// Month by month for `years`: the deposit less its fee goes in, the balance
// earns the return and pays its yearly fee by twelfths.
// { end, fees }: the balance at the end and all the fees paid on the way.
export function project({ balance = 0, monthly = 0, feeDeposit = 0, feeBalance = 0, years = PROJECTION_YEARS, yearlyReturn = ASSUMED_RETURN }) {
  let b = num(balance), fees = 0;
  const r = Math.pow(1 + yearlyReturn, 1 / 12) - 1;
  for (let m = 0; m < years * 12; m++) {
    const fd = num(monthly) * (num(feeDeposit) / 100);
    b += num(monthly) - fd;
    b *= 1 + r;
    const fb = b * (num(feeBalance) / 100 / 12);
    b -= fb;
    fees += fd + fb;
  }
  return { end: b, fees };
}

// What the fees of one fund cost: this year (roughly) and over the next 20
// years, and for a pension how much more would be left at the default
// funds' fees. null without the fees written.
export function feeCost(inv) {
  const fd = inv.fee_deposit, fb = inv.fee_balance;
  if ((fd === null || fd === undefined || fd === '') && (fb === null || fb === undefined || fb === '')) return null;
  const balance = num(inv.current_value), monthly = num(inv.monthly_deposit);
  const yearNow = balance * (num(fb) / 100) + monthly * 12 * (num(fd) / 100);
  const mine = project({ balance, monthly, feeDeposit: fd, feeBalance: fb });
  const cap = feeCap(inv);
  const out = { year: yearNow, fees: mine.fees, end: mine.end, years: PROJECTION_YEARS, cap, overMax: num(fd) > cap.deposit || num(fb) > cap.balance };
  if (isPension(inv)) {
    const ref = project({ balance, monthly, feeDeposit: Math.min(num(fd), DEFAULT_FUND.deposit), feeBalance: Math.min(num(fb), DEFAULT_FUND.balance) });
    out.vsDefault = ref.end - mine.end; // > 0: the default funds' fees leave more
  }
  return out;
}

// A study fund: tax-free to take out six years after it was opened (its
// buy date). { date, liquid, monthsLeft } or null without an opening date.
export function studyLiquidity(inv, today = new Date()) {
  if (!isStudyFund(inv)) return null;
  const s = String(inv.buy_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(y + 6, m - 1, d);
  const liquid = date <= today;
  const monthsLeft = liquid ? 0 : Math.max(1, (date.getFullYear() - today.getFullYear()) * 12 + (date.getMonth() - today.getMonth()) + (date.getDate() > today.getDate() ? 1 : 0));
  return { date, liquid, monthsLeft };
}

export function monthsText(n) {
  if (n <= 1) return 'חודש';
  if (n === 2) return 'חודשיים';
  if (n < 12) return n + ' חודשים';
  const y = Math.floor(n / 12), m = n % 12;
  const ys = y === 1 ? 'שנה' : y === 2 ? 'שנתיים' : y + ' שנים';
  return m ? ys + ' ו' + monthsText(m) : ys;
}

// Retirement: what a pension fund may hold in the year written as the
// retirement year, with the same deposit, fees and 4% a year (roughly today's
// money, since 4% is close to a return after inflation), and the monthly
// pension that buys. A pension fund pays about 1 shekel a month for every
// PENSION_FACTOR shekels saved (its "מקדם המרה"; about 200 at 67 in the
// newer funds; the fund's own number decides). null without a year.
export const PENSION_FACTOR = 200;
export function retirement(inv, today = new Date()) {
  if (!isPension(inv)) return null;
  const year = Number(inv.retire_year);
  if (!Number.isInteger(year) || year <= 0) return null;
  const years = year - today.getFullYear();
  if (years < 0 || years > 60) return null;
  const p = project({ balance: inv.current_value, monthly: inv.monthly_deposit, feeDeposit: inv.fee_deposit, feeBalance: inv.fee_balance, years });
  return { year, years, end: p.end, pension: p.end / PENSION_FACTOR };
}

// The retirement-year column exists once its migration ran.
export const hasRetireColumn = (rows = []) => rows.some((r) => r && Object.prototype.hasOwnProperty.call(r, 'retire_year'));

// The fees columns exist once the migration ran (select * brings them back).
export const hasFeeColumns = (rows = []) => rows.some((r) => r && Object.prototype.hasOwnProperty.call(r, 'fee_balance'));

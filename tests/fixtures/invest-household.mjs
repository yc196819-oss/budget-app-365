// A made-up household that invests, for the long-term view's tests and
// screenshots. Names and amounts are invented.
//
// - 1,500 a month to a made-up brokerage for two years, each line with a
//   different reference number (as bank lines come);
// - an Israeli fund typed by hand: 100,000 put in, worth 130,000, the value
//   written a year ago (the lines start long after the fund did);
// - live symbols in dollars, euro and London pence;
// - a pension (2% of deposits, 0.3% of the balance) and a study fund that
//   turns tax-free in about nine months.

const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

export const INVEST_MARKET = {
  usdIls: 3.7,
  fx: { EUR: 4.0, GBP: 4.6 },
  quotes: {
    SPY: { symbol: 'SPY', price: 600, currency: 'USD', changePct: 0.8 },
    'VWCE.DE': { symbol: 'VWCE.DE', price: 130, currency: 'EUR', changePct: -0.4 },
    'VUSA.L': { symbol: 'VUSA.L', price: 9000, currency: 'GBp', changePct: 0.2 }
  }
};

export function investHousehold(db, today = new Date()) {
  const hid = db.hid || 'h1';
  db.tables.categories.push({ id: 'inv', name: 'השקעות', icon: '📈', kind: 'expense', parent_id: null, household_id: hid });
  let n = 9000;
  for (let back = 24; back >= 1; back--) {
    const d = new Date(today.getFullYear(), today.getMonth() - back, 4);
    db.tables.transactions.push({ id: 't' + (++n), household_id: hid, created_by: 'u1', type: 'expense', amount: 1500, description: 'העברה לבית השקעות בדוי ' + (4400 + back * 31), tx_date: iso(d), category_id: 'inv', nature: 'fixed', spread: 'month', source: 'manual', created_at: iso(d) + 'T10:00:00Z' });
  }
  const yearAgo = new Date(today.getFullYear() - 1, today.getMonth(), 1);
  db.tables.investments = [
    { id: 'i1', household_id: hid, name: 'קרן מחקה בדויה', asset_type: 'קרן/נייר ישראלי', currency: 'ILS', cost: 100000, current_value: 130000, value_updated_at: yearAgo.toISOString(), created_at: '2022-03-01T00:00:00Z', buy_date: '2022-03-01' },
    { id: 'i2', household_id: hid, name: 'S&P 500', asset_type: 'מניות/ETF', symbol: 'SPY', units: 20, currency: 'USD', cost: 38000, current_value: 0, created_at: '2024-01-10T00:00:00Z', buy_date: '2024-01-10' },
    { id: 'i3', household_id: hid, name: 'עולמי באירו', asset_type: 'מניות/ETF', symbol: 'VWCE.DE', units: 30, currency: 'EUR', cost: 14000, current_value: 0, created_at: '2024-06-01T00:00:00Z', buy_date: '2024-06-01' },
    { id: 'i4', household_id: hid, name: 'לונדון בדוי', asset_type: 'מניות/ETF', symbol: 'VUSA.L', units: 10, currency: 'GBP', cost: 3500, current_value: 0, created_at: '2025-02-01T00:00:00Z', buy_date: '2025-02-01' },
    { id: 'i5', household_id: hid, name: 'קרן פנסיה בדויה', asset_type: 'פנסיה/השתלמות', currency: 'ILS', cost: 0, current_value: 240000, value_updated_at: new Date(today.getFullYear(), today.getMonth() - 2, 1).toISOString(), created_at: '2020-01-01T00:00:00Z', buy_date: '2012-05-01', fee_deposit: 2, fee_balance: 0.3, monthly_deposit: 3000, retire_year: null },
    { id: 'i6', household_id: hid, name: 'קרן השתלמות בדויה', asset_type: 'פנסיה/השתלמות', currency: 'ILS', cost: 60000, current_value: 85000, value_updated_at: new Date(today.getFullYear(), today.getMonth() - 1, 1).toISOString(), created_at: '2021-09-01T00:00:00Z', buy_date: iso(new Date(today.getFullYear() - 6, today.getMonth() + 9, 1)), fee_deposit: null, fee_balance: 0.7, monthly_deposit: 1500, retire_year: null }
  ];
  db.tables.investment_snapshots = investSnapshots(hid, today);
  db.tables.installments = db.tables.installments || [];
  db.tables.goals = db.tables.goals || [];
  db.tables.loans = db.tables.loans || [];
  return db;
}

// A made-up year of nightly worth (as the server writes it): the holdings
// drift up with a dip in the middle; the pension and study fund are in the
// detail too (the chart leaves them out).
export function investSnapshots(hid, today = new Date(), days = 400) {
  const out = [];
  for (let back = days; back >= 1; back--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
    const k = (days - back) / days; // 0 → 1
    const wave = 1 + 0.06 * Math.sin(k * Math.PI * 3) - (k > 0.45 && k < 0.6 ? 0.07 : 0);
    const detail = [
      { id: 'i1', name: 'קרן מחקה בדויה', value: Math.round(118000 * (1 + 0.1 * k) * wave) },
      { id: 'i2', name: 'S&P 500', value: Math.round(36000 * (1 + 0.23 * k) * wave) },
      { id: 'i3', name: 'עולמי באירו', value: Math.round(13500 * (1 + 0.15 * k) * wave) },
      { id: 'i4', name: 'לונדון בדוי', value: Math.round(3400 * (1 + 0.2 * k) * wave) },
      { id: 'i5', name: 'קרן פנסיה בדויה', value: 230000 },
      { id: 'i6', name: 'קרן השתלמות בדויה', value: 82000 }
    ];
    out.push({ household_id: hid, snap_date: iso(d), total_ils: detail.reduce((s, x) => s + x.value, 0), detail });
  }
  return out;
}

// Made-up monthly closes for the benchmark comparison: ten years up to this
// month, an index growing about 9% a year (in dollars) and one about 6% (in
// shekels), the dollar between 3.5 and 3.9.
export function investHistory(today = new Date()) {
  const months = [];
  for (let k = 119; k >= 0; k--) {
    const d = new Date(today.getFullYear(), today.getMonth() - k, 1);
    months.push({ m: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), k: 119 - k });
  }
  return {
    benchmarks: {
      sp500: { label: 'S&P 500', currency: 'USD', months: months.map(({ m, k }) => ({ m, c: Math.round(2000 * Math.pow(1.09, k / 12) * 100) / 100 })) },
      ta125: { label: 'ת״א 125', currency: 'ILS', months: months.map(({ m, k }) => ({ m, c: Math.round(1400 * Math.pow(1.06, k / 12) * 100) / 100 })) }
    },
    usdIls: months.map(({ m, k }) => ({ m, c: Math.round((3.7 + 0.2 * Math.sin(k / 9)) * 1000) / 1000 }))
  };
}

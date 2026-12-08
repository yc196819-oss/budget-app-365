// Made-up households for the money rounds (tests only). Every name and sum
// here is invented. Each household builds its transactions from a short
// profile, the same way every time (no randomness), so a test can say what
// the app should show for it.

export const CATEGORIES = [
  { id: 'c-food', name: 'מזון', parent_id: null },
  { id: 'c-home', name: 'דיור', parent_id: null },
  { id: 'c-car', name: 'רכב', parent_id: null },
  { id: 'c-kids', name: 'ילדים', parent_id: null },
  { id: 'c-fun', name: 'פנאי', parent_id: null },
  { id: 'c-health', name: 'בריאות', parent_id: null },
  { id: 'c-bills', name: 'חשבונות', parent_id: null },
  { id: 'c-salary', name: 'משכורת', parent_id: null },
  { id: 'c-other-in', name: 'הכנסות אחרות', parent_id: null }
];

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => { const t = new Date(y, m, Math.min(d, new Date(y, m + 1, 0).getDate())); return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate()); };

// profile: { today: 'YYYY-MM-DD', months: how many months back,
//   income: [{ description, amount, day }], fixed: [{ description, amount, day, category_id }],
//   variable: [{ description, amount, days: [..], category_id, card_id? }] }
// Lines dated after `today` are left out.
export function buildTxs(p) {
  const [ty, tm] = p.today.split('-').map(Number);
  const txs = [];
  let n = 0;
  const add = (t) => { if (t.tx_date <= p.today) txs.push({ id: (p.key || 'h') + '-' + (++n), source: 'import', nature: 'variable', spread: 'month', ...t }); };
  for (let k = (p.months || 4); k >= 0; k--) {
    const y = ty, m = tm - 1 - k;
    for (const i of p.income || []) add({ type: 'income', amount: i.amount, tx_date: iso(y, m, i.day), description: i.description, category_id: i.category_id || 'c-salary', nature: 'fixed', account_id: i.account_id || null });
    for (const f of p.fixed || []) add({ type: 'expense', amount: f.amount, tx_date: iso(y, m, f.day), description: f.description, category_id: f.category_id, nature: f.marked === false ? 'variable' : 'fixed', account_id: f.account_id || null, card_id: f.card_id || null });
    for (const v of p.variable || []) for (const d of v.days) add({ type: 'expense', amount: v.amount, tx_date: iso(y, m, d), description: v.description, category_id: v.category_id, card_id: v.card_id || null, account_id: v.account_id || null });
  }
  for (const e of p.extra || []) add({ type: 'expense', ...e });
  for (const mv of p.moved || []) for (const t of txs) if (t.description === mv.description && t.tx_date === mv.from) t.tx_date = mv.to;
  return txs.sort((a, b) => (a.tx_date < b.tx_date ? -1 : 1));
}

export const todayOf = (p) => { const [y, m, d] = p.today.split('-').map(Number); return new Date(y, m - 1, d); };

export const HOUSEHOLDS = {
  // 1. A young couple renting in Haifa; salary, rent and kindergarten on the 1st to 3rd.
  levi: {
    key: 'levi', today: '2026-11-25', startDay: 1,
    income: [{ description: 'משכורת', amount: 14000, day: 1 }],
    fixed: [{ description: 'שכר דירה', amount: 5200, day: 1, category_id: 'c-home' }, { description: 'גן ילדים', amount: 2300, day: 3, category_id: 'c-kids' }],
    variable: [{ description: 'רמי לוי', amount: 450, days: [6, 13, 20], category_id: 'c-food' }]
  },
  // 2. Two salaries in Modiin, the month from the 10th, a mortgage on the 15th.
  mizrahi: {
    key: 'mizrahi', today: '2026-11-16', startDay: 10,
    income: [{ description: 'משכורת אלביט', amount: 16000, day: 10 }, { description: 'משכורת משרד החינוך', amount: 9000, day: 1 }],
    fixed: [{ description: 'משכנתא', amount: 6100, day: 15, category_id: 'c-home' }, { description: 'ארנונה', amount: 700, day: 2, category_id: 'c-bills' }],
    variable: [{ description: 'שופרסל', amount: 900, days: [12, 19, 26, 3], category_id: 'c-food', card_id: 'v1' }, { description: 'פז', amount: 350, days: [14, 28], category_id: 'c-car', card_id: 'v1' }],
    budgets: [{ category_id: 'c-food', monthly_amount: 3500 }, { category_id: 'c-car', monthly_amount: 800 }, { category_id: 'c-home', monthly_amount: 6100 }, { category_id: 'c-bills', monthly_amount: 800 }],
    cards: [{ id: 'v1', name: 'ויזה', billing_day: 10 }]
  },
  // 4. A couple in Petah Tikva, the month from the 10th; a brother pays back a loan.
  shapira: {
    key: 'shapira', today: '2026-12-04', startDay: 10, months: 7,
    income: [{ description: 'משכורת', amount: 19000, day: 10 }],
    fixed: [{ description: 'שכר דירה', amount: 6500, day: 12, category_id: 'c-home' }],
    variable: [{ description: 'יוחננוף', amount: 800, days: [11, 18, 25, 2], category_id: 'c-food' }, { description: 'סינמה סיטי', amount: 160, days: [20], category_id: 'c-fun' }],
    loans: [{ id: 'l1', direction: 'tome', counterparty: 'אח', amount: 6000, monthly_amount: 500, first_payment: '2026-10-20' }],
    accounts: [{ id: 'a1', name: 'עו"ש', balance: 15000 }]
  },
  // 5. A family in Ashdod, the month from the 10th; a friend pays back on the
  // 5th, a washing machine in 3 payments on the 2nd.
  dahan: {
    key: 'dahan', today: '2026-12-04', startDay: 10,
    income: [{ description: 'משכורת', amount: 13000, day: 10 }],
    fixed: [{ description: 'שכר דירה', amount: 4800, day: 11, category_id: 'c-home' }],
    variable: [{ description: 'אושר עד', amount: 700, days: [13, 20, 27, 3], category_id: 'c-food' }],
    loans: [{ id: 'l1', direction: 'tome', counterparty: 'יוסי', amount: 3000, monthly_amount: 1000, first_payment: '2026-11-05' }],
    installments: [{ id: 'i1', description: 'מכונת כביסה', total_amount: 3000, payments_count: 3, first_payment: '2026-10-02' }]
  },
  // 8. A teacher and a nurse in Kfar Saba, calendar months, salaries on the
  // 1st. 1.11 fell on a weekend, so the hospital paid on Friday 30.10.
  katz: {
    key: 'katz', today: '2026-11-20', startDay: 1, months: 5,
    income: [{ description: 'משכורת משרד החינוך', amount: 9500, day: 1 }, { description: 'משכורת בית חולים מאיר', amount: 11200, day: 1 }],
    fixed: [{ description: 'משכנתא', amount: 5600, day: 3, category_id: 'c-home' }],
    variable: [{ description: 'שופרסל', amount: 1100, days: [5, 12, 19, 26], category_id: 'c-food' }, { description: 'דלק', amount: 400, days: [8, 22], category_id: 'c-car' }],
    // The hospital's salary of November, paid on Friday 30.10.
    moved: [{ description: 'משכורת בית חולים מאיר', from: '2026-11-01', to: '2026-10-30' }]
  },
  // 9. A couple in Rishon LeZion, each with a bank of their own.
  golan: {
    key: 'golan', today: '2026-11-22', startDay: 1,
    income: [{ description: 'משכורת אינטל', amount: 21000, day: 9, account_id: 'a1' }, { description: 'משכורת קופת חולים', amount: 8800, day: 10, account_id: 'a2' }],
    fixed: [{ description: 'משכנתא', amount: 7200, day: 15, category_id: 'c-home', account_id: 'a1' }],
    variable: [{ description: 'רמי לוי', amount: 950, days: [4, 11, 18], category_id: 'c-food', card_id: 'c1' }],
    accounts: [{ id: 'a1', name: 'לאומי של אורי', balance: 14200, balance_updated_at: '2026-11-21T08:00:00Z' }, { id: 'a2', name: 'הפועלים של נועה', balance: 6100, balance_updated_at: '2026-11-21T08:00:00Z' }],
    cards: [{ id: 'c1', name: 'מקס', billing_day: 2, bank_account_id: 'a1' }]
  },
  // 10. A single mother in Netanya who typed her balance on 1.11 and uploads
  // the bank's lines every week; the card is charged on the 10th.
  ohana: {
    key: 'ohana', today: '2026-11-20', startDay: 1,
    income: [{ description: 'משכורת', amount: 12000, day: 9, account_id: 'a1' }],
    fixed: [{ description: 'שכר דירה', amount: 4000, day: 5, category_id: 'c-home', account_id: 'a1' }],
    variable: [{ description: 'ויקטורי', amount: 750, days: [3, 12, 21, 27], category_id: 'c-food', card_id: 'v1' }],
    accounts: [{ id: 'a1', name: 'עו"ש', balance: 9000, balance_updated_at: '2026-11-01T07:30:00Z' }],
    cards: [{ id: 'v1', name: 'ויזה', billing_day: 10, bank_account_id: 'a1' }]
  },
  // 12. A family in Dimona that only uploads bank files: nothing was ever
  // marked as fixed (imported lines come in "variable").
  biton: {
    key: 'biton', today: '2026-11-24', startDay: 1,
    income: [{ description: 'משכורת', amount: 10500, day: 1 }],
    fixed: [{ description: 'שכר דירה אבי מימון', amount: 3600, day: 1, category_id: 'c-home', marked: false }, { description: 'הוט מובייל', amount: 59, day: 28, category_id: 'c-bills', marked: false }],
    variable: [{ description: 'שופרסל', amount: 600, days: [6, 16], category_id: 'c-food' }],
    // The rent goes out by hand, when they remember: on the 9th and the 8th in
    // September and October, so it does not look like a standing payment.
    moved: [{ description: 'שכר דירה אבי מימון', from: '2026-09-01', to: '2026-09-09' }, { description: 'שכר דירה אבי מימון', from: '2026-10-01', to: '2026-10-08' }]
  },
  // 13. A couple in Jerusalem who never marked anything: rent, a phone bill
  // that moves a little, a gym, a monthly dinner out at changing prices.
  amar: {
    key: 'amar', today: '2026-11-26', startDay: 1,
    income: [{ description: 'משכורת', amount: 15800, day: 2 }],
    fixed: [
      { description: 'שכר דירה רחוב הרצל', amount: 5900, day: 1, category_id: 'c-home', marked: false },
      { description: 'פרטנר תקשורת', amount: 99, day: 12, category_id: 'c-bills', marked: false },
      { description: 'הולמס פלייס', amount: 249, day: 20, category_id: 'c-fun', marked: false }
    ],
    variable: [{ description: 'מחנה יהודה', amount: 420, days: [3, 10, 17, 24], category_id: 'c-food' }],
    // A dinner out once a month, a different sum each time.
    extra: [
      { description: 'מסעדת הדסון', amount: 380, tx_date: '2026-08-14', category_id: 'c-fun' },
      { description: 'מסעדת הדסון', amount: 610, tx_date: '2026-09-11', category_id: 'c-fun' },
      { description: 'מסעדת הדסון', amount: 240, tx_date: '2026-10-16', category_id: 'c-fun' },
      { description: 'מסעדת הדסון', amount: 455, tx_date: '2026-11-13', category_id: 'c-fun' }
    ]
  },
  // 15. Pensioners in Karmiel; the car's insurance for the year, 3,600 in one go.
  peretz: {
    key: 'peretz', today: '2026-11-18', startDay: 1,
    income: [{ description: 'קצבת זקנה', amount: 4300, day: 20, category_id: 'c-other-in' }, { description: 'פנסיה מגדל', amount: 6900, day: 1 }],
    fixed: [{ description: 'ארנונה עיריית כרמיאל', amount: 520, day: 5, category_id: 'c-bills' }],
    variable: [{ description: 'שופרסל', amount: 650, days: [4, 14, 24], category_id: 'c-food' }],
    extra: [{ description: 'הראל ביטוח רכב שנתי', amount: 3600, tx_date: '2026-10-07', category_id: 'c-car' }]
  },
  // 18. A family in Netanya, the month from the 10th, everything on one card;
  // a new laptop bought on the 5th of December (still "their November").
  avraham: {
    key: 'avraham', today: '2026-12-15', startDay: 10,
    income: [{ description: 'משכורת', amount: 15000, day: 10 }],
    fixed: [{ description: 'שכר דירה', amount: 5800, day: 11, category_id: 'c-home' }],
    variable: [{ description: 'רמי לוי', amount: 1200, days: [3, 6], category_id: 'c-food', card_id: 'm1' }, { description: 'סופר פארם', amount: 300, days: [20], category_id: 'c-health', card_id: 'm1' }],
    extra: [{ description: 'KSP מחשב נייד', amount: 4000, tx_date: '2026-12-05', category_id: 'c-fun', card_id: 'm1' }],
    cards: [{ id: 'm1', name: 'מאסטרקארד', billing_day: 2 }]
  },
  // 19. A family in Rehovot, the month from the 10th, two cards. Rent and
  // kindergarten go out of the bank; a streaming service and an insurance
  // are fixed charges on the cards; shopping is on the cards.
  credit: {
    key: 'credit', today: '2026-12-08', startDay: 10, months: 3,
    income: [{ description: 'משכורת', amount: 15000, day: 10, account_id: 'a1' }],
    fixed: [
      { description: 'שכר דירה', amount: 5000, day: 11, category_id: 'c-home', account_id: 'a1' },
      { description: 'גן ילדים', amount: 2400, day: 3, category_id: 'c-kids', account_id: 'a1' },
      { description: 'סטרימינג', amount: 50, day: 15, category_id: 'c-fun', card_id: 'k1' },
      { description: 'ביטוח בריאות', amount: 300, day: 20, category_id: 'c-health', card_id: 'k2' }
    ],
    variable: [
      { description: 'שופרסל', amount: 620, days: [12, 19, 26, 3], category_id: 'c-food', card_id: 'k1' },
      { description: 'דלק', amount: 280, days: [14, 30], category_id: 'c-car', card_id: 'k2' },
      { description: 'מסעדה', amount: 190, days: [8, 22], category_id: 'c-fun', card_id: 'k1' },
      { description: 'בית מרקחת', amount: 85, days: [5, 17], category_id: 'c-health', card_id: 'k2' },
      { description: 'חוג ציור', amount: 150, days: [16], category_id: 'c-kids', account_id: 'a1' }
    ],
    extra: [{ description: 'רהיטים', amount: 900, tx_date: '2026-11-28', category_id: 'c-home', card_id: 'k1' }],
    accounts: [{ id: 'a1', name: 'עו"ש', balance: 9000 }],
    cards: [{ id: 'k1', name: 'ויזה', last4: '1111', billing_day: 10, bank_account_id: 'a1' }, { id: 'k2', name: 'מסטרקארד', last4: '2222', billing_day: 2, bank_account_id: 'a1' }]
  }
};

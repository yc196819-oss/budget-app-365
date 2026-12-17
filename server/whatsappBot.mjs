// What the app answers on WhatsApp (server/whatsapp.js is the plumbing).
// Stage 1: add an expense or income ("קפה 18"), add to the shopping list
// ("לקנות חלב וביצים"), show the list, "how much is left this month", undo
// the last thing added. No AI: the same parsers as the app's own voice and
// shopping boxes, so a message is read the way the app reads it. Pure: the
// server loads the household's rows, saves what this returns and sends the
// reply.

import { splitSpoken } from '../public/app/src/domain/voice.js';
import { guessCategory, isoDate } from '../public/app/src/domain/money.js';
import { monthPlan } from '../public/app/src/domain/home.js';
import { parseItems, spokenList, pastedList, onListAs, grouped } from '../public/app/src/domain/shopping.js';
import { isTransfer } from '../public/app/src/domain/transfers.js';
import { withPayday } from '../public/app/src/domain/payday.js';
import { withRecurring } from '../public/app/src/domain/recurring.js';
import { startDayOf } from '../public/app/src/domain/period.js';
import { money } from '../public/app/src/domain/format.js';

export const SOURCE = 'whatsapp';
const MAX_ITEMS = 30;
const MAX_TX = 10;
const MAX_AMOUNT = 1000000;

const norm = (s) => String(s || '').replace(/[?!.؟]+$/g, '').replace(/\s+/g, ' ').trim();

const HELP = /^(עזרה|help|\?|מה אפשר(?: לעשות)?|איך זה עובד|תפריט|היי|הי|שלום|hi|hello)$/i;
const LEFT = /^(כמה (?:נשאר|נשאר לי|נשאר לנו|נשאר החודש|נשאר להוציא|כסף נשאר)|נשאר|מה המצב|מצב|יתרה|כמה הוצאנו|כמה הוצאתי)(?: החודש)?$/;
const LIST = /^(מה ברשימה|הרשימה|רשימה|רשימת (?:ה)?קניות|מה צריך לקנות|מה לקנות)$/;
const UNDO = /^(בטל|ביטול|לבטל|טעות|מחק|למחוק|מחק את האחרון)$/;
const UNLINK = /^(נתק|לנתק|הפסק|עצור|stop)$/i;
// "לקנות חלב", "לרשימה: חלב, ביצים", "תוסיף לרשימה לחם", "🛒 חלב".
const SHOP = /^(?:🛒\s*|(?:צריך(?:ים)?\s+)?לקנות\s*:?\s*|קניות\s*:\s*|(?:תוסיף|תוסיפי|להוסיף|הוסף|הוסיפו)\s+לרשימה\s*:?\s*|לרשימה\s*:?\s*|רשימה\s*:\s*)/;

// "Classify" a message: { kind, rest }.
export function intent(text) {
  const raw = String(text || '').trim();
  const t = norm(raw);
  if (!t) return { kind: 'empty' };
  if (HELP.test(t)) return { kind: 'help' };
  if (UNLINK.test(t)) return { kind: 'unlink' };
  if (UNDO.test(t)) return { kind: 'undo' };
  if (LIST.test(t)) return { kind: 'list' };
  if (LEFT.test(t)) return { kind: 'left' };
  const shop = SHOP.exec(raw);
  if (shop && raw.slice(shop[0].length).trim()) return { kind: 'shop', rest: raw.slice(shop[0].length).trim() };
  if (/\d/.test(t) || /(שקל|אלף|מאה|מאתיים|עשרים|שלושים|ארבעים|חמישים|שישים|שבעים|שמונים|תשעים)/.test(t)) return { kind: 'money', rest: raw };
  return { kind: 'unclear' };
}

// The household's month as the home screen counts it: without transfers
// between its own accounts and without rented apartments' accounts.
export function countedTxs(txs, { startDay = 1, aptAccounts = [], today = new Date() } = {}) {
  const apt = new Set(aptAccounts || []);
  const kept = (txs || []).filter((t) => !isTransfer(t) && !(t.account_id && apt.has(t.account_id)));
  return withRecurring(withPayday(kept, startDayOf(startDay)), today);
}

export function leftLine(ctx, extra = []) {
  const today = ctx.today || new Date();
  const txs = countedTxs([...extra, ...(ctx.txs || [])], ctx);
  const plan = monthPlan({ txs, budgets: ctx.budgets || [], today, startDay: startDayOf(ctx.startDay) });
  if (!plan.hasBudget) return 'יצא החודש: ' + money(plan.spent) + '. (אין עדיין תקציב חודשי. אפשר להגדיר באפליקציה.)';
  if (plan.remaining < 0) return 'החודש עברתם את התקציב ב-' + money(-plan.remaining) + '. נשארו ' + plan.daysLeft + ' ימים לחודש.';
  return 'נשאר להוציא החודש: ' + money(plan.remaining) + ' (' + plan.daysLeft + ' ימים' + (plan.weekLeft ? ', בערך ' + money(plan.weekLeft) + ' לשבוע' : '') + ').';
}

export function helpText(name = '') {
  return [
    (name ? 'שלום ' + name + '! ' : '') + 'אפשר לכתוב לי כמו לחבר:',
    '• *קפה 18* או *סופר 240 ודלק 300*: נשמר כהוצאה',
    '• *קיבלתי משכורת 12000*: נשמר כהכנסה',
    '• *לקנות חלב, ביצים ולחם*: נכנס לרשימת הקניות',
    '• *מה ברשימה*: מה צריך לקנות',
    '• *כמה נשאר*: כמה נשאר להוציא החודש',
    '• *בטל*: מבטל את מה שהוספתי עכשיו',
    '• *נתק*: מנתק את הוואטסאפ מהחשבון'
  ].join('\n');
}

const things = (n) => (n === 1 ? 'דבר אחד' : n + ' דברים');

// "80 בשופרסל": the merchant is "שופרסל" when the household knows it by that
// name (the app keeps the words as said; here the category is what matters).
function bareMerchant(description, history) {
  const m = /^[בל](\S{3,}.*)$/.exec(description);
  return m && guessCategory(m[1], history) ? m[1] : description;
}

const catName = (categories, id) => ((categories || []).find((c) => c.id === id) || {}).name || '';

// An expense or income message → the rows to save and the reply.
function moneyAnswer(text, ctx) {
  const today = ctx.today || new Date();
  const s = splitSpoken(text);
  const foreign = s.items.filter((it) => it.currency && it.currency !== 'ILS');
  const items = s.items.filter((it) => !(it.currency && it.currency !== 'ILS') && it.amount > 0 && it.amount < MAX_AMOUNT).slice(0, MAX_TX);
  if (!items.length) {
    if (foreign.length) return { kind: 'unclear', reply: 'סכום במטבע חוץ צריך שער המרה, אז כרגע מוסיפים אותו באפליקציה. כאן אפשר לכתוב בשקלים, למשל: *קפה 18*.' };
    return { kind: 'unclear', reply: 'לא הבנתי מה הסכום. נסו למשל: *קפה 18* או *סופר 240*.\nכדי להוסיף לרשימת הקניות כתבו *לקנות* לפני: *לקנות 2 חלב*.' };
  }
  const history = (type) => (ctx.txs || []).filter((t) => (t.type === 'income') === (type === 'income'));
  const rows = items.map((it) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (it.daysAgo || 0));
    const description = bareMerchant(String(it.description), history(it.type));
    const g = guessCategory(description, history(it.type));
    return {
      type: it.type === 'income' ? 'income' : 'expense',
      amount: Math.round(it.amount * 100) / 100,
      description: description.slice(0, 120),
      tx_date: isoDate(d),
      category_id: g ? g.category_id : null,
      subcategory_id: g ? g.subcategory_id || null : null,
      nature: 'variable',
      spread: 'month',
      source: SOURCE
    };
  });
  const lines = rows.map((r) => {
    const cat = catName(ctx.categories, r.subcategory_id) || catName(ctx.categories, r.category_id);
    const day = r.tx_date !== isoDate(today) ? ' (' + r.tx_date.slice(8, 10) + '.' + r.tx_date.slice(5, 7) + ')' : '';
    return (r.type === 'income' ? '➕ ' : '✓ ') + r.description + ' ' + money(r.amount) + day + (cat ? ' · ' + cat : ' · בלי קטגוריה');
  });
  const head = rows.length === 1 ? (rows[0].type === 'income' ? 'נשמרה הכנסה:' : 'נשמר:') : 'נשמרו ' + rows.length + ':';
  const missed = s.unclear.length ? '\nלא הבנתי: ' + s.unclear.map((u) => '"' + u + '"').join(', ') + '.' : '';
  const skipped = foreign.length ? '\nסכום במטבע חוץ לא נשמר: מוסיפים אותו באפליקציה.' : '';
  const reply = [head, ...lines].join('\n') + missed + skipped + '\n\n' + leftLine(ctx, rows) + '\nטעות? כתבו *בטל*.';
  return { kind: 'money', rows, reply };
}

// A shopping message → the items to add (what is already on the list is not
// added again) and the reply.
function shopAnswer(rest, ctx) {
  const text = pastedList(rest) || spokenList(rest);
  const open = (ctx.items || []).filter((i) => !i.cleared_at && !i.done);
  const parsed = parseItems(text).slice(0, MAX_ITEMS);
  const add = [];
  const had = [];
  for (const it of parsed) {
    const as = onListAs([...open, ...add], it.name);
    if (as) had.push(as);
    else add.push({ name: it.name, qty: it.qty || null, aisle: it.aisle || 'other' });
  }
  if (!add.length && !had.length) return { kind: 'unclear', reply: 'לא הבנתי מה להוסיף. נסו למשל: *לקנות חלב, ביצים ולחם*.' };
  const lines = [];
  if (add.length) lines.push('נוסף לרשימה: ' + add.map((i) => i.name + (i.qty ? ' (' + i.qty + ')' : '')).join(', ') + '.');
  if (had.length) lines.push('כבר ברשימה: ' + had.join(', ') + '.');
  lines.push('ברשימה עכשיו ' + things(open.length + add.length) + '. *מה ברשימה* מראה את כולם.');
  return { kind: 'shop', items: add, reply: lines.join('\n') };
}

export function listText(items) {
  const open = (items || []).filter((i) => !i.cleared_at && !i.done);
  if (!open.length) return 'הרשימה ריקה. להוספה כתבו למשל: *לקנות חלב*.';
  const groups = grouped(open).filter((g) => g.items.some((i) => !i.done));
  const body = groups.map((g) => '*' + g.label + '*\n' + g.items.filter((i) => !i.done).map((i) => '☐ ' + i.name + (i.qty ? ' (' + i.qty + ')' : '')).join('\n')).join('\n\n');
  return 'ברשימה ' + things(open.length) + ':\n\n' + body;
}

// The reply after "בטל": rows are what was removed.
export function undoText(rows, ctx) {
  if (!rows || !rows.length) return 'אין מה לבטל: לא הוספתי מכאן משהו בחצי השעה האחרונה.';
  const what = rows.map((r) => (r.description || r.name) + (r.amount != null ? ' ' + money(r.amount) : '')).join(', ');
  const isTx = rows[0].amount != null;
  return 'בוטל: ' + what + '.' + (isTx ? '\n' + leftLine({ ...ctx, txs: (ctx.txs || []).filter((t) => !rows.some((r) => r.id === t.id)) }) : '');
}

// The whole answer to one message from a linked person.
// ctx: { name, txs, categories, budgets, startDay, aptAccounts, items, today }
export function decide(text, ctx = {}) {
  const i = intent(text);
  if (i.kind === 'empty' || i.kind === 'help') return { kind: 'help', reply: helpText(i.kind === 'help' ? ctx.name : '') };
  if (i.kind === 'unlink') return { kind: 'unlink', reply: 'נותק. מהיום ההודעות מכאן לא יגיעו לחשבון. לחיבור מחדש: באפליקציה, פרופיל והגדרות ← וואטסאפ.' };
  if (i.kind === 'undo') return { kind: 'undo' };
  if (i.kind === 'list') return { kind: 'list', reply: listText(ctx.items) };
  if (i.kind === 'left') return { kind: 'left', reply: leftLine(ctx) };
  if (i.kind === 'shop') return shopAnswer(i.rest, ctx);
  if (i.kind === 'money') return moneyAnswer(i.rest, ctx);
  return { kind: 'unclear', reply: 'לא בטוח שהבנתי. להוצאה כתבו שם וסכום (*קפה 18*), לרשימת הקניות *לקנות* ואז מה (*לקנות חלב*). *עזרה* מראה הכול.' };
}

// Replies before the phone is linked.
export const NOT_LINKED = 'שלום! כדי שאוכל לרשום בשבילך, צריך לחבר את המספר פעם אחת: באפליקציה "התקציב שלנו" ← פרופיל והגדרות ← וואטסאפ ← לחבר. שם יופיע קוד שנשלח לכאן.';
export const BAD_CODE = 'הקוד לא נכון או שעבר זמנו (קוד תקף 15 דקות). אפשר לבקש קוד חדש באפליקציה: פרופיל והגדרות ← וואטסאפ.';
export const NOT_TEXT = 'בינתיים אני קורא רק הודעות כתובות. צילום קבלה והודעה קולית יגיעו בהמשך.';
export const FAILED = 'משהו השתבש אצלנו ולא נשמר. נסו שוב עוד דקה.';
export const linkedText = (name) => 'מחובר! ✓' + (name ? ' שלום ' + name + '.' : '') + '\n\n' + helpText();
export const ALREADY_LINKED = 'המספר הזה כבר מחובר לחשבון. כדי לחבר אותו לחשבון אחר, כתבו קודם *נתק* ואז שלחו את הקוד החדש.';

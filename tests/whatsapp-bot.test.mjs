import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, intent, leftLine, listText, undoText, countedTxs, SOURCE } from '../server/whatsappBot.mjs';

// A made-up household: two categories, a budget of 3,000 a month.
const categories = [{ id: 'c-out', name: 'אוכל בחוץ' }, { id: 'c-food', name: 'סופר' }, { id: 'c-pay', name: 'משכורת' }];
const txs = [
  { id: 't1', type: 'expense', amount: 30, description: 'קפה', tx_date: '2026-12-10', category_id: 'c-out', nature: 'variable', spread: 'month' },
  { id: 't2', type: 'expense', amount: 500, description: 'שופרסל', tx_date: '2026-12-05', category_id: 'c-food', nature: 'variable', spread: 'month' },
  { id: 't3', type: 'income', amount: 9000, description: 'משכורת', tx_date: '2026-11-28', category_id: 'c-pay', nature: 'variable', spread: 'month' }
];
const ctx = (over = {}) => ({ name: 'דנה', txs, categories, budgets: [{ category_id: 'c-food', monthly_amount: 3000 }], startDay: 1, items: [{ id: 'i1', name: 'חלב', aisle: 'dairy', done: false, cleared_at: null }], today: new Date(2026, 11, 17), ...over });

test('what a message asks for', () => {
  const k = (t) => intent(t).kind;
  assert.equal(k('עזרה'), 'help');
  assert.equal(k('שלום'), 'help');
  assert.equal(k('כמה נשאר?'), 'left');
  assert.equal(k('כמה נשאר החודש'), 'left');
  assert.equal(k('מה ברשימה'), 'list');
  assert.equal(k('בטל'), 'undo');
  assert.equal(k('נתק'), 'unlink');
  assert.equal(k('לקנות חלב'), 'shop');
  assert.equal(k('לרשימה: לחם'), 'shop');
  assert.equal(k('תוסיף לרשימה 2 ביצים'), 'shop');
  assert.equal(k('לקנות'), 'unclear', 'nothing after it');
  assert.equal(k('קפה 18'), 'money');
  assert.equal(k('שילמתי שמונים שקל בסופר'), 'money');
  assert.equal(k('חלב'), 'unclear');
  assert.equal(k('   '), 'empty');
});

test('an expense: saved with the category of the last time, and what is left', () => {
  const d = decide('קפה 18', ctx());
  assert.equal(d.kind, 'money');
  assert.deepEqual(d.rows, [{ type: 'expense', amount: 18, description: 'קפה', tx_date: '2026-12-17', category_id: 'c-out', subcategory_id: null, nature: 'variable', spread: 'month', source: SOURCE }]);
  assert.match(d.reply, /נשמר:\n✓ קפה ₪18 · אוכל בחוץ/);
  // 3,000 − 30 − 500 − 18 = 2,452, 15 days left in December.
  assert.match(d.reply, /נשאר להוציא החודש: ₪2,452 \(15 ימים/);
  assert.match(d.reply, /בטל/);
});

test('several in one message, yesterday, and the merchant without "ב"', () => {
  const d = decide('אתמול שילמתי 80 בשופרסל ו-12 קפה', ctx());
  assert.equal(d.rows.length, 2);
  assert.deepEqual(d.rows.map((r) => [r.description, r.amount, r.tx_date, r.category_id]), [['שופרסל', 80, '2026-12-16', 'c-food'], ['קפה', 12, '2026-12-16', 'c-out']]);
  assert.match(d.reply, /נשמרו 2:/);
  assert.match(d.reply, /\(16\.12\)/);
});

test('income is saved as income', () => {
  const d = decide('קיבלתי משכורת 12 אלף', ctx());
  assert.equal(d.rows[0].type, 'income');
  assert.equal(d.rows[0].amount, 12000);
  assert.equal(d.rows[0].category_id, 'c-pay');
  assert.match(d.reply, /נשמרה הכנסה/);
});

test('a foreign amount or no amount is not saved', () => {
  const f = decide('20 דולר אמזון', ctx());
  assert.equal(f.kind, 'unclear');
  assert.equal(f.rows, undefined);
  assert.match(f.reply, /מטבע חוץ/);
  assert.equal(decide('123456', ctx()).kind, 'unclear');
});

test('shopping: added once, what is already on the list is said, quantities kept', () => {
  const d = decide('לקנות חלב, 2 קילו עגבניות ולחם', ctx());
  assert.equal(d.kind, 'shop');
  assert.deepEqual(d.items.map((i) => [i.name, i.qty]), [['עגבניות', '2 ק"ג'], ['לחם', null]]);
  assert.ok(d.items.every((i) => i.aisle && i.aisle !== 'other'));
  assert.match(d.reply, /נוסף לרשימה: עגבניות \(2 ק"ג\), לחם\./);
  assert.match(d.reply, /כבר ברשימה: חלב\./);
  assert.match(d.reply, /ברשימה עכשיו 3 דברים/);
  // Said without commas, the way people type on a phone.
  assert.deepEqual(decide('לקנות ביצים לחם ומלפפונים', ctx()).items.map((i) => i.name), ['ביצים', 'לחם', 'מלפפונים']);
  // A list pasted on several lines.
  assert.deepEqual(decide('לרשימה:\nנייר טואלט\nשמן זית', ctx()).items.map((i) => i.name), ['נייר טואלט', 'שמן זית']);
});

test('the list by aisle, and an empty list', () => {
  assert.match(listText(ctx().items), /^ברשימה דבר אחד:\n\n\*.+\*\n☐ חלב$/);
  assert.match(listText([{ name: 'חלב', done: true }]), /הרשימה ריקה/);
});

test('how much is left: over the budget, no budget, transfers and apartments not counted', () => {
  assert.match(leftLine(ctx({ budgets: [{ category_id: 'c-food', monthly_amount: 400 }] })), /עברתם את התקציב ב-₪130/);
  assert.match(leftLine(ctx({ budgets: [] })), /יצא החודש: ₪530/);
  const extra = [
    { id: 'x1', type: 'expense', amount: 1000, description: 'העברה לחיסכון', tx_date: '2026-12-11', nature: 'transfer', spread: 'month' },
    { id: 'x2', type: 'expense', amount: 700, description: 'ועד בית', tx_date: '2026-12-11', account_id: 'apt', nature: 'variable', spread: 'month' }
  ];
  const counted = countedTxs([...txs, ...extra], { aptAccounts: ['apt'], today: new Date(2026, 11, 17) });
  assert.equal(counted.some((t) => t.id === 'x2'), false, 'the rented apartment');
  // The month start day is the household's: from the 10th, only the coffee counts.
  assert.match(leftLine(ctx({ startDay: 10 })), /נשאר להוציא החודש: ₪2,970/);
});

test('undo says what was removed', () => {
  assert.match(undoText([], ctx()), /אין מה לבטל/);
  assert.match(undoText([{ id: 't1', description: 'קפה', amount: 30 }], ctx()), /^בוטל: קפה ₪30\.\nנשאר להוציא החודש: ₪2,500/);
  assert.equal(undoText([{ id: 'i9', name: 'לחם' }], ctx()), 'בוטל: לחם.');
});

test('help by name, and every reply is Hebrew text', () => {
  assert.match(decide('עזרה', ctx()).reply, /^שלום דנה!/);
  for (const t of ['עזרה', 'קפה 18', 'לקנות לחם', 'מה ברשימה', 'כמה נשאר', 'חלב', 'נתק']) {
    const r = decide(t, ctx()).reply;
    assert.ok(r && /[\u0590-\u05FF]/.test(r), t);
  }
});

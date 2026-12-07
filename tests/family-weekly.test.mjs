import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { familyWeeklyMail, weekHeadline } = require('../server/familyWeekly.js');
const ops = require('../server/ops.js');

const summary = { week: '2026-11-22', spentWeek: 2400, avgWeek: 1800, topCategory: { name: 'סופר', amount: 900 }, tasksDone: ['לבטל מנוי'], tasksOpen: 2, goals: [{ name: 'חופשה', pct: 40 }, { name: 'רכב', pct: 0 }] };
const opts = { link: 'https://x.example/app/#/plans/checkin', unsubLink: 'https://x.example/unsubscribe?u=1&t=2&k=weekly', origin: 'https://x.example' };

test('weekly family mail: the week against a usual week, the top category, goals and decisions', () => {
  const m = familyWeeklyMail(summary, [{ text: 'משלוחים פעם אחת השבוע' }, { text: '<b>x</b>' }], opts);
  assert.match(m.subject, /₪2,400/);
  assert.match(m.subject, /22\.11 עד 28\.11/);
  assert.match(m.text, /₪600 יותר משבוע רגיל/);
  assert.match(m.text, /הכי הרבה יצא על סופר: ₪900/);
  assert.match(m.text, /משימה אחת/);
  assert.match(m.text, /חופשה 40%/);
  assert.doesNotMatch(m.text, /רכב 0%/);
  assert.match(m.text, /- משלוחים פעם אחת השבוע/);
  assert.match(m.html, /&lt;b&gt;x&lt;\/b&gt;/, 'decisions are escaped');
  assert.match(m.html, /k=weekly/);
  assert.match(m.html, /להפסיק את הסיכום השבועי/);
});

test('weekly family mail: quiet, normal and cheaper weeks', () => {
  assert.equal(weekHeadline({ spentWeek: 0, avgWeek: 1000 }), 'השבוע לא נכנסו הוצאות לאפליקציה.');
  assert.match(weekHeadline({ spentWeek: 1050, avgWeek: 1000 }), /שבוע רגיל/);
  assert.match(weekHeadline({ spentWeek: 700, avgWeek: 1000 }), /₪300 פחות/);
  assert.equal(weekHeadline({ spentWeek: 500, avgWeek: 0 }), 'השבוע יצאו ₪500.');
  const m = familyWeeklyMail({ week: '2026-11-22', spentWeek: 0, avgWeek: 0 }, [], opts);
  assert.doesNotMatch(m.html, /החלטות קטנות/);
});

test('the weekly unsubscribe link is its own kind', () => {
  const uid = '11111111-2222-3333-4444-555555555555';
  const t = ops.unsubToken(uid, 's', 'weekly');
  assert.ok(ops.unsubOk(uid, t, 's', 'weekly'));
  assert.ok(!ops.unsubOk(uid, t, 's', 'monthly'));
  assert.ok(!ops.unsubOk(uid, ops.unsubToken(uid, 's', 'monthly'), 's', 'weekly'));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aisleOf, parseItems } from '../public/app/src/domain/shopping.js';

// The second Shabbat of testing rounds (2026-12-05): 20 more made-up
// households, one finding each. Names and lists are invented.

test('round 1 (second Shabbat): everyday things find their department, and only a few are left under "אחר"', () => {
  const cases = [
    ['פסטרמה', 'deli'], ['קבנוס', 'deli'], ['נקניקיות', 'deli'], ['סלט חצילים', 'deli'], ['מטבוחה', 'deli'], ['חמוצים', 'deli'],
    ['אננס', 'produce'], ['מנגו', 'produce'], ['תרד', 'produce'], ['סלרי', 'produce'], ['בצל ירוק', 'produce'], ['ג\'ינג\'ר', 'produce'],
    ['פלפל שחור', 'dry'], ['קינמון', 'dry'], ['סודה לשתייה', 'dry'], ['נוטלה', 'dry'], ['פיסטוקים', 'dry'], ['אבקת שוקו', 'dry'], ['שקדי מרק', 'dry'], ['פריכיות', 'dry'],
    ['צ\'יפס קפוא', 'frozen'], ['מלאווח', 'frozen'], ['ג\'חנון', 'frozen'], ['נאגטס', 'frozen'],
    ['ערק', 'drinks'], ['אייס קפה', 'drinks'], ['נקטר', 'drinks'],
    ['טבליות למדיח', 'clean'], ['מלח למדיח', 'clean'], ['כוסות חד פעמיות', 'clean'], ['מפיות', 'clean'],
    ['טמפונים', 'care'], ['מי פה', 'care'], ['ויטמין', 'care'], ['קרם ידיים', 'care'],
    ['דנונה', 'dairy'], ['קרם קרמל', 'dairy'], ['אוכל לתינוקות', 'baby'], ['לאפה', 'bakery'], ['אסאדו', 'meat']
  ];
  const wrong = cases.filter(([n, a]) => aisleOf(n) !== a).map(([n, a]) => n + ': ' + aisleOf(n) + ' (not ' + a + ')');
  assert.deepEqual(wrong, []);
  // Still right: what the first word names wins, a longer match at the same place wins.
  assert.equal(aisleOf('לבבות עוף'), 'meat');
  assert.equal(aisleOf('פלפל אדום'), 'produce');
  assert.equal(aisleOf('סבון כלים'), 'clean');
});

test('round 1 (second Shabbat): a word that starts with "ו" keeps it unless the rest is a thing we know', () => {
  assert.equal(parseItems('ויטמין')[0].name, 'ויטמין', 'not "יטמין"');
  assert.equal(parseItems('וופלים')[0].name, 'וופלים');
  assert.equal(parseItems('ולחם')[0].name, 'לחם');
  assert.equal(parseItems('גם חלב')[0].name, 'חלב');
});

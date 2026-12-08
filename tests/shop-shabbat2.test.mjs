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

test('round 2 (second Shabbat): amounts as phones and people write them', () => {
  const cases = [
    ['2 ק״ג תפוחים', 'תפוחים', '2 ק"ג'], ["2 ק''ג אורז", 'אורז', '2 ק"ג'], ['500 גר בשר', 'בשר', '500 גרם'], ["500 ג' גבינה", 'גבינה', '500 גרם'],
    ['1/2 קילו גבינה', 'גבינה', '0.5 ק"ג'], ['2-3 עגבניות', 'עגבניות', '2-3'], ['כ-2 קילו עגבניות', 'עגבניות', '2 ק"ג'],
    ['מגבונים 3 חבילות', 'מגבונים', '3 חבילות'], ['2 בקבוקי יין', 'יין', '2 בקבוקים'], ['3 פחיות טונה', 'טונה', '3 פחיות'],
    ['שישיית מים', 'מים', 'שישייה'], ['2 שישיות מים', 'מים', '2 שישיות'], ['250 מ"ל שמנת', 'שמנת', '250 מ"ל']
  ];
  const wrong = cases.map(([t, n, q]) => [t, parseItems(t)[0]]).filter(([t, it], k) => it.name !== cases[k][1] || it.qty !== cases[k][2]).map(([t, it]) => t + ' → ' + it.name + ' / ' + it.qty);
  assert.deepEqual(wrong, []);
  // Still a size, not how many: diapers by size, eggs by the tray, "שקיות זבל".
  assert.equal(parseItems('חיתולים מידה 4')[0].qty, null);
  assert.equal(parseItems('שקיות זבל')[0].name, 'שקיות זבל');
  assert.equal(parseItems('בקבוק לתינוק')[0].name, 'בקבוק לתינוק');
});

test('round 2 (second Shabbat): the comparison counts "2-3" as three and "3 פחיות" as three', async () => {
  const { count } = await import('../public/app/src/domain/prices.js');
  assert.equal(count('2-3'), 3);
  assert.equal(count('3 פחיות'), 3);
});

test('round 5 (second Shabbat): one and many of a thing are the same item on the list', async () => {
  const { sameThing, onList, onListAs } = await import('../public/app/src/domain/shopping.js');
  for (const [a, b] of [['ביצה', 'ביצים'], ['עגבנייה', 'עגבניות'], ['עגבניה', 'עגבניות'], ['מלפפון', 'מלפפונים'], ['תפוח', 'תפוחים'], ['בננה', 'בננות'], ['פיתה', 'פיתות'], ['גבינה לבנה', 'גבינות לבנות']]) assert.equal(sameThing(a, b), true, a + ' / ' + b);
  for (const [a, b] of [['חלב', 'חלבה'], ['לבן', 'לבנה'], ['תה', 'תות'], ['חלב', 'חלב 3%'], ['עגבניות', 'עגבניות שרי']]) assert.equal(sameThing(a, b), false, a + ' / ' + b);
  const items = [{ name: 'ביצים' }, { name: 'עגבניות שרי' }, { name: 'לחם', cleared_at: '2026-11-01' }];
  assert.equal(onList(items, 'ביצה'), true);
  assert.equal(onListAs(items, 'ביצה'), 'ביצים');
  assert.equal(onList(items, 'עגבנייה'), false, 'cherry tomatoes are not tomatoes');
  assert.equal(onList(items, 'לחם'), false, 'bought last time is not on the list');
});

test('round 8 (second Shabbat): the plain kind first: wipes are not make-up remover, honey is not hair-removal wax, grape juice is not apple-grape, labneh is not goat labneh', async () => {
  const { notIt, notBasic, choose } = await import('../public/app/src/domain/prices.js');
  assert.equal(notIt('הדבש שעווה קרה להסרת שיער, 500 גרם', 'דבש'), true);
  assert.equal(notIt('דבש טהור 500 גרם', 'דבש'), false);
  for (const n of ['מגבונים להסרת איפור', 'מגבונים אנטי קאלק', 'מגבונים לחיטוי כללי', 'מגבונים לפנים תמצית']) assert.equal(notBasic(n, 'מגבונים'), true, n);
  assert.equal(notBasic('מגבונים בניחוח עדין 64*5', 'מגבונים'), false);
  assert.equal(notBasic('מגבונים לחיטוי כללי', 'מגבונים לחיטוי'), false, 'asked for it: it is it');
  assert.equal(notBasic('מיץ תפוח ענבים 1 ל', 'מיץ ענבים'), true);
  assert.equal(notBasic('מיץ ענבים 1 ליטר', 'מיץ ענבים'), false);
  assert.equal(notBasic('לבנה עזים יעקבס', 'לבנה'), true);
  assert.equal(notBasic('יין אדום לקידוש אצילים ציון', 'יין אדום'), true);
  assert.equal(notBasic('יין אדום לקידוש אצילים ציון', 'יין לקידוש'), false);
  assert.equal(notBasic('שניצל דג מצופה דלידג 700 ג\'', 'שניצל'), true);
  assert.equal(notBasic('שניצלוני גן חיות 600', 'שניצל'), true);
  const o = (...p) => p.map((price, k) => ({ chain: 'c' + k, price }));
  const P = (barcode, name, qty, unit, prices) => ({ barcode, name, qty, unit, offers: o(...prices), kosher: {} });
  const juice = [P('1', 'מיץ תפוח ענבים 1 ל', 1, 'ליטר', [8.9, 9.5]), P('2', 'מיץ ענבים 1 ליטר', 1, 'ליטר', [11.9, 12.9])];
  assert.equal(choose('מיץ ענבים', juice, 'any').pick.barcode, '2');
});

test('round 10 (second Shabbat): two chains far apart on a product with no package size: neither price is trusted', async () => {
  const { validOffers, bestPrice } = await import('../public/app/src/domain/prices.js');
  const P = (name, qty, unit, prices) => ({ barcode: 'x' + name, name, qty, unit, offers: prices.map((price, k) => ({ chain: 'c' + k, price })), kosher: {} });
  // Weighed cold cuts: one chain prices 100 grams, the other a kilo (made-up prices).
  assert.deepEqual(validOffers(P('פסטרמה הונגרית', 1, 'Unknown', [1.1, 179])), []);
  assert.equal(bestPrice(P('סלמי פפרוני', null, null, [15.9, 209])), null);
  // With a package size, the cheaper stays (as before).
  assert.deepEqual(validOffers(P('בננה 1 ק"ג', 1, 'ק"ג', [55, 7.9])).map((o) => o.price), [7.9]);
  assert.deepEqual(validOffers(P('חלב', 1, 'ליטר', [6.2, 6.9])).map((o) => o.price), [6.2, 6.9]);
});

test('round 12 (second Shabbat): frozen is frozen whatever it is, canned tuna is in the pantry, and more households\' words find their place', async () => {
  const { isFresh } = await import('../public/app/src/domain/prices.js');
  const cases = [['תירס קפוא', 'frozen'], ['ברוקולי קפוא', 'frozen'], ['גרגירי חומוס קפואים', 'frozen'], ['שניצל מוקפא', 'frozen'], ['אצבעות דג', 'frozen'], ['לביבות', 'frozen'],
    ['טונה', 'dry'], ['טונה בשמן זית', 'dry'], ['נקטרינות', 'produce'], ['פפאיה', 'produce'], ['זוקיני', 'produce'], ['ברי', 'dairy'], ['מוצרלה', 'dairy'], ['חלומי', 'dairy'],
    ['סולת', 'dry'], ['פולים', 'dry'], ['גרעיני דלעת', 'dry'], ['משמש מיובש', 'dry'], ['קומבוצ\'ה', 'drinks'], ['גין', 'drinks'], ['סבון כביסה', 'clean'], ['ג\'ל לאסלה', 'clean'], ['מגב', 'clean'],
    ['נורופן', 'care'], ['בקבוק האכלה', 'baby'], ['מחית פירות לתינוק', 'baby'], ['אוכל לדגים', 'other'], ['מזון לכלבים', 'other']];
  const wrong = cases.filter(([n, a]) => aisleOf(n) !== a).map(([n, a]) => n + ': ' + aisleOf(n) + ' (not ' + a + ')');
  assert.deepEqual(wrong, []);
  assert.equal(isFresh('טונה'), false, 'canned tuna is compared like any packaged food');
  assert.equal(isFresh('סלמון'), true);
});

test('round 16 (second Shabbat): "עד X לשבוע" on the shopping tab counts the household\'s own month', async () => {
  const { perWeek } = await import('../public/app/src/domain/shopping.js');
  const dec5 = new Date(2026, 11, 5);
  // A month from the 10th: on 5.12 its last 5 days are left, so all of it is this week's.
  assert.equal(perWeek(700, dec5, 10), 700);
  // The calendar month: 27 days left, about 4 weeks.
  assert.equal(perWeek(700, dec5, 1), 181);
  assert.equal(perWeek(700, dec5), 181);
  assert.equal(perWeek(0, dec5, 10), 0);
});

test('round 17 (second Shabbat): one and many of a thing are one in "what you usually buy", "last time" and the typing suggestions', async () => {
  const { usual, previousList, suggestNames } = await import('../public/app/src/domain/shopping.js');
  const t = (d) => `2026-11-${d}T10:00:00Z`;
  const items = [
    { name: 'ביצים', done: true, cleared_at: t(10) }, { name: 'ביצה', done: true, cleared_at: t(17) }, { name: 'ביצים', done: true, cleared_at: t(24) },
    { name: 'עגבניה', done: true, cleared_at: t(24) }, { name: 'עגבניות', done: true, cleared_at: t(17) },
    { name: 'לימון', done: true, cleared_at: t(24) },
    { name: 'לימונים', created_at: t(30) },
  ];
  // Before: ביצים, עגבניה, לימון, ביצה, עגבניות (twins, and lemons already on the list).
  assert.deepEqual(usual(items), ['ביצים', 'עגבניה']);
  assert.deepEqual(previousList(items).map((i) => i.name), ['ביצים', 'עגבניה']);
  assert.deepEqual(suggestNames(items, 'בי'), [{ name: 'ביצים', on: false }]);
  assert.deepEqual(suggestNames(items, 'לימ'), [{ name: 'לימונים', on: true }]);
  // Not twins: milk and halva stay apart.
  const two = [{ name: 'חלב', done: true, cleared_at: t(3) }, { name: 'חלבה', done: true, cleared_at: t(3) }];
  assert.deepEqual(usual(two).sort(), ['חלב', 'חלבה'].sort());
});

test('round 17 (second Shabbat): a long history stays quick', async () => {
  const { usual, suggestNames } = await import('../public/app/src/domain/shopping.js');
  const names = ['חלב', 'לחם', 'ביצים', 'גבינה', 'עגבניות', 'מלפפון'];
  const items = Array.from({ length: 3000 }, (_, n) => ({ name: names[n % 6] + ' ' + (n % 250), done: true, cleared_at: '2026-11-' + String(1 + (n % 28)).padStart(2, '0') }));
  const t0 = performance.now();
  usual(items); suggestNames(items, 'חל');
  assert.ok(performance.now() - t0 < 300);
});

test('round 18 (second Shabbat): − and + step an amount with its unit, the way it is bought', async () => {
  const { stepQty, parseItem } = await import('../public/app/src/domain/shopping.js');
  const cases = [
    ['2 ק״ג עגבניות', '3 ק"ג', '1 ק"ג'],
    ['חצי קילו שום', '1 ק"ג', null],
    ['קילו וחצי עוף', '2 ק"ג', '1 ק"ג'],
    ['1 ק"ג בשר טחון', '2 ק"ג', '0.5 ק"ג'],
    ['500 גר גבינה', '600 גרם', '400 גרם'],
    ['1.5 ליטר חלב', '2 ליטר', '1 ליטר'],
    ['2 בקבוקי יין', '3 בקבוקים', ''],
    ['6 פחיות קולה', '7 פחיות', '5 פחיות'],
    ['3 חבילות מגבונים', '4 חבילות', '2 חבילות'],
  ];
  // Before: none of these could be stepped (both buttons greyed out).
  const wrong = cases.filter(([line, up, down]) => { const { qty } = parseItem(line); return stepQty(qty, 1) !== up || stepQty(qty, -1) !== down; });
  assert.deepEqual(wrong, []);
  assert.equal(stepQty('100 גרם', -1), null);
});

test('round 19 (second Shabbat): lines copied from a WhatsApp chat or a note lose the time, the sender and the checkbox', async () => {
  const { pastedList, parseItems } = await import('../public/app/src/domain/shopping.js');
  const pasted = ['[12/5/26, 10:01] דנה: שמנת', '[10:02, 5.12.2026] יוסי כהן: קפה', '12:03 - יוסי: סוכר', '5.12.26, 10:04 - דנה: 2 חלב', '12/5/26, 9:15 PM - Dana: מלח', '[ ] פסטה', '[x] טונה', '3 - קוטג׳'].join('\n');
  const names = parseItems(pastedList(pasted)).map((i) => i.name + (i.qty ? ' ' + i.qty : ''));
  // Before: 0 of these 8 lines came in right (12 items such as "[12/5/26", ":01] דנה: שמנת", "[ ] פסטה", "- קוטג׳").
  assert.deepEqual(names, ['שמנת', 'קפה', 'סוכר', 'חלב ×2', 'מלח', 'פסטה', 'טונה', 'קוטג׳ ×3']);
  // One copied message pasted on its own line.
  assert.deepEqual(parseItems('[10:02, 5.12.2026] יוסי: שמנת, קפה').map((i) => i.name), ['שמנת', 'קפה']);
  // A numbered list with dashes is numbering, not amounts.
  assert.equal(pastedList('1 - חלב\n2 - לחם\n3 - ביצים'), 'חלב, לחם, ביצים');
});

test('round 20 (second Shabbat): plain "תה" or "תה ירוק" is the plain tea, not Earl Grey, lemon verbena or chai', async () => {
  const { flavoured, choose } = await import('../public/app/src/domain/prices.js');
  for (const n of ['תה ירוק ארל גריי 25', 'תה ירוק מליסה', 'תה שחור צ׳אי קרמל 25 יח׳', 'תה ירוק לימונית']) assert.equal(flavoured(n, 'תה ירוק'), true, n);
  assert.equal(flavoured('תה ירוק קלאסי 25 שקיקים', 'תה ירוק'), false);
  assert.equal(flavoured('תה ארל גריי 25', 'תה ארל גריי'), false, 'asked for it: it is it');
  // Only tea: vanilla or caramel are a plain word elsewhere ("וניל" for vanilla sugar).
  assert.equal(flavoured('סוכר וניל 10 גרם', 'סוכר וניל'), false);
  assert.equal(flavoured('גלידה קרמל', 'גלידה'), false);
  const P = (barcode, name, prices) => ({ barcode, name, qty: 25, unit: 'יחידות', offers: prices.map((price, k) => ({ chain: 'c' + k, price })), kosher: {} });
  // Made-up prices: the Earl Grey is cheaper at every chain.
  const teas = [P('1', 'תה ירוק ארל גריי 25', [9.9, 10.9, 11.9, 12.9]), P('2', 'תה ירוק מליסה 25', [10.9, 11.9, 12.9, 13.9]), P('3', 'תה ירוק קלאסי 25', [12.9, 13.9, 14.9, 15.9]), P('4', 'תה ירוק 25 שקיקים', [13.9, 14.9, 15.9, 16.9])];
  // Before: Earl Grey. After: the classic one.
  assert.equal(choose('תה ירוק', teas, 'any').pick.barcode, '3');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chooseAll, basket, sizeOfProduct, validOffers, notIt, notBasic, searchTerm } from '../public/app/src/domain/prices.js';

// An item written plainly ("שמן זית", "מלח", "קמח"), with no brand and no
// kind, is each chain's cheapest plain product of it (2026-11-30): not one
// brand priced everywhere, not a jar of salt where a bag is sold, never
// dishwasher salt or olive oil for lamps.
// tests/fixtures/basic-cheapest-sample.json: what price_search returned for
// these items on 2026-11-30 (the chains' public products and prices only).
const sample = JSON.parse(readFileSync(new URL('./fixtures/basic-cheapest-sample.json', import.meta.url), 'utf8'));
const productsOf = (item) => (sample.items[item] || []).map(([barcode, name, names, qty, unit, offers]) => ({
  barcode, name, names: String(names || '').split(' | ').filter(Boolean), qty, unit, kosher: {}, by: item,
  offers: offers.map(([chain, price]) => ({ chain, chain_name: chain, price })),
}));

// What a person means by the bare word, written by hand for this test (not
// the app's own rules): words that make a product another kind, and the
// package sizes counted.
const COMMON = 'אורגנ|ללא גלוטן|דל נתרן|מופחת|לייט|דיאט|מיני|לתינוק|טבעוני|קטו|פרוטאין|חלבון|מארז|שלישיה|רביעיה|שישיה|\\d\\s*[xX*]\\s*\\d';
const GOLD = {
  'שמן זית': ['למאור|נרות|הדלקה|ספריי|תרסיס|בטעם|עם |שום|לימון|צ.ילי|רוזמרין|בזיליקום|כמהין|פטריות|טרטופו|מזוכך|פומאס|תערובת|מעורב', 'l'],
  'שמן קנולה': ['ספריי|תרסיס|תערובת', 'l'],
  'מלח': ['מדיח|לימון|ים|הימל|אטלנט|גס|מטחנה|מלחי|פלפל|שום|בצל|תבלין|מעושן|ורוד|מתובל|מועשר|יוד|צנצ', 'kg'],
  'סוכר': ['וניל|חום|דמררה|קנים|קוקוס|אבקה|אבקת|סוכרי|סוכרזית|קוביות|ללא|ממתיק|שקיקים|מקלות|ענבים|תמרים|דבש|צנצ', 'kg'],
  'קמח': ['תופח|מלא|כוסמין|שיפון|פיצה|לחלה|ללחם|תירס|אורז|שקדים|קוקוס|חומוס|מצה|ספלט|כוסמת|גלוטן|סמולינה|דורום|לעוגות', 'kg'],
  'אורז': ['מלא|בסמטי|יסמין|פרסי|עגול|ריזוטו|אדום|שחור|פרא|סושי|פריכ|קמח|משקה|מבושל|מוכן|שקיקים|בשקיות', 'kg'],
  'ספגטי': ['מלא|כוסמין|ללא|עדשים|ירקות|רוטב|אורז|תירס|ספלט|מוכן', 'kg'],
  'חלב': ['4%|1%|0%|2%|ללא|שוקו|סויה|שקדים|שיבולת|אורז|קוקוס|אבקה|אבקת|עמיד|מרוכז|עיזים|כבשים|קפה|בננה|תות|וניל|מועשר|דל|חלבון|גבינ|יוגורט|שמנת', 'l'],
  'ביצים': ['אורגני|חופש|אומגה|שליו|ברווז|קשות|מבושל|שוקולד|חלמון|חלבון', 'unit'],
  'טחינה': ['מלא|גולמית|מוכנה|סלט|שוקולד|חלבה|תמר|סילאן|דבש|ממרח|בטעם|לימון|שום|ירוקה|שחורה|אורגני|חריף', 'kg'],
  'קטשופ': ['חריף|ללא|מופחת|פחות|דל|ברביקיו|צ.ילי|שום|לפסח', 'kg'],
  'מיונז': ['לייט|דל|ללא|שום|צ.ילי|חרדל|כמהין|טבעוני|ווסאבי|חריף|לימון|בטעם|מופחת|זית', 'kg'],
  'חומץ': ['בלסמי|תפוחים|יין|אורז|בטעם|סיידר|לימון|פירות|ענבים|תמרים|רימונים|10%', 'l'],
  'נייר טואלט': ['לח|מגבונ|ממחטות|תלת|מחזיק|מתקן', 'unit'],
  'אקונומיקה': ['ג.ל|מבריק|ספריי|טבליות|אסלה|כביסה', 'l'],
  'עדשים': ['מבושל|שימורי|סלט|קופסה|פסטה|קמח|מרק|חטיף|מוכנות|שחורות|בלוגה|קלויות', 'kg'],
  'שיבולת שועל': ['ללא|גלוטן|אורגני|דייסה|משקה|בטעם|מיידית|חטיף|גרנולה|קמח|סובין|מוזלי|שקיקים', 'kg'],
};
for (const g of Object.values(GOLD)) g[0] = new RegExp(g[0] + '|' + COMMON);

function check(item) {
  const products = productsOf(item);
  const [c] = chooseAll([{ id: 1, name: item }], { [item]: products });
  const rows = basket([c]);
  const [re, unit] = GOLD[item];
  const out = [];
  for (const r of rows) {
    const l = r.lines[0];
    if (!l.product) continue;
    const s = sizeOfProduct(l.product);
    // The cheapest plain one this chain sells, of about the size counted.
    let gold = null;
    for (const p of products) {
      const z = sizeOfProduct(p);
      if (re.test(p.name) || !z || z.unit !== unit || !s || s.unit !== unit || z.qty / s.qty < 0.8 || z.qty / s.qty > 1.25) continue;
      const o = validOffers(p).find((x) => x.chain === r.chain);
      if (o && (!gold || o.price / z.qty < gold.per)) gold = { name: p.name, per: o.price / z.qty };
    }
    const per = s ? l.price / s.qty : null;
    out.push({ chain: r.chain, name: l.product.name, kind: !re.test(l.product.name), cheapest: !gold || per <= gold.per * 1.03, gold, per });
  }
  return out;
}

test('a plain item is each chain\'s cheapest plain one: at least 95% of chains, on real prices', () => {
  let all = 0, good = 0;
  const bad = [];
  for (const item of Object.keys(GOLD)) for (const x of check(item)) {
    all++;
    if (x.kind && x.cheapest) good++;
    else bad.push(`${item} @ ${x.chain}: ${x.name} (₪${x.per && x.per.toFixed(2)}) ← ${x.gold ? x.gold.name + ' ₪' + x.gold.per.toFixed(2) : ''}`);
  }
  // Before this change: 304 of 451 chains right (67%); after: 432 of 450 (96%).
  assert.ok(all > 400, 'checked ' + all);
  assert.ok(good / all >= 0.95, `${good}/${all} right:\n` + bad.slice(0, 20).join('\n'));
});

test('the same brand is not priced at every chain: olive oil, tahini, ketchup at Rami Levy', () => {
  const at = (item, chain) => check(item).find((x) => x.chain === chain);
  // (2026-11-30: "סבא חביב" ₪34.90, "בארכה" ₪15.90 and "היינץ" ₪14.90 were
  // priced there though cheaper ones are sold.)
  assert.ok(!/סבא חביב/.test(at('שמן זית', 'rami-levy').name));
  assert.ok(at('טחינה', 'rami-levy').per <= 18.01, at('טחינה', 'rami-levy').name);
  assert.ok(at('קטשופ', 'rami-levy').per <= 12, at('קטשופ', 'rami-levy').name);
});

test('never another thing by the same name: dishwasher salt, lamp oil, candies', () => {
  for (const item of ['מלח', 'שמן זית', 'סוכר']) {
    const [c] = chooseAll([{ id: 1, name: item }], { [item]: productsOf(item) });
    for (const r of basket([c])) {
      const p = r.lines[0].product;
      assert.ok(!p || !/מדיח|למאור|נרות|סוכרי/.test(p.name), `${item} @ ${r.chain}: ${p && p.name}`);
    }
  }
  assert.equal(notIt('מלח למדיח כלים קלרו', 'מלח'), true);
  assert.equal(notIt('שמן זית למאור בד"ץ טעמן 1 ליטר', 'שמן זית'), true);
  assert.equal(notIt('שמן זית כתית מעולה', 'שמן זית'), false);
});

test('a kind or a brand that was asked for still counts', () => {
  assert.equal(notBasic('מלח גס הארץ 1 קג צנצנת', 'מלח'), true);
  assert.equal(notBasic('שמן זית מזוכך 750 מל', 'שמן זית'), true);
  assert.equal(notBasic('שמן זית מזוכך 750 מל', 'שמן זית מזוכך'), false);
  assert.equal(notBasic('אורז בסמטי 1 קג', 'אורז בסמטי'), false);
  assert.equal(notBasic('שמן קנולה מזוכך 1 ליטר', 'שמן קנולה'), false);
  // (every word counts: "אורז" was asked, "פרסי" was not)
  assert.equal(notBasic('אורז פרסי מובחר 1 ק"ג', 'אורז'), true);
  assert.equal(notBasic('אורז תאילנדי סוגת 1 קג', 'אורז'), false);
  // Garlic asked plainly is a head of garlic; "שום קלוף" is peeled garlic.
  const head = chooseAll([{ id: 1, name: 'שום' }], { 'שום': productsOf('שום') })[0];
  assert.ok(!/קלוף/.test(head.pick.name), head.pick.name);
  const peeled = chooseAll([{ id: 1, name: 'שום קלוף' }], { 'שום קלוף': productsOf('שום קלוף') })[0];
  assert.ok(/קלוף/.test(peeled.pick.name), peeled.pick.name);
});

test('a product chosen by hand stays the same at every chain that sells it', () => {
  const products = productsOf('שמן זית');
  const habib = products.find((p) => /סבא חביב/.test(p.name));
  const [c] = chooseAll([{ id: 1, name: 'שמן זית', barcode: habib.barcode }], { 'שמן זית': products });
  assert.equal(c.status, 'chosen');
  for (const r of basket([c])) if (habib.offers.some((o) => o.chain === r.chain)) assert.equal(r.lines[0].product.barcode, habib.barcode, r.chain);
});

// 2026-11-30, kobi: "לא יכול להיות שאין ברמי לוי תפוחי אדמה". The list said
// "תפוחי אדמה" and the search asked for that, but most chains write "תפוח
// אדמה". And Rami Levy's Shabbat candles have no weight in its file, so they
// did not stand for candles of 180 grams. (Real rows of that day.)
const R = (barcode, name, qty, unit, offers) => ({ barcode, name, names: [], qty, unit, kosher: {}, offers: offers.map(([chain, price]) => ({ chain, chain_name: chain, price })) });
test('potatoes are searched as the chains write them, and found at Rami Levy', () => {
  assert.equal(searchTerm('תפוחי אדמה'), 'תפוח אדמה');
  assert.equal(searchTerm('תפוח אדמה'), 'תפוח אדמה');
  assert.equal(searchTerm('תפוחי אדמה אדומים'), 'תפוח אדמה אדום');
  const products = [
    R('7290018825020', 'תפוח אדמה גורמה דודו', 1, 'קילוגרם', [['shufersal', 9.9], ['osher-ad', 21.9], ['salach-dabach', 7.9], ['tiv-taam', 8.9]]),
    R('7290000002111', 'תפוח אדמה לבן ארוז', 1, 'קילוגרם', [['rami-levy', 5]]),
    R('7290001867037', 'תפוח אדמה לבן ארוז', 1, '1קילוגרם', [['shufersal', 6.9], ['super-yuda', 5.9]]),
    R('7290009002997', 'תפוח אדמה תפזורת', 1, 'יחידה', [['osher-ad', 6.9]]),
    R('7290018825013', 'תפוחי אדמה אדום ארוז', 1, 'קילוגרם', [['fresh-market', 5.8], ['osher-ad', 29.9], ['salach-dabach', 5.9], ['tiv-taam', 5.9]]),
  ];
  const [c] = chooseAll([{ id: 1, name: 'תפוחי אדמה' }], { 'תפוחי אדמה': products });
  const rows = basket([c]);
  for (const chain of ['rami-levy', 'shufersal', 'osher-ad']) {
    const l = rows.find((r) => r.chain === chain).lines[0];
    assert.ok(l.product, chain + ' has potatoes');
    assert.ok(l.cost <= 8, chain + ' ' + l.product.name + ' ₪' + l.cost);
  }
});
test('Shabbat candles with no size in a chain\'s file still count there', () => {
  const products = [
    R('7290005095467', 'נרות שבת מס 4 180גרם', 180, '100 גרם', [['keshet', 4.9], ['shufersal', 4.9], ['stop-market', 4.5], ['tiv-taam', 6.4]]),
    R('7290002128403', 'נרות שבת מס 4', null, null, [['fresh-market', 3.9], ['rami-levy', 3], ['super-yuda', 3.9]]),
    R('7290002128137', 'נרות שבת 8/72 מנורה', 1, 'יחידות', [['rami-levy', 32.3]]),
  ];
  const [c] = chooseAll([{ id: 1, name: 'נרות שבת' }], { 'נרות שבת': products });
  const l = basket([c]).find((r) => r.chain === 'rami-levy').lines[0];
  assert.ok(l.product, 'Rami Levy has candles');
  assert.equal(l.price, 3, l.product.name);
});

// 2026-12-01, kobi: where a chain has no package of about the size asked,
// offer its plain one of another size and say so ("גודל אחר: 570 גרם"),
// not "missing". And "ביצים" alone means a tray of 30.
test('another size is offered and marked, not "missing"', () => {
  let missing = 0, other = 0;
  for (const item of Object.keys(sample.items)) {
    const [c] = chooseAll([{ id: 1, name: item }], { [item]: productsOf(item) });
    if (!c.pick) continue;
    for (const r of basket([c])) {
      const l = r.lines[0];
      if (!l.product) { missing++; continue; }
      if (!l.otherSize) continue;
      other++;
      const a = sizeOfProduct(c.pick), b = sizeOfProduct(l.product);
      assert.ok(a && b && a.unit === b.unit && (a.qty / b.qty < 0.8 || a.qty / b.qty > 1.25), `${item} @ ${r.chain}: ${l.product.name}`);
      // (beyond half to twice the size, of the plain kind only: never almond
      // flour for "קמח")
      if (a.qty / b.qty < 0.5 || a.qty / b.qty > 2) assert.ok(!notBasic(l.product.name, c.query), `${item} @ ${r.chain}: ${l.product.name}`);
    }
  }
  // Before: 8 of 684 lines missing, none marked; after: 2 missing, 16 marked.
  assert.ok(missing <= 2, 'missing ' + missing);
  assert.ok(other >= 10, 'marked ' + other);
  const [c] = chooseAll([{ id: 1, name: 'קמח' }], { 'קמח': productsOf('קמח') });
  for (const r of basket([c])) assert.ok(!/שקדים/.test((r.lines[0].product || {}).name || ''), r.chain);
});

test('"ביצים" alone is a tray of 30; a smaller pack only where no tray is sold, marked', () => {
  const products = productsOf('ביצים');
  const [c] = chooseAll([{ id: 1, name: 'ביצים' }], { 'ביצים': products });
  assert.equal(sizeOfProduct(c.pick).qty, 30, c.pick.name);
  const rows = basket([c]);
  const shufersal = rows.find((r) => r.chain === 'shufersal').lines[0];
  assert.equal(shufersal.otherSize, true);
  assert.ok(sizeOfProduct(shufersal.product).qty < 30);
  for (const r of rows) {
    const l = r.lines[0];
    if (l.product && sizeOfProduct(l.product).qty === 30) assert.ok(!l.otherSize, r.chain);
  }
  // A size written is kept as written.
  const [d] = chooseAll([{ id: 1, name: 'ביצים 12' }], { 'ביצים 12': products });
  assert.equal(sizeOfProduct(d.pick).qty, 12, d.pick.name);
});

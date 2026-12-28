import { aisleOf, AISLES } from './shopping.js';
import { promoCost } from './promos.js';
import { deliveryFor } from './chainShops.js';
import { plainLetters, produceOf, pieceGrams, freshTerm } from './produce.js';

// Supermarket prices: from what a person typed ("חלב 3%") to one exact
// product (by barcode), chosen automatically as the cheapest one at the
// household's kashrut level, and what the whole list costs at each chain.
// Pure: the products come from the server's catalog.

// Kashrut levels, from none to the strictest. A product's level comes from
// families who confirmed it (and the owner), never from a guess.
export const LEVELS = ['none', 'regular', 'mehadrin'];
export const LEVEL_NAMES = { none: 'לא כשר', regular: 'כשר', mehadrin: 'כשר למהדרין' };
export const PREFS = [
  { key: 'mehadrin', label: 'מהדרין', note: 'רק מוצרים שאושרו כמהדרין (בד"ץ, מהדרין)' },
  { key: 'regular', label: 'כשר', note: 'כל מוצר שאושר ככשר' },
  { key: 'any', label: 'בלי העדפה', note: 'הכי זול, בלי קשר לכשרות' }
];
const rank = (level) => LEVELS.indexOf(level);

// Words in a product name that hint at kashrut. Only a hint, shown to the
// person; it never decides for them.
const HINTS = [
  { re: /בד"?ץ|בד״ץ|מהדרין|מהדר|חלק|בית יוסף|לנדא|רובין|עדה החרדית/, level: 'mehadrin' },
  { re: /כשר|רבנות/, level: 'regular' }
];
export function kosherHint(name) {
  const n = String(name || '');
  const h = HINTS.find((x) => x.re.test(n));
  return h ? h.level : null;
}

// ── which kashrut exactly: the certifier written on the package ──
// A family picks the certifiers it relies on; a product's certifier comes
// from the owner, from families who marked what the package says, or from
// the open product database. The most specific names are first, so
// "רבנות ... מהדרין" is not read as plain "רבנות".
export const NOT_KOSHER = 'לא כשר';
export const CERTS = [
  { name: 'בד"ץ העדה החרדית', level: 'mehadrin', re: /עדה\s*החרדית|העדה החרדית|badatz.?eda|edah/i },
  { name: 'בד"ץ בית יוסף', level: 'mehadrin', re: /בית\s*יוסף|beit.?yosef/i },
  { name: 'הרב לנדא', level: 'mehadrin', re: /לנדא|landau|landa\b/i },
  { name: 'בד"ץ חתם סופר', level: 'mehadrin', re: /חתם\s*סופר|chatam.?sofer/i },
  { name: 'בד"ץ בעלז', level: 'mehadrin', re: /בעלז|belz/i },
  { name: 'הרב רובין', level: 'mehadrin', re: /רובין|rubin/i },
  { name: 'שארית ישראל', level: 'mehadrin', re: /שארית\s*ישראל|sheerit/i },
  { name: 'בד"ץ אגודת ישראל', level: 'mehadrin', re: /אגודת\s*ישראל|agudat/i },
  { name: 'בד"ץ יורה דעה', level: 'mehadrin', re: /יורה\s*דעה|מחפוד|yoreh.?deah|machpud/i },
  { name: 'רבנות מהדרין', level: 'mehadrin', re: /רבנות.{0,30}מהדרין|מהדרין.{0,30}רבנות|rabbanut.{0,20}mehadrin|mehadrin.{0,20}rabbanut/i },
  { name: 'רבנות', level: 'regular', re: /רבנות|rabbanut|rabbinate/i }
];
const CERT_NAMES = new Set(CERTS.map((c) => c.name));
// The first question, in three simple words (the full list stays under "עוד"):
// "רבנות" is the Rabbinate, regular or mehadrin; "מהדרין" every mehadrin
// certifier; "בד\"ץ" the private (Haredi) certifiers only.
export const SIMPLE_KASHRUT = [
  { name: 'רבנות', certs: ['רבנות מהדרין', 'רבנות'] },
  { name: 'מהדרין', certs: CERTS.filter((c) => c.level === 'mehadrin').map((c) => c.name) },
  { name: 'בד"ץ', certs: CERTS.filter((c) => c.level === 'mehadrin' && c.name !== 'רבנות מהדרין').map((c) => c.name) }
];
export const isCert = (name) => CERT_NAMES.has(name) || name === NOT_KOSHER;
export const certLevel = (name) => (name === NOT_KOSHER ? 'none' : (CERTS.find((c) => c.name === name) || { level: 'mehadrin' }).level);
// The certifier a text speaks of (a package label, a product name), if any.
export function certFromText(text) {
  const t = String(text || '');
  const c = CERTS.find((x) => x.re.test(t));
  return c ? c.name : null;
}
// Products that are not food need no kashrut: cleaning, hygiene, babies'
// non-food, and paper, plastic and disposables.
const NONFOOD = new RegExp([
  // hygiene and pharm
  'שמפו', 'מרכך שיער', 'סבון', 'משחת שיניים', 'מברשת שיניים', 'חוט דנטלי', 'מי פה', 'דאודורנט', 'קרם גוף', 'קרם ידיים', 'קרם פנים', 'קרם הגנה',
  'מסקרה', 'ליפסטיק', 'לק לציפורניים', 'תחבושות', 'טמפונ', 'צמר גפן', 'מקלוני אוזניים', 'סכיני גילוח', 'קצף גילוח', 'ג\'?ל רחצה', 'תרחיץ',
  // babies (not formula or baby food)
  'חיתול', 'טיטול', 'מגבונים', 'מוצץ',
  // cleaning and laundry
  'אקונומיקה', 'נוזל כלים', 'אבקת כביסה', 'ג\'?ל כביסה', 'מרכך כביסה', 'קפסולות כביסה', 'מסיר כתמים', 'למדיח', 'מבריק', 'ספוג', 'ספוגית', 'מטליות',
  'ניקוי', 'מנקה', 'רצפות', 'ריצפות', 'מטהר אוויר', 'מפיג ריח', 'קוטל', 'מלכודת', 'תרסיס', 'אנטי קאלק', 'פותח סתימות', 'ריצפז', 'סנובון', 'סנוקליר',
  'ג\'?ל אוקסיגן', 'אוקסיגן \\d', 'דוחה תיקנים', 'להסרת כתמים', 'מרכך מקסימה', 'מרכך בדין', 'מרכך פינוק', 'תחליב (רחצה|פינוק|גוף)',
  // paper, plastic and disposables
  'נייר טואלט', 'מגבות נייר', 'נייר מגבת', 'טישו', 'ממחטות', 'מפיות', 'נייר אפייה', 'נייר כסף', 'נייר אלומיניום', 'רדיד אלומיניום', 'ניילון נצמד',
  'שקיות אשפה', 'שקיות זבל', 'שקיות הקפאה', 'שקיות סנדוויץ', 'שקיות ניילון', 'שקיות לאחסון',
  'כלים חד', 'צלחות', 'כוסות', 'מזלגות', 'סכינים חד', 'כפות חד', 'כפיות חד', 'סכו"?ם', 'קשיות', 'קיסמים', 'מפה חד', 'מפות חד',
  'תבנית אלומיניום', 'תבניות אלומיניום', 'תבנית חד', 'תבניות חד', 'מגשי אלומיניום', 'כפפות',
  // other household goods
  'סוללות', 'גפרורים', 'מצית', 'נורת', 'נורה(\\s|$)', 'נרות נשמה', 'פחמים', 'שקית קירור'
].join('|'));
// (A cake or a biscuit is food, even a sponge cake: "עוגת ספוג".)
const FOOD_WORDS = /עוג|מאפ|ביסקוויט|ופל|לחם/;
export const nonFood = (product) => { const n = String((product && product.name) || ''); return NONFOOD.test(n) && !FOOD_WORDS.test(n); };
// Fresh fruit and vegetables: their kashrut (tithes, insects) goes by the
// store that sells them, not by a certifier on a package, so the product
// itself is not checked. Only the plain thing counts: the name starts with
// the fruit or vegetable ("כרוב אדום", "גזר 1 ק"ג", "בצל אדום מארז"), and
// nothing in it says it was made into something (a salad, jam, juice, a
// canned, frozen, dried, crushed or cooked product), which is food like any
// other and is checked. When unsure, it is checked.
const NOT_FRESH = /ריב|קונפיטור|מרמלד|לפתן|אבקת|גרוס|טחון|כתוש|(?<!^(בצל|שום) )יבש|צימוק|תבלין|קופס|פחית|צנצנ|סירופ|ג['׳]?לי|סוכרי|שמן|(^|\s)תה(\s|$)|חליט|מחית|קטשופ|יין|בירה|ליקר|רכז|תרכיז|מוגז|שייק|פסטה|פיצה|עוג|מאפ|בורקס|לחם|במבה|ביסלי|גבינ|יוגורט|מעדן|קפה|בסגנון|קלוי|אפוי|מבושל|צלוי|ממותק|זרעי|גרעין|נמס|טבליות|גבישי|פתית|מוחמצ|מוחמץ|מטחנה|מיונז|גומי|פלפלונים|תפוזינה|ט\.|(^|\s)עם(\s|$)|\d\s*ל['׳]?(\s|$)|פלפל (שחור|לבן|אנגלי|ורוד)|(^|\s)ב(לימון|שמן|חומץ|רוטב|מלח|טעם)|מ["״]?ל(\s|$)|ליטר/;
const PRODUCE_WORDS = AISLES.find((a) => a.key === 'produce').words.filter((w) => !['ירקות', 'פירות'].includes(w));
export const freshProduce = (product) => {
  const n = String((product && product.name) || '').trim();
  const first = n.split(/\s+/)[0].replace(/["'׳״]/g, '');
  if (!PRODUCE_WORDS.some((w) => first.startsWith(w.replace(/["'׳״]/g, '')))) return false;
  return !MADE.test(n) && !NOT_FRESH.test(n) && (sizeOfProduct(product) || {}).unit !== 'l';
};
// No kashrut to check for this product: not food, or fresh fruit and vegetables.
export const kashrutFree = (product) => nonFood(product) || freshProduce(product);
// The product's certifier and who said so: the owner first, then what most
// families marked (at least one), then the open product database.
export function certOf(product) {
  const k = (product && product.kosher) || {};
  if (k.owner_cert && isCert(k.owner_cert)) return { cert: k.owner_cert, by: 'owner', n: 0 };
  const certs = k.certs || {};
  let top = null;
  for (const [c, n] of Object.entries(certs)) if (isCert(c) && n > 0 && (!top || n > certs[top])) top = c;
  if (top) return { cert: top, by: 'families', n: certs[top] };
  if (k.open && isCert(k.open)) return { cert: k.open, by: 'open', n: 0 };
  return null;
}

// ── sizes: "1 ליטר", "1000 מיליליטר", "500 גרם" → one unit to compare by ──
const UNITS = [
  { re: /^(מיליליטר|מ"?ל|מ״ל|מל|ml)$/i, unit: 'l', mul: 0.001 },
  { re: /^(ליטר|ליטרים|ל'?|ל׳|lt?r?)$/i, unit: 'l', mul: 1 },
  { re: /^(גרם|גר'?|ג'?|גר׳|g|gr)$/i, unit: 'kg', mul: 0.001 },
  { re: /^(קילוגרם|קילו|ק"?ג|ק״ג|kg)$/i, unit: 'kg', mul: 1 },
  { re: /^(יחידה|יחידות|יח'?|יח׳|unit)$/i, unit: 'unit', mul: 1 }
];
// The chains' files often write the unit with the base they price by:
// "100 גרם", "1 קילוגרם", "גרם 100". The number in the unit is not the size.
// And the quantity is often in grams or milliliters while the unit says
// kilo or liter ("1000" with "1 קילוגרם" is a kilo, not a thousand kilos).
const UNIT_TEXT = (u) => String(u || '').replace(/''/g, '"').replace(/[\d.,\s]+/g, '');
function sizeOf(qty, unitText) {
  const q = Number(String(qty ?? '').replace(',', '.'));
  const m = UNITS.find((x) => x.re.test(UNIT_TEXT(unitText)));
  if (!m || !(q > 0)) return null;
  // A kilo or a liter of 20 and more is grams or milliliters.
  const mul = m.mul === 1 && m.unit !== 'unit' && q >= 20 ? 0.001 : m.mul;
  const out = { unit: m.unit, qty: Math.round(q * mul * 1000) / 1000 };
  // "1 gram" is a product sold by weight with no size, not a gram of it.
  if (out.unit === 'kg' && out.qty < 0.005) return null;
  return out;
}
// The size written in the product's name, when the file has none: "300
// גרם", "1.5 ל'", "6*40 גרם" (a pack of six), "12 יח'"; also in Latin
// letters ("1.5L", "100g", "6X1.5L") and with the count after the size
// ("1.5 ליטר X6" is six bottles).
const NAME_SIZE = /(\d+(?:[.,]\d+)?)\s*(?:[*xX×]\s*(\d+(?:[.,]\d+)?))?\s*(ק"ג|ק״ג|קג|קילו|גרם|גר'|גר|ג'|מ"ל|מ״ל|מל|ליטר|ל'|יח'|יחידות|יח|kg|KG|Kg|ml|ML|ltr|LTR|L|l|gr|g)(?![א-תA-Za-z])(?:\s*[*xX×]\s*(\d{1,2})(?![\d.,]))?/;
// (Disposables also say how many as "ארוז 100": a pack of 100 plates.)
const PACKED_COUNT = /ארוז\s*(\d{2,3})(?!\d)/;
function sizeFromName(name) {
  const m = NAME_SIZE.exec(String(name || ''));
  if (!m) { const k = PACKED_COUNT.exec(String(name || '')); return k ? { unit: 'unit', qty: Number(k[1]) } : null; }
  // A single Latin letter counts only right after the number ("1.5L"): "ביצים 12 L" is eggs of size L.
  if (/^[Llg]$/.test(m[3]) && /\s$/.test(m[0].slice(0, m[0].lastIndexOf(m[3])))) return null;
  const n = Number(m[1].replace(',', '.')) * (m[2] ? Number(m[2].replace(',', '.')) : 1) * (m[4] ? Number(m[4]) : 1);
  return sizeOf(n, m[3]);
}
// A pack of several ("שישייה", "רביעיות") priced as one package: its size is
// all of them. Not when the name already says how many times how much
// ("4 * 140 גרם"): that size is the whole pack already.
// ("שישיית מים" is a six-pack too.)
const PACK = [[/שישי(?:י)?[הת]|שישיות/, 6], [/חמישי(?:י)?[הת]|חמישיות/, 5], [/רביעי(?:י)?[הת]|רביעיות/, 4], [/שלישי(?:י)?[הת]|שלישיות/, 3]];
function packOf(name) {
  const n = String(name || '');
  if (/\d\s*[*xX×]\s*\d|[*xX×]\s*\d{1,2}(?![\d.,])/.test(n)) return 1;
  for (const [re, k] of PACK) if (re.test(n)) return k;
  return 1;
}
export function size(qty, unitText, name) {
  let a = sizeOf(qty, unitText);
  // "1 unit" in the file says nothing; the name's weight or volume does.
  if (name && (!a || (a.unit === 'unit' && a.qty <= 1))) { const b = sizeFromName(name); if (b) a = b; }
  const k = name ? packOf(name) : 1;
  if (k > 1 && a && !(a.unit === 'unit' && a.qty <= 1)) return { ...a, qty: a.qty * k };
  return a;
}
// A product's size: from the file, or else from its name.
// (Remembered per product: a long list asks for it thousands of times.)
const SIZES = new WeakMap();
export const sizeOfProduct = (p) => {
  if (!p) return null;
  if (typeof p !== 'object') return size(p.qty, p.unit, p.name);
  if (!SIZES.has(p)) SIZES.set(p, size(p.qty, p.unit, p.name));
  return SIZES.get(p);
};
export function sizeText(s) {
  if (!s) return '';
  if (s.unit === 'l') return s.qty < 1 ? Math.round(s.qty * 1000) + ' מ"ל' : s.qty + ' ליטר';
  if (s.unit === 'kg') return s.qty < 1 ? Math.round(s.qty * 1000) + ' גרם' : s.qty + ' ק"ג';
  return s.qty > 1 ? s.qty + ' יחידות' : '';
}

// ── matching what was typed to product names ──
// (A geresh inside a word is part of it: "ג'לי" is one word, not "ג" and
// "לי", or onion powder "396 ג" would match it; 2026-12-17.)
// (A number stuck to a word is apart from it, "שמיר25%" is "שמיר 25%"; and
// "גב." is short for "גבינת", as the chains write it: "גב.שמנת שום שמיר".
// 2026-12-21 receipt.)
const clean = (s) => plainLetters(String(s || '').toLowerCase()).replace(/(^|\s)גב\.\s*/g, '$1גבינת ').replace(/([\u05d0-\u05ea])['׳`]([\u05d0-\u05ea])/g, '$1$2').replace(/([\u05d0-\u05ea])(\d)/g, '$1 $2').replace(/[״"׳'`,.()\-+/\\*]/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['של', 'עם', 'בטעם', 'את', 'ה']);
// (Remembered: the same names are split thousands of times on a long list.)
const WORDS_SEEN = new Map();
export function words(s) {
  const k = String(s || '');
  let w = WORDS_SEEN.get(k);
  if (!w) {
    if (WORDS_SEEN.size > 20000) WORDS_SEEN.clear();
    w = clean(k).split(' ').filter((x) => x && !STOP.has(x));
    WORDS_SEEN.set(k, w);
  }
  return w;
}
// A typed word is found in a name if a name word starts with it, or with it
// after one Hebrew prefix letter ("החלב", "וחלב").
// A pack of several of one product, by its name ("רביעית שוקולד", "מארז").
const multipack = (name) => words(name).some((w) => PACK_WORD.test(w) || w === 'מארז');
// (A pack word is not a prefix letter and a word: "שמיניה" is a pack of
// eight, not "ש" + "מיניה", so "מילקי מיני" is not the eight-pack;
// 2026-12-28 receipt.)
const PACK_WORD = /^(שמיני|שישי|רביעי|שלישי|חמישי)י?(ה|ת|ות|יות)$/;
function hit(w, nameWords) {
  return nameWords.some((n) => n === w || n.startsWith(w) || (n.length > 2 && 'הובלמש'.includes(n[0]) && !PACK_WORD.test(n) && n.slice(1).startsWith(w)));
}
// The word itself, or it with a Hebrew ending ("פרגי" → "פרגיות", "תפוח" →
// "תפוחים"), also after one prefix letter.
const ENDING = /^(י|ימ|ים|ות|ה|ת|יה|יות|ית|יימ|יים|יי|ייה)?$/;
function whole(w, nameWords) {
  return nameWords.some((n) => (n.startsWith(w) && ENDING.test(n.slice(w.length))) || (n.length > 2 && 'הובלמש'.includes(n[0]) && n.slice(1).startsWith(w) && ENDING.test(n.slice(1 + w.length))));
}
// The last word of a name cut at 20 letters (19 when the cut fell after a
// space), when it is long enough to tell (3 letters and more).
function cutWord(name, nw) {
  const n = [...String(name || '').trim()].length;
  const last = nw[nw.length - 1] || '';
  return (n === 19 || n === 20) && nw.length >= 2 && last.length >= 3 && !/\d/.test(last) ? last : null;
}
// A label a butcher's name starts with: "בשר מס' 9 אסאדו", "נתחי פרגית".
const MEAT_LABEL = /^(בשר|נתח|נתחי)$/;
// A pack word a name may start with ("שמיניית קרמבו", "שישיית קולה"): the
// product is named after it (2026-12-21 receipt: Rio krembo).
const PACK_LABEL = /^(שמיניית|שמינית|שישיית|שישית|רביעיית|רביעית|שלישיית|מארז)$/;
const leadWords = (nw) => (MEAT_LABEL.test(nw[0] || '') ? nw.slice(1).filter((w) => !/\d/.test(w) && w !== 'מס') : PACK_LABEL.test(nw[0] || '') && nw.length > 1 ? nw.slice(1) : nw);
// How well a product matches: 0 when a typed word is missing; more when the
// name starts with the first typed word ("חלב 3%" is milk, not chocolate milk).
export function score(query, product) {
  const q = words(query);
  if (!q.length) return 0;
  const names = [product.name, ...(product.names || [])].filter(Boolean);
  let best = 0;
  for (const name of names) {
    const nw = words(name);
    // Most chains cut a name at 20 letters ("נקניקיות עוף פיקנטיו"): its
    // last word may be the start of the typed one.
    const cut = cutWord(name, nw);
    if (!q.every((w) => hit(w, nw) || (cut && w.startsWith(cut)))) continue;
    let s = 1;
    // A typed word found only as the start of a longer, other word ("גיל"
    // in "גילט", Gillette): a weaker match than the word itself or its
    // plural, so the yogurt comes before the razors (2026-12-16).
    if (q.some((w) => w.length >= 3 && !whole(w, nw))) s -= 0.7;
    // The name starts with the first typed word (also after one prefix
    // letter, and "וופלים" for "ופלים").
    // (After a meat label, "בשר מס' 9 אסאדו" starts with "אסאדו".)
    const lead = leadWords(nw);
    if (lead[0] && hit(q[0], [lead[0]])) s += 1;
    s += Math.max(0, 0.5 - (nw.length - q.length) * 0.05);
    best = Math.max(best, s);
  }
  return best;
}

// ── a product's prices and kashrut ──
// The cheapest price of a product at any chain, and per unit of size.
// A chain's price that cannot be right: under 30 agorot, under a fifth of
// what the other chains ask for the same product (a price per 100 grams
// written as the price of the package), or far above it (the price of a
// whole crate written as the price of a kilo of bananas: ₪55 where another
// chain asks ₪7.90).
const VALID = new WeakMap();
export function validOffers(product) {
  const offers = product && product.offers;
  if (offers && typeof offers === 'object') {
    const had = VALID.get(offers);
    if (had) return had;
    const v = validOffersOf(product);
    VALID.set(offers, v);
    return v;
  }
  return validOffersOf(product);
}
function validOffersOf(product) {
  const all = (product.offers || []).filter((o) => o.price >= 0.3);
  if (all.length < 2) return all;
  const sorted = all.map((o) => o.price).sort((a, b) => a - b);
  // Two chains, one asking over three times the other: with a known package
  // size the cheaper is the price (the other is a typo or a pack of many).
  // Without one (weighed cold cuts and salads under a shop's own code, one
  // chain pricing 100 grams and the other a kilo), neither can be trusted:
  // "פסטרמה ₪1.10" is not a price.
  if (all.length === 2 && sorted[1] > sorted[0] * 3) {
    const z = sizeOfProduct(product);
    return !z || (z.unit === 'unit' && z.qty <= 1) ? [] : all.filter((o) => o.price === sorted[0]);
  }
  if (all.length === 2) return all;
  const median = sorted[Math.floor(sorted.length / 2)];
  const low = sorted[Math.floor((sorted.length - 1) / 2)];
  return all.filter((o) => o.price >= median * 0.2 && o.price <= low * 2.5);
}
export function bestPrice(product) {
  const offers = validOffers(product);
  if (!offers.length) return null;
  const o = offers.reduce((a, b) => (b.price < a.price ? b : a));
  const s = sizeOfProduct(product);
  return { price: o.price, chain: o.chain, chainName: o.chain_name || o.chain, perUnit: s && s.unit !== 'unit' ? o.price / s.qty : o.price / ((s && s.qty) || 1) };
}
// What a product usually costs: the average of the chains' prices (0 when
// no chain sells it). Used for a product missing at a chain, so the chain's
// list is not made to look cheaper than it is.
export function typicalPrice(product) {
  const offers = validOffers(product);
  if (!offers.length) return 0;
  return Math.round((offers.reduce((t, o) => t + o.price, 0) / offers.length) * 100) / 100;
}
// The confirmed level: the owner's word if given, otherwise what most
// families said (at least one). Nothing confirmed: null.
export function levelOf(product) {
  const k = product.kosher || {};
  if (k.owner && LEVELS.includes(k.owner)) return { level: k.owner, by: 'owner', votes: k.votes || {} };
  const votes = k.votes || {};
  let top = null;
  for (const l of LEVELS) if ((votes[l] || 0) > 0 && (!top || votes[l] > votes[top] || (votes[l] === votes[top] && rank(l) < rank(top)))) top = l;
  return top ? { level: top, by: 'families', votes } : null;
}
// Allowed for this household's preference: only a confirmed level counts.
// A household's preference is either a list of certifiers it relies on, or
// (from before) a level.
export function allowed(product, pref) {
  if (!pref || pref === 'any') return true;
  if (Array.isArray(pref)) {
    if (!pref.length) return true;
    if (kashrutFree(product)) return true;
    const c = certOf(product);
    return !!c && c.cert !== NOT_KOSHER && pref.includes(c.cert);
  }
  if (kashrutFree(product)) return true;
  const l = levelOf(product);
  return !!l && rank(l.level) >= rank(pref);
}

// ── fresh food and look-alikes ──
// A name that says the product was made from the thing typed ("עגבניות
// מרוסקות", "בצל מטוגן", "תה בטעם אפרסק", "עוף טוב שניצל"): not what a
// person means by "עגבניות", "בצל", "תה" or "עוף" unless they typed it.
// Words that make a product a special kind of the thing typed: a person who
// writes "קפה" or "קמח" means the ordinary one, not capsules or pizza flour.
const SPECIAL = /אורג(?:\s|$)|קפסול|מחית|ללא גל|פיצה|כוסמין|אורגני|ללא גלוטן|גלוטן|(^|\s)GO(\s|$)|חלבון|פרוטאין|לקישוט|דיאט|לייט|זירו|ספריי|מיני(\s|$)|לתינוק|תינוקות|ללא לקטוז|קטו(\s|$)|טבעוני|(^|\s)מלאה?(\s|$)|סושי|סטיקי|שרי(\s|$)|תופח|מגורד|פומפרניקל|שיפון|מחמצת|כוסמת|ספלט|רב[\s-]?דגן|דגנים|(^|\s)נטול(\s|$)/i;
// A flavour or an addition ("חמוץ חריף", "עם לימון", "נוגט"): still the
// product, but the plain one comes first when the list says just "במבה".
const FLAVOUR = /נענע|קמומיל|לואיזה|פיסטוק|(^|\s)תפוח(?:י|ים)?(\s|$)|אפרסק|פירות יער|פיצפוצי|פצפוצ|קורנפלקס|אוראו|עוגיות|אגוזי|שקדים|חריף|חמוץ|במילוי|נוגט|ברביקיו|צ['׳]?דר|(^|\s)עם(\s|$)|יום הולדת|מתובל|לימון|ליים|מילשייק|פלפל|שום|בצל|שמיר|זעתר|קינואה|ג['׳]?ינג['׳]?ר|מאנצ/;
const FLAVOUR_ALL = new RegExp(FLAVOUR.source, 'g');
// Tea comes in endless tastes: plain "תה" (or a brand's tea) is the plain
// black or green one, not Earl Grey, lemon verbena or salted-caramel chai.
const TEA_TASTE = /ארל גריי|מליסה|לימונית|וניל|צ['׳"״]?אי|קרמל|מנגו|יסמין|פירות|תות|אפרסק|ליצ['׳]?י|רויבוס|הדרים|קינמון|דבש|תפוז|פטל|חליטה|צמחים|אוכמניות|דובדבן|רימון|פסיפלורה|ורדים|קוקוס/g;
export function flavoured(name, query) {
  const tea = /^תה(\s|$)/.test(String(query || '').trim());
  const found = [...(String(name || '').match(FLAVOUR_ALL) || []), ...(tea ? String(name || '').match(TEA_TASTE) || [] : [])];
  if (!found.length) return false;
  // Asked for one of its flavours: it is what they want.
  return !found.some((f) => String(query || '').includes(f.trim()));
}
// (Every such word counts, not only the first: "עגבנית שרי אורגנית" asked as
// "עגבניות שרי" is still organic; 2026-12-20 receipt replay.)
const SPECIAL_ALL = new RegExp(SPECIAL.source, 'gi');
export function special(name, query) {
  const q = String(query || '').toLowerCase();
  return [...String(name || '').matchAll(SPECIAL_ALL)].some((n) => !q.includes(n[0].trim().toLowerCase()));
}
const MADE = /סיידר|מסוכר|(^|\s)קולה|קורנישון|כבוש|מרוסק|חתוכ|מקולפ|במלח|בחומץ|חמוצ|מטוגן|קפוא|מצופ|בציפוי|צ['׳]?יפס|ציפס|שוקולד|במילוי|ממולא|בטעם|פקק|נאט|מיקרו|רסק|ממרח|סלט|שניצל|נקניק|פסטרמה|צונגו|קציצ|מעושן|משומר|שימורי|מיובש|פירה|רוטב|מתוק|חטיף|עוגיות|מאפה|גלידה|נגיסי|אצבעות|פרוס|מקורמל|פריכי|קרם|קוביות|מיקס|ירוק|קצוץ|קצוצ|מוקפא|מיץ|משקה|נקטר|(^|\s)מלח(\s|$)|(^|\s)חומץ(\s|$)|(^|\s)קר(\s|$)/;
// Beef for roasting is sold frozen as often as fresh, and sliced across the
// bone, by the kilo: frozen or sliced asado is still asado (not a made dish).
const RAW_CUT = /^(אסאדו|שורט ריבס|צלעות בקר|צלע בקר|צלי|כתף בקר|שפונדרה|אונטריב)/;
const rawCut = (name, query) => (RAW_CUT.test(String(query || '').trim()) ? String(name || '').replace(/קפוא|מוקפא|ואקום|פרוס/g, ' ') : String(name || ''));
export function madeFrom(name, query) {
  // ("גיל בטעם תות" for "גיל תות": the taste asked for is not a made thing.)
  const asked = words(query);
  const n = rawCut(name, query).replace(/(^|\s)בטעם\s+(\S+)/g, (m, a, t) => (asked.some((w) => t.startsWith(w)) ? a + t : m)).match(MADE);
  return !!n && !String(query || '').includes(n[0].trim());
}
// Fruit, vegetables, meat and fish are mostly sold by weight, under each
// chain's own codes: when no plain product matches, they are left out of the
// comparison (marked so) rather than priced as a made product.
const FRESH = new Set(['produce', 'meat']);
// Meat and fish asked for plainly are sold by weight too ("עוף", not "חזה עוף
// 500 גרם" or "שניצל").
const BY_WEIGHT = /^(עוף|עוף שלם|בשר|בשר בקר|דגים|דג|הודו)$/;
// ("פלפל אדום מתוק" and "בצל ירוק" are fresh vegetables, though "מתוק" and
// "ירוק" mark a made product elsewhere.)
const FRESH_WORDS = /(^|\s)(מתוק|מתוקה|מתוקים|ירוק|ירוקה|ירוקים)(?=\s|$)/g;
export const isFresh = (query) => FRESH.has(aisleOf(query)) && !MADE.test(String(query || '').replace(FRESH_WORDS, ' '));
// Fresh food asked for plainly is never one of these: tomatoes are not sun
// dried tomatoes, a head of garlic is not a kilo of peeled garlic or garlic
// powder, coriander is not a mixed bag of herbs.
const PROCESSED = /לחות|קלוף|קלופ|כתוש|גבישי|אבקה|אבקת|טחון|טחונ|שבבים|מגורר|קלוי|צלוי|אפוי|מבושל|ברוטב|מוחמץ|קונפי|מפורק|מעושן|מחית|פסטה|רסק|מארז ירקות|\/|במטחנה|מיובש|מיובשות|קפוא|מוקפא|ואקום|במיונז|בלימון|בשמן|מרוקאי|פיקנטי|סלט|מחנה יהודה|מקולף|סולו/;
const COOKED = /צלוי|צלויה|אפוי|מבושל|ברוטב|מעושן|קונפי|מטוגן|ממולא/;
export function processed(name, query) {
  const n = rawCut(name, query);
  const m = n.match(PROCESSED);
  if (m && !String(query || '').includes(m[0])) return true;
  // Dried, unless asked so or it is how it is sold (onion, garlic).
  return /(^|\s)יבש/.test(String(name || '')) && !/יבש/.test(String(query || '')) && !/^\s*(בצל|שום)/.test(String(query || ''));
}

// ── the plain one of its kind ──
// What a person who writes just "מלח", "שמן זית" or "קמח" never means: a
// different thing that shares the name (dishwasher salt, olive oil for
// lamps). Never priced for the item unless asked.
// (Pretzels, "בייגלה", are not bagels, "בייגל"; 2026-12-18, round 10.)
const NOT_IT = /סוכרי|סוכרז|למדיח|(^|\s)מדיח|למאור|(^|\s)מאור(\s|$)|להדלקה|הדלקת|(^|\s)ל?נרות(\s|$)|לכביסה|לאמבט|לחתול|לכלב|לציפור|שעו(?:ו)?ה|להסרת שיער|הסרת שיער|(^|\s)מחמאה|טוסטעים|(^|\s)גביעי(\s|$)|(^|\s)לח(?:ים|ות)?(\s|$)|(^|\s)בייגלה(\s|$)/;
// A fancier kind of the same thing (a jar or a shaker, refined olive oil,
// challah flour, basmati rice, Himalayan or sea salt): still it, but each
// chain's plain one comes first, and only the plain ones stand in for each
// other at a chain's cheapest (2026-11-30: "מלח" is the plain bag of salt,
// "שמן זית" each chain's cheapest olive oil).
const NOT_BASIC = /זית\s.*מזוכך|פומאס|מופחת|פחות|(^|\s)דל(\s|$)|(^|\s)ללא(\s|$)|לפסח|עגול|ללחם|בלוגה|שחורות|טבעות|כוכב|(^|\s)אורז(\s|$)|תירס|לחלה|צנצנת|צנצ(\s|$)|מלחי(?:י)?ה|מטחנה|דמררה|(^|\s)חום(\s|$)|בסמטי|יסמין|פרסי|הימל|הימאל|(^|\s)ים(\s|$)|אטלנטי|מעושן|ורוד|מתובל|כמהין|שקדיה|טרטופו|ספריי|תרסיס|במבצע|מארז|שלישי(?:י)?ה|רביעי(?:י)?ה|אומגה|עזים|כבשים|איפור|לפנים|אנטי קאלק|לניקוי|לחיטוי|לרצפ|לאסלה|לרהיטים|לשירותים|לקידוש|שניצל דג|שניצלוני|גן חיות|מתיישן|רזרב/;
// Any of the words found that the list did not ask for (every one counts:
// "אורז פרסי" for "אורז" is Persian rice, though "אורז" was asked).
const NOT_IT_ALL = new RegExp(NOT_IT.source, 'g');
const NOT_BASIC_ALL = new RegExp(NOT_BASIC.source, 'g');
const unasked = (re, name, query) => (String(name || '').match(re) || []).some((m) => !String(query || '').includes(m.trim()));
export const notIt = (name, query) => unasked(NOT_IT_ALL, name, query);
// A product that is not the plain kind of what was asked.
// Plain "שוקולד" (or a brand of it) is the milk chocolate tablet, not dark or
// white (2026-12-16: "שוקולד פרה" was priced as the dark one).
const CHOC_KIND = /מריר|(^|\s)לבן(\s|$)|\d+%/g;
export function notBasic(name, query) {
  // (Bare "שוקולד" is the milk chocolate tablet: not caramel, Jamaica or
  // blondie; 2026-12-18.)
  return unasked(NOT_BASIC_ALL, name, query) || (/^שוקולד/.test(String(query || '').trim()) && unasked(CHOC_KIND, name, query)) || (/^שוקולד( פרה| עלית)?$/.test(String(query || '').trim()) && !/(^|\s)חלב/.test(String(name || ''))) || flavoured(name, query) || special(name, query) || madeFrom(name, query);
}

// ── the automatic choice for one item on the list ──
// The best-matching products first; among them the cheapest (per liter or
// kilo) that the household's kashrut allows. When something matches but
// nothing is confirmed for their kashrut, the cheapest product whose kashrut
// nobody marked yet is priced, marked "unverified" for the person to check
// (one whose name speaks of a certifier they rely on comes first); a product
// known to have another kashrut is picked only when nothing else is there
// ("other"). `strict` (the family asked for verified kashrut only) no longer
// leaves a line without a price (2026-12-20): such lines are priced the same
// way and the screen marks them strongly, "not in your certifiers".
// `pool`: the products that may stand for this item at a chain that does not
// sell the picked one (the same kashrut standing as the pick).
// `name`: the item as the list says it, when `query` is the search term made
// of it ("פילה דג מושט" searched as "פילה מושט"): what it is comes from it.
// Leafy vegetables and herbs, where insects are checked: a mehadrin family
// buys them checked ("מהדרין", "חסלט", "עלה בעלה", "גוש קטיף").
const LEAFY = /^(כרוב|חסה|חסות|פטרוזיליה|כוסברה|שמיר|נענע|סלרי|בצל ירוק|תרד|מנגולד|ברוקולי|כרובית|קייל|רוקט|בזיליקום|כרישה|עלי )/;
// A name that says it is checked or under a mehadrin supervision.
const MEHADRIN = /מהדרין|ללא חרקים|נקי מחרקים|חסלט|עלה בעלה|גוש קטיף|מחפוד|בד["״]?[ץצ]|(^|\s)חלק(\s|$)|גלאט|לנדא|רובין|עדה החרדית|שארית ישראל|חתם סופר|אגודת ישראל/;
// A colour word in a name ("בצל אדום", "כרוב סגול").
const COLOUR = /^(אדומ|אדומה|אדומים|ירוק|ירוקה|ירוקים|צהוב|צהובה|צהובים|כתומ|כתומה|סגול|סגולה|לבנ|לבנה|שחור|שחורה)$/;
export function choose(query, products, pref = 'any', opts = {}) {
  const what = opts.name || query;
  const all = products || [];
  // A family with a Haredi kashrut: leafy vegetables checked for insects
  // and meat under a mehadrin supervision, when the chains sell such, even
  // dearer (2026-12-21, kobi: "כן" to preferring them; his receipt had
  // "כרוב לבן מהדרין" ₪12.90 a kilo and "כרעיים עוף מחפוד" ₪38.90). At a
  // chain that sells none of them, the ordinary one (`wider`), marked so.
  if (!opts.keep && mehadrinItem(what, pref)) {
    const m = all.filter((p) => MEHADRIN.test(p.name || ''));
    if (m.length && m.length < all.length) {
      const c = chooseIn(query, m, pref, opts);
      if (c.pick) return { ...c, wider: chooseIn(query, all, pref, opts) };
    }
  }
  return chooseIn(query, all, pref, opts);
}
const mehadrinItem = (what, pref) => haredi(pref) && (LEAFY.test(plainName(what).trim()) || aisleOf(what) === 'meat');
function chooseIn(query, products, pref = 'any', { keep, strict = false, name = null, usual: asked = null, want = null } = {}) {
  const what = name || query;
  const fresh = isFresh(what);
  // The same for every product: worked out once.
  const qWords = words(query);
  // Asked cooked ("כבד עוף צלוי", "חזה עוף מעושן"): a ready product in a
  // package, not raw meat by the kilo, so neither weighed nor held to the raw
  // kilo price (2026-12-16: roasted liver found nothing).
  const cooked = COOKED.test(what);
  const byWeight = fresh && !cooked && (aisleOf(what) === 'produce' || BY_WEIGHT.test(qWords.join(' ')) || !!produceOf(what));
  // The most a kilo of it may cost (fresh food we know): a dearer product is
  // the wrong one or mislabeled, never a fair price for it.
  const kind = fresh && !cooked ? produceOf(what) : null;
  // (Checked vegetables and mehadrin meat cost more: up to three times the
  // usual most a kilo.)
  const mehadrin = mehadrinItem(what, pref);
  const ceiling = kind ? kind.max * (mehadrin ? 3 : 1) : null;
  // The word it is named for ("בשר בקר טחון": בקר, as the chains name it
  // after the "בשר" label), compared with each product's.
  const lead0 = leadWords(qWords)[0] || qWords[0];
  let scored = products.map((p) => {
    // Another fresh food that starts the same ("תפוח אדמה" for "תפוחים",
    // "בצל ירוק" for "בצל") is not it.
    const other = kind && (produceOf(p.name) || kind).group !== kind.group;
    const made = madeFrom(p.name, query) || (fresh && (processed(p.name, what) || other));
    // Fruit or vegetables in liters are a drink.
    const drink = fresh && (sizeOfProduct(p) || {}).unit === 'l';
    const s0 = made || drink ? (fresh ? 0 : score(query, p) - 0.7) : score(query, p);
    // Fruit and vegetables: what is sold by the kilo, not a small pack.
    const sz = fresh ? sizeOfProduct(p) : null;
    // and only what is named for it first ("תפוחים ירוקים", not "סיידר תפוחים").
    // One sold by the piece or the bunch (a head of garlic, coriander) is
    // fine too; a small pack by weight is not.
    const pack = byWeight && ((sz && !(sz.unit === 'kg' && sz.qty >= 0.9) && !(sz.unit === 'unit' && sz.qty <= 1)) || !hit(lead0, leadWords(words(p.name)).slice(0, 1)));
    // (A pack of fruit or vegetables is left out: no plain one means "sold
    // by weight", not a cake that has apples in its name.)
    const odd = special(p.name, query);
    const b = bestPrice(p);
    // Dearer than it can be: a kilo above the ceiling, or one piece priced
    // like several kilos (a kilo price written as the price of one).
    // (No size: priced as one.)
    const dear = ceiling && b && (sz && sz.unit === 'kg' ? b.perUnit > ceiling : !sz || sz.unit === 'unit' ? b.price > ceiling * Math.max(0.1, kind.g / 1000) * 3 : false);
    return { p, s: pack || dear || (fresh && odd) || notIt(p.name, query) ? 0 : s0 > 0 && odd ? s0 - 0.7 : s0, b, plain: !notBasic(p.name, query) };
  }).filter((x) => x.s > 0 && x.b);
  // No weight asked: a package, not food from the counter priced by the
  // kilo, when packages are sold ("שמנת שום שמיר" is a 225 gram tub, not
  // ₪41 for a kilo from the deli; 2026-12-21 receipt).
  // (Only from the fridge, cheese and the deli: a kilo of salt or rice
  // filed as "1 ק"ג" is a package.)
  if (!byWeight && !askedKg(want) && /^(dairy|deli)$/.test(aisleOf(what)) && scored.some((x) => !looseKg(x.p))) scored = scored.filter((x) => !looseKg(x.p));
  if (!scored.length) return { query, status: fresh && products.length ? 'fresh' : 'none', pick: null, options: [], pool: [] };
  const top = Math.max(...scored.map((x) => x.s));
  // Close matches only (a clearly worse name match is not "the same thing"),
  // and of those the ones most chains sell: what people mean by "לחם" is
  // the bread every supermarket has, not a rare one that is cheap per kilo
  // (or looks cheap because its size in the file is wrong).
  const near = scored.filter((x) => x.s >= top - 0.6);
  const sold = (x) => validOffers(x.p).length;
  const most = Math.max(...near.map(sold));
  // (Not fresh food by weight: each chain sells it under its own code, so
  // the one most chains sell is a pack, not the tomatoes themselves.)
  // What a family means by the bare word, in size: "ביצים" is a tray of 30
  // (2026-12-01, kobi), even where trays are sold at fewer chains.
  // A size the list itself gives ("חלב 3% 1 ליטר", "ביצים" × 12) comes
  // first: it is what they buy (2026-12-17: "1 ליטר" found the 1.5 liter).
  const preset = asked ? [null, asked] : USUAL_SIZE.find(([re]) => re.test(String(what).trim()));
  const isPreset = (x) => { const z = preset && sizeOfProduct(x.p); return !!z && z.unit === preset[1].unit && z.qty === preset[1].qty; };
  const close = most >= 4 && !byWeight ? near.filter((x) => sold(x) >= most * 0.5 || isPreset(x)) : near;
  // Per liter, kilo or unit, only between products sized the same way (eggs
  // per egg are not compared with flour per kilo); the rest by package price,
  // after them.
  const unitOf = (x) => (sizeOfProduct(x.p) || {}).unit || null;
  const tally = new Map();
  for (const x of near) { const u = unitOf(x); if (u) tally.set(u, (tally.get(u) || 0) + 1); }
  const main = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
  // Fresh food is compared by the kilo when any is sold so: a price "per
  // piece" in the files is often a kilo price, and a kilo is what it costs.
  const mainUnit = byWeight && tally.has('kg') ? 'kg' : main ? main[0] : null;
  // The usual package (the size most of the chains' products come in, a
  // liter of milk, a kilo of rice) before a bigger or smaller one, so every
  // chain is compared on the same thing.
  // The size the item says ("קולה 1.5 ליטר", "קמח 1 ק"ג") is the usual one
  // even when no product is exactly that size: a bottle, not a pack of six
  // that is cheaper by the liter. (In the name, or as the amount: "קולה" with
  // "1.5 ליטר".)
  const said = asked || sizeFromName(what) || (want ? sizeFromName(want) : null);
  const usualSize = (() => {
    if (preset && mainUnit === preset[1].unit && close.some(isPreset)) return preset[1].qty;
    // (Not fruit and vegetables by the kilo: "2 ק"ג עגבניות" are two kilos of loose ones.)
    if (said && !byWeight && mainUnit === said.unit && !(said.unit === 'unit' && said.qty <= 1) && close.some((x) => { const z = sizeOfProduct(x.p); return z && z.unit === said.unit && z.qty / said.qty >= 0.8 && z.qty / said.qty <= 1.25; })) return said.qty;
    const w = new Map();
    // (from the plain products, when there are: the usual size of "במבה" is
    // the plain one's, not the flavours').
    // A name ending in a bare count ("מי עדן 0.75 ל' (6)") may be priced as
    // one bottle or as the six: it does not say what the usual size is.
    const plain = close.filter((x) => !flavoured(x.p.name, query) && !/\(\s*\d{1,2}\s*\)\s*$/.test(x.p.name));
    for (const x of plain.length ? plain : close) { const z = sizeOfProduct(x.p); if (z && z.unit === mainUnit) { const k = Math.round(z.qty * 100) / 100; w.set(k, (w.get(k) || 0) + sold(x)); } }
    const all = [...w.entries()].sort((a, b) => b[1] - a[1]);
    // No size more usual than another (each sold once): none is "the usual".
    if (!all.length || (all[1] && all[1][1] === all[0][1])) return null;
    return all[0][0];
  })();
  const usual = (x) => { const z = sizeOfProduct(x.p); if (!z || z.unit !== mainUnit || !usualSize) return false; const r = z.qty / usualSize; return r >= 0.8 && r <= 1.25; };
  // The plain one first, when there really are plain ones (every ice cream
  // has a taste: then the taste does not count).
  const plainCount = close.filter((x) => !flavoured(x.p.name, query)).length;
  const basicCount = close.filter((x) => x.plain).length;
  const singles = !qWords.some((w) => PACK_WORD.test(w) || w === 'מארז') && !(said && said.unit === 'unit' && said.qty > 1) && close.some((x) => !multipack(x.p.name)) && close.some((x) => multipack(x.p.name));
  const byPrice = (a, b) => {
    const af = plainCount >= 2 && flavoured(a.p.name, query), bf = plainCount >= 2 && flavoured(b.p.name, query);
    if (af !== bf) return af ? 1 : -1;
    // (the plain kind before a fancier one: a bag of salt before a jar)
    if (basicCount && a.plain !== b.plain) return a.plain ? -1 : 1;
    // (One package, not a pack of four of it, when the list did not ask for a
    // pack: "שוקולד פרה חלב" is one bar, not "רביעית"; 2026-12-28 receipt.)
    if (singles) { const ap = multipack(a.p.name), bp = multipack(b.p.name); if (ap !== bp) return ap ? 1 : -1; }
    const au = usual(a), bu = usual(b);
    if (au !== bu) return au ? -1 : 1;
    const am = unitOf(a) === mainUnit, bm = unitOf(b) === mainUnit;
    if (am !== bm) return am ? -1 : 1;
    // (At the same price, one with no colour the list did not say: "בצל"
    // is the ordinary yellow onion, not the red one; 2026-12-21 receipt.)
    return (am ? a.b.perUnit - b.b.perUnit || a.b.price - b.b.price : a.b.price - b.b.price) || colourOf(a.p.name) - colourOf(b.p.name);
  };
  const colourOf = (n) => (words(n).some((w) => COLOUR.test(w) && !qWords.includes(w)) ? 1 : 0);
  const ok = close.filter((x) => allowed(x.p, pref)).sort(byPrice);
  const rest = near.filter((x) => !ok.includes(x));
  const options = [...ok, ...rest.filter((x) => allowed(x.p, pref)).sort(byPrice), ...rest.filter((x) => !allowed(x.p, pref)).sort(byPrice)].slice(0, 8).map((x) => x.p);
  // A choice the person made before stays, if it is still a match.
  const kept = keep && near.find((x) => x.p.barcode === keep);
  // What may stand for the pick at a chain that does not sell it: every close
  // name match with the same kashrut standing, also one only a few chains
  // sell (a small chain's own milk is still milk there).
  const okPool = near.filter((x) => allowed(x.p, pref)).map((x) => x.p);
  if (kept) return { query, status: 'chosen', pick: kept.p, options, pool: ok.includes(kept) ? okPool : near.map((x) => x.p) };
  // The plain products of the same kashrut standing: at each chain, the
  // cheapest of them that it sells stands for the item (not one brand
  // everywhere). Only when the pick is plain itself.
  const plainOf = (xs) => (xs[0] && xs[0].plain ? near.filter((x) => x.plain && xs.includes(x)).map((x) => x.p) : null);
  if (ok.length) return { query, status: 'auto', pick: ok[0].p, options, pool: okPool, plain: plainOf([ok[0], ...near.filter((x) => x !== ok[0] && allowed(x.p, pref))]), ...(byWeight ? { byWeight, fresh: kind ? { max: kind.max * (mehadrin ? 3 : 1), g: kind.g, bunch: kind.bunch, pack: kind.pack } : null } : {}) };
  const maybe = close.filter((x) => unknownKashrut(x.p)).map((x) => ({ ...x, h: hintFits(x.p, pref) ? 0 : 1 })).sort((a, b) => a.h - b.h || byPrice(a, b));
  // (Here too the chain's own cheapest plain one stands for a plain pick, of
  // the same standing: nobody marked its kashrut either, and a name that
  // speaks of their certifier only for such a pick. 2026-12-18 receipt:
  // white flour was ₪7.50 at Rami Levy, the chain's own one ₪3.48.)
  const h0 = maybe.length ? maybe[0].h : 1;
  const plainMaybe = maybe.length && maybe[0].plain ? near.filter((x) => x.plain && unknownKashrut(x.p) && (h0 === 1 || hintFits(x.p, pref))).map((x) => x.p) : null;
  if (maybe.length) return { query, status: 'unverified', pick: maybe[0].p, options, pool: near.filter((x) => unknownKashrut(x.p)).map((x) => x.p), plain: plainMaybe, hint: maybe[0].h === 0 };
  // Only products known to have another kashrut: still priced, marked
  // "another kashrut" for the person to see (a list never stays without a
  // price; 2026-12-19). Never one known not to be kosher.
  const other = close.filter((x) => { const c = certOf(x.p); return !c || c.cert !== NOT_KOSHER; }).sort(byPrice);
  if (other.length) return { query, status: 'other', pick: other[0].p, options, pool: other.map((x) => x.p) };
  return { query, status: 'unsure', pick: null, options, pool: [] };
}
// Nobody said what kashrut it has (not "another kashrut", not "not kosher").
function unknownKashrut(p) {
  return !certOf(p) && !levelOf(p);
}
// The name speaks of a certifier the family relies on ("בד״ץ" in the name).
function hintFits(p, pref) {
  const c = certFromText(p.name);
  if (!c) return false;
  if (Array.isArray(pref)) return pref.includes(c);
  return rank(certLevel(c)) >= rank(pref);
}

// What to look for when the list says it in the singular, or as the chains
// do not write it: the chains sell "ביצים", "עגבניות", "לחמניות".
const AS_SOLD = [
  [/^ביצה$/, 'ביצים'], [/^עגבני(?:י)?ה$/, 'עגבניות'], [/^לחמני(?:י)?ה$/, 'לחמניות'], [/^פיתה$/, 'פיתות'],
  [/^נקניקי(?:י)?ה$/, 'נקניקיות'], [/^תפוח$/, 'תפוחים'], [/^תפוח(?:י)? אדמה$/, 'תפוח אדמה'], [/^בננות$/, 'בננה'],
  [/^מלפפונים$/, 'מלפפון'], [/^גזרים$/, 'גזר'], [/^בצלים$/, 'בצל'], [/^חלות$/, 'חלה'], [/^לימונים$/, 'לימון'],
  [/^קוטג['׳]?$/, "קוטג'"], [/^שמנת מתוקה$/, 'שמנת להקצפה'], [/^(שיני|שן|ראש|ראשי) שום$/, 'שום'],
];
// What a family means by the bare word: the price-controlled standard one.
// ("לחם" is the standard bread every chain has, "חלב" the regular 3% milk.)
// Kinds of food people write (and older ready carts wrote), as the product a
// family buys for them, so they get a price: "שתייה קלה" is a bottle of cola,
// "דג לשבת" a tilapia fillet, "סלטים מוכנים" a tub of hummus salad.
const GENERIC = [
  [/^(עוף|עוף לשבת|חלקי עוף|עוף חלקים|נתחי עוף)$/, 'כרעיים עוף'], [/^(דג|דגים|דג לשבת|דגים לשבת)$/, 'פילה אמנון'],
  [/^(סלטים|סלטים מוכנים|סלט מוכן)$/, 'סלט חומוס'], [/^(יין לקידוש|יין קידוש|יין לשבת)$/, 'יין אדום מתוק'], [/^(שתייה|שתיה|שתייה קלה|שתיה קלה|משקה קל|משקאות קלים)$/, 'קולה 1.5 ליטר'],
  [/^(פירות|פירות העונה|פרי)$/, 'תפוחים'], [/^(ירקות|ירקות לסלט)$/, 'עגבניות'],
  [/^(בשר לצלי|בשר לצלייה|בשר לצליה|בשר לשבת)$/, 'צלי כתף'], [/^(עוגה פרווה|עוגה לשבת)$/, 'עוגת שיש'], [/^(מעדנים|מעדן)$/, 'מעדן חלב'],
  // ("חומוס" on a list is the spread, not dry chickpeas; "טוסט" the bread,
  // not a toaster; "סבון" for hands, not for the toilet; minced meat is beef.)
  // (Pineapple in a can is sold as "אננס חתוך במיץ" or "אננס בסירופ".)
  [/^אננס (בקופס[הא]|משומר|בפחית|בשימורים|שימורים)$/, 'אננס במיץ'],
  // (Jelly powder is sold as "ג'לי בטעם פטל", without "אבקת"; with the geresh,
  // or "גלי" also finds ice cream (גלידת) and coconut rolls (גליליות).)
  [/^(אבקת|אבקה להכנת|אבקה ל) ?ג['׳]?לי$/, "ג'לי בטעם"],
  // (Dish soap is "נוזל כלים" at the chains; tinned corn "תירס מתוק".)
  [/^(סבון כלים|סבון לכלים)$/, 'נוזל כלים'], [/^חלב (סויה|שקדים|שיבולת שועל|אורז|קוקוס)$/, 'משקה $1'], [/^תירס (שימורים|בשימורים|בקופסה|קופסה|משומר|בפחית|פחית)$/, 'תירס מתוק'],
  // (White cheese is "גבינה 5% תנובה" at the chains, without "לבנה": "גבינה
  // לבנה 5%" found an olive one at one chain only; the bare word is the 5%
  // cup. Chocolate spread is "ממרח שוקולד". 2026-12-18, round 7.)
  [/^גבינה לבנה (\d+%)$/, 'גבינה $1'], [/^גבינה לבנה$/, 'גבינה 5%'], [/^(שוקולד למריחה|שוקולד ממרח)$/, 'ממרח שוקולד'],
  // (Foil is "רדיד אלומיניום" at the chains, sandwich bags "שקיות אוכל";
  // 2026-12-18, round 8.)
  [/^(נייר כסף|נייר אלומיניום)$/, 'רדיד אלומיניום'], [/^שקיות (ל?סנדוויץ['׳]?|לאוכל)$/, 'שקיות אוכל'],
  // (Labaneh is "לאבנה" at the chains (the bare "לבנה" found a goat one at
  // ₪69 a kilo); vanilla for baking is the vanilla sugar; pickles are
  // "מלפפון חמוץ"; frozen berries "מיקס פירות יער". 2026-12-18, round 9.)
  [/^לבנה$/, 'לאבנה'], [/^וניל$/, 'סוכר וניל'], [/^חמוצים$/, 'מלפפון חמוץ'], [/^פירות יער (קפואים|מוקפאים)$/, 'מיקס פירות יער'],
  [/^חומוס$/, 'סלט חומוס'], [/^(טוסט|לחם לטוסט)$/, 'לחם טוסט'], [/^(סבון|סבון נוזלי)$/, 'סבון ידיים'], [/^(בשר טחון|טחון|בשר|בשר בקר)$/, 'בשר בקר טחון'], [/^(תותים|תות)$/, 'תות שדה'], [/^ריבה$/, 'ריבת תות']
];
// Words people often spell otherwise than the chains do.
const SPELLING = { 'קטשאפ': 'קטשופ', 'קטצ\'ופ': 'קטשופ', 'קאטשופ': 'קטשופ', 'מיונייז': 'מיונז', 'מיונס': 'מיונז', 'דיאודורנט': 'דאודורנט', 'קורנפלייקס': 'קורנפלקס', 'טונא': 'טונה', 'שוקולאד': 'שוקולד', 'ספאגטי': 'ספגטי', 'מינרליים': 'מינרל', 'מינרלים': 'מינרל' };
const BY_DEFAULT = [[/^לחם$/, 'לחם אחיד'], [/^חלב$/, 'חלב 3%']];
// The package a bare word means, when the chains sell several: "ביצים" is a
// tray of 30 (2026-12-01, kobi); "12 ביצים" or "ביצים 12" is as written.
// A cup of cottage or white cheese is the 250 gram one (not the 100 gram
// mini cup that is cheapest as a package).
// (Milk is the liter carton: "חלב" × 3 is not three 2-liter bottles.)
// (Tuna is the 160 gram tin: "טונה" × 4 is four tins, not four packs of
// four; 2026-12-18, round 7.)
const USUAL_SIZE = [[/^ביצים$/, { unit: 'unit', qty: 30 }], [/^חלב( 3%)?$/, { unit: 'l', qty: 1 }], [/^קוטג['׳]?$/, { unit: 'kg', qty: 0.25 }], [/^גבינה (לבנה|\d+%)$/, { unit: 'kg', qty: 0.25 }], [/^טונה( בשמן| במים)?$/, { unit: 'kg', qty: 0.16 }]];
// A chain's name as people know it: some old rows say "Osher Ad (אושר עד)".
export function chainHe(name) {
  const m = /^[A-Za-z][^(]*\(([^)]+)\)\s*$/.exec(String(name || '').trim());
  return m ? m[1].trim() : name;
}
// The item as a product's name would say it: without emoji, bullets or
// numbering an older line may still carry, without a note in brackets
// ("נייר טואלט (גלילים)"), the first of "ליים/לימון", and a kind of food
// as the product a family buys for it ("עוף (חלקים)" → "כרעיים עוף").
export function plainName(name) {
  let n = String(name || '').replace(/\p{Extended_Pictographic}|[\u2600-\u27BF\uFE0F\u200d]/gu, ' ').replace(/^\s*(?:[-–—•*·▪◦●○■□☐✓→>]+\s*|\d{1,2}\s*[.)]\s+)/, '').replace(/[,;.]+\s*$/, '').trim().replace(/\s+/g, ' ');
  const n1 = n.replace(/\s*\([^)]*\)\s*/g, ' ').trim().replace(/\s+/g, ' ');
  if (n1) n = n1;
  const alt = /^(.*?[\u0590-\u05FF]{2,})\s*\/\s*[\u0590-\u05FF]{2,}/.exec(n);
  if (alt) n = alt[1].trim();
  for (const [re, to] of GENERIC) if (re.test(n)) return n.replace(re, to);
  return n;
}
// plainOnly: without the bare-word defaults (a looser search never narrows).
export function searchTerm(name, { plainOnly = false } = {}) {
  // Nuts and seeds as the bins are labeled: "אגוזי מלך" is sold as "אגוז
  // מלך", "גרעיני אבטיח" as "גרעין אבטיח" (and the search finds both).
  // (A word misspelled the way people often write it, as the chains write it.)
  const n = plainName(name).split(' ').map((w) => SPELLING[w] || w).join(' ').replace(/^אגוזי(?=\s)/, 'אגוז').replace(/^גרעיני(?=\s)/, 'גרעין')
    // Cups as the chains write them, either way: "שתיה", "שתייה" or
    // "לשתייה" (the search finds a name with any; 2026-12-17 receipt).
    .replace(/(\S\s)ל?שתי(?:י)?ה(?=\s|$)/, '$1שתי');
  for (const [re, to] of AS_SOLD) if (re.test(n)) return isFresh(to) ? freshTerm(to) : to;
  if (!plainOnly) for (const [re, to] of BY_DEFAULT) if (re.test(n)) return to;
  // Fresh food: each word's base, so the plural finds the single
  // ("עגבניות" finds "עגבניה מגי", sold by the kilo).
  if (isFresh(n)) return freshTerm(n);
  // "חד פעמיות" as the chains write it: "חד פעמי", "חד"פ" (both start "חד").
  return n.replace(/(^|\s)חד[\s-]*פעמי(?:ות|ים|ת)?(?=\s|$)/g, '$1חד').replace(/(^|\s)ח["״]פ(?=\s|$)/g, '$1חד');
}

// A looser search when the item as written finds nothing: without what a
// product's name never says ("לשבת", "שישייה", "1.5 ליטר"), and at last
// without its last word. null when nothing is left to loosen.
export function looser(term) {
  const t = String(term || '');
  let n = t
    .replace(/(^|\s)(לשבת|לחג|לבית|לילדים|לתינוק|לתינוקות|לארוחת\s+\S+|לסעודה|לכיבוד|להבדלה|לקידוש|לצ['׳]ולנט|לחמין|רגיל|רגילה|רגילים|רגילות|מעניין|מעניינת|טעים|טעימה|טובה|כלשהו|כלשהי)(?=\s|$)/g, ' ')
    .replace(/(^|\s)(שישייה|שישיה|מארז|מארזים|חבילה|חבילות|קרטון|זוג|שקית|שקיות|בקבוק|בקבוקים|פחית|פחיות)(?=\s|$)/g, ' ')
    .replace(/(^|\s)\d+(?:[.,]\d+)?\s*(ליטר|ל['׳]|ל|מ"ל|מל|גרם|גר|ג['׳]|ק"ג|קג|קילו|יח['׳]?|יחידות|גלילים)?(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ').trim();
  n = searchTerm(n, { plainOnly: true });
  if (n && n !== t) return n;
  // A colour the chains do not write ("פלפל אדום יבש חריף" is sold as
  // "פלפל חריף יבש"), before the last word.
  const plain = t.split(' ').filter((w) => !/^(אדום|אדומה|ירוק|ירוקה|צהוב|צהובה|כתום|כתומה|סגול|סגולה|לבן|לבנה)$/.test(w));
  if (plain.length >= 2 && plain.length < t.split(' ').length) return plain.join(' ');
  const w = t.split(' ');
  // A brand after the kind of drink ("בירה קרומבאכר"): the brand alone, as
  // the chains name it.
  // (Also a dessert by its brand: "מעדן גמדים" is sold as "מארז גמדים".)
  if (w.length >= 2 && /^(בירה|יין|וודקה|ויסקי|ליקר|מעדן|מעדני)$/.test(w[0])) return w.slice(1).join(' ');
  // A long last word (7 letters and more), as a name cut at 20 letters may
  // end it ("פיקנטיות" is "פיקנטיו" there): its first four letters, before
  // it is dropped.
  const last = w[w.length - 1] || '';
  if (w.length >= 3 && [...last].length >= 7 && !/\d/.test(last)) return [...w.slice(0, -1), [...last].slice(0, 4).join('')].join(' ');
  // A plural the chains write in the single ("יוגורטים" is sold as "יוגורט",
  // "פיתות" as "פיתה"): each long word without its plural ending, and paper
  // as the chains shorten it ("נ.טואלט").
  // (Only one plural word: "עוגיות שוקולדיות" is a kind and its adjective,
  // and the two cut together find nothing better.)
  const isPlural = (w) => w.length >= 5 && /[\u0590-\u05FF](?:ים|ות)$/.test(w);
  const one = t.split(' ').filter(isPlural).length > 1 ? t : t.split(' ').map((w) => (isPlural(w) ? w.slice(0, -2).replace(/יי$/, 'י') : w)).join(' ')
    .replace(/(^|\s)נייר\s+(?=(טואלט|מגבת|סופג)(\s|$))/, '$1');
  if (one !== t && one.split(' ').every((w) => w.length >= 2)) return one;
  return w.length > 2 ? w.slice(0, -1).join(' ') : null;
}

// The whole list at once (20 items or 200): one choice per item.
// (The products found by a looser search are matched to the term that found
// them: "פלפל יבש חריף" for "פלפלים אדומים יבשים חריפים".)
export function chooseAll(items, catalog, pref = 'any', { strict = false } = {}) {
  return items.map((it) => {
    const products = catalog[it.name] || [];
    const term = (products[0] && products[0].by) || searchTerm(it.name);
    const c = { id: it.id, ...choose(term, products, pref, { keep: it.barcode, strict, name: plainName(it.name), usual: usualAsked(it), want: it.qty || null }), query: it.name };
    // Asked by weight ("230 גרם"): the weight is what is bought, whatever
    // package or bin it comes from.
    const kg = askedKg(it.qty);
    if (kg && c.pick && !c.byWeight) c.kg = kg;
    // (a size asked, in the name or the amount: that size, not another)
    if (usualAsked(it) || sizeFromName(String(it.qty || ''))) c.sized = true;
    return c;
  });
}

// The package size an item asks for itself: written in its name ("חלב 3% 1
// ליטר"), or a count of what is sold in trays ("ביצים", 12). Null: none.
function usualAsked(it) {
  const z = sizeFromName(plainName(it.name));
  if (z && z.qty > 0) return z;
  const m = /^(\d{1,2})\s*(יח['׳]?|יחידות)?$/.exec(String(it.qty || '').trim());
  return m && BY_PIECE.test(plainName(it.name)) && Number(m[1]) > 1 ? { unit: 'unit', qty: Number(m[1]) } : null;
}

// The weight a list asks for, in kilos ("230 גרם", "0.5 ק"ג", "חצי קילו"),
// or null when it asks for something else (packs, pieces, liters).
export function askedKg(qtyText) {
  const t = String(qtyText || '').trim().replace(/^חצי\s+/, '0.5 ').replace(/^(קילו|ק"ג)$/, '1 ק"ג');
  const m = /^(\d+(?:[.,]\d+)?)\s*(\S.*)$/.exec(t);
  if (!m) return null;
  const s = size(Number(m[1].replace(',', '.')), m[2].trim());
  return s && s.unit === 'kg' && s.qty > 0 ? s.qty : null;
}

// Chains a family that relies on a Haredi kashrut does not shop at: open on
// Shabbat, or selling non-kosher food too. For such a family they are left
// out of the comparison from the start; it can bring any of them back.
export const SHABBAT_CHAINS = {
  'tiv-taam': 'פתוחה בשבת ומוכרת גם לא כשר'
};
// A Haredi kashrut: a certifier other than the Rabbinate.
export const haredi = (pref) => Array.isArray(pref) && pref.some((c) => c !== 'רבנות' && c !== 'רבנות מהדרין');
// The chains left out for this family (`shown`: the ones it brought back).
export function hiddenChains(pref, shown = []) {
  return haredi(pref) ? Object.keys(SHABBAT_CHAINS).filter((k) => !shown.includes(k)) : [];
}
// The catalog without those chains' prices.
export function withoutChains(catalog, hidden) {
  if (!hidden || !hidden.length) return catalog;
  const out = new Set(hidden);
  // (A chain left out is left out online too.)
  return Object.fromEntries(Object.entries(catalog || {}).map(([n, list]) => [n, (list || []).map((p) => ({ ...p, offers: (p.offers || []).filter((o) => !out.has(baseChain(o.chain))) }))]));
}

// Where the search starts and how far it goes, said plainly: the center of
// the settlement (we know no street), and the distance the family chose.
// How far the family goes: 0 to 10 km, 5 when not said (older saves of up
// to 50 km count as 10, as on the server).
export function reachKm(v) {
  const n = Number(v);
  if (v == null || v === '' || !Number.isFinite(n)) return 5;
  return Math.min(10, Math.max(0, Math.round(n)));
}
// The family's location, rounded to 0.005 degrees (about 500 m), on the
// phone, before it is sent anywhere. Outside Israel: none.
export function roundHome(lat, lon) {
  const r = (x) => Math.round(Number(x) * 200) / 200;
  const a = r(lat), b = r(lon);
  return Number.isFinite(a) && Number.isFinite(b) && a >= 29 && a <= 34 && b >= 34 && b <= 36 ? { lat: a, lon: b } : null;
}
const hasPoint = (x) => !!x && x.lat != null && x.lon != null;
export function areaReach(area) {
  const k = reachKm(area.max_km);
  const from = hasPoint(area) ? 'מהמיקום שלכם' : 'ממרכז ' + area.city;
  const reach = k ? 'מחפשים ' + from + ', עד ' + k + ' ק"מ' : 'מחפשים רק בתוך ' + area.city;
  const n = area.stores.length;
  return reach + ' · ' + (!n ? 'אין סניף של אף רשת' : n === 1 ? 'סניף אחד' : n + ' סניפים');
}
// Why this branch: in the neighborhood they wrote, in their settlement, or
// in a settlement near it (how far, center to center).
// A link that opens Waze with the way to a branch (on a phone, the app
// itself): by its street address and settlement, or its name when the chain
// gave no address.
export function wazeLink(s) {
  if (hasPoint(s)) return 'https://waze.com/ul?ll=' + Number(s.lat) + ',' + Number(s.lon) + '&navigate=yes';
  const street = s.address && !/^(unknown|לא ידוע|0)?$/i.test(String(s.address).trim()) ? s.address : s.name;
  return 'https://waze.com/ul?q=' + encodeURIComponent([street, s.city].filter(Boolean).join(', ')) + '&navigate=yes';
}
// What the distance picker says: how many chains at the chosen distance,
// and how many at the most (10 km) when that is more.
export function reachText(counts, k) {
  if (!counts) return '';
  const n = (x) => (x === 1 ? 'רשת אחת' : x + ' רשתות');
  const at = k ? 'עד ' + k + ' ק"מ: ' + n(counts[k]) : 'ביישוב עצמו: ' + n(counts[0]);
  return at + (counts[10] > counts[k] ? ' (עד 10 ק"מ: ' + n(counts[10]) + ')' : '') + '.';
}
export function storeWhy(s) {
  const dist = String(s.km).replace(/\.0$/, '') + ' ק"מ';
  // From the family's location, a branch in their settlement has a distance too.
  if (s.kind === 'hood') return 'בשכונה שלכם' + (Number(s.km) > 0 ? ', ' + dist : '');
  if (s.kind === 'city') return 'ביישוב שלכם' + (Number(s.km) > 0 ? ', ' + dist : '');
  // A branch in no settlement (at a junction, say) shows its distance only.
  return s.city ? s.city + ', ' + dist : dist;
}
// With the family's area set: only the chains with a branch near it, at
// that branch's price (the server already put it in). A product no branch
// nearby sells keeps no price.
//   on: the family chose an area; stores: its nearby branches (one per chain).
// A chain with no branch near them is not compared at all, even when that
// leaves nothing: a far branch is not a price they can pay.
export function nearby(catalog, on, stores = null) {
  if (!on) return catalog;
  const near = stores ? new Set(stores.map((s) => s.chain)) : null;
  // (A chain's online shop delivers: it is not a branch near or far.)
  return Object.fromEntries(Object.entries(catalog || {}).map(([n, list]) => [n, (list || []).map((p) => ({ ...p, offers: (p.offers || []).filter((o) => isOnlineChain(o.chain) || (near ? near.has(o.chain) : o.local)) }))]));
}

// Another product that can stand for the picked one at a chain: the same
// kind of size, from 80% to 125% of it (a 1 liter milk for a 1 liter milk,
// not a 200 ml one). Products with no size stand only for each other. The
// price is counted for the picked size, so a bigger package is not "dearer".
// `loose`: from half to twice the size, when a chain has nothing closer (a
// 500 gram rice for a 1 kilo one is still rice there, counted per kilo).
// `loose` 'any': any size up to ten times bigger or smaller, the last resort
// before "missing" (2026-12-01, kobi: offer a 570 gram tomato paste where no
// 100 gram one is sold, and say it is another size).
export function equivalent(pick, other, loose = false) {
  const a = sizeOfProduct(pick), b = sizeOfProduct(other);
  if (!a && !b) return 1;
  if (!a || !b || a.unit !== b.unit) return 0;
  const r = a.qty / b.qty;
  if (loose === 'any') return r >= 0.1 && r <= 10 ? r : 0;
  return loose ? (r >= 0.5 && r <= 2 ? r : 0) : r >= 0.8 && r <= 1.25 ? r : 0;
}
// Not about the same size (outside 80% to 125%): shown as "another size".
const otherSize = (pick, p) => {
  const a = sizeOfProduct(pick), b = sizeOfProduct(p);
  if (!a || !b || a.unit !== b.unit) return false;
  const r = a.qty / b.qty;
  return r < 0.8 || r > 1.25;
};
const offerAt = (p, chain) => validOffers(p).find((o) => o.chain === chain);
// Fresh food: a chain's price above what it can cost (a kilo dearer than the
// ceiling, one piece priced like several kilos) is a mistake in its file.
function tooDear(c, p, o) {
  const f = c.fresh;
  if (!f || !o) return false;
  const z = sizeOfProduct(p);
  // (A bunch is a bunch, whatever weight a file gives it.)
  if (z && z.unit === 'kg' && !f.bunch) return o.price / z.qty > f.max;
  return o.price > f.max * Math.max(0.1, f.g / 1000) * 3;
}
// Many chains write a price per kilo on fresh food they mark "per unit"
// ("בצל", "יחידה", ₪6.90). Such a product, named plainly, is counted by the
// kilo when its price is nearer the kilo price of the same food elsewhere
// than the price of one piece.
const PACKED = /ארוז|מארז|שרוול|רשת|שקית|סלסל|מגש|קופס|זוג|יח['׳]?\s*\d|\d/;
function perKiloAfterAll(c, p, o) {
  const f = c.fresh;
  const z = sizeOfProduct(p);
  if (!f || f.bunch || f.pack || (z && (z.unit !== 'unit' || z.qty > 1)) || PACKED.test(p.name || '') || words(p.name).length > words(c.query || c.pick.name).length + 3) return null;
  const kg = [c.pick, ...(c.pool || [])].map((x) => ({ x, z: sizeOfProduct(x) })).filter((y) => y.z && y.z.unit === 'kg').flatMap((y) => validOffers(y.x).map((v) => v.price / y.z.qty)).sort((a, b) => a - b);
  // (No kilo price of it anywhere: about what a kilo of it usually costs.)
  const K = kg.length ? kg[Math.floor(kg.length / 2)] : f.max / 2.5;
  const piece = (K * f.g) / 1000;
  return Math.abs(Math.log(o.price / K)) < Math.abs(Math.log(o.price / piece)) ? K : null;
}

// What `kg` kilos cost at a price a kilo. A deal on one ("49.90 instead of
// 59.90", need 1) is a lower price a kilo, for every kilo up to its limit; a
// deal of two or more is for pieces, and does not count for kilos.
// (2026-12-16: a receipt had Nile perch at the ₪49.90 deal, the list ₪59.90.)
export function perKiloCost(o, kg, now = new Date(), clubs = null) {
  const deals = ((o && o.promos) || []).filter((p) => (p.need || 1) <= 1);
  const d = promoCost({ ...o, promos: deals }, 1, now, clubs);
  const price = Number(o.price) || 0;
  const r2 = (n) => Math.round(n * 100) / 100;
  if (!d.promo) return { cost: r2(price * kg), promo: null, saved: 0, other: d.other };
  const inDeal = d.promo.max_qty > 0 ? Math.min(kg, d.promo.max_qty) : kg;
  const cost = r2(inDeal * d.promo.unit_price + (kg - inDeal) * price);
  return { cost, promo: d.promo, saved: r2(price * kg - cost), other: d.other };
}

// One of the two has no size in the chains' files ("נרות שבת מס 4" with no
// weight, for one of 180 grams): at a chain with nothing closer, it stands
// for the pick when it costs from half to twice what the pick usually does
// (2026-11-30: Rami Levy had "no Shabbat candles").
// Only the same product named shorter or longer: each word of one (but
// numbers) is in the other's name.
export function unsizedLike(pick, p, chain) {
  if (!!sizeOfProduct(pick) === !!sizeOfProduct(p)) return 0;
  const a = words(pick.name).filter((w) => !/\d/.test(w)), b = words(p.name).filter((w) => !/\d/.test(w));
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (!short.length || !short.every((w) => long.includes(w))) return 0;
  const o = offerAt(p, chain), t = typicalPrice(pick);
  return o && t && o.price >= t * 0.5 && o.price <= t * 2 ? 1 : 0;
}

// Its name is only the words asked, its maker's and a count ("8 יח").
const COUNT_WORD = /^(יח|יחידות|יחידה|יח׳)$/;
function onlyCount(p, asked) {
  const mk = words(p.maker || '');
  return words(p.name).every((w) => /\d/.test(w) || COUNT_WORD.test(w) || mk.includes(w) || asked.some((q) => w === q || w.startsWith(q)));
}
function unsizedPlain(c, p, chain) {
  const a = sizeOfProduct(c.pick), z = sizeOfProduct(p);
  // (A pack of many, "100 כוסות", too: a chain's cups filed as "1 unit"
  // stand for it at about its price; not one piece, an egg for a tray.)
  if (!a || (a.unit === 'unit' && a.qty < 10)) return 0;
  const nw = words(p.name);
  const asked = words(searchTerm(c.query, { plainOnly: true })).filter((w) => !/\d/.test(w));
  if (!asked.every((w) => hit(w, nw))) return 0;
  // (Nor a count against a weight, unless its name says nothing but what was
  // asked, its maker and how many: Rami Levy's own "קרמבו מוקה ריאו 8 יח"
  // for Strauss's 200 gram one, not "סוכר וניל 10 יח" for a kilo of sugar.
  // 2026-12-22: its names are cut at 20 letters, and lost "שמיניית".)
  if (z && !(z.unit === 'unit' && z.qty <= 1) && (z.unit !== 'unit' || a.unit === 'unit' || !onlyCount(p, asked))) return 0;
  const o = offerAt(p, chain), t = typicalPrice(c.pick);
  return o && t && o.price >= t * 0.5 && o.price <= t * 1.5 ? 1 : 0;
}

// The cheapest plain product of the item a chain sells, from 80% to 125% of
// the picked size, counted for the picked size (a 700 gram ketchup for a 750
// gram one costs 750/700 of its price). null when the chain sells none.
// A pack of k of the picked size (k from 2 to 12, within 10%, or 15% when
// its name says it is a pack: four 140 gram tins for a 160 gram one), when at
// least k are asked: 0 otherwise.
function timesPick(pick, p, q) {
  const a = sizeOfProduct(pick), b = sizeOfProduct(p);
  if (!a || !b || a.unit !== b.unit || a.unit === 'unit' || !(a.qty > 0)) return 0;
  const x = b.qty / a.qty, k = Math.round(x);
  // (a name that says it is a pack may be a little off: four tins of 140)
  const tol = /\d\s*[*xX×]\s*\d|רביעי|שישי|שלישי|מארז/.test(p.name || '') ? 0.15 : 0.1;
  return k >= 2 && k <= 12 && k <= q && Math.abs(x - k) <= k * tol ? k : 0;
}
function cheapestPlain(c, chain, q, now, clubs) {
  if (!c.plain || !c.plain.length) return null;
  let best = null;
  for (const p of c.plain) {
    // (A chain that files its own as "1 unit", no size: the same plain kind
    // stands for it when every word asked is in its name and it costs about
    // what the pick does; 2026-12-17: Rami Levy's own red grape juice.)
    // (and the same product named shorter or longer, one of the two with no
    // size: Rami Levy's "שמיניית קרמבו וניל ריאו" for "קרמבו 1/8 וניל")
    const r = p === c.pick || p.barcode === c.pick.barcode ? 1 : equivalent(c.pick, p) || unsizedPlain(c, p, chain) || unsizedLike(c.pick, p, chain);
    // (Several of the item, and a pack of that many of it: four tins of tuna
    // are one pack of four where a chain sells mostly those; 2026-12-18,
    // round 7: four single tins at ₪15.50 for a ₪25.90 four-pack.)
    const k = r ? 0 : timesPick(c.pick, p, q);
    const po = (r || k) && offerAt(p, chain);
    if (!po || tooDear(c, p, po)) continue;
    const d = k ? promoCost(po, Math.ceil(q / k - 0.001), now, clubs) : promoCost(po, q, now, clubs);
    const per = k ? d.cost / q : (d.cost / q) * r;
    // (Five times what the pick costs is another product, not its plain
    // stand-in: a ₪99.90 aged wine for kiddush wine; 2026-12-18.)
    const t = typicalPrice(c.pick);
    if (t > 0 && per > t * 5) continue;
    if (!best || per < best.per - 0.005 || (Math.abs(per - best.per) <= 0.005 && p === c.pick)) best = { product: p, paid: po.price, d, per };
  }
  // No size asked ("מיונז", "נוזל רצפות"): one package of the chain's own
  // plain one in another size (60% to 80%, or 1.5 to 2.5 times the picked one), when it is
  // cheaper by the kilo or liter and costs less in all. It is what one buys
  // there. 2026-12-21
  // receipt: 4 liters of floor cleaner at ₪10.90, not 2 liters at ₪29.90;
  // 500 grams of mayonnaise at ₪9.90, not 789 grams at ₪22.90.
  const a = best && !c.sized && !c.kg && sizeOfProduct(c.pick);
  if (a && a.unit !== 'unit' && a.qty > 0) {
    const t = typicalPrice(c.pick), bar = best.per, barKilo = bar / a.qty;
    for (const p of c.plain) {
      if (p === c.pick || p.barcode === c.pick.barcode) continue;
      const z = sizeOfProduct(p);
      if (!z || z.unit !== a.unit || !(z.qty > 0)) continue;
      const x = z.qty / a.qty;
      // (a bigger one only from one and a half times: a 125 gram cup of
      // jelly is not an 85 gram packet of jelly powder)
      if (x < 0.6 || x > 2.5 || (x >= 0.8 && x < 1.5)) continue;
      const po = offerAt(p, chain);
      if (!po || tooDear(c, p, po)) continue;
      const d = promoCost(po, q, now, clubs);
      const per = d.cost / q;
      if (t > 0 && per > t * 5) continue;
      // (cheaper by the kilo, and in all: a bigger one for less)
      if (per / z.qty < barKilo - 0.005 && per < bar - 0.005 && per < best.per - 0.005) best = { product: p, paid: po.price, d, per };
    }
  }
  return best;
}

// The weight asked of a product (c.kg) at a chain: of the same plain kind
// (or, when the pick is not plain, the close matches), the cheapest way to
// buy it there, a kilo price times the weight or whole packs.
function weighedCost(c, chain, qtyOf, now, clubs) {
  const plain = c.plain && c.plain.length ? weighedFrom(c.plain, c, chain, qtyOf, now, clubs) : null;
  // (No plain one at this chain: the close matches, as a pick that is not
  // plain has. 2026-12-18, Osher Ad receipt: 1.666 kilos of asado were
  // "missing" there, its asado is "עם עצם", not the plain kind picked.)
  return plain || weighedFrom([c.pick, ...(c.pool || [])], c, chain, qtyOf, now, clubs);
}
function weighedFrom(list, c, chain, qtyOf, now, clubs) {
  let best = null;
  for (const p of new Set(list)) {
    const po = offerAt(p, chain);
    if (!po || tooDear(c, p, po)) continue;
    const n = qtyOf({ ...c, pick: p });
    const z = sizeOfProduct(p);
    // (Meat or fish filed as "1 יחידה" or with no size, priced by the kilo:
    // the weight times its price, as count() reads it.)
    const perKg = (!z || (z.unit === 'unit' && z.qty <= 1)) && !sizeFromName(p.name || '') && (isFresh(c.query || '') || isFresh(p.name || ''));
    // (only what is sold by weight: a pack with no weight is not "230 grams")
    if (((!z || z.unit !== 'kg') && !perKg) || !(n > 0)) continue;
    const d = perKg || kiloPriced(p, c.query) ? perKiloCost(po, n, now, clubs) : promoCost(po, n, now, clubs);
    if (!best || d.cost < best.d.cost - 0.005 || (Math.abs(d.cost - best.d.cost) <= 0.005 && p === c.pick)) best = { product: p, paid: po.price, d };
  }
  return best;
}

// What the list costs at each chain, cheapest chain first. At a chain that
// does not sell the exact product picked, the cheapest equivalent product it
// does sell is counted (a "swap", shown as such), so a chain is not left out
// for selling milk under another barcode. Only what has nothing equivalent
// counts as missing. Each row has its lines: what to buy there and for how much.
// A chain's deal is counted by our deals policy (promos.js): only one anyone
// gets, on today, with enough on the list; any other is kept on the line to
// show. `saved`: what the counted deals take off the chain's total.
export function basket(choices, qtyOf = () => 1, now = new Date(), clubs = null) {
  const picks = choices.filter((c) => c.pick);
  const chains = new Map();
  const stores = new Map();
  for (const c of picks) for (const p of [c.pick, ...(c.pool || []), ...(c.wider && c.wider.pick ? [c.wider.pick, ...(c.wider.pool || [])] : [])]) for (const o of validOffers(p)) {
    if (o.price > 0 && !chains.has(o.chain)) chains.set(o.chain, o.chain_name || o.chain);
    if (o.store && !stores.has(o.chain)) stores.set(o.chain, o.store);
  }
  const rowAt = ([chain, name], clubs) => {
    let total = 0, missing = 0, swaps = 0, sizes = 0, gap = 0, saved = 0;
    const lines = [];
    const plainOnes = new Set();
    for (const c0 of picks) {
      // (a mehadrin pick no product of which is sold here: the ordinary one)
      const c = c0.wider && c0.wider.pick && ![c0.pick, ...(c0.pool || []), ...(c0.plain || [])].some((p) => offerAt(p, chain)) ? { ...c0.wider, id: c0.id, query: c0.query, ...(c0.kg ? { kg: c0.kg } : {}), ...(c0.sized ? { sized: true } : {}), notMehadrin: true } : c0;
      if (c !== c0) plainOnes.add(c.id);
      const q = qtyOf(c);
      const o0 = offerAt(c.pick, chain);
      const o = o0 && !tooDear(c, c.pick, o0) ? o0 : null;
      // (Fresh food sold by the kilo: a deal on one kilo is a lower price a
      // kilo, for any weight up to its limit; 2026-12-17 receipt: tomatoes
      // at the ₪4.90 deal, 848 grams.)
      // (Fresh food: the kilos needed, asked as if the pick were sold loose.)
      const kgNeed = c.byWeight ? qtyOf({ ...c, pick: { name: c.pick.name, qty: 1, unit: 'קילוגרם', offers: [] } }) : 0;
      // Asked plainly ("שמן זית", no brand, not chosen by hand): the
      // chain's own cheapest plain one of about the same size, whichever
      // brand it is. Not "a similar product": it is what was asked for.
      // Asked by weight, not fresh produce (nuts, spices, sweets from the
      // bin): what that weight costs at the chain, from the bin by the kilo
      // or in packs, whichever is cheaper (2026-12-17: 230 grams of gummies
      // were ₪90, as packs, for ₪10.35 from the bin).
      const byKg = c.kg && !c.byWeight && weighedCost(c, chain, qtyOf, now, clubs);
      if (byKg) {
        total += byKg.d.cost; saved += byKg.d.saved;
        lines.push({ id: c.id, product: byKg.product, price: byKg.paid, cost: byKg.d.cost, promo: byKg.d.promo, other: byKg.d.other, swap: false, ...(byKg.product !== c.pick ? { cheaper: true } : {}) });
        continue;
      }
      const cheap = !c.byWeight && (c.status === 'auto' || c.status === 'unverified' || c.status === 'other') && cheapestPlain(c, chain, q, now, clubs);
      if (cheap) {
        // (counted for the picked size, as a swap is)
        const counted = Math.round(cheap.per * 100) / 100 * q;
        total += counted; saved += cheap.d.saved;
        lines.push({ id: c.id, product: cheap.product, price: cheap.paid, cost: cheap.d.cost, counted, promo: cheap.d.promo, other: cheap.d.other, swap: false, ...(cheap.product !== c.pick ? { cheaper: true } : {}) });
        continue;
      }
      if (o) {
        const d = c.byWeight && perKiloAfterAll(c, c.pick, o) ? perKiloCost(o, kgNeed, now, clubs) : c.byWeight && looseKg(c.pick) ? perKiloCost(o, q, now, clubs) : promoCost(o, q, now, clubs);
        total += d.cost; saved += d.saved;
        lines.push({ id: c.id, product: c.pick, price: o.price, cost: d.cost, counted: d.cost, promo: d.promo, other: d.other, swap: false });
        continue;
      }
      let best = null;
      // Fresh food is counted for what is needed of the product itself (its
      // own size: 600 grams of a salmon sold by the kilo is 0.6 of its price).
      const own = (p, po) => {
        const n = qtyOf({ ...c, pick: p });
        // (A deal a kilo, "עגבניה ב-4.90", is for 850 grams too: the price
        // a kilo is lower, not "buy one kilo".)
        const d = perKiloAfterAll(c, p, po) ? perKiloCost(po, kgNeed, now, clubs) : looseKg(p) ? perKiloCost(po, n, now, clubs) : promoCost(po, n, now, clubs);
        return { product: p, price: Math.round((d.cost / q) * 100) / 100, paid: po.price, d };
      };
      // (the plain ones first: a jar of salt only where no bag is sold, or
      // where it costs under two thirds of the plain one)
      const swapFrom = (list) => {
        let found = null;
        for (const loose of c.byWeight ? [false, true] : [false, true, 'any']) {
          for (const p of list) {
            if (p.barcode === c.pick.barcode) continue;
            // (another size only of the plain kind: almond flour is not
            // "flour" in another size)
            // and every word asked is in its name: make-up wipes are not
            // "wet wipes")
            if (loose === 'any' && (notBasic(p.name, c.query) || !words(c.query).every((w) => hit(w, words(p.name))))) continue;
            const r = equivalent(c.pick, p, loose) || (loose === true && !c.byWeight && unsizedLike(c.pick, p, chain));
            const po = r && offerAt(p, chain);
            if (!po || tooDear(c, p, po)) continue;
            let o;
            if (c.byWeight) o = own(p, po);
            else {
              // Counted for the picked size (a bigger package is not "dearer").
              const d = promoCost(po, q, now, clubs);
              o = { product: p, price: Math.round((d.cost / q) * r * 100) / 100, paid: po.price, d };
              // (five times the pick's price is another product: a ₪119.90
              // aged wine does not stand for kiddush wine; 2026-12-18)
              const t = typicalPrice(c.pick);
              if (t > 0 && o.price > t * 5) continue;
            }
            if (!found || o.price < found.price) found = o;
          }
          if (found) break;
        }
        if (found && !c.byWeight && otherSize(c.pick, found.product)) found.otherSize = true;
        return found;
      };
      const plainSwap = c.plain && c.plain.length ? swapFrom(c.plain) : null;
      const anySwap = swapFrom(c.pool || []);
      best = plainSwap && !(anySwap && anySwap.price < plainSwap.price * (2 / 3)) ? plainSwap : anySwap;
      // Fresh food sold otherwise at this chain (by the piece where the pick
      // is by the kilo, or the other way round). Not a pack by weight: a 3
      // kilo bag is not "3 carrots".
      if (!best && c.byWeight) {
        for (const p of c.pool || []) {
          const po = p.barcode !== c.pick.barcode && offerAt(p, chain);
          const z = sizeOfProduct(p);
          if (!po || tooDear(c, p, po) || (z && z.unit !== 'unit' && !looseKg(p))) continue;
          const o = own(p, po);
          if (!best || o.price < best.price) best = o;
        }
      }
      if (best) {
        total += best.price * q; swaps++; if (best.otherSize) sizes++; saved += best.d.saved;
        lines.push({ id: c.id, product: best.product, price: best.paid, cost: best.d.cost, counted: best.price * q, promo: best.d.promo, other: best.d.other, swap: true, ...(best.otherSize ? { otherSize: true } : {}) });
      } else { missing++; gap += typicalPrice(c.pick) * q; lines.push({ id: c.id, product: null, price: null, swap: false }); }
    }
    for (const l of lines) if (l.product && plainOnes.has(l.id)) l.notMehadrin = true;
    // One deal on several products ("6 ב-20" on any of the chain's snacks):
    // two of each of three kinds is six, as the till counts it (2026-12-16
    // receipt). Lines whose deal has the same words, count and price.
    const groups = new Map();
    for (const l of lines) {
      const p = l.promo || (l.other && l.other.why === 'more' ? l.other.promo : null);
      if (!l.product || !p || !((p.need || 1) > 1) || !p.text) continue;
      const k = [p.text, p.need, p.unit_price].join('|');
      if (!groups.has(k)) groups.set(k, { p, ls: [] });
      groups.get(k).ls.push(l);
    }
    for (const { p, ls: all } of groups.values()) {
      // (pieces only: a deal on pieces is not for a weight)
      const ls = all.map((l) => ({ l, n: qtyOf(picks.find((c) => c.id === l.id)) })).filter((x) => Number.isInteger(x.n) && x.n > 0);
      if (ls.length < 2) continue;
      const units = ls.flatMap((x) => Array(x.n).fill(x.l.price));
      const cap = p.max_qty > 0 ? Math.min(units.length, p.max_qty) : units.length;
      const inDeal = Math.floor(cap / p.need) * p.need;
      if (!inDeal) continue;
      // (the dearer ones in the deal, as a till does)
      units.sort((a, b) => b - a);
      const cost = Math.round((inDeal * p.unit_price + units.slice(inDeal).reduce((a, b) => a + b, 0)) * 100) / 100;
      const was = ls.reduce((a, x) => a + (x.l.cost || 0), 0);
      if (cost >= was - 0.005) continue;
      const each = cost / was;
      for (const { l } of ls) { l.cost = Math.round(l.cost * each * 100) / 100; l.promo = p; l.other = null; l.together = ls.length; }
      total += cost - was; saved += was - cost;
    }
    // An online shop: its delivery is part of what the list costs there.
    const delivery = deliveryOf(chain, total);
    if (delivery && lines.some((l) => l.product)) total += delivery.fee;
    return { chain, name, store: stores.get(chain) || null, total: Math.round(total * 100) / 100, missing, swaps, ...(sizes ? { sizes } : {}), lines,
      ...(delivery ? { delivery } : {}),
      saved: Math.round(saved * 100) / 100,
      // About what the missing products add, at their usual price elsewhere.
      gap: Math.round(gap * 100) / 100,
      // The whole list there, the missing products at about their usual price:
      // the number chains are compared by.
      fair: Math.round((total + gap) * 100) / 100 };
  };
  // A deal with a minimum purchase ("בקנייה מעל ₪75") counts when the list
  // there comes to that much without it: counted again with that sum.
  const rows = [...chains.entries()].map((e) => {
    const r = rowAt(e, clubs);
    const minBuy = r.lines.some((l) => l.product && ((offerAt(l.product, e[0]) || {}).promos || []).some((p) => p.min_buy > 0));
    if (!minBuy) return r;
    const spend = r.total - (r.delivery && r.lines.some((l) => l.product) ? r.delivery.fee : 0);
    const r2 = rowAt(e, Object.assign(new Set(clubs || []), { spend }));
    return r2.total < r.total ? r2 : r;
  });
  // Cheapest for the whole list first. A missing product is a guess and a
  // second trip, so each one makes the chain count 3% dearer: a chain with
  // everything wins over one about as cheap that lacks something. A chain
  // missing more than a third of the list goes after the others.
  const far = (r) => r.missing * 3 > picks.length;
  const rank = (r) => r.fair * (1 + 0.03 * r.missing);
  return rows.sort((a, b) => far(a) - far(b) || rank(a) - rank(b) || a.missing - b.missing);
}

// Out of the box: the list split between two chains. Many families pass two
// supermarkets anyway; each item is bought where it is cheaper of the two.
// Only worth saying when it saves at least `min` shekels (and 4%) against the
// cheapest single chain, and leaves out no more than it does. Chains with a
// note (once a week, a fuel station shop) are not suggested.
//   → { a, b, total, saved, atB: [item ids bought at b] } or null.
export function twoChains(rows, { min = 15, top = 6 } = {}) {
  const best = rows[0];
  if (!best) return null;
  const pool = rows.filter((r) => !chainNote(r.chain)).slice(0, top);
  // What the line adds to the chain's total: for another size, counted for
  // the size asked (half a kilo of rice at ₪5 is ₪10 a kilo, not cheaper
  // than a kilo at ₪12), so the split compares the same amounts.
  const costOf = (r, id) => { const l = r.lines.find((x) => x.id === id); if (!l || !l.product) return null; const v = l.counted != null ? l.counted : l.cost; return v != null ? v : null; };
  let out = null;
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    const a = pool[i], b = pool[j];
    let total = 0, missing = 0;
    const atB = [];
    for (const l of a.lines) {
      const x = costOf(a, l.id), y = costOf(b, l.id);
      if (x == null && y == null) { missing++; continue; }
      if (x == null || (y != null && y < x)) { total += y; atB.push(l.id); } else total += x;
    }
    total = Math.round(total * 100) / 100;
    if (missing > best.missing || !atB.length || atB.length === a.lines.length) continue;
    const saved = Math.round((best.total - total) * 100) / 100;
    if (saved >= min && saved >= best.total * 0.04 && (!out || saved > out.saved)) out = { a, b, total, saved, atB };
  }
  return out;
}

// The list to take to one chain, as text to send to whoever goes shopping:
// each item, the product to take there and what it costs, and what that
// chain does not have.
//   row: a chain's row from basket(); items: [{ id, name, qty }].
export function chainListText(row, items) {
  const money = (n) => '₪' + (Math.round(n * 100) / 100).toFixed(2);
  const lines = [];
  const missing = [];
  // What has no price (fresh food by weight, what was not found) is still
  // to buy: the one who goes shopping gets the whole list.
  const unpriced = [];
  for (const it of items) {
    const l = row.lines.find((x) => x.id === it.id);
    if (!l) { unpriced.push('☐ ' + it.name + (it.qty ? ' ' + it.qty : '')); continue; }
    if (!l.product) { missing.push(it.name); continue; }
    const z = sizeText(sizeOfProduct(l.product));
    lines.push('☐ ' + it.name + (it.qty ? ' ' + it.qty : '') + ': ' + l.product.name + (z && !l.product.name.includes(z) ? ' ' + z : '') + ' · ' + money(l.cost != null ? l.cost : l.price) + (l.promo ? ' (במבצע)' : '') + (l.otherSize ? ' (גודל אחר)' : ''));
  }
  return ['רשימה לקנייה ב' + row.name + (row.store ? ' (' + row.store + ')' : '') + ': בערך ' + money(row.total) + (row.delivery ? ' (כולל משלוח ' + money(row.delivery.fee) + ')' : ''), '', ...lines,
    ...(unpriced.length ? ['', 'ועוד, בלי מחיר בהשוואה (טרי במשקל או לא נמצא):', ...unpriced] : []),
    ...(missing.length ? ['', 'אין ב' + row.name + ': ' + missing.join(', ')] : []), '', 'מ"התקציב שלנו"'].join('\n');
}

// Chains that do not sell every day: shown with what to know, and when one
// of them is the cheapest, the cheapest of the always-open chains too.
export const CHAIN_NOTES = {
  'mishnat-yosef': { short: 'מכירה פעם בשבוע', text: 'משנת יוסף מוכרת במוקדי מכירה פעם בשבוע, ולא בחנות שפתוחה כל יום. המחיר הוא של יום המכירה.', url: 'https://mishnatyosef.org/', alt: 'בחנות שפתוחה כל יום' },
  // Convenience stores at fuel stations: for a small top-up, not the big shopping.
  'yellow': { icon: 'pin', short: 'חנות בתחנת דלק', text: 'יילו היא חנות נוחות בתחנת דלק: טובה לקנייה קטנה, פחות לקנייה הגדולה.', alt: 'בסופרמרקט' },
  'dor-alon': { icon: 'pin', short: 'חנות בתחנת דלק', text: 'דור אלון היא חנויות נוחות בתחנות דלק: טובות לקנייה קטנה, פחות לקנייה הגדולה.', alt: 'בסופרמרקט' }
};
// A chain's online shop ("rami-levy-online"): a price of its own, by delivery.
export const isOnlineChain = (chain) => /-online$/.test(String(chain || ''));
export const baseChain = (chain) => String(chain || '').replace(/-online$/, '');
// Delivery from a chain's online shop, by the chain's own terms (its fee and
// its smallest order, in chainShops.js); a fee we could not confirm is said
// as "about". `subtotal`: the list there before delivery.
export const deliveryOf = (chain, subtotal = 0) => (isOnlineChain(chain) ? deliveryFor(chain, subtotal) : null);
const feeText = (d) => (d.sure ? '' : 'בערך ') + '₪' + d.fee.toFixed(2);
export const chainNote = (chain) => {
  if (CHAIN_NOTES[chain]) return CHAIN_NOTES[chain];
  if (!isOnlineChain(chain)) return null;
  const d = deliveryOf(chain);
  return { icon: 'cart', short: 'אונליין · כולל משלוח', alt: 'בחנות',
    text: 'זה המחיר באתר ההזמנות של הרשת, כולל משלוח של ' + feeText(d) + (d.sure ? '' : ' (לא אימתנו את המחיר ברשת הזו)') + '.' + (d.min ? ' מינימום להזמנה: ₪' + d.min + '.' : ' ייתכן סכום מינימום להזמנה.') + (d.note ? ' ' + d.note + '.' : '') };
};
// The cheapest chain that is open every day, when the cheapest is not.
export function bestAlways(rows) {
  if (!rows.length || !chainNote(rows[0].chain)) return null;
  return rows.find((r) => !chainNote(r.chain) && r.missing === rows[0].missing) || rows.find((r) => !chainNote(r.chain)) || null;
}

// What the cheapest chain saves against the dearest of the chains that have
// everything (or the same number missing): the saving in shekels, 0 when
// there is nothing to compare.
// Against the middle of the chains with as much of the list (not the dearest:
// a fuel station shop or a dear online shop would make it look bigger than
// what a family really saves by choosing).
export function saving(rows) {
  const full = rows.filter((r) => r.missing === (rows[0] ? rows[0].missing : 0));
  if (full.length < 3) return full.length === 2 ? Math.round((full[1].total - full[0].total) * 100) / 100 : 0;
  const totals = full.map((r) => r.total).sort((a, b) => a - b);
  const mid = totals.length % 2 ? totals[(totals.length - 1) / 2] : (totals[totals.length / 2 - 1] + totals[totals.length / 2]) / 2;
  return Math.max(0, Math.round((mid - full[0].total) * 100) / 100);
}

// How many packages a list line asks for: "×2" → 2, "3 יח'" or "2 חבילות"
// → that many; "2 ליטר" of a liter carton → 2, "1.5 ק"ג" of a 500 gram
// pack → 3 (with the product picked, so its size is known); else 1.
const PIECES = /^(יח'?|יחידות|יחידה|גביעים|גביע|מארזים|מארז|צנצנות|צנצנת|קרטונים|קרטון|חבילות|חבילה|בקבוקים|בקבוק|שקיות|שקית|קופסאות|קופסה|פחיות|פחית|אריזות|אריזה|מגשים|מגש|תבניות|תבנית)$/;
// A pack written as a word: a six-pack of single bottles is six of them (a
// product that is itself a six-pack is one).
const PACKS = { 'שישייה': 6, 'שישיה': 6, 'שישיות': 6, 'זוג': 2, 'זוגות': 2, 'רביעייה': 4, 'רביעיה': 4, 'רביעיות': 4 };
// Packs of fresh food for what a recipe needs: whole packs, but a pack much
// bigger than the need (a kilo of lemons for one lemon, six chilies for one)
// counts only the part used, so a chain that sells only big packs is not
// made to look dear for a recipe.
function packs(need, size) {
  if (!(size > 0)) return 1;
  if (size > need * 2) return Math.max(0.05, Math.round((need / size) * 100) / 100);
  return Math.max(1, Math.min(99, Math.ceil(need / size - 0.05)));
}
// Loose food sold by the kilo: a price per kilo, no package size in its name.
const looseKg = (product) => {
  const has = product ? sizeOfProduct(product) : null;
  return !!has && has.unit === 'kg' && has.qty === 1 && !sizeFromName(product.name) && !/ארוז|מארז|שקית|רשת/.test(product.name || '') && /ק"ג|ק''ג|קג|קילו|kg/i.test(String(product.unit || ''));
};
// Meat or fish filed as "1 קילוגרם" with no weight in its name ("פרגיות עוף
// טרי ארוז"): the butcher's pack, priced by the kilo, so 1.236 kilos cost
// 1.236 times the price, not two packs (2026-12-16 receipt check).
const kiloPriced = (product, name = null) => {
  if (looseKg(product)) return true;
  const has = sizeOfProduct(product);
  return !!has && has.unit === 'kg' && has.qty === 1 && !sizeFromName(product.name || '') && aisleOf(name || product.name || '') === 'meat' && aisleOf(product.name || '') === 'meat';
};
// A weight in kilos, to the gram.
const kilos = (kg) => Math.max(0.05, Math.min(99, Math.round(kg * 1000) / 1000));
// Fresh food a bare number of means kilos as often as pieces.
const BY_KILO_COUNT = /^(תפוח(?:י)? אדמה|גזר|גזרים|בטטה|בטטות)/;
// Counted by the piece on a list ("ביצים 12" is twelve eggs).
const BY_PIECE = /^(ביצ|לחמני|פית|בייגל|קרואסונ|ג['׳]חנונ|מלוואח|בורקס|חלות|חלה)/;
// About what one piece of a baked good weighs, in grams (a "ביס" or mini
// one about a third of it).
const BAKED = [[/^קרואסו[ןנ]/, 70], [/^רוגל/, 30], [/^בורקס/, 90], [/^ג['׳]חנו[ןנ]/, 150], [/^מלוואח/, 120], [/^בייגל(?!ה)/, 100], [/^לחמני/, 80], [/^(עוגיי?ה|עוגיות)/, 15], [/^(סופגני)/, 80]];
function bakedGrams(name, productName) {
  const n = plainName(name).trim();
  const hit = BAKED.find(([re]) => re.test(n));
  if (!hit) return 0;
  return /(^|\s)(ביס|מיני|קטן|קטנים|קטנות)(\s|$)/.test(productName + ' ' + n) ? Math.round(hit[1] / 3) : hit[1];
}
// Nuts, seeds and dried fruit, sold loose by the kilo.
const NUTS = /פיצוח|גרעינ|אגוז|בוטנ|שקד|קשיו|פיסטוק|צימוק|פירות יבשים|תמר|חמוציות|מיקס/;
// `name`: the item as the list says it ("4 עגבניות" is counted in tomatoes).
// Bought by the head when nothing is said: "שום" is one head, not a kilo
// (2026-12-17: ₪29.90 for a kilo of fresh garlic, the till ₪2.90).
const ONE_HEAD = /^שום$/;
export function count(qtyText, product = null, name = null) {
  // "×2 תבניות" (how the advisor's week writes it) is "2 תבניות".
  let t = String(qtyText || '').trim().replace(/^[×x]\s*(\d+(?:[.,]\d+)?)\s+(?=\D)/, '$1 ');
  if (!t && ONE_HEAD.test(plainName(name || ''))) t = "1 יח'";
  // A pack written in the name, not the amount ("קולה זירו שישייה", × 2):
  // as "2 שישייה" (2026-12-21 receipt: one bottle was priced for six).
  const inName = /(^|\s)(שישייה|שישיה|שישיות|רביעייה|רביעיה|רביעיות)(?=\s|$)/.exec(String(name || ''));
  if (inName && (!t || /^×?\s*\d{1,2}$/.test(t))) t = (t.replace(/^×?\s*/, '') + ' ' + inName[2]).trim();
  // Fresh food counted in pieces or bunches ("4 יח'", "1 צרור") and
  // sold by weight: the pieces are a weight first. Four tomatoes are about
  // 600 grams, not four kilos; a head of garlic is 50 grams, not a kilo.
  const each = pieceGrams(name || '') || pieceGrams((product && product.name) || '');
  // A small bare number of fruit or vegetables bought by the piece ("לימונים
  // 4", "אבוקדו" × 3) is pieces, not kilos (2026-12-18: 4 lemons were
  // priced as 4 kilos, ₪31). Not potatoes, carrots or sweet potatoes: "2"
  // of them is as often kilos.
  const few = /^×?\s*(\d{1,2})$/.exec(t);
  if (each && product && few && Number(few[1]) >= 1 && Number(few[1]) <= 12 && isFresh(name || '') && !BY_KILO_COUNT.test(plainName(name || ''))) t = few[1] + " יח'";
  const pc = /^(\d+(?:[.,]\d+)?)\s*(יח'?|יח׳|יחידות|יחידה|צרור|צרורות|ראש|ראשים|שן|שיניים|פרוסות|פרוסה|חתיכות|חתיכה)$/.exec(t);
  if (each && pc && product) {
    const n = Number(pc[1].replace(',', '.'));
    const has = sizeOfProduct(product);
    const kg = (n * each) / 1000;
    if (has && has.unit === 'kg' && n > 0) {
      if (looseKg(product)) return Math.max(0.1, Math.min(99, Math.round(kg * 10) / 10));
      return packs(kg, has.qty);
    }
    if ((!has || has.unit === 'unit') && n > 0) {
      const kind = produceOf((product && product.name) || '') || produceOf(name || '');
      // A pack that serves any recipe (dried chili peppers): one.
      if (kind && kind.pack) return 1;
      // Sold by the piece: pieces of another size are counted by weight ("4
      // שיני שום" is one head of garlic), and a pair or a pack as all of them.
      const per = (kind && kind.g) || each;
      const k = (/(^|\s)זוג(\s|$)/.test(product.name || '') ? 2 : packOf(product.name)) * (has && has.qty > 1 ? has.qty : 1);
      if (k > 1) return packs(n * each, per * k);
      if (per !== each) return Math.max(1, Math.min(99, Math.ceil((n * each) / per - 0.05)));
    }
  }
  const pack = /^(\d+)?\s*(שישייה|שישיה|שישיות|זוגות|זוג|רביעייה|רביעיה|רביעיות)$/.exec(t);
  if (pack) {
    const each = PACKS[pack[2]], times = Number(pack[1] || 1);
    const isPack = product && new RegExp('(שישי|רביעי|' + each + '\\s*(יח|\\*|×|x|ב-?)|\\b' + each + 'X)', 'i').test(product.name || '');
    // (A cut name that does not say so, of 2.5 liters and more, is the pack
    // of bottles, not one: "מים מינרליים טבעיים", 9 liters, ₪14.90, was six
    // of it, ₪89.40; 2026-12-18, round 8.)
    const z = product && sizeOfProduct(product);
    if (!isPack && z && z.unit === 'l' && z.qty >= 2.5) return Math.max(1, Math.min(99, times));
    return Math.max(1, Math.min(99, times * (isPack ? 1 : each)));
  }
  // "2-3" (as many as written, the most of them).
  t = t.replace(/^(\d{1,2})\s*[-–]\s*(\d{1,2})$/, '$2');
  // "חצי קילו" is half a kilo.
  t = t.replace(/^חצי\s+/, '0.5 ').replace(/^(קילו|ק"ג)$/, '1 ק"ג');
  // Baked goods sold loose by the kilo, asked in pieces ("קרואסון" × 6): a
  // weight of that many, not six kilos (2026-12-18, round 9: ₪324 for six
  // croissants at ₪54 a kilo).
  const baked = product && looseKg(product) && /^×?\s*(\d{1,2})$/.exec(t);
  const g = baked && bakedGrams(name || product.name || '', product.name || '');
  if (g) return kilos((Number(baked[1]) * g) / 1000);
  let m = /^×\s*(\d+)$/.exec(t);
  if (m) return Math.max(1, Math.min(99, Number(m[1])));
  m = /^(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(t);
  // Nothing said, of nuts or seeds sold loose by the kilo: a bag of about
  // 250 grams, not a kilo (₪98 for "פיצוחים").
  if (!m && !t && product && looseKg(product) && NUTS.test(name || product.name || '')) return 0.25;
  if (!m) return 1;
  const n = Number(m[1].replace(',', '.'));
  const unit = m[2].trim();
  const has = product ? sizeOfProduct(product) : null;
  // Single pieces of a product sold as a pack of them: 20 eggs are two trays
  // of 18, not 20 trays; 8 rolls are two bags of 6. A bare number is pieces
  // only for what is counted so (eggs, rolls, pitas); "נייר טואלט 2" is two
  // packs, not two rolls.
  if ((!unit && BY_PIECE.test(String(name || '').trim())) || /^(יח'?|יח׳|יחידות|יחידה)$/.test(unit)) {
    const inName = /(?:^|\s)(\d{1,2})\s*(?:יח['׳]?|יחידות)(?=\s|$)/.exec((product && product.name) || '');
    // (A bag of pitas or rolls that does not say how many: the usual bag,
    // 10 pitas, 6 rolls; 2026-12-18: 10 pitas were priced as 10 bags, ₪119.)
    const bag = /(^|\s)פיתות(\s|$)/.test((product && product.name) || '') ? 10 : /(^|\s)לחמניות(\s|$)/.test((product && product.name) || '') ? 6 : 1;
    const k = has && has.unit === 'unit' && has.qty > 1 ? has.qty : inName && Number(inName[1]) > 1 ? Number(inName[1]) : bag;
    return Math.max(1, Math.min(99, k > 1 ? Math.ceil(n / k - 0.05) : Math.round(n)));
  }
  if (!unit) return Math.max(1, Math.min(99, Math.round(n)));
  if (PIECES.test(unit)) return Math.max(1, Math.min(99, Math.round(n)));
  const want = size(n, unit);
  // Meat, fish or produce asked by weight, at a chain that files it with no
  // weight ("יחידה", or nothing): its price is per kilo, so 4 kilos are four
  // times the price (not one).
  if (want && want.unit === 'kg' && product && (!has || (has.unit === 'unit' && has.qty <= 1)) && !sizeFromName(product.name || '') && (isFresh(name || '') || isFresh(product.name || ''))) return kilos(want.qty);
  if (!want || !has || want.unit !== has.unit || want.unit === 'unit' || !(has.qty > 0)) return 1;
  // Loose produce sold by the kilo (a price per kilo, no package size in the
  // name): 1.5 kilos are 1.5 times the price, not 2.
  if (product && kiloPriced(product, name)) return kilos(want.qty / has.qty);
  if (each && product && want.unit === 'kg') return packs(want.qty, has.qty);
  return Math.max(1, Math.min(99, Math.ceil(want.qty / has.qty - 0.05)));
}

// The list priced as the comparison prices it, for the list itself: the
// cheapest chain worth going to, and what each open thing costs there.
// open: the open items ({ id, name, barcode, qty }); catalog: searchPrices'
// answer; the rest: the family's settings. priced: how many have a price.
export function listCost(open, catalog, { area = null, pref = 'any', strict = false, shown = [], clubs = null, now = new Date() } = {}) {
  const choices = chooseAll(open.map((i) => ({ id: i.id, name: i.name, barcode: i.barcode, qty: i.qty })), withoutChains(nearby(catalog, !!area, area ? area.stores : null), hiddenChains(pref, shown)), pref, { strict });
  const qtyOf = (c) => count((open.find((i) => i.id === c.id) || {}).qty, c.pick, c.query);
  const chains = basket(choices, qtyOf, now, clubs);
  const priced = choices.filter((c) => c.pick).length;
  const best = chains[0] || null;
  const byId = {};
  if (best) for (const l of best.lines) if (l.product) byId[l.id] = l.cost != null ? l.cost : l.price * qtyOf(choices.find((c) => c.id === l.id) || {});
  return { best, priced, total: open.length, byId, sure: !!best && !best.missing };
}

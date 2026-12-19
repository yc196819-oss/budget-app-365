// The shopping list: what to buy, sorted by where it is in the store,
// remembered from one shopping to the next. Pure.

import { plainLetters } from './produce.js';
import { dayOfPeriod } from './period.js';

// The store's departments, in the order most stores are walked.
export const AISLES = [
  { key: 'produce', label: 'ירקות ופירות', words: ['עגבני', 'מלפפון', 'בצל', 'שום', 'תפוח', 'תפוז', 'בננ', 'גזר', 'פלפל', 'חסה', 'כרוב', 'קישוא', 'חציל', 'לימון', 'אבוקדו', 'ענב', 'אגס', 'אפרסק', 'תות', 'פטרוזיליה', 'כוסברה', 'שמיר', 'נענע', 'פטריות', 'בטטה', 'דלעת', 'סלק', 'צנון', 'קלמנטינ', 'אבטיח', 'מלון', 'ירקות', 'פירות', 'תפוא', 'תפו"א', 'תפוחי אדמה', 'ארטישוק', 'ברוקולי', 'כרובית', 'שעועית ירוקה', 'תמרים', 'אננס', 'מנגו', 'קיווי', 'שזיף', 'שזיפים', 'דובדב', 'אוכמני', 'פומלה', 'אשכולית', 'קולרבי', 'סלרי', 'כרישה', 'רוקט', 'תרד', 'נבטים', 'בצל ירוק', 'ג\'ינג\'ר', 'ליים', 'תמר', 'רימון', 'בזיליקום', 'עירית', 'חסות', 'נקטרינ', 'פפאיה', 'ליצ\'י', 'תאנים', 'תאנה', 'משמש', 'אפרסמון', 'חבוש', 'גויאבה', 'פסיפלורה', 'לפת', 'אנדיב', 'עולש', 'חלמית', 'זוקיני', 'דלורית', 'ערמונים', 'שומר'] },
  { key: 'bakery', label: 'מאפים', words: ['לחם', 'לחמני', 'פית', 'חלה', 'חלות', 'בגט', 'עוגה', 'עוגיות', 'קרואסון', 'מאפ', 'טורטי', 'בייגל', 'פרוסות', 'לאפה', 'רוגלך', 'קוראסון', 'מצה', 'חלה', 'כעכים', 'בגט'] },
  { key: 'dairy', label: 'מוצרי חלב', words: ['חלב', 'גבינ', 'קוטג', 'יוגורט', 'שמנת', 'חמאה', 'לבן', 'לבנה', 'מעדן', 'ביצ', 'אשל', 'גיל', 'שוקו', 'פודינג', 'מרגרינה', 'טופו', 'דנונה', 'מילקי', 'יופלה', 'אקטיביה', 'קרם קרמל', 'חלב סויה', 'חלב שקדים', 'חלב שיבולת', 'ברי', 'מוצרלה', 'ריקוטה', 'פטה', 'חלומי', 'מסקרפונה', 'צפתית', 'שייק', 'מילקשייק', 'סייטן', 'טמפה'] },
  { key: 'deli', label: 'סלטים ונקניקים', words: ['סלט', 'מטבוחה', 'חמוצים', 'מלפפונים חמוצים', 'חומוס אחלה', 'חומוס צבר', 'ממרח חומוס', 'באבא גנוש', 'נקניק', 'פסטרמה', 'קבנוס', 'סלמי', 'כבד קצוץ', 'דג מלוח', 'הרינג'] },
  { key: 'meat', label: 'בשר, עוף ודגים', words: ['עוף', 'בשר', 'שניצל', 'כרעיים', 'חזה', 'טחון', 'דג', 'סלמון', 'פרגית', 'הודו', 'כבד', 'קציצ', 'פילה', 'מושט', 'אמנון', 'דניס', 'לברק', 'בורי', 'מוסר ים', 'שוקיים', 'פרגי', 'כנפיים', 'קבב', 'המבורגר', 'אנטריקוט', 'צלעות', 'כתף', 'שווארמה', 'אסאדו', 'סטייק', 'קורקבנים', 'גפילטע', 'סינטה', 'צלי', 'אונטריב', 'נתחי'] },
  { key: 'dry', label: 'יבשים ומזווה', words: ['אורז', 'פסטה', 'ספגטי', 'קמח', 'סוכר', 'מלח', 'שמן', 'קטני', 'עדשים', 'חומוס', 'שעועית', 'קוסקוס', 'פתיתים', 'קורנפלקס', 'דגני', 'שיבולת', 'תבלין', 'פפריקה', 'כמון', 'רסק', 'קפה', 'תה', 'דבש', 'ריבה', 'ממרח', 'טחינה', 'שוקולד', 'במבה', 'ביסלי', 'חטיף', 'אגוז', 'שקדים', 'צימוק', 'שימורים', 'תירס', 'זיתים', 'מלפפון חמוץ', 'קטשופ', 'מיונז', 'חרדל', 'רוטב', 'אבקת מרק', 'חלבה', 'חלווה', 'שומשום', 'ביסקוויט', 'קרקר', 'חמאת בוטנים', 'בורגול', 'קינואה', 'גרגירי', 'זעתר', 'ריבת', 'אבקת אפייה', 'שמרים', 'וניל', 'פירורי לחם', 'מצות', 'ופל', 'וופל', 'פלפל שחור', 'פלפל לבן', 'פלפל אנגלי', 'קינמון', 'ציפורן', 'ממתיק', 'סוכרזית', 'קקאו', 'אבקת שוקו', 'פיסטוק', 'גרעינים', 'בוטנים', 'מיובש', 'פריכיות', 'גרנולה', 'דוריטוס', 'צ\'יפס', 'תפוצ\'יפס', 'אטריות', 'נודלס', 'חומץ', 'נוטלה', 'סילאן', 'מייפל', 'קורנפלור', 'ג\'לטין', 'סחוג', 'עמבה', 'חריסה', 'שקדי מרק', 'קוביות מרק', 'מרק', 'פירה', 'סודה לשתייה', 'סרדינים', 'שעועית לבנה', 'מלח לימון', 'אבקת סוכר', 'קמח תופח', 'טונה', 'פול', 'פולים', 'פריקה', 'סולת', 'מסטיק', 'מרשמלו', 'צנובר', 'זרעי', 'גרעיני', 'דולסה', 'קונפיטורה', 'חרוסת', 'משמש מיובש', 'עלי גפן', 'קוקוס'] },
  { key: 'frozen', label: 'קפואים', words: ['קפוא', 'גלידה', 'בורקס', 'אפונה', 'ירקות קפואים', 'פיצה', 'בצק', 'צ\'יפס קפוא', 'מלאווח', 'ג\'חנון', 'נאגטס', 'רביולי', 'שניצל תירס', 'שניצל קפוא', 'בצק עלים', 'לביבות', 'אדממה', 'אצבעות דג'] },
  { key: 'drinks', label: 'משקאות', words: ['מים', 'סודה', 'מיץ', 'קולה', 'בירה', 'יין', 'משקה', 'פטל', 'ספרייט', 'שוופס', 'פריגת', 'תפוזינה', 'פפסי', 'ספרינג', 'נביעות', 'ויסקי', 'וודקה', 'נקטר', 'ערק', 'שמפניה', 'רד בול', 'אייס קפה', 'סיידר', 'ליקר', 'מאלט', 'קפה קר', 'אנרגיה', 'לימונדה', 'תה קר', 'קומבוצ', 'מי ורדים', 'מי קוקוס', 'קוניאק', 'גין', 'טקילה', 'רום'] },
  { key: 'clean', label: 'ניקיון', words: ['כביסה', 'מרכך', 'אקונומיקה', 'סבון כלים', 'נוזל כלים', 'ספוג', 'שקיות', 'נייר טואלט', 'מגבות נייר', 'נייר', 'אלומיניום', 'ניילון', 'מטהר', 'מנקה', 'סנו', 'כלים חד', 'נרות', 'פתיליות', 'גפרורים', 'כפפות', 'מטליות', 'שקיות זבל', 'סוללות', 'למדיח', 'טבליות למדיח', 'מלח למדיח', 'נוזל רצפות', 'רצפות', 'חד פעמי', 'כוסות', 'צלחות', 'מפיות', 'נורה', 'קוטל', 'חול לחתולים', 'מגבונים לרצפה', 'סבון כביסה', 'מסיר כתמים', 'מלבין', 'לאסלה', 'לניקוי', 'מגב', 'מטאטא', 'דלי', 'קופסאות פלסטיק', 'קשים', 'מצית'] },
  { key: 'care', label: 'היגיינה ופארם', words: ['שמפו', 'סבון', 'מברשת', 'משחת שיניים', 'דאודורנט', 'תחבושות', 'צמר גפן', 'קרם', 'גילוח', 'מרכך שיער', 'טמפונים', 'מי פה', 'חוט דנטלי', 'מגבוני לחות', 'ג\'ל רחצה', 'פלסטר', 'אקמול', 'ויטמין', 'תרופ', 'תחבושת', 'קרם ידיים', 'קרם הגנה', 'מסיר איפור', 'דאודורנט', 'נורופן', 'מדחום', 'אופטלגין', 'קרם לחות', 'שמפו לתינוק'] },
  { key: 'baby', label: 'תינוקות', words: ['חיתול', 'מגבונים', 'מטרנה', 'סימילאק', 'דייסה', 'דייסת', 'מוצץ', 'טיטולים', 'לתינוק', 'לתינוקות', 'בקבוק לתינוק', 'מוצצים', 'מחית פירות', 'אבקת תינוקות', 'בקבוק האכלה', 'פטמה', 'מגבונים לתינוק'] },
  { key: 'other', label: 'אחר', words: ['לדגים', 'לכלבים', 'לכלב', 'לחתול', 'לחתולים', 'סיגריות', 'טבק', 'מחבת', 'סיר', 'מטען'] }
];
const AISLE_ORDER = AISLES.map((a) => a.key);

const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ');
// (Kept for the names seen: the list and its history ask for the same few
// hundred names over and over, on every key typed.)
const KEYS = new Map();
const key = (s) => {
  const t = String(s || '');
  let k = KEYS.get(t);
  if (k === undefined) {
    k = norm(t).toLowerCase().replace(/["'׳״]/g, '');
    if (KEYS.size > 5000) KEYS.clear();
    KEYS.set(t, k);
  }
  return k;
};

// Which department an item belongs to. A word counts where a word starts
// (after one prefix letter at most: "לכביסה" is laundry, but "רגיל" is not
// "גיל" and "פיתות" is not "תות"). The first thing named wins, since in
// Hebrew it is what the item is ("רוטב עגבניות" is a sauce, "מיץ ענבים" a
// drink); at the same place, a longer match ("סבון כלים" is cleaning, "סבון"
// is hygiene).
// (Letters at a word's end written plainly: "מלפפונים" is cucumbers too.)
const PREFIX = 'והבלמשכ';
// Frozen, whatever it is ("תירס קפוא", "ברוקולי קפוא", "אצבעות דג
// קפואות"): it is in the freezers.
const FROZEN = /(^|\s)(קפוא|קפואה|קפואים|קפואות|מוקפא|מוקפאת|מוקפאים|מוקפאות)(\s|$)/;
export function aisleOf(name) {
  if (FROZEN.test(key(name))) return 'frozen';
  const n = plainLetters(key(name));
  let best = { key: 'other', pos: Infinity, len: 0 };
  for (const a of AISLES) {
    for (const w of a.words) {
      const k = plainLetters(key(w));
      for (let at = n.indexOf(k); at >= 0; at = n.indexOf(k, at + 1)) {
        const start = at === 0 || n[at - 1] === ' ' || (PREFIX.includes(n[at - 1]) && (at === 1 || n[at - 2] === ' '));
        if (!start) continue;
        const pos = n.slice(0, at).split(' ').length - 1;
        if (pos < best.pos || (pos === best.pos && k.length > best.len)) best = { key: a.key, pos, len: k.length };
        break;
      }
    }
  }
  return best.key;
}

const WORDS = { 'אחד': 1, 'אחת': 1, 'שניים': 2, 'שתיים': 2, 'שני': 2, 'שתי': 2, 'שלוש': 3, 'שלושה': 3, 'ארבע': 4, 'ארבעה': 4, 'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6, 'שבע': 7, 'שבעה': 7, 'שמונה': 8, 'תשע': 9, 'תשעה': 9, 'עשר': 10, 'עשרה': 10, 'עשרים': 20 };
const UNITS = ['ק"ג', 'קג', 'קילו', 'גרם', 'מ"ל', 'ליטר', 'ל\'', 'יח\'', 'יחידות', 'חבילות', 'חבילה', 'בקבוקים', 'בקבוק', 'תבניות', 'תבנית', 'שקיות', 'שקית', 'קופסאות', 'קופסה', 'מגשים', 'מגש'];

const WEIGHTS = ['ק"ג', 'קג', 'קילו', 'גרם', 'מ"ל', 'ליטר'];

// One item from a few typed words: "2 ביצים", "ביצים x2", "שתי תבניות ביצים",
// "1 ק"ג עגבניות" -> { name, qty }.
// A line pasted from a message: its bullet, numbering ("1.", "2)"), check
// marks and emoji are not part of the name.
// A line copied from a WhatsApp chat keeps its time and sender
// ("[10:01, 5.12.2026] דנה: שמנת", "5.12.26, 10:01 - דנה: שמנת"), and a
// note's checkbox ("[ ]", "[x]"): neither is part of the name.
const CHAT_STAMP = /^\s*(?:\[[^\]]*\d{1,2}:\d{2}[^\]]*\]|(?:\d{1,2}[./]\d{1,2}[./]\d{2,4},?\s*)?\d{1,2}:\d{2}(?:\s*[AaPp][Mm])?\s*[-–])\s*(?:[^:\n]{1,30}:\s*)?/;
export function cleanLine(text) {
  return norm(String(text || '')
    .replace(CHAT_STAMP, '')
    .replace(/\p{Extended_Pictographic}|[\u2600-\u27BF\uFE0F\u200d]/gu, ' ')
    .replace(/^\s*\[\s*[xXvV✓]?\s*\]\s*/, '')
    .replace(/^\s*(?:[-–—•*·▪◦●○■□☐✓→>]+\s*|\d{1,2}\s*[.)]\s+)/, '')
    .replace(/^(\d{1,2})\s*[-–—]\s+(?!\d)/, '$1 ')
    // "חלב - 2", "לחם: 3": the dash or colon before the amount is not part of the name.
    .replace(/([^\s\d])\s*[-–—:]\s+(?=\d)/, '$1 ')
    .replace(/[,;.]+\s*$/, ''));
}
export function parseItem(text) {
  let t = cleanLine(text);
  // "ולחם" is bread, but "ויסקי", "ויטמין" and "וופלים" start with their own "ו".
  const bare = t.replace(/^(ו|גם)\s*/, '');
  if (bare !== t && (/^גם/.test(t) || (aisleOf(bare) !== 'other' && !/^וו/.test(t)))) t = bare;
  if (!t) return null;
  // How phones and people write amounts, made one: "ק״ג" (the Hebrew
  // mark) and "ק''ג" are ק"ג; "500 גר" and "500 ג'" are grams; "1/2 קילו"
  // is half; "כ-2 קילו" and "בערך 2 קילו" are two kilos.
  t = norm(t.replace(/ק\s?(?:״|”|"|''|׳׳)\s?ג/g, 'ק"ג')
    .replace(/^(?:כ\s?[-־]\s?|בערך\s+|לפחות\s+)(?=\d)/, '')
    .replace(/^(\d+)\s*\/\s*(\d+)(?=\s)/, (_m, a, b) => (Number(b) ? String(Math.round((Number(a) / Number(b)) * 100) / 100) : _m))
    .replace(/^(\d+(?:[.,]\d+)?)\s*(?:גר['׳]?|ג['׳]|גרם)(?=\s)/, '$1 גרם')
    .replace(/^(\d+(?:[.,]\d+)?)\s*(?:מ["״]?ל)(?=\s)/, '$1 מ"ל')
    // ...and at the end: "בשר טחון 500 גר'".
    .replace(/(\s\d+(?:[.,]\d+)?)\s*(?:גר['׳]|ג['׳])$/, '$1 גרם')
    .replace(/(\s\d+(?:[.,]\d+)?)\s*מ["״]?ל$/, '$1 מ"ל'));
  // "2-3 עגבניות": between two and three, as written ("5-3" is the same
  // range said the other way round; "3-3" is three).
  const range = /^(\d{1,2})\s*[-–]\s*(\d{1,2})\s+(.+)$/.exec(t);
  if (range && norm(range[3])) {
    const [a, b] = [Number(range[1]), Number(range[2])].sort((x, y) => x - y);
    return { name: norm(range[3]).slice(0, 80), qty: a === b ? '×' + a : a + '-' + b };
  }
  // A six-pack without a number: "שישיית מים", "שישייה מים".
  const six = /^(שישיית|שישייה|שישיה|רביעיית|רביעייה)\s+(.+)$/.exec(t);
  if (six) return { name: norm(six[2]).slice(0, 80), qty: /^רביע/.test(six[1]) ? 'רביעייה' : 'שישייה' };
  // "2x חלב" is two of milk, not "x חלב"; so is "x2 חלב".
  t = t.replace(/^(\d+)\s*[x×*]\s+/, '$1 ').replace(/^[x×]\s*(\d+)\s+/, '$1 ');
  // The amount in brackets at the end, as our own copied list writes it
  // ("עגבניות (1 ק"ג)", "חלב (×2)"): pasted back, it is the amount again.
  // Other words in brackets stay in the name ("בשר טחון (מהקצב)").
  const br = /^(.+?)\s*\(\s*([×x]?\s*\d+(?:[.,]\d+)?(?:\s+[^()\d]{1,12})?)\s*\)$/.exec(t);
  if (br && norm(br[1])) {
    const q = br[2].replace(/^[×x]\s*/, '×');
    // A bare number in brackets was typed by someone: read as if written
    // without them ("ביצים (12)" is a tray of 12, like "ביצים 12").
    if (/^\d+(?:[.,]\d+)?$/.test(q)) return parseItem(norm(br[1]) + ' ' + q);
    return { name: norm(br[1]).slice(0, 80), qty: (/^\d+(?:[.,]\d+)?$/.test(q) ? '×' + q : q).slice(0, 20) };
  }
  // Half a kilo, a kilo and a half: "חצי קילו עגבניות", "קילו וחצי בשר",
  // "2 וחצי ליטר".
  const half = /^(?:(\d+)\s+)?(?:(ו?חצי)\s+)?(ק"ג|קג|קילו|ליטר)(?:\s+(וחצי))?\s+(.+)$/.exec(t);
  if (half && (half[2] || half[4]) && !(half[2] && half[4])) {
    const n = (half[1] ? Number(half[1]) : half[2] && !half[2].startsWith('ו') ? 0 : 1) + 0.5;
    const name = norm(half[5]);
    if (name) return { name: name.slice(0, 80), qty: n + ' ' + (half[3] === 'ליטר' ? 'ליטר' : 'ק"ג') };
  }
  // A quarter: "רבע קילו גבינה".
  const quarter = /^רבע\s+(ק"ג|קג|קילו)\s+(.+)$/.exec(t);
  if (quarter && norm(quarter[2])) return { name: norm(quarter[2]).slice(0, 80), qty: '0.25 ק"ג' };
  // The same after the name, as people say it: "עגבניות חצי קילו",
  // "בשר קילו וחצי", "גבינה רבע קילו", "עגבניות 1/2 קילו", "קולה 2 וחצי ליטר".
  const after = /^(.+?)\s+(?:(\d+(?:[.,]\d+)?)(?:\s*\/\s*(\d+))?\s+)?(?:(ו?חצי|רבע)\s+)?(ק"ג|קג|קילו|ליטר)(?:\s+(וחצי))?$/.exec(t);
  // ("עגבניות קילו" is a kilo; "עגבניות 2 קילו" is read further down.)
  if (after && norm(after[1]) && /\p{L}/u.test(after[1]) && !/^(ו?חצי|רבע)$/.test(after[1]) && !/\d$/.test(after[1]) && !(after[4] && after[6]) && (after[4] || after[6] || after[3] || !after[2])) {
    let n = 0;
    if (after[3]) n = Number(after[3]) && !after[4] && !after[6] ? Math.round((Number(after[2]) / Number(after[3])) * 100) / 100 : 0;
    else if (after[4] === 'רבע') n = after[2] ? 0 : 0.25;
    else n = (after[2] ? Number(after[2].replace(',', '.')) : after[4] && !after[4].startsWith('ו') ? 0 : 1) + (after[4] || after[6] ? 0.5 : 0);
    if (n > 0) return { name: norm(after[1]).slice(0, 80), qty: n + ' ' + (after[5] === 'ליטר' ? 'ליטר' : 'ק"ג') };
  }
  let qty = null;
  // (A number that is a percent is part of the name: "3% חלב".)
  let m = /^(\d+(?:[.,]\d+)?)(?!\s*%)\s*(.*)$/.exec(t);
  // (with a decimal point, however it was typed: "1,5" is 1.5)
  if (m && m[2]) { qty = m[1].replace(',', '.'); t = m[2]; }
  else {
    m = /^(.*?)\s*[x×*]\s*(\d+)$/.exec(t) || /^(.*?)\s+(\d+)\s*[x×*]$/.exec(t) || /^(.*?)\s+(\d+)$/.exec(t);
    // A size, not how many: "טיטולים מידה 4", "מטרנה שלב 2", and eggs by the tray ("ביצים L 12").
    const sizeOf = m && m[1] && !/[x×*]\s*\d+$|\d+\s*[x×*]$/.test(t) && (/(מידה|מס['׳]?|שלב|גודל)$/.test(m[1].trim()) || (/ביצים/.test(m[1]) && [6, 10, 12, 18, 20, 24, 30].includes(Number(m[2]))));
    if (m && m[1] && !sizeOf) { qty = m[2]; t = m[1]; }
    else {
      const w = t.split(' ');
      if (WORDS[w[0]] && w.length > 1) { qty = String(WORDS[w[0]]); t = w.slice(1).join(' '); }
      // ...or after it: "חלב שלושה", "לחמניות שש".
      // ("באר שבע" is a place.)
      else if (WORDS[w[w.length - 1]] && w[w.length - 1] !== 'שבע' && w.length > 1) { qty = String(WORDS[w[w.length - 1]]); t = w.slice(0, -1).join(' '); }
    }
  }
  // A size at the end: "חלב 3% 2 ליטר" → "חלב 3%", 2 ליטר.
  if (!qty) {
    const e = /^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(ק"ג|קג|קילו|גרם|גר|מ"ל|ליטר|ל'|יח'|יחידות|חבילות|חבילה|בקבוקים|שקיות|קופסאות|פחיות|מגשים|שישיות|תבניות)$/.exec(t);
    if (e) return { name: norm(e[1]).slice(0, 80), qty: (e[2].replace(',', '.') + ' ' + e[3].replace('קג', 'ק"ג').replace('קילו', 'ק"ג').replace(/^גר$/, 'גרם')).slice(0, 20) };
  }
  // A package word is the amount only with a number ("2 שקיות חלב"); alone it
  // is part of the name ("שקיות זבל"). A weight needs none ("קילו עגבניות").
  const unit = UNITS.find((u) => t.startsWith(u + ' ') && (qty || WEIGHTS.includes(u)));
  // "2 בקבוקי יין", "3 פחיות טונה": the package is the amount, the rest the thing.
  const of = !unit && qty && /^(בקבוקי|פחיות|קופסאות|קופסות|אריזות|מגשי|קרטוני|שישיות|רביעיות)\s+(.+)$/.exec(t);
  if (of) { qty = qty + ' ' + ({ 'בקבוקי': 'בקבוקים', 'מגשי': 'מגשים', 'קרטוני': 'קרטונים', 'קופסות': 'קופסאות' }[of[1]] || of[1]); t = of[2]; }
  else if (unit) { qty = (qty || '1') + ' ' + unit.replace('קג', 'ק"ג').replace('קילו', 'ק"ג'); t = t.slice(unit.length + 1); }
  else if (qty) qty = '×' + qty;
  t = norm(t);
  // A name with no letters ("1." left from a numbered line, "--") is not a thing to buy.
  return t && /\p{L}/u.test(t) ? { name: t.slice(0, 80), qty: qty ? qty.slice(0, 20) : null } : null;
}

// A list pasted into the one-line box (from WhatsApp or a note): the box
// would join its lines into one long item, so each line becomes one item,
// with commas between them. A heading line ("רשימה לשבת:") is left out.
// Null when there is only one line (the paste goes in as it is).
export function pastedList(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  // "1 - חלב", "2 - לחם", "3 - ביצים" is numbering; "3 - קוטג׳" alone is three.
  const nums = lines.map((l) => (l.match(/^(\d{1,2})\s*[-–—]\s+/) || [])[1]).filter(Boolean).map(Number);
  const numbered = nums.length >= 2 && nums.every((n, i) => n === i + 1);
  return lines.filter((l) => !/:\s*$/.test(l)).map((l) => cleanLine(numbered ? l.replace(/^\d{1,2}\s*[-–—]\s+/, '') : l)).filter(Boolean).join(', ');
}

// "לחם ועגבניות" is two things, but "תה ויסוצקי" is one: a part after "ו"
// stands alone only when it is a thing we know.
function splitAnd(chunk) {
  const parts = String(chunk).split(/\s+(?=ו[א-ת]{2,})/);
  const out = [];
  for (const p of parts) {
    // ("וחצי" is half, never a second thing: "קילו וחצי בשר".)
    if (out.length && /^ו/.test(p) && (/^וחצי(\s|$)/.test(p) || aisleOf(p.slice(1)) === 'other')) out[out.length - 1] += ' ' + p;
    else out.push(p);
  }
  return out;
}

// Several items in one line: "חלב, 2 ביצים ולחם".
export function parseItems(text) {
  return String(text || '')
    // A heading line ("רשימה לשבת:") is not an item.
    // (nor a WhatsApp time and sender, whose comma would split it)
    .split('\n').filter((l) => !/:\s*$/.test(l.trim())).map((l) => l.replace(CHAT_STAMP, '')).join('\n')
    // (A comma between two digits is a decimal point: "1,5 ק"ג תפוחים" is
    // a kilo and a half, not "1" and "5 ק"ג תפוחים".)
    .split(/,(?!\d)|(?<!\d),|[\n،;]|\s+וגם\s+/)
    .flatMap(splitAnd)
    .map(parseItem)
    .filter(Boolean)
    .map((it) => ({ ...it, aisle: aisleOf(it.name) }));
}

// The open list in store order, as { aisle, label, items }.
export function grouped(items) {
  const open = items.filter((i) => !i.cleared_at);
  const groups = new Map();
  for (const i of open) {
    // A thing saved without a department (before we knew the word) gets one now.
    const a = AISLE_ORDER.includes(i.aisle) && i.aisle !== 'other' ? i.aisle : aisleOf(i.name);
    if (!groups.has(a)) groups.set(a, []);
    groups.get(a).push(i);
  }
  return AISLE_ORDER.filter((a) => groups.has(a)).map((a) => ({
    aisle: a,
    label: AISLES.find((x) => x.key === a).label,
    items: groups.get(a).sort((x, y) => Number(x.done) - Number(y.done) || String(x.created_at).localeCompare(String(y.created_at)))
  }));
}

// What this household buys again and again (from finished shoppings), most
// often first, without what is already on the list.
export function usual(items, limit = 8) {
  const open = items.filter((i) => !i.cleared_at);
  const count = new Map();
  // A year of shoppings repeats the same few dozen names: each is looked up
  // on the open list once (this runs on every key typed in the box).
  const on = new Map();
  const isOn = (name) => { if (!on.has(name)) on.set(name, onList(open, name)); return on.get(name); };
  const twin = new Map();
  for (const i of items) {
    if (!i.cleared_at || !i.done) continue;
    if (isOn(i.name)) continue;
    if (!twin.has(i.name)) twin.set(i.name, twinOf(count, i.name));
    const k = twin.get(i.name);
    const c = count.get(k) || { name: i.name, n: 0, last: '' };
    c.n++;
    if (String(i.cleared_at) > c.last) { c.last = String(i.cleared_at); c.name = i.name; }
    count.set(k, c);
  }
  return [...count.values()].filter((c) => c.n >= 1).sort((a, b) => b.n - a.n || b.last.localeCompare(a.last)).slice(0, limit).map((c) => norm(c.name));
}

// The last finished shopping: everything cleared together, to bring back.
export function previousList(items) {
  const cleared = items.filter((i) => i.cleared_at);
  if (!cleared.length) return [];
  const last = cleared.reduce((m, i) => (String(i.cleared_at) > m ? String(i.cleared_at) : m), '');
  const open = items.filter((i) => !i.cleared_at);
  const seen = [];
  return cleared.filter((i) => String(i.cleared_at) === last).filter((i) => {
    if (onList(open, i.name) || seen.some((n) => key(n) === key(i.name) || sameThing(n, i.name))) return false;
    seen.push(i.name);
    return true;
  });
}

// One thing and many of it are the same item: "ביצה" and "ביצים",
// "עגבנייה" and "עגבניות", "תפוח" and "תפוחים". Only a singular beside its
// plural, so "חלב" is not "חלבה" and "לבן" is not "לבנה".
const PLURAL = /(יים|יות|ים|ות)$/;
const STEMS = new Map();
function stemOf(w) {
  let s = STEMS.get(w);
  if (s) return s;
  s = PLURAL.test(w) ? { plural: true, stem: plainLetters(w.replace(PLURAL, '')) } : { plural: false, stem: plainLetters(w.replace(/(ייה|יה|ה)$/, '')) };
  if (STEMS.size > 5000) STEMS.clear();
  STEMS.set(w, s);
  return s;
}
export function sameThing(a, b) {
  const x = key(a).split(' ');
  const y = key(b).split(' ');
  if (x.length !== y.length) return false;
  return x.every((w, n) => {
    if (w === y[n]) return true;
    const s = stemOf(w);
    const t = stemOf(y[n]);
    return s.plural !== t.plural && s.stem.length >= 2 && s.stem === t.stem;
  });
}

// Does one name stand for the other on a list? The same thing ("ביצה" and
// "ביצים"), or a plain one-word name and a kind of it ("חלב" and "חלב 3%").
// Two kinds of one thing are not the same: "גבינה לבנה" does not cover
// "גבינה צהובה", and "עוגת גבינה" does not cover "עוגת שיש".
export function covers(a, b) {
  const x = key(a);
  const y = key(b);
  if (!x || !y) return false;
  if (x === y || sameThing(x, y)) return true;
  const xs = x.split(' ');
  const ys = y.split(' ');
  if (xs.length !== 1 && ys.length !== 1) return false;
  return xs[0] === ys[0] || sameThing(xs[0], ys[0]);
}

// The key a name is counted under in `map`: an entry already there for one
// or many of the same thing ("ביצה" counts with "ביצים"), else its own.
// (Only names whose words share stems are compared, so a long history stays
// quick: `map.twins` files the keys by their stems.)
function twinOf(map, name) {
  const k = key(name);
  if (map.has(k)) return k;
  const loose = k.split(' ').map((w) => stemOf(w).stem).join(' ');
  if (!map.twins) map.twins = new Map();
  const near = map.twins.get(loose) || [];
  const hit = near.find((o) => sameThing(o, name));
  if (hit) return hit;
  near.push(k);
  map.twins.set(loose, near);
  return k;
}

// Already on the open list (so it is not added twice), also as one or many.
export function onList(items, name) {
  const k = key(name);
  return items.some((i) => !i.cleared_at && (key(i.name) === k || sameThing(i.name, name)));
}
// The name it is on the open list by ("ביצים" for "ביצה"), or null.
export function onListAs(items, name) {
  const k = key(name);
  const hit = items.find((i) => !i.cleared_at && (key(i.name) === k || sameThing(i.name, name)));
  return hit ? norm(hit.name) : null;
}

// The list as plain text, for an email or for printing.
export function listText(items) {
  return grouped(items).map((g) => g.label + ':\n' + g.items.filter((i) => !i.done).map((i) => '☐ ' + i.name + (i.qty ? ' (' + i.qty + ')' : '')).join('\n')).filter((s) => s.includes('☐')).join('\n\n');
}

// How much is left for the supermarket per week until the month ends, so
// the budget lasts: what is left divided by the weeks left (at least one).
// (The household's own month: with a month starting on the 10th, on the 5th
// there are 5 days left, not 26.)
export function perWeek(left, today = new Date(), startDay = 1) {
  if (!(left > 0)) return 0;
  const { day, days } = dayOfPeriod(today, startDay);
  const daysLeft = days - day + 1;
  return Math.floor(left / Math.max(1, daysLeft / 7));
}

// A week's basics for a household, by how many live there: [name, how many a
// week for each person, the unit, the least worth buying]. Kept short, the
// things nearly every home runs out of.
const BASICS = [
  ['חלב 3%', 1, 'ליטר', 2], ['ביצים', 3, 'ביצים', 12], ['לחם', 0.5, 'כיכרות', 1], ['קוטג׳', 0.5, 'גביעים', 1],
  ['גבינה לבנה', 0.34, 'גביעים', 1], ['יוגורט', 2, 'גביעים', 2], ['עגבניות', 0.5, 'ק״ג', 1], ['מלפפונים', 0.5, 'ק״ג', 1],
  ['בננות', 0.4, 'ק״ג', 1], ['תפוחים', 0.4, 'ק״ג', 1], ['בצל', 0.2, 'ק״ג', 1], ['תפוחי אדמה', 0.4, 'ק״ג', 1],
  ['חזה עוף', 0.35, 'ק״ג', 0.5], ['אורז', 0.15, 'ק״ג', 1], ['פסטה', 0.25, 'חבילות', 1], ['נייר טואלט', 0.25, 'חבילות', 1]
];
const UNIT_STEP = { 'ק״ג': 0.5, 'ביצים': 12 };
function amount(perPerson, people, unit, least) {
  const step = UNIT_STEP[unit] || 1;
  const n = Math.max(least, Math.ceil((perPerson * people) / step) * step);
  if (unit === 'ביצים') return n / 12 === 1 ? 'תבנית' : '×' + n / 12 + ' תבניות';
  return unit === 'ק״ג' ? n + ' ק״ג' : '×' + n;
}

// The advisor's list for the week: first what this home buys again and
// again, then the basics, each sized for the number of people; nothing that
// is already on the list. Every line says why it is there; all can be edited.
export function suggestList({ items = [], people = 2 } = {}) {
  const p = Math.max(1, Math.min(20, Math.round(Number(people) || 2)));
  const out = [];
  const seen = new Set();
  const take = (name, qty, why) => {
    const k = key(name);
    if (seen.has(k) || items.some((i) => !i.cleared_at && covers(i.name, name))) return;
    // "חלב" from the usual list covers "חלב 3%" from the basics, and back;
    // "גבינה צהובה" does not cover "גבינה לבנה".
    for (const s of seen) if (covers(s, k)) return;
    seen.add(k);
    out.push({ name: norm(name), qty, aisle: aisleOf(name), why });
  };
  for (const name of usual(items, 10)) take(name, null, 'קונים בדרך כלל');
  for (const [name, per, unit, least] of BASICS) take(name, amount(per, p, unit, least), 'לפי ' + (p === 1 ? 'נפש אחת' : p + ' נפשות'));
  return out;
}

// While typing: what this home has written before, for one tap. Every typed
// word must start a word of the name ("חל" finds "חלב 3%", "3" does not find
// "חלב 3%" by its middle). Most bought first; what is on the list already
// comes back marked, so it is not added twice.
export function suggestNames(items, typed, limit = 5) {
  const words = key(typed).split(' ').filter(Boolean);
  if (!words.length || words.join('').length < 2) return [];
  const seen = new Map();
  for (const i of items) {
    if (!key(i.name)) continue;
    const k = twinOf(seen, i.name);
    const s = seen.get(k) || { name: norm(i.name), n: 0, last: '' };
    s.n += i.cleared_at ? 1 : 0;
    const at = String(i.cleared_at || i.created_at || '');
    if (at > s.last) { s.last = at; s.name = norm(i.name); }
    seen.set(k, s);
  }
  const starts = (k) => { const parts = k.split(' '); return words.every((w) => parts.some((p) => p.startsWith(w))); };
  return [...seen.entries()]
    .filter(([k]) => k !== words.join(' ') && starts(k))
    .sort(([, a], [, b]) => b.n - a.n || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map(([, s]) => ({ name: s.name, on: onList(items, s.name) }));
}

// What most homes write, for a home with little history yet: "קוט" offers
// "קוטג׳", "שמנ" offers "שמנת חמוצה". After what this home bought before.
const COMMON = ['חלב 3%', 'חלב 1%', 'לחם', 'לחם מלא', 'חלה', 'פיתות', 'לחמניות', 'ביצים', 'גבינה לבנה', 'גבינה צהובה', 'קוטג׳', 'יוגורט', 'שמנת חמוצה', 'שמנת מתוקה', 'שמנת לבישול', 'חמאה', 'לבנה', 'מעדנים',
  'עגבניות', 'מלפפונים', 'בצל', 'שום', 'גזר', 'פלפל אדום', 'חסה', 'כרוב', 'קישואים', 'חצילים', 'תפוחי אדמה', 'בטטה', 'לימון', 'אבוקדו', 'פטרוזיליה', 'כוסברה', 'שמיר', 'נענע', 'פטריות', 'תפוחים', 'בננות', 'תפוזים', 'קלמנטינות', 'ענבים', 'אבטיח', 'מלון', 'תותים',
  'חזה עוף', 'שניצל', 'כרעיים', 'עוף שלם', 'כנפיים', 'בשר טחון', 'פרגיות', 'נקניקיות', 'פסטרמה', 'סלמון', 'טונה', 'דג אמנון',
  'אורז', 'פסטה', 'ספגטי', 'קוסקוס', 'פתיתים', 'קמח', 'סוכר', 'מלח', 'שמן קנולה', 'שמן זית', 'קטשופ', 'מיונז', 'חרדל', 'רסק עגבניות', 'רוטב עגבניות', 'טחינה', 'חומוס', 'עדשים', 'שעועית', 'תירס', 'זיתים', 'מלפפונים חמוצים', 'קפה', 'קפה נמס', 'תה', 'דבש', 'ריבה', 'ממרח שוקולד', 'חמאת בוטנים', 'קורנפלקס', 'שיבולת שועל', 'במבה', 'ביסלי', 'עוגיות', 'קרקרים', 'פריכיות', 'שוקולד', 'אבקת מרק', 'פפריקה', 'כמון', 'פלפל שחור', 'שמרים', 'אבקת אפייה',
  'מים מינרליים', 'סודה', 'קולה', 'מיץ תפוזים', 'יין לקידוש', 'מיץ ענבים', 'בירה',
  'ירקות קפואים', 'אפונה', 'שעועית ירוקה', 'גלידה', 'בורקס', 'פיצה קפואה', 'בצק עלים',
  'נייר טואלט', 'מגבות נייר', 'נוזל כלים', 'אבקת כביסה', 'מרכך כביסה', 'אקונומיקה', 'שקיות זבל', 'נייר אפייה', 'נייר כסף', 'ספוגים', 'טבליות למדיח', 'נרות שבת',
  'שמפו', 'סבון ידיים', 'משחת שיניים', 'מברשת שיניים', 'דאודורנט', 'חיתולים', 'מגבונים', 'מטרנה'];
export function commonNames(items, typed, have = [], limit = 5) {
  const words = key(typed).split(' ').filter(Boolean);
  if (!words.length || words.join('').length < 2) return [];
  const taken = new Set(have.map((n) => key(n)));
  const starts = (k) => { const parts = k.split(' '); return words.every((w) => parts.some((p) => p.startsWith(w))); };
  return COMMON.filter((n) => { const k = key(n); return k !== words.join(' ') && !taken.has(k) && starts(k) && !have.some((h) => sameThing(h, n)); })
    .slice(0, limit).map((name) => ({ name, on: onList(items, name) }));
}

// "חלב" typed while "חלב 3%" is on the list (or the other way round): the
// open item it may be, or null. The same name exactly is onList's job.
export function similarOnList(items, name) {
  const k = key(name);
  if (!k) return null;
  const hit = items.find((i) => {
    if (i.cleared_at) return false;
    const o = key(i.name);
    return o !== k && (o.startsWith(k + ' ') || k.startsWith(o + ' '));
  });
  return hit ? norm(hit.name) : null;
}

// A quantity one step up or down: a plain number ("2", "×3") changes, with
// nothing becoming 2 and 1 becoming nothing. A number with its unit steps
// the way it is bought: kilos and liters by a whole one, or by a half below
// one or from a half ("0.5 ק"ג" → "1 ק"ג", "1.5 ליטר" → "2 ליטר"), grams
// and milliliters by 100, bottles or packs by one (down to one: nothing).
// Anything else ("2-3", "שישייה") is left as it is (null), to be typed.
const BY_HALF = new Set(['ק"ג', 'ליטר']);
const BY_100 = new Set(['גרם', 'מ"ל']);
const COUNTED = new Set(['בקבוקים', 'פחיות', 'חבילות', 'אריזות', 'קופסאות', 'שקיות', 'יחידות', 'מגשים', 'קרטונים', 'תבניות', 'גביעים', 'צנצנות', 'מארזים', "יח'"]);
// One of them, as people write it ("1 חבילה"): one more is the plural.
const ONE_OF = { 'בקבוק': 'בקבוקים', 'פחית': 'פחיות', 'חבילה': 'חבילות', 'אריזה': 'אריזות', 'קופסה': 'קופסאות', 'קופסא': 'קופסאות', 'שקית': 'שקיות', 'יחידה': 'יחידות', 'מגש': 'מגשים', 'קרטון': 'קרטונים', 'תבנית': 'תבניות', 'גביע': 'גביעים', 'צנצנת': 'צנצנות', 'מארז': 'מארזים' };
export function stepQty(qty, by) {
  const s = String(qty || '').trim();
  if (!s) return by > 0 ? '2' : '';
  const m = s.match(/^[×x]?\s*(\d+)$/i);
  if (m) {
    const n = Number(m[1]) + by;
    return n <= 1 ? '' : String(Math.min(n, 99));
  }
  const u = s.match(/^(\d+(?:\.\d+)?)\s+(.+)$/);
  if (!u) return null;
  const n = Number(u[1]);
  // (The same unit however it was written: "ק״ג" with the Hebrew mark, "יח׳".)
  let unit = u[2].replace(/״/g, '"').replace(/׳/g, "'").replace(/^(יח|יח')$/, "יח'");
  if (ONE_OF[unit]) unit = ONE_OF[unit];
  const round = (x) => String(Math.round(x * 10) / 10);
  if (BY_HALF.has(unit)) {
    const half = n < 1 || (by > 0 ? n % 1 !== 0 : n <= 1 || n % 1 !== 0);
    const next = half ? Math.round((n + by * 0.5) * 2) / 2 : n + by;
    return next < 0.5 || next > 99 ? null : round(next) + ' ' + unit;
  }
  if (BY_100.has(unit)) {
    const next = n + by * 100;
    return next < 100 || next > 9900 ? null : round(next) + ' ' + unit;
  }
  if (COUNTED.has(unit)) {
    const next = n + by;
    if (next > 99) return null;
    return next <= 1 ? '' : round(next) + ' ' + unit;
  }
  return null;
}

// What people say into the mic, with no commas ("חלב שתי חלות וקילו
// עגבניות", "תוסיף לחם ביצים ונייר טואלט"), as a typed line with commas
// ("חלב, שתי חלות, קילו עגבניות"), for parseItems and for the person to
// see and fix before adding. A thing we know ("לחם", "גבינה צהובה") starts
// a new item; a word we don't ("תנובה", "צהובה") belongs to the item before
// it; a number or a unit starts a new item with its amount. Text that
// already has commas is left as it is.
const SAY_FILLER = new Set(['תוסיף', 'תוסיפי', 'תוסיפו', 'להוסיף', 'הוסף', 'תרשום', 'תרשמי', 'לרשום', 'תכתוב', 'תכתבי', 'צריך', 'צריכים', 'צריכה', 'גם', 'וגם', 'עוד', 'בבקשה', 'קנה', 'לקנות', 'תקנה', 'תקני', 'ו', 'את', 'אה', 'אממ', 'ברשימה', 'לרשימה']);
const SAY_UNITS = ['קילו', 'ק"ג', 'קג', 'גרם', 'ליטר', 'חבילה', 'חבילות', 'בקבוק', 'בקבוקי', 'בקבוקים', 'שקית', 'שקיות', 'קופסה', 'קופסת', 'קופסאות', 'מגש', 'מגשים', 'תבנית', 'תבניות', 'שישייה', 'שישיית', 'זוג', 'חצי', 'רבע'];
const isAmount = (w) => /^\d+([.,]\d+)?$/.test(w) || Object.prototype.hasOwnProperty.call(WORDS, w);
const isUnit = (w) => SAY_UNITS.includes(w);
const knownAlone = (w) => !FROZEN.test(w) && aisleOf(w) !== 'other' && aisleOf(w) !== 'frozen';
// "וקילו", "ועגבניות", "ושתי": the "ו" is "and" when the rest is a thing,
// an amount or a unit ("ורד" stays "ורד").
const dropAnd = (w) => {
  if (w.length < 3 || w[0] !== 'ו' || w === 'וחצי') return w;
  const rest = w.slice(1);
  return isAmount(rest) || isUnit(rest) || knownAlone(rest) || COMMON.some((c) => key(c).split(' ')[0] === key(rest)) ? rest : w;
};
export function spokenList(text) {
  const s = norm(text);
  if (!s || /[,،\n;]/.test(s)) return s;
  // Each word, and whether it was said with "ו" ("ואורז"): an "and" that
  // starts the next thing.
  const said = s.split(' ').map((w) => ({ w: dropAnd(w), and: dropAnd(w) !== w })).filter((x) => !SAY_FILLER.has(x.w));
  const words = said.map((x) => x.w);
  const items = [];
  let cur = null; // { words: [], named: bool }
  const start = () => { cur = { words: [], named: false }; items.push(cur); };
  const digits = (w) => (Object.prototype.hasOwnProperty.call(WORDS, w) ? String(WORDS[w]) : w);
  const hasAmount = (it) => it.words.some((x) => isAmount(x) || isUnit(x) || /^(ו?חצי|רבע)$/.test(x));
  // "עגבניות קילו וחצי ואורז": the amount said before "ואורז" was the
  // tomatoes' (the "ו" starts the next thing), when they have none yet.
  const andBefore = (i) => {
    if (!said[i].and || !cur || cur.named || !cur.words.length || items.length < 2) return;
    const prev = items[items.length - 2];
    if (!hasAmount(prev)) { prev.words.push(...cur.words.map(digits)); cur.words = []; }
  };
  for (let i = 0; i < words.length;) {
    const w = words[i];
    if (w === 'וחצי' && cur && !cur.named) { cur.words.push(w); i++; continue; }
    // "קילו עגבניות וחצי קילו מלפפונים": "and half a kilo" of the next thing.
    if (w === 'וחצי' && isUnit(words[i + 1] || '')) { start(); cur.words.push('חצי'); i++; continue; }
    // "חלב שלוש אחוז": the fat of the milk, part of its name ("חלב 3%").
    if (isAmount(w) && /^(אחוז|אחוזים)$/.test(words[i + 1] || '')) {
      if (!cur) start();
      cur.words.push(digits(w) + '%');
      i += 2;
      continue;
    }
    // Two amounts in a row ("חלב שתיים ושלוש לחמניות"): the first was the
    // amount of the thing before it.
    if (isAmount(w) && cur && !cur.named && cur.words.length && cur.words.every(isAmount) && items.length > 1) {
      const prev = items[items.length - 2];
      if (!prev.words.some((x) => isAmount(x) || isUnit(x))) { prev.words.push(...cur.words.map(digits)); cur.words = []; }
    }
    if (isAmount(w) || (isUnit(w) && !(cur && !cur.named && cur.words.length))) {
      // A new item begins with its amount, unless the amount is still being said
      // ("שני קילו", "קילו וחצי").
      if (!cur || cur.named) start();
      cur.words.push(w); i++;
      continue;
    }
    // The longest common name here ("גבינה צהובה", "חזה עוף", "נייר טואלט").
    let len = 0;
    for (let n = Math.min(3, words.length - i); n >= 2 && !len; n--) {
      const k = key(words.slice(i, i + n).join(' '));
      if (COMMON.some((c) => key(c) === k || sameThing(c, k))) len = n;
    }
    andBefore(i);
    if (len || knownAlone(w)) {
      if (!cur || cur.named) start();
      cur.words.push(...words.slice(i, i + (len || 1)));
      cur.named = true; i += len || 1;
      continue;
    }
    if (!cur) start();
    cur.words.push(w);
    if (!isUnit(w)) cur.named = true;
    i++;
  }
  // An amount said after its thing, with nothing named after it ("ביצים
  // שתי תבניות", "לחם שתיים"): the amount of the thing before it, not a
  // thing of its own.
  const out = [];
  for (const it of items) {
    const prev = out[out.length - 1];
    if (prev && !it.named && it.words.length && it.words.every((x) => isAmount(x) || isUnit(x) || /^(ו?חצי|רבע)$/.test(x)) && !hasAmount(prev)) prev.words.push(...it.words.map(digits));
    else out.push(it);
  }
  return out.map((it) => it.words.join(' ')).filter(Boolean).join(', ');
}

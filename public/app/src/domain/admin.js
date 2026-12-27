// The owner dashboard's small calculations: the greeting, how long ago,
// where in the app people spend their actions, and the best day. Pure.
import { isSnoozed, dayIL } from './inbox.js';

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const MONTHS = ['בינואר', 'בפברואר', 'במרץ', 'באפריל', 'במאי', 'ביוני', 'ביולי', 'באוגוסט', 'בספטמבר', 'באוקטובר', 'בנובמבר', 'בדצמבר'];

export function greeting(now = new Date()) {
  const h = now.getHours();
  const hello = h < 5 ? 'לילה טוב' : h < 12 ? 'בוקר טוב' : h < 17 ? 'צהריים טובים' : h < 21 ? 'ערב טוב' : 'לילה טוב';
  return { hello, date: 'יום ' + DAYS[now.getDay()] + ', ' + now.getDate() + ' ' + MONTHS[now.getMonth()] };
}

export function ago(iso, now = new Date()) {
  const min = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60000));
  if (min < 1) return 'עכשיו';
  if (min < 60) return 'לפני ' + min + ' דק׳';
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? 'לפני שעה' : h === 2 ? 'לפני שעתיים' : 'לפני ' + h + ' שעות';
  return 'אתמול';
}

// Where people spend their actions (30 days), by part of the app.
const AREAS = [
  { key: 'money', label: 'כסף ותנועות', test: (n) => n === 'tx_add' || n.startsWith('import_') || n === 'export' || n === 'restore' },
  { key: 'advisor', label: 'יועץ', test: (n) => n.startsWith('advisor_') || n.startsWith('learn_') },
  { key: 'shop', label: 'קניות', test: (n) => n.startsWith('shop_') || n.startsWith('price_') },
  { key: 'goals', label: 'יעדים וביחד', test: (n) => n.startsWith('decision_') || n === 'trip_plan' },
  { key: 'learn', label: 'למידה וחדשות', test: (n) => n === 'lesson_done' || n === 'news_open' },
  { key: 'start', label: 'הרשמה והתחלה', test: (n) => n.startsWith('onboard_') || n.startsWith('guide_') || n === 'first_value' }
];
export function areas(use = []) {
  const m = new Map();
  for (const u of use) {
    const name = String(u.name || '');
    if (name === 'app_open') continue;
    const a = AREAS.find((x) => x.test(name));
    const key = a ? a.key : 'other';
    m.set(key, (m.get(key) || 0) + (Number(u.count) || 0));
  }
  const total = [...m.values()].reduce((s, n) => s + n, 0);
  if (!total) return [];
  return [...m.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([key, n]) => ({
    key, label: key === 'other' ? 'אחר' : AREAS.find((x) => x.key === key).label, n, pct: Math.round((n / total) * 100)
  }));
}

// Today the busiest day of the month (or, failing that, of two weeks).
export function record(daily = []) {
  if (daily.length < 7) return null;
  const today = daily[daily.length - 1].active;
  if (!(today > 0)) return null;
  const beats = (days) => days.length > 1 && today > Math.max(...days.slice(0, -1).map((d) => d.active));
  if (daily.length >= 28 && beats(daily.slice(-30))) return { today, span: 'month' };
  if (beats(daily.slice(-14))) return { today, span: 'twoWeeks' };
  return null;
}

// ── the main screen's tiles ("בנטו") ──

// Requests that wait for the owner: open, not archived, and the person
// wrote last. The newest first.
// Requests set aside until tomorrow (f.snooze, or newer ones by id in snoozed) do not wait.
export function waiting(items = [], snoozed = {}, now = new Date()) {
  return (items || []).filter((f) => !f.archived && !f.closed && f.last_by !== 'owner' && !isSnoozed(f, snoozed, now))
    .sort((a, b) => String(b.last_at).localeCompare(String(a.last_at)));
}

// The last price load, in a few words: how many chains loaded out of how
// many, and whether it is still running, fine, partly fine or failed.
export function night(state, now = new Date()) {
  if (!state) return null;
  if (state.running) return { status: 'running', ok: (state.chainsDone || []).filter((c) => c.count > 0 && !c.error).length, total: state.parts || state.mainChains || 0, failed: [] };
  const run = state.lastRun;
  if (!run) return { status: 'none', ok: 0, total: state.mainChains || 0, failed: [] };
  // A branch near a family (c.branch) is not a chain: only one that failed
  // shows, among the failed ones.
  const all = Array.isArray(run.chains) ? run.chains : [];
  const chains = all.filter((c) => c && !c.branch);
  const good = chains.filter((c) => c && c.count > 0 && !c.error);
  const failed = chains.filter((c) => c && !(c.count > 0 && !c.error)).map((c) => c.name || c.key)
    .concat(all.filter((c) => c && c.branch && c.error).map((c) => c.name || c.key));
  const total = chains.length || state.mainChains || 0;
  const hours = run.ended_at ? Math.round((now.getTime() - Date.parse(run.ended_at)) / 3600000) : null;
  const status = run.error && !good.length ? 'failed' : failed.length || run.error ? 'partial' : 'ok';
  return { status, ok: good.length, total, failed, added: Number(run.added) || 0, hours };
}

// The numbers for "today" or "this week", from the stats the dashboard has.
export function span(s, range = 'day') {
  if (!s) return null;
  const daily = s.daily || [];
  const days = range === 'week' ? daily.slice(-7) : daily.slice(-1);
  const byDay = (s.funnel && s.funnel.byDay) || {};
  const signups = days.reduce((n, d) => n + (Number(byDay[d.day]) || 0), 0);
  const cost = days.reduce((n, d) => n + (Number(d.cost) || 0), 0);
  const prev = range === 'week' ? null : daily[daily.length - 2];
  const active = range === 'week' ? s.active.week : s.active.day;
  return {
    active, signups, cost: '$' + cost.toFixed(2),
    diff: prev ? active - prev.active : null,
    series: daily.slice(-14).map((d) => d.active)
  };
}

// The order of the tiles: what the owner saved, with any new tile next to
// the one it follows by default;
// tiles that no longer exist are dropped.
export function tileOrder(saved, keys) {
  const list = Array.isArray(saved) ? saved.filter((k, i) => keys.includes(k) && saved.indexOf(k) === i) : [];
  // A new tile goes in after the one it follows by default (first if none).
  keys.forEach((k, i) => {
    if (list.includes(k)) return;
    const prev = keys.slice(0, i).reverse().find((x) => list.includes(x));
    list.splice(prev ? list.indexOf(prev) + 1 : 0, 0, k);
  });
  return list;
}
export function swap(order, a, b) {
  const next = [...order];
  const i = next.indexOf(a);
  const j = next.indexOf(b);
  if (i < 0 || j < 0) return next;
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

// Minutes as people say them: "45 דק׳", "2:05 שע׳".
export function duration(min = 0) {
  const m = Math.max(0, Math.round(Number(min) || 0));
  return m < 60 ? m + ' דק׳' : Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ' שע׳';
}

// Time in the app for "today" or "this week": in total and per person who was
// in, and whether any of it is an estimate (days before minutes were saved).
export function timeIn(usage, range = 'day') {
  const days = (usage && usage.byDay) || [];
  if (!days.length) return null;
  const pick = range === 'week' ? days.slice(-7) : days.slice(-1);
  const minutes = pick.reduce((n, d) => n + (Number(d.minutes) || 0), 0);
  const people = pick.reduce((n, d) => n + (Number(d.people) || 0), 0);
  return { minutes, perPerson: people ? Math.round(minutes / people) : 0, estimate: pick.some((d) => d.estimate) };
}

// Every usage event in plain Hebrew (the owner's "what people use" list).
const EVENT_NAMES = {
  app_open: 'פתיחות', open_desktop: 'פתיחות במחשב', open_mobile: 'פתיחות בטלפון (דפדפן)', open_installed: 'פתיחות באפליקציה המותקנת',
  tx_add: 'הוספת תנועה', import_done: 'ייבוא', import_open: 'פתחו העלאה', import_fail: 'ייבוא שנכשל', export: 'ייצוא', restore: 'שחזור',
  advisor_ask: 'שאלות ליועץ', advisor_talk: 'שיחה קולית', learn_auto: 'עדכון אוטומטי מהיועץ', learn_undo: 'ביטול עדכון של היועץ',
  decision_open: 'החלטה חדשה', decision_message: 'הודעות ביחד', trip_plan: 'תכנון טיול', news_open: 'חדשות', lesson_done: 'שיעור', shortcut: 'קיצור דרך', howto: 'מדריך "איך עושים"',
  guide_step: 'צעד במסלול התחלה', guide_skip: 'דילוג במסלול', guide_start: 'התחילו את מסלול ההתחלה', guide_upload: 'העלאה מתוך המסלול', guide_skip_step: 'דילוג על צעד במסלול',
  onboard_0: 'הרשמה: מסך פתיחה', onboard_1: 'הרשמה: מי אתם', onboard_2: 'הרשמה: מה רלוונטי', onboard_3: 'הרשמה: כרטיסים', onboard_4: 'הרשמה: הכנסה', onboard_5: 'הרשמה: פרטיות', onboard_done: 'הרשמה הושלמה',
  share: 'שיתוף עם חבר', share_joined: 'חבר הצטרף דרך שיתוף', share_in: 'נכנסו מקישור שיתוף', share_pick: 'בחרו איך לשתף',
  repair_shown: 'הוצע תיקון נתונים', repair_fix: 'תיקנו נתונים', repair_skip: 'דילגו על תיקון',
  first_value: 'חודש ראשון מהנתונים שלהם', shop_add: 'הוספה לרשימת קניות', shop_done: 'סימון "נקנה"', shop_reuse: 'רשימה שחזרה לשימוש',
  picture_open: 'פתחו את "התמונה המלאה"', picture_add: 'הוסיפו מקור לתמונה', picture_check: 'בדקו את התמונה', picture_cards_only: 'רק כרטיסי אשראי', picture_cards_only_undo: 'ביטול "רק כרטיסים"',
  transfer_mark: 'סימון העברה', transfer_undo: 'ביטול העברה', transfer_yes: 'אישרו העברה', transfer_no: 'לא העברה', transfer_days: 'שינוי ימי העברה',
  move_bit_refund: 'ביט: החזר', move_bit_income: 'ביט: הכנסה', move_bit_own: 'ביט: בין חשבונות שלנו', move_invest_move: 'השקעה: העברה', move_invest_income: 'השקעה: הכנסה',
  fixed_open: 'פתחו הוצאות קבועות', fixed_ok: 'אישרו הוצאה קבועה', fixed_link: 'קישרו הוצאה קבועה',
  price_open: 'פתחו השוואת מחירים', price_pick: 'בחרו מוצר בהשוואה', price_notify: 'ביקשו התראה על מחיר',
  shop_list_open: 'פתחו רשימת קניות', shop_list_new: 'רשימת קניות חדשה', shop_list_delete: 'מחקו רשימת קניות', shop_edit: 'תיקנו מוצר ברשימה', shop_store: 'מצב בחנות', shop_trip_done: 'שמרו קנייה', shop_trips_open: 'פתחו "הקניות שלי"', shop_invite_open: 'פתחו "להזמין לרשימה"', shop_invite: 'יצרו קישור לרשימה', shop_invite_wa: 'שלחו הזמנה בוואטסאפ', shop_advisor_open: 'פתחו "היועץ מכין עגלה"', shop_advisor_add: 'הוסיפו עגלה של היועץ', shop_cart_build: 'היועץ הכין עגלה', shop_cart_recipe: 'עגלה ממתכון', receipt_scan: 'צילמו קבלה', receipt_save: 'שמרו קבלה', trip_receipt_scan: 'צילמו קבלה לקנייה', trip_receipt_save: 'שמרו קבלה לקנייה', price_open_first: 'השוואה מ"הרשימות שלי"', price_area: 'בחרו אזור למחירים', price_clubs: 'סימנו מועדונים', price_order_open: 'עברו להזמין באתר הרשת', price_paste_copy: 'העתיקו רשימה לאתר הרשת', price_list_copy: 'העתיקו רשימה לפי רשת', price_list_wa: 'שלחו רשימה לפי רשת בוואטסאפ', price_search_site: 'חיפשו מוצר באתר הרשת', price_open_line: 'השוואה מהשורה "הכי משתלם" ברשימה', shop_starter: 'הוסיפו מוצר מ"להתחיל עם" ברשימה ריקה', shop_ask: 'פתחו את היועץ מתפריט הרשימה', price_simple_pref: 'בחרו כשרות בשאלה הפשוטה (רבנות, מהדרין, בד"ץ)', shop_on_way: 'לחצו "יוצאים לקנות? להודיע בבית"', shop_on_way_wa: 'שלחו "יוצאים לקנות" בוואטסאפ', shop_voice: 'הוסיפו לרשימה בקול'
};
const FILE_WORDS = { xlsx: 'אקסל', xls: 'אקסל ישן', csv: 'CSV', pdf: 'PDF', image: 'צילום', other: 'אחר' };
const STEP_WORDS = { pick: 'לפני שבחרו קובץ', work: 'בזמן הקריאה', review: 'במסך הבדיקה', error: 'אחרי שגיאה' };
export function eventName(n = '') {
  if (EVENT_NAMES[n]) return EVENT_NAMES[n];
  let m;
  if ((m = /^mail_click_(\w+)$/.exec(n))) return 'לחיצה במייל (' + m[1] + ')';
  if ((m = /^import_file_(\w+)$/.exec(n))) return 'העלו ' + (FILE_WORDS[m[1]] || m[1]);
  if ((m = /^import_fail_(\w+)$/.exec(n))) return 'ייבוא נכשל (' + m[1] + ')';
  if ((m = /^import_abandon_(\w+)$/.exec(n))) return 'יצאו מהעלאה ' + (STEP_WORDS[m[1]] || m[1]);
  return n;
}

// ── the streak: days in a row that ended with every request answered ──
const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
// Waiting at the end of that day (Israel): someone wrote by then and had no
// answer by then. Archived and closed requests never wait.
function waitingOn(items, day) {
  return items.some((f) => {
    if (f.archived || f.closed) return false;
    const msgs = (f.messages || []).filter((m) => m.author !== 'note' && m.created_at && dayIL(new Date(m.created_at)) <= day);
    const last = msgs[msgs.length - 1];
    return !!last && last.author === 'user';
  });
}
// days: the streak (today counts once nothing waits; until then it is still
// open and yesterday's streak stands). week: Sunday to Saturday, each day
// 'ok' | 'miss' | 'open' (today, still waiting) | 'next' | 'none' (before the first request).
export function streak(items = [], now = new Date()) {
  const list = items || [];
  const today = dayIL(now);
  const first = list.flatMap((f) => (f.messages || []).map((m) => m.created_at)).filter(Boolean).sort()[0];
  const start = first ? dayIL(new Date(first)) : today;
  const status = (d) => (d > today ? 'next' : d < start ? 'none' : waitingOn(list, d) ? (d === today ? 'open' : 'miss') : 'ok');
  let days = 0;
  for (let d = status(today) === 'ok' ? today : addDays(today, -1); d >= start && days < 365; d = addDays(d, -1)) {
    if (waitingOn(list, d)) break;
    days++;
  }
  const dow = new Date(Date.parse(today + 'T12:00:00Z')).getUTCDay();
  const week = Array.from({ length: 7 }, (_, i) => { const d = addDays(today, i - dow); return { day: d, status: status(d) }; });
  return { days, today: status(today), week };
}

// ── one thing worth knowing about yesterday ──
// Yesterday against the two weeks before it (the middle value, so one odd day
// does not move it): people in, time in the app, sign-ups. The biggest real
// change is told; otherwise that it was an ordinary day.
const middle = (xs) => { const a = [...xs].sort((x, y) => x - y); return a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : 0; };
export function insight(s, now = new Date()) {
  if (!s || !Array.isArray(s.daily) || s.daily.length < 8) return null;
  const y = addDays(dayIL(now), -1);
  const before = (d) => d < y && d >= addDays(y, -14);
  const daily = s.daily.filter((d) => d.day <= y);
  const yd = daily.find((d) => d.day === y);
  const byDay = (s.funnel && s.funnel.byDay) || {};
  const use = ((s.usage && s.usage.byDay) || []);
  const yu = use.find((d) => d.day === y);
  const signupDays = daily.filter((d) => before(d.day)).map((d) => Number(byDay[d.day]) || 0);
  const cands = [];
  if (yd) cands.push({ key: 'active', v: Number(yd.active) || 0, m: middle(daily.filter((d) => before(d.day)).map((d) => Number(d.active) || 0)), min: 3 });
  if (yu && !yu.estimate) cands.push({ key: 'minutes', v: Number(yu.minutes) || 0, m: middle(use.filter((d) => before(d.day)).map((d) => Number(d.minutes) || 0)), min: 30 });
  if (yd) cands.push({ key: 'signups', v: Number(byDay[y]) || 0, m: middle(signupDays), min: 2 });
  const scored = cands.filter((c) => Math.abs(c.v - c.m) >= c.min)
    .map((c) => ({ ...c, pct: c.m > 0 ? Math.round(((c.v - c.m) / c.m) * 100) : null }))
    .filter((c) => c.pct === null ? c.v > 0 : Math.abs(c.pct) >= 30)
    .sort((a, b) => (Math.abs(b.pct ?? 999) - Math.abs(a.pct ?? 999)));
  const c = scored[0];
  const fmt = (k, v) => (k === 'minutes' ? duration(v) : String(Math.round(v * 10) / 10));
  const what = { active: ['היו', 'פעילים'], minutes: ['היו באפליקציה', 'בסך הכול'], signups: ['נרשמו', 'חדשים'] };
  if (!c) {
    if (!yd) return null;
    return { tone: 'calm', text: 'אתמול היה יום רגיל: ' + yd.active + ' פעילים, כמו בדרך כלל.', ask: 'מה היה מעניין אתמול לעומת השבועיים שלפניו?' };
  }
  const [verb, noun] = what[c.key];
  const up = c.v > c.m;
  const head = 'אתמול ' + verb + ' ' + fmt(c.key, c.v) + ' ' + noun;
  const text = c.pct === null
    ? head + ', ובדרך כלל אין בכלל.'
    : head + ', ' + Math.abs(c.pct) + '% ' + (up ? 'יותר' : 'פחות') + ' מהרגיל (בדרך כלל ' + fmt(c.key, c.m) + ').';
  const ask = 'למה אתמול ' + verb + ' ' + (up ? 'יותר' : 'פחות') + ' ' + noun + ' מהרגיל? מה היה שונה?';
  return { tone: up ? 'up' : 'down', key: c.key, text, ask };
}

// ── the morning story: what happened since yesterday, one card at a time ──
// Only cards that have something to say; each opens its part. On Sunday the
// last card is the week in numbers.
export function storySlides({ s = null, inbox = null, load = null, kosher = null, now = new Date() } = {}) {
  const out = [];
  if (inbox) {
    const w = waiting(inbox, {}, now);
    const ready = w.filter((f) => f.draft && f.draft.trim()).length;
    const oldest = w[w.length - 1];
    if (w.length) out.push({ key: 'inbox', icon: 'chat', title: 'פניות', tone: 'warn', big: String(w.length), line: w.length === 1 ? 'פנייה מחכה לך' : 'פניות מחכות לך',
      sub: (ready ? (ready === w.length ? (w.length === 1 ? 'יש לה כבר תשובה מוכנה. ' : 'לכולן יש כבר תשובה מוכנה. ') : ready + ' עם תשובה מוכנה. ') : '') + 'הכי ישנה: ' + oldest.who + ', ' + ago(oldest.last_at, now) + '.', btn: 'לעבור על הפניות' });
    else {
      const st = streak(inbox, now);
      out.push({ key: 'inbox', icon: 'chat', title: 'פניות', tone: 'ok', big: String(st.days), line: st.days === 1 ? 'יום שענית לכל הפניות' : 'ימים ברצף שענית לכל הפניות', sub: 'אין פניות שמחכות לך.', btn: 'לפניות' });
    }
  }
  const nt = night(load, now);
  if (nt && nt.status !== 'none') out.push({ key: 'prices', icon: 'cart', title: 'מחירי סופר', tone: nt.status === 'ok' ? 'ok' : nt.status === 'running' ? '' : 'warn', big: nt.ok + '/' + nt.total,
    line: nt.status === 'running' ? 'רשתות נטענו עד עכשיו, והטעינה עוד רצה' : nt.status === 'ok' ? 'רשתות נטענו הלילה, בלי תקלות' : nt.status === 'failed' ? 'הטעינה של הלילה נכשלה' : 'רשתות נטענו הלילה',
    sub: nt.failed.length ? 'לא נטענו: ' + nt.failed.join(', ') + '.' : nt.added ? 'נוספו ' + nt.added.toLocaleString('he-IL') + ' מחירים.' : '', btn: 'לטעינת המחירים' });
  if (s && Array.isArray(s.daily) && s.daily.length) {
    const y = addDays(dayIL(now), -1);
    const yd = s.daily.find((d) => d.day === y);
    const yu = ((s.usage && s.usage.byDay) || []).find((d) => d.day === y);
    const signups = (s.funnel && s.funnel.byDay && Number(s.funnel.byDay[y])) || 0;
    const ins = insight(s, now);
    if (yd) out.push({ key: 'activity', icon: 'chart', title: 'אתמול באפליקציה', tone: '', big: String(yd.active), line: yd.active === 1 ? 'משתמש נכנס אתמול' : 'משתמשים נכנסו אתמול',
      sub: [yu && yu.minutes ? 'זמן באתר ' + duration(yu.minutes) + (yu.estimate ? ' (הערכה)' : '') : '', signups ? (signups === 1 ? 'נרשם אחד חדש' : 'נרשמו ' + signups + ' חדשים') : '', ins && ins.tone !== 'calm' ? ins.text : ''].filter(Boolean).map((x) => x.replace(/\.$/, '')).join('. ') + '.',
      btn: 'לפעילות ולמשתמשים' });
  }
  const pending = kosher ? (kosher.pending || 0) + (kosher.conflict || 0) : 0;
  if (pending) out.push({ key: 'kashrut', icon: 'shield', title: 'כשרות', tone: '', big: String(pending), line: pending === 1 ? 'מוצר מחכה לבדיקת כשרות' : 'מוצרים מחכים לבדיקת כשרות', sub: 'הראשונים בתור הם מה שהכי הרבה משפחות קונות.', btn: 'לתור הכשרות' });
  // Sunday: the week that ended, in numbers.
  if (new Date(now).toLocaleDateString('en-US', { timeZone: 'Asia/Jerusalem', weekday: 'short' }) === 'Sun' && s) {
    const from = addDays(dayIL(now), -7);
    const inWeek = (d) => d >= from && d < dayIL(now);
    const answers = (inbox || []).reduce((n, f) => n + (f.messages || []).filter((m) => m.author === 'owner' && m.created_at && inWeek(dayIL(new Date(m.created_at)))).length, 0);
    const minutes = ((s.usage && s.usage.byDay) || []).filter((d) => inWeek(d.day)).reduce((n, d) => n + (Number(d.minutes) || 0), 0);
    const joined = Object.entries((s.funnel && s.funnel.byDay) || {}).filter(([d]) => inWeek(d)).reduce((n, [, v]) => n + (Number(v) || 0), 0);
    out.push({ key: 'week', icon: 'spark', title: 'השבוע שעבר במספרים', tone: '', week: [[String(answers), 'תשובות שלך לפניות'], [duration(minutes), 'זמן באתר, כל המשתמשים יחד'], [String(joined), 'נרשמו']], btn: '' });
  }
  return out;
}
// The story opens by itself once a day, in the morning or later.
export function storyDue(lastSeen, now = new Date()) {
  const hour = Number(new Date(now).toLocaleString('en-US', { timeZone: 'Asia/Jerusalem', hour: 'numeric', hour12: false })) % 24;
  return hour >= 6 && lastSeen !== dayIL(now);
}

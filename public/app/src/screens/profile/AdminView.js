import { html } from '../../lib/html.js';
import { useShopAsUser, setShopAsUser } from '../../lib/viewAs.js';
import { listGuestLinks, makeGuestLink, cancelGuestLink, guestUrl } from '../../data/guestLinks.js';
import { Icon } from '../../components/Icon.js';
import { api } from '../../lib/api.js';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { adminStats, adminLive, adminAsk, adminReengage, testMonthlyMail, sendMonthlyMail, priceReach, demoSession, demoRefresh, download } from '../../data/account.js';
import { MailBoard } from './MailBoard.js';
import { InboxView } from './InboxView.js';
import { KashrutTab } from './KashrutView.js';
import { TodayCard, PeopleCard } from './PeopleView.js';
import { Bento, useSwipeBack, buzz } from './AdminBento.js';
import { PageHero, Tabs, LiveIsland, CommandBar } from './AdminPage.js';
import { MorningStory } from './AdminStory.js';
import { adminFeedback } from '../../data/feedback.js';
import { showToast } from '../../lib/toast.js';
import { greeting, ago, areas, record, duration, waiting, night, timeIn, eventName, storySlides, storyDue } from '../../domain/admin.js';
import { dayIL } from '../../domain/inbox.js';
import { loadStart, loadState, kashrutList, kosherList, kosherConfirm, kosherOpenState, kosherOpenStart, kosherTodo } from '../../data/prices.js';
import { toCsv as kashrutCsv, sentBarcodes, readFilled, preselected, batches as kashrutBatches } from '../../domain/kashrutFile.js';
import { CERTS, NOT_KOSHER, certFromText, size, sizeOfProduct, sizeText } from '../../domain/prices.js';

const SCREEN_NAMES = { home: 'בית', money: 'כסף', together: 'ביחד', shop: 'קניות', plans: 'יעדים', assets: 'נכסים', login: 'כניסה', onboarding: 'הרשמה', other: 'אחר' };

// "(of which $x yours, $y system tasks)" under the AI cost.
function costParts(s) {
  const parts = [s.ownerCost30d ? '$' + s.ownerCost30d + ' שלך' : '', s.systemCost30d ? '$' + s.systemCost30d + ' משימות מערכת: חדשות, דוחות' : ''].filter(Boolean);
  return parts.length ? ' (מתוכם ' + parts.join(', ') + ')' : '';
}

// The fixed words from the app, in Hebrew, for the upload numbers.
const FAIL_WHY = { ai_off: 'ה-AI כבוי אצלם', excel: 'אקסל שלא נפתח', password: 'אקסל נעול בסיסמה', xls: 'אקסל ישן שלא נפתח', type: 'סוג קובץ לא נתמך', empty: 'קובץ ריק', pdf_scan: 'PDF סרוק בלי טקסט', image_big: 'תמונה גדולה מדי', no_rows: 'לא נמצאו תנועות', junk: 'לא נראה כמו פירוט', other: 'תקלה אחרת' };
const LEFT_AT = { pick: 'לפני שבחרו קובץ', work: 'בזמן הקריאה', review: 'במסך הבדיקה, לפני שמירה', error: 'אחרי שגיאה' };
const FILE_KIND = { xlsx: 'אקסל', xls: 'אקסל ישן', csv: 'CSV', pdf: 'PDF', image: 'צילום', other: 'אחר' };
const dmy = (iso) => iso.slice(8, 10) + '.' + iso.slice(5, 7);

// By week of sign-up: how far each group got. The number that matters most.
function CohortCard({ rows }) {
  if (!rows || !rows.length) return null;
  const pct = (n, of) => (of ? Math.round((n / of) * 100) + '%' : '–');
  return html`<div class="card stack admin-cohorts"><b>לפי שבוע הרשמה</b>
    <span class="faint" style="font-size:12px;line-height:1.5">כמה נרשמו בכל שבוע, וכמה מהם הגיעו לכל שלב. "חזרו" נספר רק למי שנרשם לפני יותר מ-8 ימים.</span>
    <div class="admin-weeks">${rows.map((r) => html`<div class="admin-week" key=${r.week}>
      <span class="admin-week-h"><b class="num">${dmy(r.week)}</b><span><b class="num">${r.signups}</b> נרשמו</span></span>
      <span class="admin-week-steps">
        <span>משק בית <b class="num">${r.household}</b></span>
        <span>יש נתונים <b class="num">${r.withData}</b> <span class="faint num">${pct(r.withData, r.signups)}</span></span>
        <span>העלו <b class="num">${r.imported}</b></span>
        <span>חזרו ${r.oldEnough ? html`<b class="num">${r.cameBack}</b> <span class="faint num">${pct(r.cameBack, r.oldEnough)}</span>` : html`<span class="faint">מוקדם</span>`}</span>
      </span></div>`)}</div>
  </div>`;
}

// Where uploads stop (30 days).
function UploadCard({ u }) {
  if (!u || !u.opened) return html`<div class="card stack admin-upload"><b>איפה נעצרים בהעלאה</b><span class="muted" style="font-size:13px">עוד אין נתונים. המדידה התחילה עכשיו, והמספרים יופיעו כשאנשים יעלו קבצים.</span></div>`;
  const list = (items, names) => items.map((x) => html`<div key=${x.key} style="display:flex;justify-content:space-between;font-size:13px"><span>${names[x.key] || x.key}</span><b class="num">${x.n}</b></div>`);
  return html`<div class="card stack admin-upload"><b>איפה נעצרים בהעלאה (30 יום)</b>
    <span style="font-size:14px">פתחו העלאה <b class="num">${u.opened}</b> · בחרו קובץ <b class="num">${u.picked}</b> · שמרו <b class="num">${u.saved}</b>${u.failedPeople ? html` · <span style="color:var(--danger)">נכשלו ${u.failedPeople}</span>` : ''}</span>
    ${u.reasons.length > 0 && html`<span class="faint" style="font-size:12px">למה נכשל</span>${list(u.reasons, FAIL_WHY)}`}
    ${u.leftAt.length > 0 && html`<span class="faint" style="font-size:12px">יצאו באמצע</span>${list(u.leftAt, LEFT_AT)}`}
    ${u.files.length > 0 && html`<span class="faint" style="font-size:12px">סוגי קבצים</span>${list(u.files, FILE_KIND)}`}
  </div>`;
}

// The owner's dashboard: who uses the app, who came back, what broke.
// The monthly summary email: see it in your own inbox, then send it to all.
function MonthlyMailCard() {
  const [busy, setBusy] = useState('');
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState('');
  const run = async (key, fn, done) => {
    setBusy(key); setNote('');
    try { setNote(done(await fn())); } catch (e) { setNote(e.message || 'לא נשלח. נסו שוב.'); }
    setBusy(''); setSure(false);
  };
  return html`<div class="card stack admin-monthly"><b>סיכום חודשי במייל</b>
    <span class="muted" style="font-size:13px;line-height:1.55">נשלח לבד ב-1 לכל חודש, יחד עם הדוח החודשי, רק למי שאישר באפליקציה שהוא רוצה. כל אחד מקבל כל חודש פעם אחת, ויכול להסיר את עצמו בלחיצה מהמייל או בפרופיל.</span>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button type="button" class="btn btn-ghost" style="width:auto;padding:6px 12px" disabled=${!!busy} onClick=${() => run('t', testMonthlyMail, (r) => 'נשלח אליך הסיכום של ' + r.month + ', עם המספרים של משק הבית שלך.')}>${busy === 't' ? 'שולח…' : 'ניסיון אליי'}</button>
      <button type="button" class=${'btn' + (sure ? '' : ' btn-ghost')} style="width:auto;padding:6px 12px" disabled=${!!busy} onClick=${() => (sure ? run('s', sendMonthlyMail, (r) => 'נשלחו ' + r.sent + ' מיילים (' + (r.month || '') + ').') : setSure(true))}>${busy === 's' ? 'שולח…' : sure ? 'בטוח? לשלוח לכולם' : 'לשלוח עכשיו את החודש האחרון'}</button>
    </div>
    ${note && html`<span role="status" style="font-size:13px">${note}</span>`}
  </div>`;
}

// Supermarket prices: which chains' price sites answer our server. Some
// block visitors from abroad, and our server is abroad.
function PriceReachCard() {
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState(null);
  const run = async () => { setBusy(true); try { setR(await priceReach()); } catch (e) { setR({ error: e.message || 'הבדיקה נכשלה' }); } setBusy(false); };
  const why = (x) => (x.paused ? 'בצד: לא נטען כרגע (האתר חוסם שרתים מחו"ל)' : x.ok ? 'עונה' : x.status === 403 ? 'חוסם (כנראה כי השרת בחו"ל)' : x.error === 'timeout' ? 'לא ענה בזמן' : x.status ? 'שגיאה ' + x.status : 'לא נגיש');
  return html`<div class="card stack admin-prices"><b>מחירי סופר: אילו רשתות נגישות מהשרת</b>
    <span class="muted" style="font-size:13px;line-height:1.55">בודק עכשיו, מהשרת שלנו, אם האתרים שבהם הרשתות מפרסמות מחירים עונים. לא נשמר כלום.</span>
    <button type="button" class="btn btn-ghost" style="width:auto;padding:6px 12px" disabled=${busy} onClick=${run}>${busy ? 'בודק…' : 'לבדוק עכשיו'}</button>
    ${r && r.error && html`<span role="status" style="font-size:13px">${r.error}</span>`}
    ${r && r.sites && html`<div role="status" class="stack" style="gap:4px;font-size:13px">
      <span>${r.sites.filter((x) => x.ok).length} מתוך ${r.sites.filter((x) => !x.paused).length} אתרים שאנחנו טוענים מהם עונים</span>
      ${r.sites.map((x) => html`<span key=${x.key}><b style=${'color:' + (x.paused ? 'var(--muted)' : x.ok ? 'var(--accent)' : 'var(--danger)')}>${x.paused ? '–' : x.ok ? '✓' : '✕'}</b> ${x.name}: ${why(x)}</span>`)}
    </div>`}
  </div>`;
}


// While the chains load: a cart rolling along the way, a product dropping
// into it for each chain done, and the chain being read now.
function CartLoader({ pct, done, current }) {
  const items = Math.min(done, 8);
  return html`<div class="cart-load" role="img" aria-label=${'טוען מחירים' + (current ? ': ' + current : '')}>
    <div class="cart-road"><span class="cart-go" style=${'inset-inline-start:calc(' + Math.min(96, Math.max(0, pct)) + '% - 34px)'}>
      <svg viewBox="0 0 64 52" width="64" height="52" aria-hidden="true">
        <g class="cart-goods">${Array.from({ length: items }, (_, i) => html`<rect key=${i} x=${16 + (i % 4) * 9} y=${18 - Math.floor(i / 4) * 8} width="8" height="8" rx="2" class=${'cart-good g' + (i % 4)} />`)}</g>
        <rect x="14" y="26" width="0" height="0" rx="2" class="cart-drop" />
        <path d="M4 8h8l6 26h32l6-18H15" class="cart-body" />
        <g class="cart-wheel" style="transform-origin:22px 43px"><circle cx="22" cy="43" r="5" /><path d="M22 38v10M17 43h10" /></g>
        <g class="cart-wheel" style="transform-origin:46px 43px"><circle cx="46" cy="43" r="5" /><path d="M46 38v10M41 43h10" /></g>
      </svg></span><span class="cart-line" style=${'width:' + Math.min(100, Math.max(0, pct)) + '%'}></span></div>
    <span class="cart-now">${current ? 'עכשיו בסל: ' + current : 'יוצאים לקניות…'}</span>
  </div>`;
}

// The catalog, loaded on the server part by part (what most families buy,
// then what families looked for and did not find). It goes on when this
// screen is closed; the card shows where it is, from the database itself.
function SeedCard() {
  const [st, setSt] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let on = true;
    const tick = async () => {
      const x = await loadState().catch(() => null);
      if (!on) return;
      if (x) setSt(x);
      setTimeout(() => { if (on) tick(); }, x && x.running ? 5000 : 30000);
    };
    tick();
    return () => { on = false; };
  }, []);
  const start = async () => { setErr(''); try { setSt(await loadStart()); } catch (e) { setErr(e.message || 'לא התחיל.'); } };
  return html`<div class="card stack price-seed"><b>קטלוג המוצרים שלנו</b>
    <span class="muted" style="font-size:13px;line-height:1.55">משפחות מקבלות מחירים מיד, מתוך הקטלוג הזה. המחירים נטענים בחינם מהקבצים הרשמיים של הרשתות (חוק שקיפות המחירים), ומתעדכנים לבד כל לילה. הטעינה רצה בשרת: אפשר לסגור את המסך.</span>
    ${st && html`<div class="price-seed-stats" role="status">
      <span><b class="num">${st.products}</b><small class="muted">מוצרים</small></span>
      <span><b class="num">${st.offers}</b><small class="muted">מחירים</small></span>
      <span><b class="num">${st.chains}</b><small class="muted">רשתות</small></span>
      <span><b class="num">${st.wanted}</b><small class="muted">חיפשו ולא נמצאו</small></span>
    </div>`}
    ${st && st.running && html`<${CartLoader} pct=${Math.round(((st.part - 0.5) / Math.max(1, st.parts)) * 100)} done=${(st.chainsDone || []).filter((c) => !c.error).length} current=${st.current} />`}
    ${st && st.running && html`<div class="price-seed-run">
      <span role="status">${st.free ? 'טוען רשת ' + st.part + ' מתוך ' + st.parts : 'טוען חלק ' + st.part + ' מתוך ' + st.parts}… נשמרו עד עכשיו ${st.added.toLocaleString('he-IL')} מוצרים</span></div>`}
    ${st && !st.running && st.endedAt && html`<span class="muted" style="font-size:13px">הטעינה האחרונה הסתיימה: נוספו ${st.added} מוצרים${st.cost ? ' · עלות $' + Number(st.cost).toFixed(2) : ''}.</span>`}
    ${st && st.error && html`<span role="alert" style="color:var(--danger)">${st.error}</span>`}
    ${err && html`<span role="alert" style="color:var(--danger)">${err}</span>`}
    ${st && st.chainsDone && st.chainsDone.length > 0 && html`<ul class="price-seed-chains">${st.chainsDone.map((c) => html`<li key=${c.key} class=${c.error ? 'bad' : 'ok'}><span>${c.error ? '✕' : '✓'} ${c.name}</span><small class="muted">${c.error ? 'לא נטען: ' + c.error : c.count.toLocaleString('he-IL') + ' מוצרים' + (c.deals > 0 ? ' · ' + c.deals.toLocaleString('he-IL') + ' מבצעים' : '') + (typeof c.cover === 'number' ? ' · ' + c.cover + ' מתוך ' + (c.coverOf || 500) + ' הנפוצים' : '')}</small>${c.coverDrop && html`<small class="price-seed-drop" role="alert">ירד מ-${c.coverDrop} בלילה הקודם: אולי הקובץ חלקי</small>`}</li>`)}</ul>`}
    ${!(st && st.running) && html`<button type="button" class="btn btn-ghost" style="width:auto" onClick=${start}>${st && st.products ? 'לעדכן מחירים מהרשתות עכשיו (חינם)' : 'לטעון מחירים מהרשתות (חינם)'}</button>`}
  </div>`;
}

// Which kashrut exactly, from the owner: what families put on their lists
// first, or a search for a whole product line ("טרה מהדרין") marked at once.
// The owner's word counts as confirmed.
const CERT_OPTIONS = [...CERTS.map((c) => c.name), NOT_KOSHER];
// The one-time lookup in Open Food Facts: the most common products whose
// kashrut is unknown, once each; what it finds stays on the product.
function OpenLookup() {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { kosherOpenState().then(setS).catch(() => setS(null)); }, []);
  // While it runs, the report is read again every few seconds.
  useEffect(() => {
    if (!s || !s.running) return undefined;
    const t = setTimeout(() => kosherOpenState().then(setS).catch(() => {}), 4000);
    return () => clearTimeout(t);
  }, [s]);
  const start = async () => {
    setBusy(true);
    try { setS(await kosherOpenStart(200)); } catch (err) { showToast(err.message || 'לא התחיל.'); }
    setBusy(false);
  };
  const certs = s ? Object.entries(s.certs || {}).sort((a, b) => b[1] - a[1]) : [];
  const withCert = certs.reduce((n, [, k]) => n + k, 0);
  return html`<div class="stack" style="gap:6px">
    <button type="button" class="btn btn-ghost" style="width:auto" disabled=${busy || (s && s.running)} onClick=${start}>${s && s.running ? 'בודק במאגר הפתוח…' : 'לבדוק כשרות במאגר הפתוח (200 מוצרים נפוצים)'}</button>
    ${s && (s.running || s.done_at) && html`<span class="muted" style="font-size:13px;line-height:1.55">${s.running ? 'נבדקו עד עכשיו ' : 'נבדקו '}${s.asked} מוצרים: ${s.found} נמצאו במאגר, ${withCert} עם כשרות מוגדרת${s.kosherNoCert ? ', ' + s.kosherNoCert + ' כתוב רק "כשר"' : ''}, ${s.missing} לא נמצאו${s.failed ? ', ' + s.failed + ' לא הצלחנו לבדוק' : ''}.${certs.length ? ' ' + certs.map(([c, k]) => c + ': ' + k).join(' · ') : ''}${s.error ? ' תקלה: ' + s.error : ''}</span>`}
  </div>`;
}
// The kashrut list as a file: download the common products still unknown,
// fill them in (by hand or with an AI), and bring the file back. Nothing is
// saved until the owner checks the rows; what they approve counts as theirs.
const CONF_NAMES = { high: 'ביטחון גבוה', medium: 'ביטחון בינוני', low: 'ביטחון נמוך' };
function KashrutFile() {
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState(null);
  const [sel, setSel] = useState(() => new Set());
  // Lists already handed out: their products are left out of the next one.
  const [skip, setSkip] = useState(() => new Set());
  const get = async () => {
    setBusy(true);
    try {
      const all = (await kosherTodo(Math.min(3000, 2000 + skip.size))).products;
      const products = all.filter((p) => !skip.has(p.barcode)).slice(0, 2000);
      download('products-to-find-kashrut.csv', kashrutCsv(products), 'text/csv;charset=utf-8');
      showToast('הורדו ' + products.length + ' מוצרים');
    } catch (err) { showToast(err.message || 'לא הצלחנו להוריד.'); }
    setBusy(false);
  };
  const skipFrom = async (e) => {
    const fs = [...(e.currentTarget.files || [])];
    e.currentTarget.value = '';
    const n = new Set(skip);
    for (const f of fs) for (const c of sentBarcodes(await f.text())) n.add(c);
    setSkip(n);
  };
  const open = async (e) => {
    const f = e.currentTarget.files && e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (!f) return;
    const d = readFilled(await f.text());
    setFile(d);
    setSel(new Set(d.rows.filter(preselected).map((r) => r.barcode)));
  };
  const save = async () => {
    const chosen = file.rows.filter((r) => sel.has(r.barcode));
    setBusy(true);
    try {
      for (const b of kashrutBatches(chosen)) await kosherConfirm(b.barcodes, b.cert);
      showToast('נשמרה כשרות ל-' + chosen.length + ' מוצרים');
      setFile(null);
    } catch (err) { showToast(err.message || 'לא נשמר.'); }
    setBusy(false);
  };
  const toggle = (c) => setSel((x) => { const n = new Set(x); n.has(c) ? n.delete(c) : n.add(c); return n; });
  return html`<div class="stack kashrut-file" style="gap:6px">
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button type="button" class="btn btn-ghost" style="width:auto" disabled=${busy} onClick=${get}>להוריד רשימה למילוי (2,000 מוצרים)</button>
      <label class="btn btn-ghost" style="width:auto">לדלג על רשימה שכבר נשלחה<input type="file" accept=".csv,text/csv" multiple onChange=${skipFrom} style="display:none" /></label>
      <label class="btn btn-ghost" style="width:auto">לטעון קובץ כשרות שמולא<input type="file" accept=".csv,text/csv" onChange=${open} style="display:none" /></label>
    </div>
    ${skip.size > 0 && html`<span class="muted" style="font-size:13px">הרשימה הבאה תהיה בלי ${skip.size.toLocaleString('he-IL')} המוצרים שכבר נשלחו.</span>`}
    ${file && html`<div class="stack" style="gap:6px">
      <span class="muted" style="font-size:13px;line-height:1.55">בקובץ: ${file.rows.length} מוצרים עם כשרות${file.unknown ? ', ' + file.unknown + ' "לא ידוע"' : ''}${file.bad.length ? ', ' + file.bad.length + ' שורות שלא הצלחנו לקרוא' : ''}. מסומן מראש רק מה שיש לו מקור ולא בביטחון נמוך. בדקו לפני שמירה: מה שתשמרו נחשב מאושר.</span>
      ${file.bad.length > 0 && html`<span class="muted" style="font-size:12px">${file.bad.slice(0, 5).map((b) => 'שורה ' + b.line + ': ' + b.why).join(' · ')}${file.bad.length > 5 ? ' · ועוד' : ''}</span>`}
      ${file.rows.length > 0 && html`<ul class="kosher-list">${file.rows.map((r) => html`<li key=${r.barcode}>
        <label><input type="checkbox" checked=${sel.has(r.barcode)} onChange=${() => toggle(r.barcode)} /><span><b>${r.cert}</b><small class="muted">${[r.name, r.barcode, CONF_NAMES[r.confidence], r.notes].filter(Boolean).join(' · ')}</small></span></label>
        ${r.source ? html`<a class="btn-text" href=${r.source} target="_blank" rel="noopener noreferrer">מקור</a>` : html`<span class="kosher kosher-unknown">בלי מקור</span>`}</li>`)}</ul>`}
      <div class="kosher-bar"><button type="button" class="btn btn-primary" style="width:auto" disabled=${busy || sel.size === 0} onClick=${save}>לשמור ${sel.size}</button><button type="button" class="btn btn-ghost" style="width:auto" onClick=${() => setFile(null)}>ביטול</button></div>
    </div>`}
  </div>`;
}
function KosherCard() {
  const [d, setD] = useState(false);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(() => new Set());
  const [cert, setCert] = useState('');
  const load = (text = q) => kosherList(text).then((x) => { setD(x); setSel(new Set()); }).catch(() => setD(null));
  const confirm = async (codes, c) => {
    if (!codes.length || !c) return;
    try { await kosherConfirm(codes, c); showToast('נשמר: ' + codes.length + ' מוצרים, ' + c); load(); } catch (err) { showToast(err.message || 'לא נשמר.'); }
  };
  // Opened on request, so the dashboard does not ask for it every time.
  if (d === false) return html`<div class="card stack kosher-admin"><b>איזו כשרות</b><span class="muted" style="font-size:13px">מוצרים שמשפחות קונות ועוד לא ידוע מה הכשרות שלהם, או קו מוצרים שלם בלחיצה.</span><button type="button" class="btn btn-ghost" style="width:auto" onClick=${() => { setD(undefined); load(''); }}>להציג מוצרים שמחכים</button><${OpenLookup} /><${KashrutFile} /></div>`;
  if (d === undefined) return html`<div class="card"><span class="muted">טוען…</span></div>`;
  if (d === null) return html`<div class="card"><span class="muted">רשימת הכשרות לא זמינה כרגע.</span></div>`;
  const toggle = (c) => setSel((x) => { const n = new Set(x); n.has(c) ? n.delete(c) : n.add(c); return n; });
  const all = d.waiting.length > 0 && sel.size === d.waiting.length;
  return html`<div class="card stack kosher-admin"><b>איזו כשרות</b>
    <span class="muted" style="font-size:13px;line-height:1.55">${d.products.toLocaleString('he-IL')} מוצרים בקטלוג · ${d.confirmed.toLocaleString('he-IL')} סימנתם. משפחה שבחרה כשרויות מקבלת לבד רק מוצר שהכשרות שלו ידועה ומתאימה לה. מה שתסמנו נחשב מאושר.</span>
    <${OpenLookup} /><${KashrutFile} />
    <form style="display:flex;gap:8px" onSubmit=${(e) => { e.preventDefault(); load(q); }}><input class="input" value=${q} placeholder="קו מוצרים: למשל טרה מהדרין" aria-label="חיפוש מוצר" onInput=${(e) => setQ(e.currentTarget.value)} style="flex:1;min-width:0" /><button class="btn btn-ghost" style="width:auto">לחפש</button></form>
    ${d.waiting.length === 0 ? html`<span class="muted">אין מוצרים שמחכים.</span>` : html`
      <label class="kosher-all"><input type="checkbox" checked=${all} onChange=${() => setSel(all ? new Set() : new Set(d.waiting.map((p) => p.barcode)))} /> לסמן את כל ${d.waiting.length} המוצרים ברשימה</label>
      <ul class="kosher-list">${d.waiting.map((p) => html`<li key=${p.barcode}>
      <label><input type="checkbox" checked=${sel.has(p.barcode)} onChange=${() => toggle(p.barcode)} /><span><b>${p.name}</b><small class="muted">${[p.fam ? p.fam + (p.fam === 1 ? ' משפחה קונה' : ' משפחות קונות') : '', p.maker, sizeText(sizeOfProduct(p)), p.barcode].filter(Boolean).join(' · ')}</small></span></label>
      ${(p.kosher_cert || certFromText(p.name)) && html`<span class="kosher kosher-unknown">${p.kosher_cert ? 'במאגר: ' + p.kosher_cert : 'בשם: ' + certFromText(p.name)}</span>`}</li>`)}</ul>`}
    ${sel.size > 0 && html`<div class="kosher-bar"><select class="input" aria-label="איזו כשרות" value=${cert} onChange=${(e) => setCert(e.currentTarget.value)} style="flex:1;min-width:0"><option value="">איזו כשרות כתובה על האריזה?</option>${CERT_OPTIONS.map((c) => html`<option key=${c} value=${c}>${c}</option>`)}</select>
      <button type="button" class="btn btn-primary" style="width:auto" disabled=${!cert} onClick=${() => confirm([...sel], cert)}>לסמן ${sel.size}</button></div>`}
  </div>`;
}

// Today the busiest day of the month (or of two weeks): a small celebration.
function Record({ daily }) {
  const r = record(daily || []);
  if (!r) return null;
  const month = r.span === 'month';
  return html`<div class=${'card admin-record' + (month ? ' is-month' : '')} role="status">
    <span class="admin-confetti" aria-hidden="true">${Array.from({ length: month ? 28 : 18 }, (_, i) => html`<i key=${i} style=${'--i:' + i}></i>`)}</span>
    <span class="admin-trophy" aria-hidden="true"><${Icon} name="spark" size=${18} /></span>
    <span><b>${month ? 'שיא חודשי' : 'שיא של שבועיים'}: ${r.today} פעילים היום</b><br /><span class="muted">יותר מכל יום ב-${month ? '30' : '14'} הימים האחרונים.</span></span>
  </div>`;
}

// A question about the numbers, answered by the AI from totals only.
const ASK_EXAMPLES = ['כמה נרשמו השבוע לעומת שבוע שעבר?', 'איפה אנשים נתקעים בהעלאה?', 'מה הכי השתנה בחודש האחרון?'];
// first: a question to ask at once (the insight tile's "why?").
function AskCard({ s, first = '' }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState(null);
  const ask = async (text) => {
    const t = String(text ?? q).trim();
    if (t.length < 3 || busy) return;
    setQ(t); setBusy(true); setAnswer(null);
    try { setAnswer({ q: t, text: (await adminAsk(t, s)).answer }); } catch (err) { setAnswer({ q: t, error: err.message || 'לא התקבלה תשובה. נסו שוב.' }); }
    setBusy(false);
  };
  useEffect(() => { if (first) ask(first); }, [first]);
  return html`<div class="card stack admin-ask">
    <b class="admin-ask-title"><span class="admin-spark" aria-hidden="true"><${Icon} name="spark" size=${16} /></span>שאלו את הנתונים</b>
    <form class="admin-ask-row" onSubmit=${(e) => { e.preventDefault(); ask(); }}>
      <input class="input" value=${q} maxlength="400" placeholder="למשל: כמה מהנרשמים השבוע כבר העלו פירוט?" aria-label="שאלה על הנתונים" onInput=${(e) => setQ(e.currentTarget.value)} />
      <button type="submit" class="btn" style="width:auto" disabled=${busy || q.trim().length < 3}>${busy ? 'חושב…' : 'לשאול'}</button>
    </form>
    <div class="admin-ask-chips">${ASK_EXAMPLES.map((x) => html`<button type="button" class="chip" key=${x} disabled=${busy} onClick=${() => ask(x)}>${x}</button>`)}</div>
    ${busy && html`<div class="admin-ask-wait" role="status"><i></i><i></i><i></i><span class="sr-only">חושב…</span></div>`}
    ${answer && html`<div class=${'admin-ask-answer' + (answer.error ? ' is-error' : '')} role="status" aria-live="polite"><small class="faint">${answer.q}</small><p>${answer.error || answer.text}</p></div>`}
    <span class="faint" style="font-size:11.5px">נשלחים ל-AI רק סיכומים (מספרים לפי יום ושבוע), בלי שמות ובלי מיילים. כל שאלה עולה כסנט או שניים.</span>
  </div>`;
}

// What is happening right now: the last meaningful moments, newest first.
function FeedCard({ items, limit = 14 }) {
  if (!items) return null;
  const now = new Date();
  return html`<div class="card stack admin-feed"><b>מה קורה עכשיו</b>
    ${items.length === 0 ? html`<span class="muted">שקט ביומיים האחרונים.</span>` : html`<ol class="admin-feed-list">
      ${items.slice(0, limit).map((x, i) => html`<li key=${i} class=${'is-' + x.kind} style=${'--i:' + i}><span class="admin-feed-dot" aria-hidden="true"></span><span class="admin-feed-t"><b>${x.who}</b> ${x.what}</span><span class="faint admin-feed-when">${ago(x.at, now)}</span></li>`)}
    </ol>`}
  </div>`;
}

// Active people each day: two weeks or a month.
function DailyChart({ daily }) {
  const [span, setSpan] = useState(14);
  if (!daily || !daily.length) return null;
  const days = daily.slice(-span);
  const top = Math.max(1, ...days.map((x) => x.active));
  return html`<div class="card stack admin-daily">
    <span style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b>${span === 14 ? '14 הימים האחרונים' : '30 הימים האחרונים'}</b>
      <span class="seg" role="group" aria-label="תקופה">${[14, 30].map((n) => html`<button type="button" key=${n} class=${'seg-btn' + (span === n ? ' on' : '')} aria-pressed=${span === n} onClick=${() => setSpan(n)}>${n === 14 ? 'שבועיים' : 'חודש'}</button>`)}</span></span>
    <div key=${span} style="display:flex;align-items:flex-end;gap:${span === 14 ? 4 : 2}px;height:90px" aria-label="פעילים לפי יום">
      ${days.map((d, i) => html`<div title=${d.day + ': ' + d.active + ' פעילים, $' + d.cost} style="flex:1;display:flex;flex-direction:column;align-items:center;gap:2px;justify-content:flex-end;height:100%">
        ${span === 14 && html`<span class="num faint" style="font-size:10px">${d.active || ''}</span>`}
        <i class="admin-bar" style=${'display:block;width:100%;border-radius:3px 3px 0 0;background:var(--accent);height:' + Math.max(2, Math.round((d.active / top) * 70)) + 'px;animation-delay:' + (i * (span === 14 ? 35 : 18)) + 'ms'}></i>
        <span class="num faint" style="font-size:9px">${span === 14 || i % 5 === 0 || i === days.length - 1 ? Number(d.day.slice(8)) : ''}</span></div>`)}
    </div><span class="faint" style="font-size:11px">גובה = משתמשים פעילים ביום. מעבר עם העכבר מראה גם את עלות ה-AI.</span></div>`;
}

// Minutes in the app each day (two weeks). Days before minutes were saved
// are an estimate from what people did, drawn lighter.
function TimeChart({ usage }) {
  const days = ((usage && usage.byDay) || []).slice(-14);
  if (!days.length) return null;
  const top = Math.max(1, ...days.map((d) => d.minutes));
  const total = days.reduce((n, d) => n + d.minutes, 0);
  return html`<div class="card stack admin-time">
    <span style="display:flex;justify-content:space-between;align-items:baseline;gap:8px"><b>זמן באתר, 14 הימים האחרונים</b><b>${duration(total)}</b></span>
    <div style="display:flex;align-items:flex-end;gap:4px;height:90px" aria-label="דקות באתר לפי יום">
      ${days.map((d, i) => html`<div key=${d.day} title=${d.day + ': ' + duration(d.minutes) + ', ' + d.people + ' אנשים' + (d.estimate ? ' (הערכה)' : '')} style="flex:1;display:flex;flex-direction:column;align-items:center;gap:2px;justify-content:flex-end;height:100%">
        <i class=${'admin-bar' + (d.estimate ? ' is-guess' : '')} style=${'display:block;width:100%;border-radius:3px 3px 0 0;height:' + Math.max(2, Math.round((d.minutes / top) * 70)) + 'px;animation-delay:' + i * 35 + 'ms'}></i>
        <span class="num faint" style="font-size:9px">${Number(d.day.slice(8))}</span></div>`)}
    </div>
    <span class="faint" style="font-size:12px">${usage.since ? 'נמדד מ-' + usage.since.slice(8, 10) + '.' + usage.since.slice(5, 7) + ': כל דקה שהאפליקציה פתוחה על המסך. הימים שלפני (בהיר) הם הערכה לפי הפעולות.' : 'עוד לא נמדד: זו הערכה לפי הפעולות באפליקציה. המדידה מתחילה עם העדכון.'} החשבונות שלך לא נספרים.</span>
  </div>`;
}

// Where people spend their actions (30 days): a ring that draws itself.
const AREA_COLORS = ['var(--accent)', 'var(--income)', '#7aa7e0', '#c98a3e', '#b07ad6', 'var(--danger)', 'var(--faint)'];
function UseDonut({ use }) {
  const a = areas(use || []);
  if (!a.length) return null;
  let at = 0;
  return html`<div class="card admin-donut"><b>איפה משתמשים (30 יום)</b>
    <div class="admin-donut-body">
      <svg viewBox="0 0 42 42" width="132" height="132" aria-hidden="true"><circle cx="21" cy="21" r="15.9" fill="none" stroke="var(--line)" stroke-width="6" />
        ${a.map((x, i) => { const seg = html`<circle key=${x.key} class="admin-donut-seg" cx="21" cy="21" r="15.9" fill="none" stroke=${AREA_COLORS[i % AREA_COLORS.length]} stroke-width="6" pathLength="100" stroke-dasharray=${Math.max(0, x.pct - 0.6) + ' ' + (100 - Math.max(0, x.pct - 0.6))} stroke-dashoffset=${-at} style=${'animation-delay:' + i * 0.12 + 's'} />`; at += x.pct; return seg; })}
      </svg>
      <ul class="admin-donut-legend">${a.map((x, i) => html`<li key=${x.key}><i style=${'background:' + AREA_COLORS[i % AREA_COLORS.length]}></i>${x.label}<b class="num">${x.pct}%</b></li>`)}</ul>
    </div></div>`;
}

// One plain sentence for the main screen, from what the dashboard already
// has. No AI: free and always the same for the same numbers.
export function adminSummary(s) {
  const c = (s.cohorts || [])[0];
  const u = s.upload;
  const parts = [];
  if (c) parts.push('השבוע נרשמו ' + c.signups + (c.signups ? ', ' + c.withData + ' מהם כבר עם נתונים' : ''));
  if (u && u.failedPeople) parts.push(u.failedPeople + ' נכשלו בהעלאה ב-30 יום');
  return parts.length ? parts.join('. ') + '.' : '';
}

// The demo household: opened in a new tab without a password (the owner
// stays signed in here), and its data rebuilt to show the app as it is today.
function DemoCard() {
  const [busy, setBusy] = useState('');
  const open = async () => {
    // The tab is opened on the click itself (a tab opened later is blocked).
    const w = window.open('about:blank', '_blank');
    setBusy('open');
    try {
      const r = await demoSession();
      const enc = btoa(unescape(encodeURIComponent(JSON.stringify(r.session)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const url = '/app/?demo=1#demo=' + enc;
      if (w) w.location.href = url; else location.href = url;
    } catch (e) { if (w) w.close(); showToast(e.message || 'לא הצלחנו לפתוח את חשבון הדמו.'); }
    setBusy('');
  };
  const refresh = async () => {
    setBusy('refresh');
    try { const r = await demoRefresh(); showToast('נתוני הדמו עודכנו: ' + r.transactions + ' תנועות עד היום'); } catch (e) { showToast(e.message || 'הרענון נכשל.'); }
    setBusy('');
  };
  return html`<div class="card stack demo-card">
    <b>משפחת לוי (הדגמה)</b>
    <span class="muted" style="font-size:14px;line-height:1.55">נפתח בלשונית חדשה, בלי סיסמה. אתה נשאר מחובר לחשבון שלך כאן. מה שמשנים שם נשמר בחשבון הדמו.</span>
    <div class="demo-acts">
      <button type="button" class="btn" disabled=${!!busy} onClick=${open}><${Icon} name="popout" size=${17} />${busy === 'open' ? 'פותחים…' : 'לפתוח את חשבון הדמו'}</button>
      <button type="button" class="btn btn-ghost" disabled=${!!busy} onClick=${refresh}>${busy === 'refresh' ? 'מרעננים…' : 'לרענן את הנתונים עד היום'}</button>
    </div>
    <small class="faint">הרענון בונה מחדש שנה של תנועות עד היום (משכורות, סופר, הוצאות קבועות לבדיקה, העברה בין החשבונות, החזר בביט, הפקדה להשקעה), רשימת קניות, אזור בבית שמש וקבלה לדוגמה. היעדים, ההשקעות וההלוואות נשארים.</small>
  </div>`;
}

// The owner tries the shopping tab as a regular family sees it.
function ShopAsUserCard({ onLeave }) {
  const on = useShopAsUser();
  return html`<div class="card stack admin-asuser">
    <b>לנסות את טאב הקניות כמו משתמש רגיל</b>
    <span class="muted" style="font-size:14px">טאב הקניות יוצג בלי השוואת המחירים, היועץ והקבלות (שעדיין רק כאן). רק במכשיר הזה, ולא משנה כלום לאף אחד אחר.</span>
    <label class="admin-switch"><input type="checkbox" checked=${on} onChange=${(e) => setShopAsUser(e.currentTarget.checked)} /> <span>${on ? 'פעיל: הקניות מוצגות כמו למשתמש רגיל' : 'כבוי: הקניות מוצגות כמו לבעלים'}</span></label>
    ${on && html`<a class="btn" href="#/shop" onClick=${() => onLeave && onLeave()}>לפתוח את טאב הקניות</a>`}
  </div>`;
}

// Share the shopping tab with one person, by a link: no account, nothing
// else of the app. The link is shown once, when made; it can be cancelled.
function GuestLinksCard({ hid = null }) {
  const [links, setLinks] = useState(null);
  const [missing, setMissing] = useState(false);
  const [label, setLabel] = useState('');
  // 'home': the same list as ours (a partner); 'test': a list of its own.
  const [kind, setKind] = useState('test');
  const [made, setMade] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const reload = () => listGuestLinks().then((r) => { setLinks(r.links || []); setMissing(!!r.missing); }).catch(() => setLinks([]));
  useEffect(() => { reload(); }, []);
  const make = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { const r = await makeGuestLink(label.trim(), kind === 'home', hid); setMade({ label: r.link.label, url: guestUrl(r.token), home: r.link.home }); setLabel(''); reload(); } catch (x) { setErr(x.message || 'לא נוצר. נסו שוב.'); }
    setBusy(false);
  };
  const copy = async (url) => {
    try {
      if (navigator.share) { await navigator.share({ title: 'רשימת קניות', url }); return; }
      await navigator.clipboard.writeText(url);
      setErr('הקישור הועתק');
    } catch (_e) { /* closed the share sheet */ }
  };
  const cancel = async (id) => { try { await cancelGuestLink(id); reload(); } catch (_e) { setErr('לא בוטל. נסו שוב.'); } };
  const when = (iso) => (iso ? new Date(iso).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }) : '');
  return html`<div class="card stack admin-guest">
    <b>לשתף את טאב הקניות עם אדם אחד</b>
    <span class="muted" style="font-size:14px">קישור אישי לטאב הקניות: היועץ שמציע רשימה והשוואת מחירים. בלי חשבון, ובלי גישה לשום חלק אחר באפליקציה. אפשר לבטל בכל רגע.</span>
    ${missing ? html`<span class="muted" role="status">צריך קודם להריץ את supabase_shop_guests.sql במסד הנתונים.</span>` : html`
    <div class="admin-guest-kind" role="radiogroup" aria-label="סוג הקישור">
      <label><input type="radio" name="gk" checked=${kind === 'home'} onChange=${() => setKind('home')} /> <span><b>הבית שלנו</b><small class="muted">אותה רשימה כמו שלך (למשל לבת הזוג). מה שאחד מוסיף, השני רואה.</small></span></label>
      <label><input type="radio" name="gk" checked=${kind === 'test'} onChange=${() => setKind('test')} /> <span><b>לבדיקה</b><small class="muted">רשימה נפרדת משלו, שנשמרת רק אצלו. לשלוח למשתמשים לנסות.</small></span></label>
    </div>
    <form class="admin-guest-new" onSubmit=${make}>
      <input class="input" value=${label} onInput=${(e) => setLabel(e.target.value)} maxLength="60" aria-label="למי הקישור" placeholder="למי הקישור? (למשל: רינה)" />
      <button type="submit" class="btn" disabled=${busy}>${busy ? 'יוצר…' : 'ליצור קישור'}</button>
    </form>`}
    ${made && html`<div class="admin-guest-made" role="status"><span>הקישור ל${made.label} (מוצג רק עכשיו):</span>
      <input class="input" readOnly value=${made.url} aria-label="הקישור" onFocus=${(e) => e.currentTarget.select()} />
      <button type="button" class="btn" onClick=${() => copy(made.url)}>לשתף או להעתיק</button></div>`}
    ${err && html`<span class="muted" role="status">${err}</span>`}
    ${links && links.length > 0 && html`<ul class="admin-guest-list">${links.map((l) => html`<li key=${l.id} class=${l.revoked ? 'off' : ''}>
      <span><b>${l.label}</b> <small class="muted">${l.home ? '· הבית שלנו' : '· לבדיקה'}</small><small class="muted">${l.revoked ? 'בוטל' : l.last_used_at ? 'נכנסו ' + l.uses + ' פעמים, אחרונה ' + when(l.last_used_at) : 'עוד לא נכנסו'} · נוצר ${when(l.created_at)}</small></span>
      ${!l.revoked && html`<button type="button" class="btn-text" style="color:var(--danger)" onClick=${() => cancel(l.id)} aria-label=${'לבטל את הקישור של ' + l.label}>לבטל</button>`}
    </li>`)}</ul>`}
  </div>`;
}

const STORY_KEY = 'adminStoryDay';
export function AdminView({ onBack, onClose = null, hid = null }) {
  const [s, setS] = useState(undefined);
  const [live, setLive] = useState(null);
  // What the main screen's tiles show: the numbers, the requests that wait,
  // the last price load and the kashrut queue. Pulled down: all again.
  const [inbox, setInbox] = useState(null);
  const [load, setLoad] = useState(null);
  const [kosher, setKosher] = useState(null);
  const refresh = () => Promise.all([
    // Who is in now comes with the numbers; without it, asked at once.
    adminStats().then((x) => { setS(x); if (x && x.live) setLive(x.live); else adminLive().then((l) => l && setLive(l), () => {}); }),
    adminFeedback().then((l) => setInbox(l || [])),
    loadState().then(setLoad, () => setLoad(null)),
    kashrutList().then((r) => setKosher(r && r.counts ? r.counts : null), () => setKosher(null))
  ]);
  // The morning story opens by itself once a day, when everything has loaded.
  const [story, setStory] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => { refresh().catch(() => {}).finally(() => setReady(true)); }, []);
  useEffect(() => {
    if (!ready) return;
    let seen = null;
    try { seen = localStorage.getItem(STORY_KEY); } catch (_e) { seen = dayIL(); }
    if (storyDue(seen) && storySlides({ s, inbox, load, kosher }).length) setStory(true);
  }, [ready]);
  const endStory = () => { try { localStorage.setItem(STORY_KEY, dayIL()); } catch (_e) { /* not kept */ } setStory(false); };
  // The live count refreshes every 15 seconds while the dashboard is open.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') adminLive().then((l) => l && setLive(l)); }, 15000);
    return () => clearInterval(t);
  }, []);
  const [back, setBack] = useState(null);
  useEffect(() => { adminReengage().then(setBack); }, []);
  const today = s && s.daily ? s.daily[s.daily.length - 1] : null;
  const f = s && s.funnel;
  const pct = (n) => (f && f.signups ? Math.round((n / f.signups) * 100) + '%' : '');
  // On a computer everything is spread on one page; on a phone, a main screen
  // with buttons, each opening its own page.
  const [wide, setWide] = useState(() => typeof matchMedia === 'function' && matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return undefined;
    const m = matchMedia('(min-width: 1024px)');
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  const [section, setSection] = useState(null);
  // A question the insight tile asks the AI as the ask part opens.
  const [askFirst, setAskFirst] = useState('');
  // Which version the server runs, and since when: did the update go up?
  const [ver, setVer] = useState(null);
  useEffect(() => { api('/api/admin/health').then(setVer).catch(() => setVer(null)); }, []);
  const summary = s ? adminSummary(s) : '';
  // The numbers each part's top card shows (from what the dashboard has).
  const w = inbox ? waiting(inbox) : [];
  const nt = night(load);
  const tm = s ? timeIn(s.usage, 'day') : null;
  const verAt = ver && ver.startedAt ? new Date(ver.startedAt).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }) : '';
  const sections = [
    { key: 'ask', icon: 'spark', title: 'שאלו את הנתונים', sub: 'שאלה במילים, תשובה מה-AI', words: 'AI שאלה תשובה',
      hero: () => html`<${PageHero} icon="spark" title="שאלו את הנתונים" line=${summary || 'שאלה במילים, והתשובה מה-AI לפי המספרים.'} />`,
      body: () => html`${s && html`<${AskCard} s=${s} first=${askFirst} />`}` },
    { key: 'inbox', icon: 'chat', title: 'פניות', sub: 'פניות ותשובות, ומה קרה היום', words: 'הודעות תשובה בעיה רעיון',
      hero: () => html`<${PageHero} icon="chat" title="פניות" big=${inbox ? w.length : '…'} unit="מחכות לך" tone=${w.length ? 'warn' : ''}
        line=${w[0] ? 'האחרונה: ' + w[0].who + ', ' + ago(w[0].last_at) : 'אין פניות שמחכות לך'}
        minis=${inbox ? [{ label: 'לא נקראו', value: inbox.filter((x) => x.unread > 0 && !x.archived).length }, { label: 'פתוחות', value: inbox.filter((x) => !x.closed && !x.archived).length }, { label: 'תשובות מוכנות', value: inbox.filter((x) => x.draft && !x.closed).length, tone: 'ok' }] : []} />`,
      body: () => html`<${InboxView} onChange=${setInbox} /><${TodayCard} />` },
    { key: 'activity', icon: 'chart', title: 'פעילות ומשתמשים', sub: 'גרף, זמן באתר, לפי שבוע הרשמה, מי משתמש', words: 'משתמשים פעילים זמן נרשמו גרף',
      hero: () => html`<${PageHero} icon="chart" title="פעילות ומשתמשים" big=${s ? s.active.day : '…'} unit="פעילים היום"
        line=${live ? 'מחוברים עכשיו: ' + live.users + (live.users ? ' (' + Object.entries(live.screens).map(([k, n]) => (SCREEN_NAMES[k] || k) + ' ' + n).join(', ') + ')' : '') : ''}
        minis=${s ? [{ label: 'השבוע', value: s.active.week }, { label: 'החודש', value: s.active.month }, tm && { label: 'זמן באתר היום', value: duration(tm.minutes), text: true }] : []} />`,
      body: () => s && html`<${Tabs} id="activity" all=${wide} tabs=${[['now', 'סקירה'], ['people', 'משתמשים'], ['grow', 'צמיחה'], ['use', 'שימוש']]}>${(tab) => html`
        ${tab === 'now' && html`
          ${live && html`<div class="card stack admin-live" role="status">
            <b>מחוברים עכשיו: <span class="num">${live.users}</span>${live.visitors ? html` <span class="muted" style="font-weight:400;font-size:13px">+ ${live.visitors} לא מחוברים (במסך הכניסה)</span>` : ''}</b>
            ${live.users + live.visitors > 0 && html`<span class="muted" style="font-size:13px">${Object.entries(live.screens).map(([k, n]) => (SCREEN_NAMES[k] || k) + ' ' + n).join(' · ')}</span>
              <span class="faint" style="font-size:12px">טלפון ${live.devices.mobile} · מחשב ${live.devices.desktop} · מותקנת ${live.installed}</span>`}
            <span class="faint" style="font-size:12px">מתעדכן כל 15 שניות. נספר מי שהאפליקציה פתוחה אצלו ב-2 הדקות האחרונות.</span></div>`}
          <div class="card admin-counts"><span>פעילים: היום <b class="num">${s.active.day}</b> · השבוע <b class="num">${s.active.week}</b> · החודש <b class="num">${s.active.month}</b></span>${today && html`<span>נרשמו היום <b class="num">${(f && f.byDay && f.byDay[today.day]) || 0}</b></span>`}</div>
          <${DailyChart} daily=${s.daily} />
          <${TimeChart} usage=${s.usage} />`}
        ${tab === 'people' && s.users && html`<${PeopleCard} users=${s.users} aiCost=${s.aiCost30d} costNote=${costParts(s)} sharing=${s.sharing} />`}
        ${tab === 'grow' && html`
          ${f && html`<div class="card stack admin-funnel"><b>מהרשמה לשימוש (30 יום)</b>
            ${[['נרשמו', f.signups], ['הקימו משק בית', f.household], ['הכניסו תנועות', f.tx], ['העלו פירוט', f.import], ['חזרו אחרי שבוע', f.cameBack]].map(([label, n]) => html`<div class="admin-funnel-row">
              <span>${label}</span><span class="admin-funnel-bar"><i style=${'width:' + (f.signups ? Math.round((n / f.signups) * 100) : 0) + '%'}></i></span>
              <b class="num">${n} <span class="faint" style="font-weight:400">${pct(n)}</span></b></div>`)}
            ${f.oldEnough === 0 && html`<span class="faint" style="font-size:12px">"חזרו אחרי שבוע" נספר רק למי שנרשם לפני יותר משבוע.</span>`}
          </div>`}
          <${CohortCard} rows=${s.cohorts} />
          <div class="card stack"><b>חזרו אחרי שבוע</b>
            <span class="muted" style="font-size:14px">${s.retention.pct === null ? 'עוד אין מספיק נתונים.' : html`<b class="num">${s.retention.pct}%</b> (${s.retention.cameBack} מתוך ${s.retention.started} שהתחילו לפני 8–60 יום)`}</span>
            <span class="faint" style="font-size:12px">נרשמו: <span class="num">${s.signedUp ?? s.members}</span> · עם משק בית: <span class="num">${s.members}</span></span></div>`}
        ${tab === 'use' && html`
          <${UseDonut} use=${s.use} />
          <div class="card stack admin-use"><b>מה משתמשים (30 יום)</b>
            ${s.use.length === 0 ? html`<span class="muted">עוד אין.</span>` : s.use.map((u) => html`<div class="admin-use-row"><span>${eventName(u.name)}</span><b class="num">${u.count}</b></div>`)}</div>
          <${UploadCard} u=${s.upload} />`}`}<//>` },
    { key: 'mail', icon: 'mail', title: 'מיילים', sub: 'מיילי עזרה וסיכום חודשי', words: 'מייל דיוור סיכום חודשי',
      hero: () => html`<${PageHero} icon="mail" title="מיילים" big=${back && back.campaigns ? back.campaigns.reduce((n, c) => n + (c.count || 0), 0) : null} unit="אנשים מחכים למייל עזרה"
        line=${back && back.mail && back.mail.ready === false ? 'שליחת מיילים עוד לא מוכנה בשרת.' : 'מיילי עזרה למי שנתקע, וסיכום חודשי למי שביקש.'} />`,
      body: () => html`${back && back.campaigns && html`<${MailBoard} back=${back} setBack=${setBack} />`}${back && html`<${MonthlyMailCard} />`}` },
    { key: 'prices', icon: 'cart', title: 'מחירי סופר', sub: 'טעינת הלילה, הקטלוג, וכלים לבדיקה', words: 'רשתות טעינה לילה קטלוג קישור',
      hero: () => html`<${PageHero} icon="cart" title="מחירי סופר" big=${nt ? nt.ok + '/' + nt.total : '…'} unit="רשתות נטענו" tone=${nt && nt.status === 'failed' ? 'bad' : nt && nt.status === 'partial' ? 'warn' : ''}
        line=${!nt ? '' : nt.status === 'running' ? 'הטעינה רצה עכשיו.' : nt.status === 'none' ? 'עוד לא הייתה טעינה.' : nt.status === 'ok' ? 'כל הרשתות נטענו' + (nt.hours != null ? ', לפני ' + nt.hours + ' שעות.' : '.') : 'לא נטענו: ' + nt.failed.join(', ') + '.'}
        minis=${nt && nt.status !== 'none' && nt.status !== 'running' ? [{ label: 'מחירים בטעינה', value: (nt.added || 0).toLocaleString('he-IL') }, { label: 'רשתות שלא נטענו', value: nt.failed.length, tone: nt.failed.length ? 'bad' : 'ok' }, nt.hours != null ? { label: 'שעות מאז', value: nt.hours } : null] : []} />`,
      body: () => html`<${Tabs} id="prices" all=${wide} tabs=${[['load', 'טעינה'], ['tools', 'כלים לבדיקה']]}>${(tab) => html`
        ${tab === 'load' && html`${back && html`<${SeedCard} />`}${back && html`<${PriceReachCard} />`}`}
        ${tab === 'tools' && html`<${ShopAsUserCard} onLeave=${onClose} /><${GuestLinksCard} hid=${hid} />`}`}<//>` },
    { key: 'kashrut', icon: 'shield', title: 'כשרות', sub: 'תור מוצרים, מקורות ואישור הכשר', words: 'הכשר מוצרים תור',
      hero: () => html`<${PageHero} icon="shield" title="כשרות" big=${kosher ? (kosher.pending || 0) + (kosher.conflict || 0) : '…'} unit="מחכים לבדיקה"
        minis=${kosher ? [{ label: 'אושרו', value: kosher.verified || 0, tone: 'ok' }, { label: 'ידני', value: kosher.manual || 0 }, { label: 'סתירה', value: kosher.conflict || 0, tone: kosher.conflict ? 'bad' : '' }] : []} />`,
      body: () => html`${back && html`<${KashrutTab} />`}${back && html`<details class="kr-old card"><summary>הכלים הקודמים: סימון מהיר, המאגר הפתוח וקובץ</summary><${KosherCard} /></details>`}` },
    { key: 'demo', icon: 'together', title: 'חשבון הדמו', sub: 'לפתוח בלי סיסמה, ולרענן את הנתונים', words: 'דמו הדגמה',
      hero: () => html`<${PageHero} icon="together" title="חשבון הדמו" line="משפחה לדוגמה, כדי להראות את האפליקציה בלי נתונים אמיתיים." />`,
      body: () => html`<${DemoCard} />` },
    { key: 'system', icon: 'wrench', title: 'מצב המערכת', sub: s ? 'תקלות השבוע: ' + s.errors.week : 'תקלות ומה שבור', words: 'תקלות שגיאות שרת גרסה',
      hero: () => html`<${PageHero} icon="wrench" title="מצב המערכת" big=${s ? s.errors.week : '…'} unit="תקלות השבוע" tone=${s && s.errors.week ? 'bad' : ''}
        line=${ver ? 'גרסת השרת ' + (ver.version || 'לא ידועה') + (verAt ? ', עלתה ' + verAt : '') : ''}
        minis=${ver && ver.db ? [{ label: 'מסד הנתונים (מ"ש)', value: ver.db.ms }, { label: 'הכי מהיר', value: ver.db.min }, { label: 'הכי איטי', value: ver.db.max }] : []} />`,
      body: () => s && html`<div class="card stack admin-errors"><b>מה נשבר השבוע</b>
        ${s.errors.top.length === 0 ? html`<span class="bt-calm"><${Icon} name="check" size=${16} /> לא היו תקלות השבוע</span>` : s.errors.top.map((e) => html`<div class="admin-err"><span class="bt-chip down num">${e.count}×</span><span><span class="admin-err-m">${e.message}</span><small class="faint">${e.path || ''}</small></span></div>`)}
        <span class="admin-ver faint">גרסת השרת: <b class="num">${(ver && ver.version) || 'לא ידוע'}</b></span></div>` }
  ];
  const open = sections.find((x) => x.key === section);
  const hi = greeting();
  // A part opens growing out of the tile that was tapped, and a sideways
  // swipe (or the button at the top) goes back to the main screen.
  const from = useRef(null);
  const secRef = useRef(null);
  const openPart = (key, rect = null, q = null) => {
    from.current = rect;
    setAskFirst(key === 'ask' && q ? q : '');
    setSection(key);
    const el = document.querySelector('.sheet-body, .sheet');
    if (el) el.scrollTop = 0;
  };
  const close = () => setSection(null);
  useLayoutEffect(() => {
    const el = secRef.current;
    const r = from.current;
    if (!el || !r) return;
    const me = el.getBoundingClientRect();
    el.style.transformOrigin = Math.round(r.left + r.width / 2 - me.left) + 'px ' + Math.max(0, Math.round(r.top + r.height / 2 - me.top)) + 'px';
    from.current = null;
  }, [section]);
  useSwipeBack(secRef, close, !!open);
  return html`<div class=${'stack admin-stats' + (wide ? ' admin-wide' : '')}>
    <div class="admin-top">
      ${open ? html`<button type="button" class="btn-text" onClick=${close}>→ לוח הבעלים</button>`
        : html`<button type="button" class="btn-text" onClick=${onBack}>→ חזרה</button>`}
      ${!open && html`<span class="admin-hello"><b>${hi.hello}</b><small class="muted">${hi.date}</small>
        ${ready && html`<button type="button" class="btn-text admin-story-btn" onClick=${() => { setStory(true); buzz(8); }}><${Icon} name="spark" size=${14} />סיפור הבוקר</button>`}</span>`}
      ${open ? live && html`<span class="admin-pill" role="status"><span class="admin-dot" aria-hidden="true"></span><b class="num">${live.users}</b> עכשיו</span>`
        : html`<${LiveIsland} live=${live} onOpen=${openPart} rows=${[
          { key: 'activity', icon: 'chart', title: 'מחוברים עכשיו: ' + (live ? live.users : 0), text: live && live.users ? Object.entries(live.screens).map(([k, n]) => (SCREEN_NAMES[k] || k) + ' ' + n).join(' · ') : 'אף אחד כרגע' },
          nt && { key: 'prices', icon: 'cart', title: 'טעינת הלילה: ' + nt.ok + '/' + nt.total, text: nt.status === 'ok' ? 'כל הרשתות נטענו' : nt.status === 'running' ? 'רצה עכשיו' : nt.failed.length ? 'לא נטענו: ' + nt.failed.join(', ') : 'עוד לא נטען', alert: nt.status === 'partial' || nt.status === 'failed', short: 'הלילה ' + nt.ok + '/' + nt.total },
          inbox && { key: 'inbox', icon: 'chat', title: w.length ? w.length + ' פניות מחכות לך' : 'אין פניות שמחכות', text: w[0] ? w[0].who + ', ' + ago(w[0].last_at) : 'הכול נענה', alert: w.length > 0, short: w.length + ' פניות' }
        ].filter(Boolean)} />`}
    </div>
    ${s === undefined && html`<span class="muted">טוען…</span>`}
    ${s === null && html`<span class="muted">הנתונים לא זמינים כרגע.</span>`}
    ${!open && s && html`<${CommandBar} parts=${sections} s=${s} onOpen=${openPart} />`}
    ${!open && s && html`<${Record} daily=${s.daily} />`}
    ${!open && s !== undefined && html`<${Bento} s=${s} live=${live} inbox=${inbox} load=${load} kosher=${kosher} summary=${summary} skip=${wide ? ['ask'] : []} onOpen=${openPart} onRefresh=${refresh} />`}
    ${!open && wide && s && html`<div class="admin-row"><${AskCard} s=${s} /><${FeedCard} items=${s.feed} limit=${6} /></div>`}
    ${!open && !wide && s && html`<${FeedCard} items=${s.feed} limit=${4} />`}
    ${story && html`<${MorningStory} slides=${storySlides({ s, inbox, load, kosher })} s=${s} onClose=${endStory} onOpen=${(k) => { endStory(); if (k !== 'week') openPart(k); }} />`}
    ${open && html`<section ref=${secRef} key=${open.key} class=${'admin-sec admin-sec-' + open.key} aria-labelledby="adm-open">${open.hero()}<div class="stack">${open.body()}</div></section>`}
  </div>`;
}

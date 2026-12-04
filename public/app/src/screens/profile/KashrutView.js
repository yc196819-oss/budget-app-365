// "כשרות" in the owner's dashboard: products wait in a queue (what families
// put on lists first, then what most chains sell), each with the sources
// found for it. A certifier is confirmed only from a source with a link, who
// said it and when; sources that disagree wait for a decision with a note;
// "no source found" is never shown to families. A confirmation is shown in
// product search at once, as "אושר על ידינו".
import { html } from '../../lib/html.js';
import { useEffect, useState } from 'preact/hooks';
import { showToast } from '../../lib/toast.js';
import { kashrutList, kashrutDetail, kashrutAddSource, kashrutVerify, kashrutMissing, kashrutFileStatus, kashrutFileStart, kashrutFileGet } from '../../data/prices.js';
import { download } from '../../data/account.js';
import { CERTS, NOT_KOSHER, certFromText, sizeOfProduct, sizeText } from '../../domain/prices.js';
import { STATUS, KINDS, VIEWS, canVerify, disagree } from '../../domain/kashrutReview.js';

const CERT_OPTIONS = [...CERTS.map((c) => c.name), NOT_KOSHER];
const TONE = { verified: 'kosher-mehadrin', manual: 'kosher-regular', conflict: 'kosher-none', pending: 'kosher-other', missing: 'kosher-other', free: 'kosher-free' };
const ACTION = { source: 'נוסף מקור', verify: 'אושר', missing: 'לא נמצא מקור', free: 'לא צריך כשרות' };
const n = (x) => Number(x || 0).toLocaleString('he-IL');
const dmy = (iso) => (iso ? new Date(iso).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit', timeZone: 'Asia/Jerusalem' }) : '');
const todayIso = () => new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 10);
const viewCount = (key, c) => (VIEWS[key].due ? c.due : VIEWS[key].statuses.reduce((s, st) => s + (c[st] || 0), 0));

function Tag({ status }) {
  return html`<span class=${'kosher ' + (TONE[status] || 'kosher-other')}>${STATUS[status] || status}</span>`;
}

function SourceForm({ barcode, onSaved }) {
  const [f, setF] = useState({ cert: '', cert_text: '', issuer: '', url: '', kind: '', source_date: todayIso(), note: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.currentTarget.value });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try { await kashrutAddSource(barcode, f); showToast('המקור נשמר'); onSaved(); } catch (x) { setErr(x.message || 'לא נשמר.'); }
    setBusy(false);
  };
  return html`<form class="kr-form" onSubmit=${save}>
    <label class="field"><span>איזו כשרות כתובה במקור</span><select class="input" value=${f.cert} onChange=${set('cert')}><option value="">אחרת, אכתוב כמו שכתוב</option>${CERT_OPTIONS.map((c) => html`<option key=${c} value=${c}>${c}</option>`)}</select></label>
    ${!f.cert && html`<label class="field"><span>מה כתוב בדיוק</span><input class="input" value=${f.cert_text} maxlength="80" onInput=${set('cert_text')} /></label>`}
    <label class="field"><span>סוג המקור</span><select class="input" value=${f.kind} onChange=${set('kind')}><option value="">לבחור…</option>${Object.entries(KINDS).map(([k, v]) => html`<option key=${k} value=${k}>${v}</option>`)}</select></label>
    <label class="field"><span>מי אמר (שם הגוף או האתר)</span><input class="input" value=${f.issuer} maxlength="120" onInput=${set('issuer')} /></label>
    <label class="field"><span>קישור למקור</span><input class="input" type="url" dir="ltr" placeholder="https://" value=${f.url} onInput=${set('url')} /></label>
    <label class="field"><span>תאריך המקור או הבדיקה</span><input class="input" type="date" max=${todayIso()} value=${f.source_date} onInput=${set('source_date')} /></label>
    <label class="field"><span>הערה (לא חובה)</span><input class="input" value=${f.note} maxlength="300" onInput=${set('note')} /></label>
    ${err && html`<span class="error" role="alert">${err}</span>`}
    ${f.kind === 'other' && html`<span class="muted kr-small">מקור משני נשמר, אבל לא מספיק לאישור לבד.</span>`}
    <button class="btn btn-primary" disabled=${busy}>לשמור את המקור</button>
  </form>`;
}

function Product({ barcode, onChanged }) {
  const [d, setD] = useState(undefined);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const load = () => kashrutDetail(barcode).then(setD).catch(() => setD(null));
  useEffect(() => { load(); }, [barcode]);
  if (d === undefined) return html`<div class="kr-detail"><span class="muted">טוען…</span></div>`;
  if (d === null) return html`<div class="kr-detail"><span class="muted">לא הצלחנו לפתוח את המוצר.</span></div>`;
  const { review: r, product: p, sources, decisions } = d;
  const split = r.status === 'conflict' || disagree(sources);
  const act = async (fn, done) => {
    setBusy(true);
    try { await fn(); showToast(done); setNote(''); await load(); onChanged(); } catch (x) { showToast(x.message || 'לא נשמר.'); }
    setBusy(false);
  };
  const hint = (p && p.kosher_cert) || certFromText(p && p.name);
  const look = encodeURIComponent(barcode + ' ' + ((p && p.name) || '') + ' כשרות');
  return html`<div class="kr-detail stack">
    <span class="muted kr-small">ברקוד <b class="num">${barcode}</b>${p && p.maker ? ' · ' + p.maker : ''}${hint ? ' · ' + (p.kosher_cert ? 'במאגר הפתוח: ' : 'בשם: ') + hint : ''}</span>
    <span class="kr-links"><a class="btn-text" href=${'https://www.google.com/search?q=' + look} target="_blank" rel="noopener noreferrer">לחפש בגוגל</a><a class="btn-text" href=${'https://world.openfoodfacts.org/product/' + barcode} target="_blank" rel="noopener noreferrer">במאגר הפתוח</a></span>
    <b>מקורות</b>
    ${sources.length === 0 ? html`<span class="muted kr-small">עוד אין מקורות. מצאו תעודה, תמונה של האריזה או דף של היצרן, והוסיפו אותם כאן.</span>`
      : html`<ul class="kr-sources">${sources.map((s) => html`<li key=${s.id}>
        <span class="kr-src-t"><b>${s.cert_text}</b>${s.cert && s.cert !== s.cert_text ? html` <small class="muted">(${s.cert})</small>` : ''}
          <small class="muted">${KINDS[s.kind]} · ${s.issuer} · ${dmy(s.source_date)}${s.note ? ' · ' + s.note : ''}</small>
          <a class="btn-text" href=${s.url} target="_blank" rel="noopener noreferrer">לפתוח את המקור</a></span>
        ${canVerify(s) ? (r.status === 'verified' && r.cert === s.cert ? html`<span class="kosher kosher-mehadrin">זה מה שאושר</span>` : html`<button type="button" class="btn kr-ok" disabled=${busy || (split && note.trim().length < 3)} onClick=${() => act(() => kashrutVerify(barcode, s.id, note), 'אושר: ' + s.cert)}>לאשר: ${s.cert}</button>`)
          : html`<small class="muted kr-why">${s.kind === 'other' ? 'מקור משני: לא מספיק לאישור' : 'הכשרות לא מהרשימה שלנו'}</small>`}
      </li>`)}</ul>`}
    ${split && html`<span class="kosher kosher-none">המקורות לא אומרים אותו דבר. כדי לאשר, כתבו בהערה למה בחרתם במקור.</span>`}
    <label class="field"><span>${split ? 'הערה (חובה כדי לאשר)' : 'הערה להחלטה'}</span><input class="input" value=${note} maxlength="300" placeholder=${'למשל: חיפשתי באתר היצרן ובמאגר הבד"ץ'} onInput=${(e) => setNote(e.currentTarget.value)} /></label>
    <div class="kr-actions">
      <button type="button" class="btn btn-ghost" aria-expanded=${String(adding)} onClick=${() => setAdding(!adding)}>${adding ? 'לסגור' : 'להוסיף מקור'}</button>
      ${r.status !== 'missing' && html`<button type="button" class="btn btn-ghost" disabled=${busy || note.trim().length < 3} title="כתבו בהערה איפה חיפשתם" onClick=${() => act(() => kashrutMissing(barcode, note), 'נשמר: לא נמצא מקור')}>לא נמצא מקור</button>`}
    </div>
    ${r.status !== 'missing' && note.trim().length < 3 && html`<span class="muted kr-small">"לא נמצא מקור" צריך הערה קצרה. הוא לא מוצג למשפחות, ולא אומר שהמוצר לא כשר.</span>`}
    ${adding && html`<${SourceForm} barcode=${barcode} onSaved=${() => { setAdding(false); load(); onChanged(); }} />`}
    ${decisions.length > 0 && html`<details class="kr-history"><summary>היסטוריה (${decisions.length})</summary><ol>${decisions.map((x, i) => html`<li key=${i}><span class="num">${dmy(x.at)}</span> ${ACTION[x.action] || x.action}${x.cert ? ': ' + x.cert : ''}${x.note ? ' · ' + x.note : ''}</li>`)}</ol></details>`}
  </div>`;
}

// Everything still waiting, as files to fill in outside the app (for
// example with an AI that searches the web): parts of 5,000, each its own
// button, so they can be sent one at a time. The lists already handed out
// are left out by the server.
const hm = (iso) => (iso ? new Date(iso).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }) : '');

// Built on the server: press once, leave the app if you like, and come back
// to download. While it runs, the screen asks how far it got every 2 seconds.
function RemainingFiles() {
  const [st, setSt] = useState(undefined);
  const [got, setGot] = useState(() => new Set());
  const [saving, setSaving] = useState(null);
  const look = () => kashrutFileStatus().then(setSt).catch(() => setSt(null));
  useEffect(() => { look(); }, []);
  useEffect(() => {
    if (!st || st.status !== 'running') return undefined;
    const t = setTimeout(look, 2000);
    return () => clearTimeout(t);
  }, [st]);
  const start = async () => {
    try { setSt(await kashrutFileStart()); } catch (x) { showToast(x.message || 'לא הצלחנו להתחיל.'); }
  };
  const save = async (f) => {
    setSaving(f.name);
    try { const x = await kashrutFileGet(f.name); download(x.name, x.text, 'text/csv;charset=utf-8'); setGot((g) => new Set(g).add(f.name)); } catch (x) { showToast(x.message || 'ההורדה לא הצליחה.'); }
    setSaving(null);
  };
  const running = st && st.status === 'running';
  const pct = running && st.total ? Math.min(100, Math.round((st.read / st.total) * 100)) : 0;
  const all = st && st.status === 'ready' ? st.files.find((f) => f.name === 'kashrut-all.csv') : null;
  const parts = st && st.status === 'ready' ? st.files.filter((f) => f !== all) : [];
  return html`<details class="kr-files" open=${(st && st.status !== 'idle') || undefined}><summary>קובץ לכל מה שנשאר, למילוי מחוץ לאפליקציה</summary>
    <div class="stack" style="gap:8px">
      <span class="muted kr-small">כל מוצרי המזון שעוד מחכים, לפי הסדר בתור, בלי 2,200 המוצרים שכבר נשלחו. הקובץ נבנה בשרת: אפשר לצאת מהאפליקציה ולחזור לכאן להוריד. הקובץ שמולא חוזר כהצעות לבדיקה, ושום דבר לא עולה לאתר בלי אישור.</span>
      ${st === undefined && html`<span class="muted kr-small">בודק…</span>`}
      ${st === null && html`<span class="muted kr-small">לא הצלחנו לבדוק את מצב הקובץ.</span>`}
      ${running && html`<div class="kr-progress" role="status" aria-live="polite">
        <span class="adv-thinking"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>אוסף מוצרים… <b class="num">${n(st.read)}</b>${st.total ? html` מתוך <b class="num">${n(st.total)}</b>` : ''}</span>
        ${st.total ? html`<div class="bar kr-bar" role="progressbar" aria-label="כמה כבר נאסף" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${pct}><span style=${'width:' + pct + '%'}></span></div>` : ''}
        <span class="muted kr-small"><span class="num">${n(st.found)}</span> מוצרי מזון לקובץ עד עכשיו. אפשר לצאת ולחזור, ההכנה ממשיכה.</span>
      </div>`}
      ${st && st.status === 'failed' && html`<span class="kr-small">ההכנה נעצרה: ${st.error}</span>`}
      ${st && st.status === 'ready' && html`<span class="kr-small">מוכן מ-<span class="num">${hm(st.finished_at)}</span> · <b class="num">${n(all ? all.rows : 0)}</b> מוצרים</span>
        ${all ? html`<button type="button" class="btn kr-ok" disabled=${saving !== null} onClick=${() => save(all)}>${saving === all.name ? 'מוריד…' : (got.has(all.name) ? '✓ ' : '') + 'קובץ אחד של הכל'} · <span class="num">${n(all.rows)}</span></button>` : html`<span class="muted kr-small">אין מוצרים שמחכים.</span>`}
        ${parts.length > 0 && html`<span class="muted kr-small">או בחלקים של 10,000:</span>
        <div class="kr-actions">${parts.map((f, i) => html`<button type="button" key=${f.name} class="btn btn-ghost" disabled=${saving !== null} onClick=${() => save(f)}>${got.has(f.name) ? '✓ ' : ''}חלק ${i + 1} · <span class="num">${n(f.rows)}</span></button>`)}</div>`}`}
      ${st && !running && html`<button type="button" class=${st.status === 'ready' ? 'btn btn-ghost kr-ok' : 'btn kr-ok'} onClick=${start}>${st.status === 'ready' ? 'להכין מחדש' : st.status === 'failed' ? 'לנסות שוב' : 'להכין את הקבצים'}</button>`}
    </div>
  </details>`;
}

export function KashrutTab() {
  const [view, setView] = useState('todo');
  const [q, setQ] = useState('');
  const [d, setD] = useState(undefined);
  const [open, setOpen] = useState(null);
  const [more, setMore] = useState(false);
  const load = (v = view, text = q) => kashrutList({ view: v, q: text }).then((x) => { setD(x); setOpen(null); }).catch(() => setD(null));
  useEffect(() => { load(view, q); }, [view]);
  const next = async () => {
    setMore(true);
    try { const x = await kashrutList({ view, q, offset: d.next }); setD({ ...x, items: [...d.items, ...x.items] }); } catch (x) { showToast(x.message || 'לא נטען.'); }
    setMore(false);
  };
  // After a decision: the counters again, and the row shows its new status.
  const refresh = () => kashrutList({ view, q }).then((x) => setD((old) => ({ ...x, items: old.items.map((it) => x.items.find((y) => y.barcode === it.barcode) || it) }))).catch(() => {});
  const c = (d && d.counts) || {};
  return html`<div class="card stack kr">
    <span class="muted kr-small">כל מוצר חדש בקטלוג נכנס לתור לבד אחרי טעינת הלילה. קודם מה שמשפחות שמו ברשימה, אחר כך מה שהכי הרבה רשתות מוכרות. מה שתאשרו מופיע מיד בחיפוש המוצרים כ"אושר על ידינו".</span>
    ${d && html`<span class="kr-small">${n(c.verified)} אושרו · ${n((c.pending || 0) + (c.manual || 0) + (c.conflict || 0))} מחכים${c.free ? ' · ' + n(c.free) + ' לא צריכים כשרות' : ''}</span>`}
    <${RemainingFiles} />
    <div class="chips" role="group" aria-label="איזו רשימה">${Object.entries(VIEWS).map(([k, v]) => html`<button type="button" key=${k} class="chip" aria-pressed=${String(view === k)} onClick=${() => setView(k)}>${v.name}${d ? html` · <span class="num">${n(viewCount(k, c))}</span>` : ''}</button>`)}</div>
    <form class="kr-search" onSubmit=${(e) => { e.preventDefault(); setD(undefined); load(view, q); }}><input class="input" value=${q} placeholder="שם מוצר או ברקוד" aria-label="חיפוש מוצר" onInput=${(e) => setQ(e.currentTarget.value)} /><button class="btn btn-ghost">לחפש</button></form>
    ${d === undefined && html`<span class="muted">טוען…</span>`}
    ${d === null && html`<span class="muted">רשימת הכשרות לא זמינה כרגע.</span>`}
    ${d && d.items.length === 0 && html`<span class="muted">${q ? 'לא נמצאו מוצרים בחיפוש הזה.' : 'אין כאן מוצרים כרגע.'}</span>`}
    ${d && d.items.length > 0 && html`<ul class="kr-list">${d.items.map((it) => { const p = it.product || {}; const isOpen = open === it.barcode; return html`<li key=${it.barcode} class=${isOpen ? 'is-open' : ''}>
      <button type="button" class="kr-row" aria-expanded=${String(isOpen)} onClick=${() => setOpen(isOpen ? null : it.barcode)}>
        <span class="kr-row-t"><b>${p.name || it.barcode}</b><small class="muted">${[p.maker, sizeText(sizeOfProduct(p)), it.chains ? 'ב-' + it.chains + ' רשתות' : '', it.families ? it.families + (it.families === 1 ? ' משפחה' : ' משפחות') : '', it.status === 'verified' && it.decided_at ? 'אושר ' + dmy(it.decided_at) : ''].filter(Boolean).join(' · ')}</small></span>
        <span class="kr-row-s">${it.cert ? html`<span class="kosher kosher-mehadrin">${it.cert}</span>` : html`<${Tag} status=${it.status} />`}</span>
      </button>
      ${isOpen && html`<${Product} barcode=${it.barcode} onChanged=${refresh} />`}
    </li>`; })}</ul>`}
    ${d && d.next !== null && d.next !== undefined && html`<button type="button" class="btn btn-ghost" disabled=${more} onClick=${next}>${more ? 'טוען…' : 'עוד מוצרים'}</button>`}
  </div>`;
}

import { html } from '../../lib/html.js';
import { useEffect, useState } from 'preact/hooks';
import { whatsappStatus, whatsappCode, whatsappUnlink } from '../../data/whatsapp.js';
import { showToast } from '../../lib/toast.js';

const EXAMPLES = [
  ['קפה 18', 'נשמר כהוצאה, עם הקטגוריה של הפעם הקודמת'],
  ['לקנות חלב, ביצים ולחם', 'נכנס לרשימת הקניות של כל הבית'],
  ['כמה נשאר', 'כמה נשאר להוציא החודש'],
  ['בטל', 'מבטל את מה שנוסף עכשיו']
];

// "WhatsApp": link this phone once with a code, then write to the app's
// number instead of opening the app.
export function WhatsAppView({ hid, onBack }) {
  const [st, setSt] = useState(null);
  const [failed, setFailed] = useState(false);
  const [code, setCode] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);

  const load = () => whatsappStatus(hid).then((s) => { setSt(s); setFailed(false); }).catch(() => setFailed(true));
  useEffect(() => { load(); }, [hid]);

  const make = async () => {
    setBusy(true);
    try { setCode(await whatsappCode(hid)); } catch (_e) { showToast('לא הצלחנו ליצור קוד. נסו שוב.'); }
    setBusy(false);
  };
  const unlink = async () => {
    if (!sure) { setSure(true); return; }
    setBusy(true);
    try { await whatsappUnlink(hid); setSure(false); setCode(null); await load(); showToast('הוואטסאפ נותק.'); } catch (_e) { showToast('הניתוק לא הצליח. נסו שוב.'); }
    setBusy(false);
  };

  const link = st && st.link;
  return html`<div class="stack wa-view">
    <button type="button" class="btn-text" style="align-self:flex-start" onClick=${onBack}>→ חזרה</button>
    <span class="muted" style="font-size:13px;line-height:1.6">כותבים לאפליקציה בוואטסאפ כמו לחבר, והיא רושמת בשבילכם. בלי לפתוח את האפליקציה.</span>

    ${st === null && !failed && html`<div class="skel-row"><span class="skel" style="width:70%"></span><span class="skel" style="width:50%"></span></div>`}
    ${failed && html`<span class="muted">לא הצלחנו לטעון. <button type="button" class="btn-text" onClick=${load}>לנסות שוב</button></span>`}
    ${st && !st.available && html`<span class="muted">החיבור לוואטסאפ עוד לא פתוח לכולם.</span>`}

    ${st && st.available && html`<div class="card stack">
      <div class="row" style="gap:8px;align-items:center">
        <b style="flex:1">הוואטסאפ שלך</b>
        <span class="badge" style=${link ? '--tone:var(--income)' : ''}>${link ? 'מחובר' : 'לא מחובר'}</span>
      </div>
      ${link && html`<span class="muted" style="font-size:13px">מחובר למספר שמסתיים ב-<span class="num">${link.phone_last4}</span>.</span>`}
      ${!link && !code && html`<button type="button" class="btn" disabled=${busy} onClick=${make}>לחבר את הוואטסאפ</button>`}
      ${!link && code && html`<div class="stack wa-code" role="region" aria-label="קוד החיבור">
        <span class="muted" style="font-size:13px">שולחים את הקוד הזה לאפליקציה בוואטסאפ. הוא תקף ${code.minutes} דקות.</span>
        <b class="num wa-digits" dir="ltr">${code.code.slice(0, 3)} ${code.code.slice(3)}</b>
        <a class="btn" href=${code.link} target="_blank" rel="noopener">לפתוח את וואטסאפ ולשלוח</a>
        <button type="button" class="btn btn-ghost" disabled=${busy} onClick=${async () => { await load(); }}>שלחתי, לבדוק</button>
      </div>`}
      ${link && html`<a class="btn btn-ghost" href=${'https://wa.me/' + st.phone} target="_blank" rel="noopener">לפתוח את הצ׳אט בוואטסאפ</a>`}
      ${link && html`<button type="button" class="btn-text" style="color:var(--danger);align-self:flex-start" disabled=${busy} onClick=${unlink}>${sure ? 'בטוח? ההודעות מוואטסאפ לא יגיעו יותר' : 'לנתק'}</button>`}
    </div>`}

    ${st && st.available && html`<div class="card stack" role="region" aria-label="מה אפשר לכתוב">
      <b>מה אפשר לכתוב</b>
      ${EXAMPLES.map(([say, what]) => html`<div class="wa-example" key=${say}><span class="wa-bubble">${say}</span><span class="muted" style="font-size:13px">${what}</span></div>`)}
    </div>`}
  </div>`;
}

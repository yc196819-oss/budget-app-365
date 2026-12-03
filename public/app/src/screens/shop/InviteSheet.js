import { html } from '../../lib/html.js';
import { useEffect, useState } from 'preact/hooks';
import { Sheet } from '../../components/Sheet.js';
import { Icon } from '../../components/Icon.js';
import { listInvites, makeInvite, cancelInvite } from '../../data/shopping.js';
import { showToast } from '../../lib/toast.js';
import { track } from '../../lib/telemetry.js';

const linkFor = (token) => location.origin + '/app/#/guest/' + token;
const when = (iso) => { try { return new Date(iso).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' }); } catch (_e) { return ''; } };

// "להזמין לרשימה": a link to this home's shopping list for someone (a
// partner, a child), no account needed, and nothing of the money. Made once
// per person, then sent by WhatsApp or copied; the links still open are
// listed below, each can be cancelled.
export function InviteSheet({ hid, onClose }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState(null); // { label, url }
  const [links, setLinks] = useState(null);
  useEffect(() => { listInvites(hid).then((r) => setLinks(r.links || [])).catch(() => setLinks([])); }, [hid]);
  const make = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const r = await makeInvite(hid, name.trim() || 'קישור לרשימה');
      setMade({ label: r.link.label, url: linkFor(r.token) });
      setLinks((l) => [r.link, ...(l || [])]);
      track('shop_invite');
    } catch (err) { showToast(err.message || 'הקישור לא נוצר. נסו שוב.'); }
    setBusy(false);
  };
  const text = made ? 'הוספתי אותך לרשימת הקניות שלנו. מוסיפים ומסמנים כאן, ואני רואה מיד:\n' + made.url : '';
  const copy = async () => { try { await navigator.clipboard.writeText(made.url); showToast('הקישור הועתק'); } catch (_e) { showToast('לא הצלחנו להעתיק.'); } };
  const cancel = async (l) => {
    try { await cancelInvite(hid, l.id); setLinks((all) => all.filter((x) => x.id !== l.id)); showToast('הקישור של ' + l.label + ' בוטל'); } catch (err) { showToast(err.message || 'לא בוטל. נסו שוב.'); }
  };
  return html`<${Sheet} title="להזמין לרשימה" onClose=${onClose}>
    <div class="stack invite">
      <p class="invite-why">מי שמקבל את הקישור רואה את רשימת הקניות של הבית, מוסיף ומסמן מה נקנה, ואתם רואים מיד. בלי חשבון, ובלי לראות שום דבר מהכסף.</p>
      ${made ? html`<div class="invite-made" role="status">
          <b>הקישור של ${made.label} מוכן</b>
          <a class="btn" href=${'https://wa.me/?text=' + encodeURIComponent(text)} target="_blank" rel="noopener" onClick=${() => track('shop_invite_wa')}><${Icon} name="chat" size=${17} />לשלוח בוואטסאפ</a>
          <button type="button" class="btn btn-ghost" onClick=${copy}><${Icon} name="file" size=${17} />להעתיק את הקישור</button>
          <button type="button" class="btn-text" onClick=${() => { setMade(null); setName(''); }}>להזמין עוד מישהו</button>
        </div>`
        : html`<form class="stack invite-form" onSubmit=${make}>
          <label class="invite-field"><span>את מי מזמינים?</span>
            <input class="input" value=${name} maxLength="60" placeholder="למשל: דנה" aria-label="את מי מזמינים" onInput=${(e) => setName(e.currentTarget.value)} /></label>
          <button type="submit" class="btn" disabled=${busy}><${Icon} name="together" size=${17} />${busy ? 'יוצרים קישור…' : 'ליצור קישור'}</button>
        </form>`}
      ${links && links.length > 0 && html`<div class="invite-list"><small class="muted">כבר הוזמנו</small>
        <ul>${links.map((l) => html`<li key=${l.id}><span><b>${l.label}</b><small class="muted">${'מ-' + when(l.created_at)}${l.uses ? ' · נפתח ' + (l.uses === 1 ? 'פעם אחת' : l.uses + ' פעמים') : ' · עוד לא נפתח'}</small></span>
          <button type="button" class="btn-text danger" aria-label=${'לבטל את הקישור של ' + l.label} onClick=${() => cancel(l)}>לבטל</button></li>`)}</ul></div>`}
    </div>
  <//>`;
}

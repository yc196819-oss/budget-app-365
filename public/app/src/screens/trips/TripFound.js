import { html } from '../../lib/html.js';
import { Icon } from '../../components/Icon.js';
import { useState } from 'preact/hooks';
import { money } from '../../domain/format.js';
import { tripSummary, whyAbroad } from '../../domain/trips.js';
import { cardLabel } from '../../domain/cards.js';
import { Sheet } from '../../components/Sheet.js';
import { saveTrip, dismissTrip, openLater } from '../../data/trips.js';
import { showToast } from '../../lib/toast.js';
import { dateRange, newTrips } from './common.js';

// On the home screen: a trip just found in the card lines. One tap puts it
// in a folder (plans → trips); "not a trip" stops offering it. "Which
// expenses?" opens the lines behind the offer, so it can be judged first.
export function TripFound({ data, trips }) {
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  if (trips.status !== 'ready') return null;
  const found = newTrips(data.txs, trips.trips)[0];
  if (!found) return null;
  const s = tripSummary(found, 2);
  const act = async (fn, after) => {
    setBusy(true);
    try { await after(await fn(found)); } catch (_err) { showToast('לא נשמר. נסו שוב.'); } finally { setBusy(false); }
  };
  const where = found.country ? 'ב' + found.country : 'בחו״ל';
  const save = () => act((f) => saveTrip(f, 2), (row) => { setShow(false); openLater(row.id); location.hash = '#/plans/trips'; });
  const dismiss = () => act(dismissTrip, () => { setShow(false); showToast('בסדר, זה לא טיול'); });
  const cards = new Map((data.cards || []).map((c) => [c.id, c]));
  const line = (t) => {
    const card = cardLabel(cards.get(t.card_id));
    return html`<div class="row trip-line" key=${t.id}>
      <span class="row-main"><b class="ltr-name">${t.description}</b>
        <span>${+t.tx_date.slice(8, 10)}.${+t.tx_date.slice(5, 7)}.${t.tx_date.slice(2, 4)}${card ? html` · ${card}` : ''}</span>
        <span class="trip-reason">${whyAbroad(t)}</span></span>
      <b class="amt num">${money(t.amount)}</b></div>`;
  };
  return html`<div class="card trip-found" role="region" aria-label="נמצא טיול">
    <div class="trip-found-head"><span class="trip-ic" aria-hidden="true"><${Icon} name="plane" size=${20} /></span>
      <span class="stack" style="gap:2px;min-width:0"><b>נראה שהייתם ${where}</b>
        <span class="muted" style="font-size:14px;line-height:1.5">${dateRange(found.start, found.end)} · ${found.items.length} הוצאות · <span class="num">${money(s.total)}</span>. לאסוף אותן לתיקייה אחת?</span></span></div>
    <button type="button" class="btn-text trip-found-see" onClick=${() => setShow(true)}>אילו הוצאות? להציג את ${found.items.length}</button>
    <div class="trip-found-acts">
      <button type="button" class="btn" disabled=${busy} onClick=${save}>לפתוח תיקייה</button>
      <button type="button" class="btn-text" disabled=${busy} onClick=${dismiss}>זה לא טיול</button>
    </div>
  </div>
  ${show && html`<${Sheet} title=${'נראה שהייתם ' + where} onClose=${() => setShow(false)}>
      <p class="muted" style="margin:0;font-size:14px;line-height:1.5">${dateRange(found.start, found.end)} · ${found.items.length} הוצאות · <span class="num">${money(s.total)}</span>. מתחת לכל הוצאה כתוב למה חשבנו שהיא מחו״ל.</p>
      <div class="list trip-found-list">${found.items.map(line)}</div>
      <p class="faint" style="font-size:13px;margin:0">קניות באתרים מחו״ל, בלי נסיעה? לוחצים "זה לא טיול" וההצעה לא תחזור.</p>
      <div class="trip-found-acts">
        <button type="button" class="btn" disabled=${busy} onClick=${save}>זה טיול, לפתוח תיקייה</button>
        <button type="button" class="btn-text" disabled=${busy} onClick=${dismiss}>זה לא טיול</button>
      </div>
    <//>`}`;
}

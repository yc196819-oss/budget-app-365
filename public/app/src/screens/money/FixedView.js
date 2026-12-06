import { html } from '../../lib/html.js';
import { useMemo } from 'preact/hooks';
import { CatIcon } from '../../components/CatIcon.js';
import { recurringList } from '../../domain/fixedList.js';
import { money } from '../../domain/format.js';

// "Our fixed charges": every payment that comes once a month, in one list
// (domain/fixedList.js). A row opens every line of that payee in "transactions".
const dm = (iso) => Number(iso.slice(8, 10)) + '.' + Number(iso.slice(5, 7));

export function FixedView({ txs, categoriesById, startDay = 1, dupeOk, onPayee }) {
  const no = useMemo(() => new Set(dupeOk || []), [dupeOk]);
  const r = useMemo(() => recurringList(txs, new Date(), { startDay, no }), [txs, startDay, no]);
  if (!r.items.length) {
    return html`<div class="card empty fixed-empty"><b style="color:var(--text)">עוד לא מצאנו חיובים קבועים</b>
      <span>חיוב נכנס לכאן כשהוא מגיע פעם בחודש, בערך באותו סכום ובאותו יום, לפחות חודשיים מתוך שלושת החודשים האחרונים. אחרי שתעלו עוד דפי חשבון ואשראי הם יופיעו כאן לבד.</span></div>`;
  }
  return html`<div class="stack fixed-view">
    <div class="kpis">
      <div class="kpi"><small>בחודש</small><b class="num">${money(r.monthly)}</b></div>
      <div class="kpi"><small>בשנה</small><b class="num">${money(r.yearly)}</b></div>
      <div class="kpi"><small>עוד ירד החודש</small><b class="num">${money(r.left)}</b></div>
    </div>
    ${r.rises.length > 0 && html`<div class="card fixed-rises" role="note"><b>${r.rises.length === 1 ? 'חיוב אחד התייקר' : r.rises.length + ' חיובים התייקרו'}</b>
      <span>${r.rises.map((i) => i.description + ': מ-' + money(i.before) + ' ל-' + money(i.amount)).join(' · ')}. שווה לבדוק אם אפשר לחזור למחיר הקודם.</span></div>`}
    <div class="list" role="list" aria-label="החיובים הקבועים">
      ${r.items.map((i) => html`<button type="button" role="listitem" class="row" onClick=${() => onPayee(i.description)}>
        <${CatIcon} category=${categoriesById.get(i.category_id)} />
        <span class="row-main"><b>${i.description}</b>
          <span>${(i.paid ? 'ירד החודש · הבא ב-' : 'צפוי ב-') + dm(i.next)}${i.before != null ? ' · ' + (i.amount > i.before ? 'התייקר' : 'הוזל') + ' מ-' + money(i.before) : ''}</span></span>
        <span class="amt num">${money(i.amount)}</span>
      </button>`)}
    </div>
    <span class="faint fixed-note">חיוב נכנס לכאן כשהוא מגיע פעם בחודש, בערך באותו סכום ובאותו יום. נגיעה בשורה מראה את כל התנועות שלו.</span>
  </div>`;
}

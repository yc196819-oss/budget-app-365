import { html } from '../../lib/html.js';
import { money } from '../../domain/format.js';
import { MONTH_NAMES } from '../../domain/money.js';
import { CatIcon } from '../../components/CatIcon.js';
import { isJustAdded } from '../../lib/justAdded.js';

// fixed: { up } when the line is a monthly payment (domain/fixedList.js
// fixedHistory); its "קבוע" badge opens that payment's price chart (onFixed).
// The row is then a div with two buttons side by side in the tree, the row
// button stretched under the badge, so no button sits inside another.
export function TxRow({ tx, categoriesById, showDate, onOpen, fixed = null, onFixed = null }) {
  const cat = categoriesById.get(tx.subcategory_id) || categoriesById.get(tx.category_id);
  const top = categoriesById.get(tx.category_id);
  // count_date: a salary paid a few days early (payday.js), counted in the
  // month after its date.
  // A Bit refund is a minus expense: money back, shown with a plus.
  const back = Number(tx.amount) < 0;
  const income = tx.type === 'income' || back;
  const d = String(tx.tx_date).split('-');
  const sub = [showDate ? Number(d[2]) + '.' + Number(d[1]) : null, cat ? cat.name : 'בלי קטגוריה', back ? 'החזר' : null, tx.spread === 'year' ? 'מחולק על 12 חודשים' : null, tx.count_date ? 'הגיע מוקדם, נספר ב' + MONTH_NAMES[Number(tx.count_date.slice(5, 7)) - 1] : null, tx.note ? 'יש הערה' : null].filter(Boolean).join(' · ');
  // Just added from this device: a short glow shows where it landed.
  const just = isJustAdded(tx.id) ? ' just-added' : '';
  const amt = html`<span class=${'amt num' + (income ? ' income' : '')}>${(income ? '+' : '−') + money(Math.abs(Number(tx.amount)))}</span>`;
  if (!fixed || !onFixed) {
    return html`<button type="button" class=${'row' + just} onClick=${() => onOpen(tx)}>
      <${CatIcon} category=${top || cat} />
      <span class="row-main"><b>${tx.description}</b><span>${sub}</span></span>
      ${amt}
    </button>`;
  }
  return html`<div class=${'row row-fixed' + just}>
    <button type="button" class="row-hit" aria-label=${tx.description + ', ' + sub + ', ' + money(Math.abs(Number(tx.amount)))} onClick=${() => onOpen(tx)}></button>
    <${CatIcon} category=${top || cat} />
    <span class="row-main"><b aria-hidden="true">${tx.description}</b><span class="row-sub-fx"><span aria-hidden="true">${sub}</span>
      <button type="button" class="fx-badge" aria-label=${'תשלום קבוע' + (fixed.up ? ', התייקר ב-' + money(fixed.up) : '') + '. לגרף המחיר'} onClick=${() => onFixed(fixed.index)}>קבוע${fixed.up ? html`<span class="num"> ↑ ${money(fixed.up)}</span>` : ''}</button></span></span>
    <span aria-hidden="true">${amt}</span>
  </div>`;
}

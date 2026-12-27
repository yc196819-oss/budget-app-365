import { html } from '../../lib/html.js';
import { useState } from 'preact/hooks';
import { money } from '../../domain/format.js';
import { Icon } from '../../components/Icon.js';
import { setBalance, saveRow, deleteRow } from '../../data/household.js';
import { showToast } from '../../lib/toast.js';

// Free money in the bank: the balance (typed in by hand, shared by the
// household), with what moved in the account since it was typed (lines
// uploaded after it, a card charged since), minus card charges that did
// not go out yet.
import { typedAmount } from '../../domain/typed.js';
// As the bank's app shows it: "8,400", "₪ 8,400.50", an overdraft as
// "3,200-" or "−3,200". null for an empty box or one that is not an amount.
const toNumber = (v) => { const n = typedAmount(v); return Number.isFinite(n) ? n : null; };
// money() drops the sign: an overdraft must show its minus.
const bal = (n) => (Number(n) < 0 ? '−' : '') + money(n);
const BAD_AMOUNT = 'לא הבנתי את הסכום. כתבו רק מספר, ובמינוס למשל -3,200.';
const hasBalance = (a) => a.balance !== null && a.balance !== undefined && a.balance !== '';
const accName = (a, i) => a.name || a.bank_name || 'חשבון ' + (i + 1);

export function CashCard({ cash, accounts, cards = [], unassigned = [] }) {
  const [editing, setEditing] = useState(false);
  // One box per account (a household with two banks types each one's
  // balance; a sum typed into the first would count the second twice).
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  if (!accounts.length) return null;
  const many = accounts.length > 1;
  const typed = accounts.filter((a) => toNumber(values[a.id]) !== null);
  const bad = accounts.some((a) => Number.isNaN(typedAmount(values[a.id])));

  const save = async (e) => {
    e.preventDefault();
    if (!typed.length || bad) return;
    setBusy(true);
    try {
      for (const a of typed) await setBalance(a.id, toNumber(values[a.id]));
      setEditing(false);
      setValues({});
    } catch (_err) {
      showToast('העדכון נכשל. נסו שוב.');
    }
    setBusy(false);
  };
  const box = (a, i) => html`<input class="input num" inputmode="decimal" aria-label=${many ? 'יתרה ב' + accName(a, i) : 'יתרה בעו״ש'}
    placeholder=${many && hasBalance(a) ? bal(Number(a.balance)) : 'למשל 8,400'} value=${values[a.id] || ''} aria-invalid=${String(Number.isNaN(typedAmount(values[a.id])))} onInput=${(e) => setValues((v) => ({ ...v, [a.id]: e.target.value }))} style="flex:1;min-width:0" />
    ${minusBtn(a, i)}`;
  // A phone's number pad often has no minus key: this flips the sign.
  const minusBtn = (a, i) => {
    const on = String(values[a.id] || '').trim().startsWith('-');
    return html`<button type="button" class="chip cash-minus" aria-pressed=${String(on)} aria-label=${'במינוס' + (many ? ' ב' + accName(a, i) : '')}
      onClick=${() => setValues((v) => { const t = String(v[a.id] || '').trim(); return { ...v, [a.id]: t.startsWith('-') ? t.slice(1) : '-' + t }; })}>במינוס</button>`;
  };

  if (editing || !cash.known) {
    return html`<form class="card cash" onSubmit=${save}>
      <span class="cash-head"><span class="cash-icon"><${Icon} name="assets" size=${20} /></span><b>${many ? 'כמה יש עכשיו בכל חשבון?' : 'כמה יש עכשיו בעו״ש?'}</b></span>
      <span class="muted" style="font-size:13px;line-height:1.5">מהאפליקציה של הבנק. נוריד ממנו את האשראי שעוד לא ירד ונראה כמה באמת פנוי.${many ? ' חשבון שלא משנים, משאירים ריק.' : ''}</span>
      ${many
        ? html`${accounts.map((a, i) => html`<label class="cash-acc" key=${a.id}><span class="cash-acc-name">${accName(a, i)}</span>${box(a, i)}</label>`)}
            <button type="submit" class="btn" disabled=${busy || !typed.length || bad}>שמירה</button>`
        : html`<span style="display:flex;gap:8px">${box(accounts[0], 0)}
            <button type="submit" class="btn" disabled=${busy || !typed.length || bad}>שמירה</button></span>`}
      ${bad && html`<span class="error" role="alert" style="font-size:13px">${BAD_AMOUNT}</span>`}
    </form>`;
  }
  const date = cash.updatedAt ? new Date(cash.updatedAt) : null;
  const known = accounts.filter(hasBalance);
  return html`<div class="card cash">
    <span class="cash-head">
      <span class="cash-icon"><${Icon} name="assets" size=${20} /></span>
      <b style="flex:1">כסף פנוי בחשבון</b>
      <b class="num" style=${'font-size:22px;color:' + (cash.free < 0 ? 'var(--danger)' : 'var(--text)')}>${(cash.free < 0 ? '−' : '') + money(cash.free)}</b>
    </span>
    <span class="muted" style="font-size:13px;line-height:1.5">${many && known.length > 1 ? known.map((a) => accName(a, accounts.indexOf(a)) + ' ' + bal(Number(a.balance))).join(' + ') : 'עו״ש ' + bal(cash.typed ?? cash.balance)}${cash.since ? (cash.since > 0 ? ' ועוד ' : ' פחות ') + money(Math.abs(cash.since)) + ' שזזו מאז העדכון' : ''}${cash.pending > 0 ? ' פחות ' + money(cash.pending) + ' באשראי שעוד לא ירד (הערכה)' : ''}</span>
    <button type="button" class="btn-text" style="align-self:flex-start;padding:0;min-height:44px;margin:-8px 0" onClick=${() => setEditing(true)}>
      ${date ? 'עודכן ב-' + date.getDate() + '.' + (date.getMonth() + 1) + ' · ' : ''}${many ? 'לעדכן יתרות' : 'לעדכן יתרה'}</button>
    ${unassigned.map((p) => html`<${Unassigned} key=${p.id} charge=${p} cards=${cards} accounts=${accounts} />`)}
  </div>`;
}

// A card charge told to the advisor without saying which card: counted in
// the free money already; here it is attached to a card, to a new card, or
// removed (it went out, or was a mistake).
function Unassigned({ charge, cards, accounts }) {
  const [pick, setPick] = useState(cards.length === 1 ? cards[0].id : '');
  const [busy, setBusy] = useState(false);
  const run = async (fn, ok) => {
    setBusy(true);
    try { await fn(); showToast(ok); } catch (_err) { showToast('לא נשמר. נסו שוב.'); }
    setBusy(false);
  };
  const attach = () => run(() => saveRow('card_pending', { id: charge.id, card_id: pick }), 'החיוב צורף לכרטיס.');
  const newCard = () => run(async () => {
    const card = await saveRow('credit_cards', { name: charge.label || 'כרטיס חדש', bank_account_id: accounts[0].id, billing_day: 10, is_active: true });
    await saveRow('card_pending', { id: charge.id, card_id: card.id });
  }, 'נפתח כרטיס חדש והחיוב צורף אליו. אפשר לשנות את פרטיו בנכסים.');
  const remove = () => run(() => deleteRow('card_pending', charge.id), 'החיוב הוסר.');
  return html`<div class="cash-unassigned" role="group" aria-label="חיוב שלא ידוע לאיזה כרטיס">
    <span><b class="num">${money(charge.amount)}</b> באשראי שעוד לא ירד${charge.label ? ' (' + charge.label + ')' : ''}: לא ידוע לאיזה כרטיס. הוא כבר נספר למעלה.</span>
    <span class="cash-unassigned-row">
      ${cards.length > 0 && html`<select class="input" aria-label="לאיזה כרטיס" value=${pick} onChange=${(e) => setPick(e.target.value)}>
        <option value="">לבחור כרטיס…</option>
        ${cards.map((c) => html`<option value=${c.id}>${c.name}${c.last4 ? ' ' + c.last4 : ''}</option>`)}
      </select>`}
      ${cards.length > 0 && html`<button type="button" class="btn" disabled=${busy || !pick} onClick=${attach}>לצרף</button>`}
    </span>
    <span class="cash-unassigned-row">
      <button type="button" class="btn-text" disabled=${busy} onClick=${newCard}>זה כרטיס חדש</button>
      <button type="button" class="btn-text" disabled=${busy} onClick=${remove}>להסיר</button>
    </span>
  </div>`;
}

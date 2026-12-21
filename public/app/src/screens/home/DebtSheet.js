import { html } from '../../lib/html.js';
import { useState } from 'preact/hooks';
import { Sheet } from '../../components/Sheet.js';
import { money } from '../../domain/format.js';
import { typedAmount } from '../../domain/typed.js';
import { loanPlan } from '../../domain/assets.js';
import { notFixedKey } from '../../domain/recurring.js';
import { loanRow, endMonth, answeredKey, laterKey, kindKey, endsKey, categoryFor, KINDS } from '../../domain/loanAsk.js';
import { saveRow, deleteRow, keepBoth, forgetOk, setNature, restoreNature, setCategory, restoreCategories } from '../../data/household.js';
import { showToast } from '../../lib/toast.js';
import { track } from '../../lib/telemetry.js';

// After "is this a loan?" on home (domain/loanAsk.js): a loan or a mortgage
// asks only how much is left (the rest is known from the lines), and
// "something else" asks what it is. Every answer can be undone, and the same
// payment is not asked about again.
const monthYear = (d) => String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
const UNDO_FAILED = 'הביטול נכשל. נסו שוב.';

export function DebtSheet({ data, item, as, owner = false, today = new Date(), onInvest, onClose }) {
  return as === 'other'
    ? html`<${Other} data=${data} item=${item} onInvest=${onInvest} onClose=${onClose} />`
    : html`<${Left} data=${data} item=${item} kind=${as} owner=${owner} today=${today} onClose=${onClose} />`;
}

// Its lines, marked as a fixed payment (those the app or the household
// already counts as fixed stay as they are). Returns what to undo.
async function markFixed(data, item) {
  const ids = data.txs.filter((t) => item.ids.includes(t.id) && t.nature !== 'fixed').map((t) => t.id);
  return ids.length ? setNature(ids, 'fixed') : [];
}

function Left({ data, item, kind, owner, today, onClose }) {
  const mortgage = kind === 'mortgage';
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const n = typedAmount(amount);
  const ok = Number.isFinite(n) && n > 0;
  const plan = ok ? loanPlan(loanRow(item, n, kind, today), today) : null;

  const save = async (e) => {
    e.preventDefault();
    if (busy || !ok) return;
    setBusy(true);
    try {
      const row = await saveRow('loans', loanRow(item, n, kind, today));
      const key = answeredKey(item);
      track('debt_' + kind);
      onClose();
      // The loan is saved: a failure from here on loses nothing that matters.
      let before = [];
      try { await keepBoth(key); before = await markFixed(data, item); } catch (_e) { /* the loan itself stops the question */ }
      showToast((mortgage ? 'המשכנתא' : 'ההלוואה') + ' נוספה להלוואות בנכסים.', { undo: () => Promise.all([deleteRow('loans', row.id), forgetOk(key), before.length ? restoreNature(before) : null]).catch(() => showToast(UNDO_FAILED)) });
    } catch (_e) { setBusy(false); showToast('השמירה נכשלה. נסו שוב.'); }
  };
  const later = async () => {
    if (busy) return;
    setBusy(true);
    try { await keepBoth(laterKey(item, today)); track('debt_later'); onClose(); showToast('בסדר, נשאל שוב בעוד חודש.'); }
    catch (_e) { setBusy(false); showToast('לא נשמר. נסו שוב.'); }
  };
  // The owner's mortgages live with the apartments, not with the loans.
  const toHomes = async () => {
    if (busy) return;
    setBusy(true);
    try { await keepBoth(answeredKey(item)); track('debt_mortgage'); onClose(); location.hash = '#/assets/homes'; }
    catch (_e) { setBusy(false); showToast('לא נשמר. נסו שוב.'); }
  };

  return html`<${Sheet} title=${mortgage ? 'משכנתא חדשה' : 'הלוואה חדשה'} onClose=${onClose}>
    <form class="stack" onSubmit=${save}>
      <span class="muted debt-what">${item.description}, <b class="num">${money(item.amount)}</b> ב-${item.day} לכל חודש. את זה כבר מילאנו.</span>
      ${owner && mortgage && html`<button type="button" class="btn btn-ghost" disabled=${busy} onClick=${toHomes}>לנהל אותה בדירות ומשכנתא</button>`}
      <label class="field"><span>כמה נשאר לשלם (₪)</span><input class="input num" inputmode="decimal" value=${amount} onInput=${(e) => setAmount(e.target.value)} placeholder="כתוב באתר של הבנק" /></label>
      ${amount.trim() && !ok && html`<span class="error" role="alert">לא הבנתי את הסכום. כתבו מספר, למשל 28,800.</span>`}
      ${plan && html`<div class="loan-plan"><div class="loan-preview" role="status">
        <b>${plan.count === 1 ? 'עוד תשלום אחד' : 'עוד ' + plan.count + ' תשלומים של ' + money(item.amount)}</b>
        <span>עד ${monthYear(plan.last)} בערך. החישוב בלי ריבית, ולכן הסיום האמיתי יכול להיות מאוחר יותר.</span></div></div>`}
      <button type="submit" class="btn" disabled=${busy || !ok}>${busy ? 'שומר…' : 'שמירה'}</button>
      <button type="button" class="btn btn-ghost" disabled=${busy} onClick=${later}>לא יודעים כרגע, לשאול בעוד חודש</button>
    </form>
  <//>`;
}

function Other({ data, item, onInvest, onClose }) {
  // What needs one more answer opens under its row; the rest saves at once.
  const [pick, setPick] = useState(null);
  const [left, setLeft] = useState('');
  const [withCat, setWithCat] = useState(true);
  const [busy, setBusy] = useState(false);
  const n = typedAmount(left);
  const leftOk = Number.isInteger(n) && n >= 1 && n <= 120;
  const bareIds = data.txs.filter((t) => item.ids.includes(t.id) && !t.category_id).map((t) => t.id);
  const catOf = (kind) => (bareIds.length ? categoryFor(kind, data.categories) : null);

  const save = async (kind) => {
    if (busy) return;
    setBusy(true);
    const undo = [];
    const keep = async (key) => { await keepBoth(key); undo.push(() => forgetOk(key)); };
    try {
      let said = 'נשמר. לא נשאל על זה שוב.';
      if (kind === 'not') {
        const marked = data.txs.filter((t) => item.ids.includes(t.id) && t.nature === 'fixed' && !t.auto_fixed).map((t) => t.id);
        if (marked.length) { const before = await setNature(marked, 'variable'); undo.push(() => restoreNature(before)); }
        await keep(notFixedKey(item.line));
        said = 'בסדר, זה לא נספר כתשלום קבוע.';
      } else if (kind !== 'invest') {
        const before = await markFixed(data, item);
        if (before.length) undo.push(() => restoreNature(before));
        const cat = withCat && kind !== 'skip' ? catOf(kind) : null;
        if (cat) { const was = await setCategory(bareIds, cat.category_id, cat.subcategory_id); undo.push(() => restoreCategories(was)); }
        if (kind === 'parts') { const end = endMonth(item, n); await keep(endsKey(item, end)); said = 'נשמר. התשלום האחרון ב-' + end.slice(5) + '/' + end.slice(0, 4) + '.'; }
        if (kind !== 'skip') await keep(kindKey(item, kind));
      }
      await keep(answeredKey(item));
      track('debt_other');
      if (kind === 'invest') { onInvest(item.line); return; }
      onClose();
      showToast(said, { undo: () => Promise.all(undo.map((f) => f())).catch(() => showToast(UNDO_FAILED)) });
    } catch (_e) { setBusy(false); showToast('לא נשמר. נסו שוב.'); }
  };
  const choose = (kind) => {
    if (kind === 'parts' || catOf(kind)) setPick(pick === kind ? null : kind);
    else save(kind);
  };

  return html`<${Sheet} title="אז מה זה?" onClose=${onClose}>
    <div class="stack mv">
      <span class="muted debt-what">${item.description}, <b class="num">${money(item.amount)}</b> ב-${item.day} לכל חודש.</span>
      <div class="mv-opts">
        ${KINDS.map((k) => {
          const cat = pick === k.key ? catOf(k.key) : null;
          const more = k.key === 'parts' || !!catOf(k.key);
          return html`<div key=${k.key} class=${'mv-opt' + (pick === k.key ? ' on' : '')}>
            <button type="button" class="mv-pick" disabled=${busy} aria-expanded=${more ? String(pick === k.key) : undefined} onClick=${() => choose(k.key)}><b>${k.title}</b></button>
            ${pick === k.key && html`<div class="mv-sub">
              ${k.key === 'parts' && html`<label class="field"><span>כמה תשלומים נשארו</span><input class="input num" inputmode="numeric" value=${left} onInput=${(e) => setLeft(e.target.value)} placeholder="למשל: 6" /></label>`}
              ${cat && html`<label class="debt-cat"><input type="checkbox" checked=${withCat} onChange=${(e) => setWithCat(e.target.checked)} /><span>${bareIds.length === 1 ? 'לשים את התנועה' : 'לשים את ' + bareIds.length + ' התנועות'} בקטגוריה "${cat.name}"</span></label>`}
              <button type="button" class="btn" disabled=${busy || (k.key === 'parts' && !leftOk)} onClick=${() => save(k.key)}>שמירה</button>
            </div>`}
          </div>`;
        })}
      </div>
      <button type="button" class="btn-text ar-third" disabled=${busy} onClick=${() => save('skip')}>דילוג, זה תשלום קבוע</button>
    </div>
  <//>`;
}

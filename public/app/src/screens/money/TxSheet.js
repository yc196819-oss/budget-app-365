import { html } from '../../lib/html.js';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { NewCategory } from '../../components/NewCategory.js';
import { Sheet } from '../../components/Sheet.js';
import { CatIcon } from '../../components/CatIcon.js';
import { dayLabel, sameMerchantIds, filterTxs, monthsBack, inMonth } from '../../domain/money.js';
import { chainQuery } from '../../domain/spend.js';
import { money } from '../../domain/format.js';
import { setCategory, restoreCategories, deleteWithUndo, snapshot, markTransfer, updateTx, setNature, restoreNature, keepBoth, forgetOk } from '../../data/household.js';
import { notFixedKey } from '../../domain/recurring.js';
import { answerOf } from '../../domain/loanAsk.js';
import { DebtSheet } from '../home/DebtSheet.js';
import { isRefund, fromRefund } from '../../domain/moves.js';
import { txEdit } from '../../domain/sources.js';
import { listRules, saveRule } from '../../data/rules.js';
import { shouldAskRule } from '../../domain/rules.js';
import { Icon } from '../../components/Icon.js';
import { showToast } from '../../lib/toast.js';
import { noteText, replyStart, NOTE_MAX } from '../../domain/txNote.js';

// Details of one transaction: change its category (optionally for all
// transactions of the same merchant) or delete it. Both can be undone.
// waiting: other lines without a category, for "the next one" (one after another).
export function TxSheet({ tx, txs, categories, members, onClose, onMerchant, waiting = [], onNext = null, owner = false }) {
  const [applyAll, setApplyAll] = useState(true);
  const [busy, setBusy] = useState(false);
  // After a change: offer to keep it as a rule for this merchant.
  const [ask, setAsk] = useState(null);
  const [rules, setRules] = useState([]);
  // Fixing a mistake: the amount, the day or the name.
  const [edit, setEdit] = useState(null);
  const [editErr, setEditErr] = useState('');
  const { hid, userId, dupeOk, loans } = snapshot();
  // What the household answered to "is this a loan?", to change it here.
  const said = useMemo(() => (tx.type === 'income' ? null : answerOf(tx, txs, { categories, loans, answers: new Set(dupeOk || []) })), [tx, txs, categories, loans, dupeOk]);
  const [change, setChange] = useState(false);
  // A note for the other member ("what is this?"): only once the database
  // has the column (then every line carries a note key, empty or not).
  // A note is a question to the other member: only when someone else is in
  // the household (a note already written stays visible).
  const canNote = Object.prototype.hasOwnProperty.call(tx, 'note') && (Object.keys(members || {}).length > 1 || !!tx.note);
  const [note, setNote] = useState(null);
  useEffect(() => { if (hid) listRules(hid).then(setRules).catch(() => setRules([])); }, [hid]);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const kind = tx.type === 'income' ? 'income' : 'expense';
  const tops = categories.filter((c) => !c.parent_id && (c.kind || 'expense') === kind);
  const subs = categories.filter((c) => c.parent_id && c.parent_id === tx.category_id);
  const others = sameMerchantIds(tx, txs);
  // A Bit refund (a minus expense): money back.
  const refund = isRefund(tx);
  const income = tx.type === 'income' || refund;

  const choose = async (category_id, subcategory_id = null, created = null) => {
    if (busy) return;
    if (category_id === (tx.category_id || null) && subcategory_id === (tx.subcategory_id || null)) return;
    setBusy(true);
    const ids = applyAll && others.length ? [tx.id, ...others] : [tx.id];
    try {
      const before = await setCategory(ids, category_id, subcategory_id);
      const name = (created || byId.get(subcategory_id) || byId.get(category_id) || { name: 'בלי קטגוריה' }).name;
      setAsk(shouldAskRule(rules, tx, category_id, subcategory_id) ? { category_id, subcategory_id, name, state: 'ask' } : null);
      showToast(ids.length > 1 ? 'עודכנו ' + ids.length + ' תנועות של ' + tx.description + ' ← ' + name : 'עודכן ← ' + name, {
        undo: () => restoreCategories(before).catch(() => showToast('הביטול נכשל. נסו שוב.'))
      });
    } catch (_err) {
      showToast('השינוי נכשל. נסו שוב.');
    }
    setBusy(false);
  };

  const keepRule = async () => {
    try {
      const r = await saveRule({ hid, tx, category_id: ask.category_id, subcategory_id: ask.subcategory_id });
      setRules((l) => [r, ...l.filter((x) => x.id !== r.id)]);
      setAsk({ ...ask, state: 'saved' });
    } catch (_e) { showToast('הכלל לא נשמר. נסו שוב.'); }
  };

  const startEdit = () => { setEditErr(''); setEdit({ amount: String(Math.abs(Number(tx.amount))), date: tx.tx_date, description: tx.description || '' }); };
  const saveEdit = async (e) => {
    e.preventDefault();
    const { patch, error } = txEdit(tx, edit);
    if (error) { setEditErr(error); return; }
    if (!patch) { setEdit(null); return; }
    const back = Object.fromEntries(Object.keys(patch).map((k) => [k, k === 'original' ? null : tx[k]]));
    setBusy(true);
    try {
      await updateTx(tx.id, patch);
      setEdit(null);
      showToast('התנועה עודכנה', { undo: () => updateTx(tx.id, back).catch(() => showToast('הביטול נכשל. נסו שוב.')) });
    } catch (_e) { setEditErr('לא נשמר. נסו שוב.'); }
    setBusy(false);
  };

  const saveNote = async (e, raw = note) => {
    if (e) e.preventDefault();
    const text = noteText(raw);
    const before = { note: tx.note || null, note_by: tx.note_by || null, note_at: tx.note_at || null };
    setBusy(true);
    try {
      await updateTx(tx.id, text ? { note: text, note_by: userId, note_at: new Date().toISOString() } : { note: null, note_by: null, note_at: null });
      setNote(null);
      showToast(text ? 'ההערה נשמרה. גם השני בבית יראה אותה.' : 'ההערה נמחקה', { undo: () => updateTx(tx.id, before).catch(() => showToast('הביטול נכשל. נסו שוב.')) });
    } catch (_e) { showToast('ההערה לא נשמרה. נסו שוב.'); }
    setBusy(false);
  };

  const remove = () => {
    const undo = deleteWithUndo(tx.id);
    onClose();
    showToast('התנועה נמחקה', { undo });
  };

  // A fixed payment that comes every month (rent, a loan, a subscription):
  // marked on this line and the other lines of the same business, so the
  // home's "next two weeks", the forecast and the budget's pace count it.
  const fixed = tx.nature === 'fixed';
  // auto_fixed: found as a monthly payment by the app (recurring.js), not
  // marked by the household; "no" is kept as the business's 'nf:' key.
  const auto = !!tx.auto_fixed;
  const toggleFixed = async () => {
    if (busy) return;
    setBusy(true);
    const ids = [tx.id, ...others.filter((id) => { const o = txs.find((t) => t.id === id); return o && o.type === tx.type; })];
    const what = ids.length > 1 ? ids.length + ' תנועות של ' + tx.description : 'התנועה';
    try {
      if (fixed) {
        // Lines the household marked go back to variable; the business is
        // not found as fixed again.
        const marked = ids.filter((id) => { const o = txs.find((t) => t.id === id); return o && o.nature === 'fixed' && !o.auto_fixed; });
        const before = marked.length ? await setNature(marked, 'variable') : [];
        const key = notFixedKey(tx);
        await keepBoth(key);
        showToast(what + ': לא קבוע', { undo: () => Promise.all([forgetOk(key), before.length ? restoreNature(before) : null]).catch(() => showToast('הביטול נכשל. נסו שוב.')) });
      } else {
        const before = await setNature(ids, 'fixed');
        showToast(what + ': תשלום קבוע', { undo: () => restoreNature(before).catch(() => showToast('הביטול נכשל. נסו שוב.')) });
      }
    } catch (_e) { showToast('לא נשמר. נסו שוב.'); }
    setBusy(false);
  };

  // A payment for the whole year (car insurance, a yearly fee): spread over
  // 12 months from its own, so one month does not look like a disaster and
  // the forecast expects it again a year later. This line only.
  const yearly = tx.spread === 'year';
  const toggleYear = async () => {
    if (busy) return;
    setBusy(true);
    const next = yearly ? 'month' : 'year';
    try {
      await updateTx(tx.id, { spread: next });
      showToast(next === 'year' ? 'נפרס על 12 חודשים: ' + money(Math.abs(Number(tx.amount)) / 12) + ' בחודש' : 'נספר שוב כולו בחודש שלו', { undo: () => updateTx(tx.id, { spread: yearly ? 'year' : 'month' }).catch(() => showToast('הביטול נכשל. נסו שוב.')) });
    } catch (_e) { showToast('לא נשמר. נסו שוב.'); }
    setBusy(false);
  };

  // A line of a bank account (not a card): money moved to or from another
  // account of the household, so neither spent nor earned. On request only.
  const ownMove = async () => {
    try {
      await markTransfer([tx.id], true);
      onClose();
      showToast('סומן כהעברה בין החשבונות שלכם. לא נספר כ' + (income ? 'הכנסה' : 'הוצאה') + '.', { undo: () => markTransfer([tx.id], false).catch(() => showToast('לא הצלחנו לבטל. נסו שוב.')) });
    } catch (_e) { showToast('לא נשמר. נסו שוב.'); }
  };

  if (change && said) return html`<${DebtSheet} data=${{ txs, categories }} item=${said.item} as="what" old=${said.keys} owner=${owner} onClose=${onClose} />`;
  return html`<${Sheet} title="פרטי תנועה" onClose=${onClose}>
    <div style="display:flex;align-items:center;gap:14px">
      <${CatIcon} category=${byId.get(tx.category_id)} size=${52} />
      <span style="flex:1;min-width:0;display:flex;flex-direction:column"><b style="font-size:19px">${tx.description}</b><span class="muted" style="font-size:13px">${dayLabel(tx.tx_date, new Date())}</span></span>
      <b class=${'num' + (income ? ' income' : '')} style=${'font-size:22px;' + (income ? 'color:var(--income)' : '')}>${(income ? '+' : '−') + money(Math.abs(Number(tx.amount)))}</b>
    </div>
    ${edit ? html`<form class="card stack tx-edit" onSubmit=${saveEdit} aria-label="עריכת התנועה">
      <label>סכום<input class="input num" type="text" inputmode="decimal" value=${edit.amount} onInput=${(e) => setEdit({ ...edit, amount: e.currentTarget.value })} aria-label="סכום" /></label>
      <label>תאריך<input class="input" type="date" value=${edit.date} onInput=${(e) => setEdit({ ...edit, date: e.currentTarget.value })} aria-label="תאריך" /></label>
      <label>תיאור<input class="input" type="text" maxLength="120" value=${edit.description} onInput=${(e) => setEdit({ ...edit, description: e.currentTarget.value })} aria-label="תיאור" /></label>
      ${editErr && html`<span class="price-warn" role="alert">${editErr}</span>`}
      <div class="tx-edit-acts"><button type="submit" class="btn" disabled=${busy}>לשמור</button><button type="button" class="btn btn-ghost" onClick=${() => setEdit(null)}>ביטול</button></div>
    </form>` : html`<button type="button" class="btn btn-ghost tx-edit-go" onClick=${startEdit}><${Icon} name="edit" size=${16} />לתקן סכום, תאריך או תיאור</button>`}
    ${onMerchant && !income && (() => {
      // Every purchase at this place in the last 12 months, in one tap.
      const q = chainQuery(tx.description);
      if (!q) return null;
      const months = monthsBack(new Date(), 12);
      const all = filterTxs(txs.filter((t) => t.type !== 'income' && months.some((mo) => inMonth(t, mo))), { query: q });
      if (all.length < 2) return null;
      const total = all.reduce((s, t) => s + Number(t.amount), 0);
      return html`<button type="button" class="btn btn-ghost tx-merchant" onClick=${() => onMerchant(q)}>כל הקניות ב${q}: ${money(total)} ב-12 חודשים ›</button>`;
    })()}
    <div class="facts">
      ${tx.payment_method && html`<div><span>אמצעי תשלום</span><b>${tx.payment_method}</b></div>`}
      <div><span>נוסף על ידי</span><b>${(members[tx.created_by] || '—') + (tx.source === 'wallet' ? ' · לבד, מהטלפון' : '')}</b></div>
      ${(refund || tx.spread === 'year') && html`<div><span>סוג</span><b>${tx.nature === 'fixed' ? 'קבועה' : refund ? 'החזר' : 'משתנה'}${tx.spread === 'year' ? ' · מחולקת על 12 חודשים' : ''}</b></div>`}
    </div>
    ${!income && (yearly || Math.abs(Number(tx.amount)) >= 500) && html`<label class="check tx-year"><input type="checkbox" checked=${yearly} disabled=${busy} onChange=${toggleYear} />
      <span style="display:flex;flex-direction:column"><b>תשלום שנתי, לפרוס על 12 חודשים</b><span class="faint" style="font-size:12.5px">כמו ביטוח רכב או אגרה שנתית. נספר ${money(Math.abs(Number(tx.amount)) / 12)} בכל חודש, 12 חודשים מהחודש שלו, ונראה אותו שוב בתחזית בעוד שנה.</span></span></label>`}
    ${!refund && !yearly && html`<label class="check tx-fixed"><input type="checkbox" checked=${fixed} disabled=${busy} onChange=${toggleFixed} />
      <span style="display:flex;flex-direction:column"><b>${income ? 'הכנסה קבועה, כל חודש' : 'תשלום קבוע, כל חודש'}</b><span class="faint" style="font-size:12.5px">${auto ? 'זיהינו שזה חוזר כל חודש בערך באותו סכום. לא נכון? מורידים את הסימון. ' : ''}${others.length ? 'גם לשאר התנועות של ' + tx.description + '. ' : ''}${income ? 'כמו משכורת. כך נדע מתי היא צפויה.' : 'כמו שכר דירה, הלוואה או מנוי. כך נראה אותו מראש ב"בשבועיים הקרובים" ובתחזית.'}</span></span></label>`}
    ${said && html`<div class="card tx-said"><span><small class="muted">עניתם שזה</small><b>${said.title}</b></span>
      ${said.loan
        ? html`<button type="button" class="btn-text" onClick=${() => { onClose(); location.hash = '#/assets'; }}>רשומה בנכסים ›</button>`
        : html`<button type="button" class="btn-text" onClick=${() => setChange(true)}>לשנות</button>`}</div>`}
    ${canNote && (note !== null
      ? html`<form class="card stack tx-edit tx-note-edit" onSubmit=${saveNote} aria-label="הערה על התנועה">
        <label>הערה<textarea class="input" rows="2" maxLength=${NOTE_MAX} value=${note} placeholder="למשל: מה זה? או: זה המתנה ליום הולדת" onInput=${(e) => setNote(e.currentTarget.value)} aria-label="הערה"></textarea></label>
        <div class="tx-edit-acts"><button type="submit" class="btn" disabled=${busy}>לשמור</button><button type="button" class="btn btn-ghost" onClick=${() => setNote(null)}>ביטול</button></div>
      </form>`
      : tx.note
        ? html`<div class="card tx-note" role="note">
          <span class="tx-note-who"><${Icon} name="chat" size=${16} />${(members[tx.note_by] || 'הערה') + (tx.note_at ? ' · ' + dayLabel(String(tx.note_at).slice(0, 10), new Date()) : '')}</span>
          <span class="tx-note-text">${tx.note}</span>
          <span class="tx-note-acts">${tx.note_by === userId
            ? html`<button type="button" class="btn-text" onClick=${() => setNote(tx.note)}>לשנות</button><button type="button" class="btn-text" onClick=${() => saveNote(null, '')}>למחוק</button>`
            : html`<button type="button" class="btn-text" onClick=${() => setNote(replyStart(tx.note))}>לענות</button>`}</span>
        </div>`
        : html`<button type="button" class="btn btn-ghost tx-note-go" onClick=${() => setNote('')}><${Icon} name="chat" size=${16} />להוסיף הערה (למשל "מה זה?")</button>`)}
    <div style="display:flex;flex-direction:column;gap:8px">
      <b style="font-size:13px;color:var(--muted)">קטגוריה</b>
      <div class="chips">
        ${tops.map((c) => html`<button type="button" class="chip" aria-pressed=${String(tx.category_id === c.id)} disabled=${busy} onClick=${() => choose(c.id, null)}>${c.icon || ''} ${c.name}</button>`)}
      </div>
      <${NewCategory} categories=${categories} kind=${kind} onCreated=${(c) => choose(c.id, null, c)} />
      ${tx.category_id && html`<div class="chips">
        ${subs.map((c) => html`<button type="button" class="chip" aria-pressed=${String(tx.subcategory_id === c.id)} disabled=${busy} onClick=${() => choose(tx.category_id, c.id)}>${c.name}</button>`)}
        <${NewCategory} categories=${categories} kind=${kind} parentId=${tx.category_id} onCreated=${(c) => choose(tx.category_id, c.id, c)} />
      </div>`}
      ${ask && ask.state === 'ask' && html`<div class="card stack rule-ask" role="status">
        <b class="rule-ask-q"><${Icon} name="bulb" size=${18} />לסווג תמיד את ${tx.description} כ"${ask.name}"?</b>
        <span class="muted" style="font-size:14px;line-height:1.55">גם בפירוטים הבאים, ואצל שניכם. אפשר לשנות בכל רגע בניהול הקטגוריות.</span>
        <div style="display:flex;gap:8px">
          <button type="button" class="btn" style="flex:1" onClick=${keepRule}>כן, תמיד</button>
          <button type="button" class="btn btn-ghost" style="flex:1" onClick=${() => setAsk(null)}>רק הפעם</button>
        </div>
      </div>`}
      ${ask && ask.state === 'saved' && html`<div class="card rule-saved" role="status"><${Icon} name="check" size=${18} />נשמר: ${tx.description} ← ${ask.name}. מעכשיו זה יסווג לבד.</div>`}
      ${others.length > 0 && html`<label class="check"><input type="checkbox" checked=${applyAll} onChange=${(e) => setApplyAll(e.target.checked)} />
        <span>לשנות גם ב-${others.length} התנועות האחרות של ${tx.description}</span></label>`}
      ${onNext && waiting.length > 0 && html`<button type="button" class=${'btn' + (tx.category_id ? '' : ' btn-ghost') + ' tx-next'} onClick=${() => onNext(waiting[0].id)}>לתנועה הבאה בלי קטגוריה (נשארו ${waiting.length}) ›</button>`}
    </div>
    ${refund && html`<div class="card rule-saved" role="status"><${Icon} name="check" size=${18} />החזר על הוצאה: מקטין את ההוצאות בקטגוריה הזו.
      <button type="button" class="btn-text" onClick=${() => updateTx(tx.id, fromRefund(tx)).then(() => { onClose(); showToast('בוטל: נספר שוב כהכנסה.'); }).catch(() => showToast('לא הצלחנו לבטל. נסו שוב.'))}>לבטל</button></div>`}
    ${tx.account_id && !tx.card_id && !refund && html`<button type="button" class="btn btn-ghost tx-own-move" onClick=${ownMove}><${Icon} name="swap" size=${16} />זו העברה בין החשבונות שלי</button>`}
    <button type="button" class="btn btn-ghost" style="color:var(--danger)" onClick=${remove}>מחיקת התנועה</button>
  <//>`;
}

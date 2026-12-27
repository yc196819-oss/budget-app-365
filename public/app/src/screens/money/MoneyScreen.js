import { html } from '../../lib/html.js';
import { Loading } from '../../components/Loading.js';
import { useMemo, useState } from 'preact/hooks';
import { Segmented } from '../../components/Segmented.js';
import { PeriodBar } from './PeriodBar.js';
import { ListView } from './ListView.js';
import { CategoriesView } from './CategoriesView.js';
import { ReportView } from './ReportView.js';
import { FixedSheet } from './FixedSheet.js';
import { recurringList, fixedHistory } from '../../domain/fixedList.js';
import { money } from '../../domain/format.js';
import { TxSheet } from './TxSheet.js';
import { Icon } from '../../components/Icon.js';
import { TransferSheet } from '../home/TransferSheet.js';
import { CategorySheet } from './CategorySheet.js';
import { ManageCategories } from './ManageCategories.js';
import { monthsBack } from '../../domain/money.js';
import { routeView } from '../../domain/routes.js';

const VIEWS = [{ key: 'list', label: 'תנועות' }, { key: 'cats', label: 'קטגוריות' }, { key: 'report', label: 'דוח' }];

export function MoneyScreen({ data, onAdd, onImport, onAddIncome = null, owner = false }) {
  // The household's months (from the day its month starts).
  const months = useMemo(() => monthsBack(new Date(), 12, data.monthStartDay || 1), [data.monthStartDay]);
  const [period, setPeriod] = useState('month');
  const [index, setIndex] = useState(months.length - 1);
  // The search in "transactions" lives here, so a transaction can open "every purchase at this place".
  const [query, setQuery] = useState('');
  // #/money/manage opens the categories with "manage categories" on top.
  // #/money/fixed (the old "fixed" tab) opens the fixed payments over the transactions.
  const [view, setView] = useState(() => (routeView(location.hash) === 'manage' ? 'cats' : VIEWS.some((v) => v.key === routeView(location.hash)) ? routeView(location.hash) : 'list'));
  // One sheet at a time: { kind: 'tx', id } | { kind: 'cat', id } | { kind: 'manage' } | { kind: 'fixed', pick } | null
  const [sheet, setSheet] = useState(() => (routeView(location.hash) === 'manage' ? { kind: 'manage' } : routeView(location.hash) === 'fixed' ? { kind: 'fixed', pick: null } : null));
  // Monthly payments (domain/fixedList.js): the badge on their lines, the
  // card above the transactions and the sheet with the price chart.
  const startDay = data.monthStartDay || 1;
  const fx = useMemo(() => {
    const txs = data.txs || [];
    const today = new Date();
    const fixed = recurringList(txs, today, { startDay, no: new Set(data.dupeOk || []) });
    const hist = fixedHistory(txs, fixed.items, today, { startDay });
    // The badge: which payment a line is, and on the newest line of a
    // payment that went up, by how much.
    const byId = new Map(txs.map((t) => [t.id, t]));
    const marks = new Map();
    for (const [id, index] of hist.byTx) marks.set(id, { index: index >= 0 ? index : null, up: 0 });
    fixed.items.forEach((it, i) => {
      if (it.before == null || !(it.amount > it.before)) return;
      const mine = [...hist.byTx].filter(([, k]) => k === i).map(([id]) => byId.get(id)).filter(Boolean);
      const latest = mine.sort((a, b) => String(b.tx_date).localeCompare(String(a.tx_date)))[0];
      if (latest) marks.set(latest.id, { index: i, up: Math.round((it.amount - it.before) * 100) / 100 });
    });
    return { fixed, hist, marks };
  }, [data.txs, startDay, data.dupeOk]);

  if (data.status === 'loading' || data.status === 'idle') return html`<${Loading} label="טוען את התנועות…" />`;
  if (data.status === 'error') {
    return html`<div class="card empty" role="alert"><b style="color:var(--text)">לא הצלחנו לטעון את התנועות</b><span>${data.error}</span>
      <button type="button" class="btn btn-ghost" onClick=${data.reload}>לנסות שוב</button></div>`;
  }

  const categoriesById = new Map(data.categories.map((c) => [c.id, c]));
  const periodMonths = period === 'year' ? months : [months[index]];
  const pickIndex = (i, fromStrip) => { setIndex(i); if (fromStrip) setPeriod('month'); };
  const openTx = (tx) => setSheet({ kind: 'tx', id: tx.id });
  const sheetTx = sheet && sheet.kind === 'tx' ? data.txs.find((t) => t.id === sheet.id) : null;
  // Lines still without a category, newest first: sorted one after another from the sheet.
  const waiting = data.txs.filter((t) => !t.category_id).sort((a, b) => String(b.tx_date).localeCompare(String(a.tx_date)));
  const common = { txs: data.txs, categories: data.categories, budgets: data.budgets, periodMonths, period };

  return html`<div class="stack">
    ${html`<${PeriodBar} months=${months} period=${period} index=${index} onPeriod=${setPeriod} onIndex=${pickIndex} txs=${data.txs} />`}
    <${Segmented} variant="tabs" label="תצוגה" value=${view} onChange=${setView} options=${VIEWS} />
    ${view === 'list' && fx.fixed.items.length > 0 && html`<${FixedCard} fixed=${fx.fixed} onOpen=${() => setSheet({ kind: 'fixed', pick: null })} />`}
    ${view === 'list' && (data.transfers || []).length > 0 && html`<button type="button" class="btn-text tr-money-link" onClick=${() => setSheet({ kind: 'transfers' })}><${Icon} name="swap" size=${15} />${(data.transfers || []).length === 1 ? 'תנועה אחת היא העברה בין החשבונות שלכם' : (data.transfers || []).length + ' תנועות הן העברות בין החשבונות שלכם'}, ולא נספרות ›</button>`}
    ${view === 'list' && html`<${ListView} txs=${data.txs} months=${months} period=${period} index=${index} categoriesById=${categoriesById} onOpen=${openTx} onAdd=${onAdd} onImport=${onImport} query=${query} onQuery=${setQuery}
      fixedMarks=${fx.marks} onFixed=${(pick) => setSheet({ kind: 'fixed', pick })}
      noIncome=${!data.txs.some((t) => t.type === 'income')} onAddIncome=${onAddIncome} onImportBank=${() => onImport((data.accounts || []).find((a) => !a.cards_only) || null)} />`}
    ${view === 'cats' && html`<${CategoriesView} ...${common} cards=${data.cards || []} onOpenCategory=${(id) => setSheet({ kind: 'cat', id })} onManage=${() => setSheet({ kind: 'manage' })} />`}
    ${view === 'report' && html`<${ReportView} ...${common} />`}
    ${sheet && sheet.kind === 'fixed' && html`<${FixedSheet} fixed=${fx.fixed} hist=${fx.hist} pick=${fx.fixed.items[sheet.pick] ? sheet.pick : null}
      onPayee=${(q) => { setSheet(null); setView('list'); setPeriod('year'); setQuery(q); }} onClose=${() => setSheet(null)} />`}
    ${sheetTx && html`<${TxSheet} key=${sheetTx.id} tx=${sheetTx} txs=${data.txs} categories=${data.categories} members=${data.members} owner=${owner} onClose=${() => setSheet(null)}
      waiting=${waiting.filter((t) => t.id !== sheetTx.id)} onNext=${(id) => setSheet({ kind: 'tx', id })}
      onMerchant=${(q) => { setSheet(null); setView('list'); setPeriod('year'); setQuery(q); }} />`}
    ${sheet && sheet.kind === 'transfers' && html`<${TransferSheet} data=${data} dupeOk=${new Set(data.dupeOk || [])} onClose=${() => setSheet(null)} />`}
    ${sheet && sheet.kind === 'manage' && html`<${ManageCategories} categories=${data.categories} members=${data.members} onClose=${() => setSheet(null)} />`}
    ${sheet && sheet.kind === 'cat' && html`<${CategorySheet} categoryId=${sheet.id} ...${common} months=${months} onOpenTx=${openTx} onClose=${() => setSheet(null)} />`}
  </div>`;
}

// Above the transactions: every monthly payment in one line. Opens the sheet.
function FixedCard({ fixed, onOpen }) {
  const n = fixed.items.length, rises = fixed.rises.length;
  return html`<button type="button" class="card fx-card" onClick=${onOpen}>
    <span class="fx-card-icon" aria-hidden="true"><${Icon} name="swap" size=${18} /></span>
    <span class="fx-card-main"><b>קבועים: <span class="num">${money(fixed.monthly)}</span> בחודש</b>
      <span>${n === 1 ? 'תשלום אחד' : n + ' תשלומים'}${fixed.left > 0 ? html` · עוד <span class="num">${money(fixed.left)}</span> צפוי החודש` : ''}${rises > 0 ? html` · <span class="fx-rises">${rises === 1 ? 'אחד התייקר' : rises + ' התייקרו'}</span>` : ''}</span></span>
    <span class="fx-card-go" aria-hidden="true">‹</span>
  </button>`;
}

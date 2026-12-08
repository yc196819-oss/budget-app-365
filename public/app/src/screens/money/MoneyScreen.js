import { html } from '../../lib/html.js';
import { Loading } from '../../components/Loading.js';
import { useMemo, useState } from 'preact/hooks';
import { Segmented } from '../../components/Segmented.js';
import { PeriodBar } from './PeriodBar.js';
import { ListView } from './ListView.js';
import { CategoriesView } from './CategoriesView.js';
import { ReportView } from './ReportView.js';
import { FixedView } from './FixedView.js';
import { TxSheet } from './TxSheet.js';
import { Icon } from '../../components/Icon.js';
import { TransferSheet } from '../home/TransferSheet.js';
import { CategorySheet } from './CategorySheet.js';
import { ManageCategories } from './ManageCategories.js';
import { monthsBack } from '../../domain/money.js';
import { routeView } from '../../domain/routes.js';

const VIEWS = [{ key: 'list', label: 'תנועות' }, { key: 'cats', label: 'קטגוריות' }, { key: 'fixed', label: 'קבועים' }, { key: 'report', label: 'דוח' }];

export function MoneyScreen({ data, onAdd, onImport, onAddIncome = null }) {
  // The household's months (from the day its month starts).
  const months = useMemo(() => monthsBack(new Date(), 12, data.monthStartDay || 1), [data.monthStartDay]);
  const [period, setPeriod] = useState('month');
  const [index, setIndex] = useState(months.length - 1);
  // The search in "transactions" lives here, so a transaction can open "every purchase at this place".
  const [query, setQuery] = useState('');
  // #/money/manage opens the categories with "manage categories" on top.
  const [view, setView] = useState(() => (routeView(location.hash) === 'manage' ? 'cats' : VIEWS.some((v) => v.key === routeView(location.hash)) ? routeView(location.hash) : 'list'));
  // One sheet at a time: { kind: 'tx', id } | { kind: 'cat', id } | { kind: 'manage' } | null
  const [sheet, setSheet] = useState(() => (routeView(location.hash) === 'manage' ? { kind: 'manage' } : null));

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
    ${view !== 'fixed' && html`<${PeriodBar} months=${months} period=${period} index=${index} onPeriod=${setPeriod} onIndex=${pickIndex} txs=${data.txs} />`}
    <${Segmented} variant="tabs" label="תצוגה" value=${view} onChange=${setView} options=${VIEWS} />
    ${view === 'list' && (data.transfers || []).length > 0 && html`<button type="button" class="btn-text tr-money-link" onClick=${() => setSheet({ kind: 'transfers' })}><${Icon} name="swap" size=${15} />${(data.transfers || []).length === 1 ? 'תנועה אחת היא העברה בין החשבונות שלכם' : (data.transfers || []).length + ' תנועות הן העברות בין החשבונות שלכם'}, ולא נספרות ›</button>`}
    ${view === 'list' && html`<${ListView} txs=${data.txs} months=${months} period=${period} index=${index} categoriesById=${categoriesById} onOpen=${openTx} onAdd=${onAdd} onImport=${onImport} query=${query} onQuery=${setQuery}
      noIncome=${!data.txs.some((t) => t.type === 'income')} onAddIncome=${onAddIncome} onImportBank=${() => onImport((data.accounts || []).find((a) => !a.cards_only) || null)} />`}
    ${view === 'cats' && html`<${CategoriesView} ...${common} cards=${data.cards || []} onOpenCategory=${(id) => setSheet({ kind: 'cat', id })} onManage=${() => setSheet({ kind: 'manage' })} />`}
    ${view === 'report' && html`<${ReportView} ...${common} />`}
    ${view === 'fixed' && html`<${FixedView} txs=${data.txs} categoriesById=${categoriesById} startDay=${data.monthStartDay || 1} dupeOk=${data.dupeOk} onPayee=${(q) => { setView('list'); setPeriod('year'); setQuery(q); }} />`}
    ${sheetTx && html`<${TxSheet} key=${sheetTx.id} tx=${sheetTx} txs=${data.txs} categories=${data.categories} members=${data.members} onClose=${() => setSheet(null)}
      waiting=${waiting.filter((t) => t.id !== sheetTx.id)} onNext=${(id) => setSheet({ kind: 'tx', id })}
      onMerchant=${(q) => { setSheet(null); setView('list'); setPeriod('year'); setQuery(q); }} />`}
    ${sheet && sheet.kind === 'transfers' && html`<${TransferSheet} data=${data} dupeOk=${new Set(data.dupeOk || [])} onClose=${() => setSheet(null)} />`}
    ${sheet && sheet.kind === 'manage' && html`<${ManageCategories} categories=${data.categories} members=${data.members} onClose=${() => setSheet(null)} />`}
    ${sheet && sheet.kind === 'cat' && html`<${CategorySheet} categoryId=${sheet.id} ...${common} months=${months} onOpenTx=${openTx} onClose=${() => setSheet(null)} />`}
  </div>`;
}

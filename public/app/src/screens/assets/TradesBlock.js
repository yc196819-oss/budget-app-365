import { html } from '../../lib/html.js';
import { useState } from 'preact/hooks';
import { money } from '../../domain/format.js';
import { quoteRate } from '../../domain/assets.js';
import { position, tradeShekels, currencyOf, CURRENCY_LABEL } from '../../domain/portfolio.js';
import { saveTrade, deleteTrade } from '../../data/trades.js';
import { showToast } from '../../lib/toast.js';

const toNumber = (v) => { const n = Number(String(v).replace(/[,₪$\s]/g, '')); return Number.isFinite(n) ? n : null; };
const todayIso = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const dmy = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return d + '.' + m + '.' + y; };
const units = (n) => (Math.round(n * 10000) / 10000).toLocaleString('he-IL');
const UNIT_NAME = { ILA: 'אגורות', GBp: 'פני', GBX: 'פני', ZAc: 'סנט' };

// Buys and sells of an investment with a live price: the list, where the
// position stands (units, average cost, gain already booked), and a short
// form to write one. Units and cost of the investment follow the trades.
export function TradesBlock({ inv, trades, market }) {
  const q = market && market.quotes && inv.symbol ? market.quotes[inv.symbol] : null;
  const quoteCur = q && !q.error ? String(q.currency || 'USD') : String(inv.currency || 'USD');
  const rate = quoteRate(quoteCur, market);
  const curName = UNIT_NAME[quoteCur] || CURRENCY_LABEL[currencyOf(inv, market)] || quoteCur;
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState('buy');
  const [date, setDate] = useState(todayIso());
  const [u, setU] = useState('');
  const [price, setPrice] = useState(q && !q.error ? String(q.price) : '');
  const [fx, setFx] = useState(rate ? String(Math.round(rate * 10000) / 10000) : '');
  const [fees, setFees] = useState('');
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(null); // a trade's id: the next tap deletes it
  const pos = trades.length ? position(trades) : null;
  const held = pos ? pos.units : Number(inv.units) || 0;
  const t = { side, trade_date: date, units: toNumber(u) || 0, price: toNumber(price) || 0, fx: toNumber(fx) || 0, fees: toNumber(fees) || 0 };
  const total = t.units > 0 && t.price > 0 && t.fx > 0 ? tradeShekels(t) : 0;
  const tooMany = side === 'sell' && t.units > held + 1e-9;
  const ok = total > 0 && !tooMany && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= todayIso();

  const save = async () => {
    if (!ok) return;
    setBusy(true);
    try {
      const r = await saveTrade(inv, t, rate || t.fx);
      setOpen(false); setU(''); setFees(''); setBusy(false);
      showToast(side === 'sell' ? 'המכירה נרשמה' + (Math.abs(r.realized) >= 1 ? '. ' + (r.realized >= 0 ? 'רווח' : 'הפסד') + ' שמומש: ' + money(Math.abs(r.realized)) : '') : 'הקנייה נרשמה');
    } catch (_e) { setBusy(false); showToast('לא נשמר. נסו שוב.'); }
  };
  const remove = async (id) => { try { await deleteTrade(inv, id); showToast('נמחק'); } catch (_e) { showToast('המחיקה נכשלה. נסו שוב.'); } };

  return html`<section class="stack trades" aria-label="קניות ומכירות" style="gap:8px">
    <div class="sec-row"><b style="font-size:14px">קניות ומכירות</b>${!open && html`<button type="button" class="btn-text" onClick=${() => setOpen(true)}>+ קנייה או מכירה</button>`}</div>
    ${pos
      ? html`<span class="muted" style="font-size:13px;line-height:1.55">מחזיקים <b class="num">${units(pos.units)}</b> יחידות, עלות ממוצעת <b class="num">${money(pos.avg)}</b> ליחידה.${Math.abs(pos.realized) >= 1 ? html` ${pos.realized >= 0 ? 'רווח' : 'הפסד'} שכבר מומש במכירות: <b class="num">${money(Math.abs(pos.realized))}</b>.` : ''}</span>`
      : html`<span class="muted" style="font-size:13px;line-height:1.55">כשקונים עוד או מוכרים, רושמים כאן. היחידות והעלות מתעדכנות לבד, והתשואה נספרת לפי התאריך של כל קנייה.</span>`}
    ${trades.length > 0 && html`<ul class="trade-list">${trades.slice().reverse().map((x) => html`<li key=${x.id}>
      <span class="trade-main"><b>${x.side === 'sell' ? 'מכירה' : 'קנייה'}</b> <span class="faint num">${dmy(x.trade_date)}</span><small class="muted">${x.note ? x.note : units(Number(x.units)) + ' יח׳ × ' + Number(x.price).toLocaleString('he-IL') + ' ' + curName}</small></span>
      <b class="num">${(x.side === 'sell' ? '+' : '−') + money(tradeShekels(x))}</b>
      ${armed === x.id
        ? html`<button type="button" class="btn-text" style="color:var(--danger)" onClick=${() => { setArmed(null); remove(x.id); }}>למחוק?</button>`
        : html`<button type="button" class="icon-btn trade-del" aria-label=${'למחוק את ה' + (x.side === 'sell' ? 'מכירה' : 'קנייה') + ' מ-' + dmy(x.trade_date)} onClick=${() => setArmed(x.id)}>×</button>`}
    </li>`)}</ul>`}
    ${open && html`<div class="card stack trade-form" style="gap:10px">
      <div class="chips" role="group" aria-label="קנייה או מכירה">
        <button type="button" class="chip" aria-pressed=${String(side === 'buy')} onClick=${() => setSide('buy')}>קנייה</button>
        <button type="button" class="chip" aria-pressed=${String(side === 'sell')} onClick=${() => setSide('sell')}>מכירה</button>
      </div>
      <label class="field"><span>תאריך</span><input class="input" type="date" max=${todayIso()} value=${date} onInput=${(e) => setDate(e.target.value)} /></label>
      <label class="field"><span>כמה יחידות${side === 'sell' ? ' (יש ' + units(held) + ')' : ''}</span><input class="input num" inputmode="decimal" value=${u} onInput=${(e) => setU(e.target.value)} aria-invalid=${String(tooMany)} /></label>
      ${tooMany && html`<span role="alert" style="color:var(--danger);font-size:13px">אי אפשר למכור יותר ממה שיש (${units(held)} יחידות).</span>`}
      <label class="field"><span>מחיר ליחידה (${curName})</span><input class="input num" inputmode="decimal" value=${price} onInput=${(e) => setPrice(e.target.value)} /></label>
      ${!(quoteCur === 'ILS' || quoteCur === 'ILA') && html`<label class="field"><span>שער: כמה שקלים ל-1 ${curName}</span><input class="input num" inputmode="decimal" value=${fx} onInput=${(e) => setFx(e.target.value)} /></label>`}
      <label class="field"><span>עמלה (₪, לא חובה)</span><input class="input num" inputmode="decimal" value=${fees} onInput=${(e) => setFees(e.target.value)} /></label>
      ${total > 0 && html`<span class="muted" style="font-size:13px">סה״כ בשקלים: <b class="num">${money(total)}</b>${t.fees ? ' ועוד עמלה ' + money(t.fees) : ''}</span>`}
      <div class="sec-row" style="justify-content:flex-start;gap:12px">
        <button type="button" class="btn" disabled=${busy || !ok} onClick=${save}>${busy ? 'שומר…' : side === 'sell' ? 'לרשום מכירה' : 'לרשום קנייה'}</button>
        <button type="button" class="btn-text" onClick=${() => setOpen(false)}>ביטול</button>
      </div>
    </div>`}
  </section>`;
}

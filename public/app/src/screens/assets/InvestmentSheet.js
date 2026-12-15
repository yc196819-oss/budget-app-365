import { html } from '../../lib/html.js';
import { useState } from 'preact/hooks';
import { Sheet } from '../../components/Sheet.js';
import { investmentValue } from '../../domain/assets.js';
import { CAPITAL_GAINS_TAX, agoText } from '../../domain/portfolio.js';
import { money } from '../../domain/format.js';
import { saveRow, deleteRow } from '../../data/household.js';
import { showToast } from '../../lib/toast.js';
import { TradesBlock } from './TradesBlock.js';

const TYPES = ['מניות/ETF', 'קרן כספית', 'קרן/נייר ישראלי', 'קריפטו', 'נדל״ן', 'פנסיה/השתלמות', 'אחר'];
const toNumber = (v) => { const n = Number(String(v).replace(/[,₪$\s]/g, '')); return Number.isFinite(n) ? n : null; };

// An investment: a symbol and units (live price from the server), or a value
// typed in by hand. Pension and study funds are investments of type
// "פנסיה/השתלמות", as in the current app.
export function InvestmentSheet({ inv, row = null, trades = [], market, pension, onClose }) {
  const [name, setName] = useState(inv ? inv.name : '');
  const [type, setType] = useState(inv ? inv.asset_type || 'אחר' : pension ? 'פנסיה/השתלמות' : 'מניות/ETF');
  const [symbol, setSymbol] = useState(inv ? inv.symbol || '' : '');
  const [units, setUnits] = useState(inv && inv.units ? String(inv.units) : '');
  const [value, setValue] = useState(inv ? String(inv.current_value ?? '') : '');
  const [cost, setCost] = useState(inv && inv.cost ? String(inv.cost) : '');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  // With buys and sells written, they keep units and cost; the form leaves them alone.
  const traded = trades.length > 0;
  const live = type === 'מניות/ETF' || type === 'קריפטו';
  const sym = symbol.trim().toUpperCase();
  const symOk = !sym || /^[A-Z0-9.\-=^]{1,15}$/.test(sym);
  const preview = inv ? investmentValue({ ...inv, symbol: sym, units: traded ? inv.units : toNumber(units) }, market) : null;

  const save = async (e) => {
    e.preventDefault();
    if (!name.trim() || !symOk) return;
    setBusy(true);
    const unitsNow = traded ? Number(inv.units) || 0 : toNumber(units);
    const useSymbol = live && sym && unitsNow > 0;
    try {
      await saveRow('investments', {
        ...(inv ? { id: inv.id } : { buy_date: new Date().toISOString().slice(0, 10) }),
        name: name.trim(),
        asset_type: type,
        symbol: useSymbol ? sym : null,
        ...(traded ? {} : { units: useSymbol ? unitsNow : null }),
        currency: useSymbol ? (inv && inv.currency) || 'USD' : 'ILS',
        ...(traded ? {} : { cost: toNumber(cost) || 0 }),
        ...(useSymbol ? {} : { current_value: toNumber(value) || 0, value_updated_at: new Date().toISOString() })
      });
      onClose();
      showToast(inv ? 'עודכן' : 'נוסף');
    } catch (_err) {
      setBusy(false);
      showToast('השמירה נכשלה. נסו שוב.');
    }
  };
  const remove = async () => {
    try { await deleteRow('investments', inv.id); onClose(); showToast(inv.name + ' נמחק'); } catch (_err) { showToast('המחיקה נכשלה. נסו שוב.'); }
  };

  return html`<${Sheet} title=${inv ? inv.name : pension ? 'קרן חדשה' : 'השקעה חדשה'} onClose=${onClose}>
    ${row && html`<${Standing} row=${row} />`}
    ${inv && inv.symbol && !pension && html`<${TradesBlock} inv=${inv} trades=${trades} market=${market} />`}
    <form class="stack" onSubmit=${save}>
      <label class="field"><span>שם</span><input class="input" value=${name} onInput=${(e) => setName(e.target.value)} placeholder=${pension ? 'למשל: קרן השתלמות מיטב' : 'למשל: S&P 500'} required /></label>
      <div class="stack" style="gap:6px"><b style="font-size:13px;color:var(--muted)">סוג</b>
        <div class="chips" role="group" aria-label="סוג">${TYPES.map((t) => html`<button type="button" class="chip" aria-pressed=${String(type === t)} onClick=${() => setType(t)}>${t}</button>`)}</div></div>
      ${live && html`<div class="stack" style="gap:10px">
        <label class="field"><span>סימול, למחיר חי (לא חובה)</span><input class="input num" dir="ltr" value=${symbol} onInput=${(e) => setSymbol(e.target.value)} placeholder="SPY, QQQ, BTC-USD" aria-invalid=${String(!symOk)} /></label>
        ${sym && !traded && html`<label class="field"><span>כמה יחידות</span><input class="input num" inputmode="decimal" value=${units} onInput=${(e) => setUnits(e.target.value)} /></label>`}
      </div>`}
      ${!(live && sym) && html`<label class="field"><span>שווי עכשיו (₪)</span><input class="input num" inputmode="decimal" value=${value} onInput=${(e) => setValue(e.target.value)} placeholder=${pension ? 'מהדוח השנתי או מהאתר של הקרן' : ''} /></label>`}
      ${traded
        ? html`<span class="muted" style="font-size:13px">היחידות וכמה הושקע מתעדכנים לפי הקניות והמכירות למעלה.</span>`
        : html`<label class="field"><span>כמה הושקע בסך הכול (₪, לא חובה)</span><input class="input num" inputmode="decimal" value=${cost} onInput=${(e) => setCost(e.target.value)} /></label>`}
      ${preview && preview.live && html`<span class="muted" style="font-size:13px">לפי המחיר עכשיו: ${money(preview.value)}</span>`}
      <button type="submit" class="btn" disabled=${busy || !name.trim() || !symOk}>${busy ? 'שומר…' : 'שמירה'}</button>
      ${inv && !confirm && html`<button type="button" class="btn-text" style="color:var(--danger);align-self:flex-start" onClick=${() => setConfirm(true)}>למחוק</button>`}
      ${inv && confirm && html`<div class="prop-note stack" role="alert" style="gap:8px"><span>למחוק את ${inv.name}? היא תצא מהשווי ומהתשואה. אפשר לשחזר מסל המחזור במשך 30 יום.</span>
        <div class="sec-row" style="justify-content:flex-start;gap:16px"><button type="button" class="btn-text" style="color:var(--danger)" onClick=${remove}>כן, למחוק</button><button type="button" class="btn-text" onClick=${() => setConfirm(false)}>ביטול</button></div></div>`}
    </form>
  <//>`;
}

// Where one investment stands: worth, put in, gain, the yearly return
// (counting when the money went in), roughly after tax, and how old the value is.
function Standing({ row }) {
  const p = row.perf;
  const exempt = /השתלמות/.test(String(row.inv.asset_type || '') + ' ' + String(row.inv.name || ''));
  const tax = p && p.gain > 0 && !exempt ? p.gain * CAPITAL_GAINS_TAX : 0;
  const tone = (v) => (v < 0 ? 'color:var(--danger)' : v > 0 ? 'color:var(--income)' : '');
  return html`<dl class="prop-lines inv-standing" aria-label="המצב של ההשקעה">
    <div><dt>שווה היום</dt><dd class="num">${money(row.value)}</dd></div>
    ${p && html`<div><dt>הושקע</dt><dd class="num">${money(p.put)}</dd></div>
      <div><dt>${p.gain < 0 ? 'הפסד' : 'רווח'}</dt><dd class="num" style=${tone(p.gain)}>${(p.gain < 0 ? '−' : '+') + money(Math.abs(p.gain))} (${Math.abs(p.pct).toFixed(1)}%)</dd></div>
      <div><dt>${p.yearly ? 'תשואה בשנה' : 'תשואה עד עכשיו (פחות משנה)'}</dt><dd class="num" style=${tone(p.rate)}>${(p.rate < 0 ? '−' : '+') + Math.abs(p.rate).toFixed(1)}%</dd></div>
      ${tax > 0 && html`<div><dt>אחרי מס אם מוכרים היום (בערך)</dt><dd class="num">${money(row.value - tax)}</dd></div>`}`}
    ${row.fresh && html`<div><dt>השווי</dt><dd style=${row.fresh.stale ? 'color:var(--warn)' : ''}>${agoText(row.fresh.days)}</dd></div>`}
  </dl>`;
}

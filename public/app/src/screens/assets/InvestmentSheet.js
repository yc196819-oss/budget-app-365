import { html } from '../../lib/html.js';
import { useState } from 'preact/hooks';
import { Sheet } from '../../components/Sheet.js';
import { investmentValue } from '../../domain/assets.js';
import { CAPITAL_GAINS_TAX, agoText } from '../../domain/portfolio.js';
import { money } from '../../domain/format.js';
import { saveRow, deleteRow } from '../../data/household.js';
import { showToast } from '../../lib/toast.js';
import { TradesBlock } from './TradesBlock.js';
import { isLongTerm } from '../../domain/assets.js';
import { feeCost, studyLiquidity, monthsText, retirement, isPension, DEFAULT_FUND, PENSION_FACTOR } from '../../domain/longterm.js';

const TYPES = ['מניות/ETF', 'קרן כספית', 'קרן/נייר ישראלי', 'קריפטו', 'נדל״ן', 'פנסיה/השתלמות', 'אחר'];
import { typedAmount, amountOk } from '../../domain/typed.js';
const toNumber = (v) => { const n = typedAmount(v); return Number.isFinite(n) ? n : null; };

// An investment: a symbol and units (live price from the server), or a value
// typed in by hand. Pension and study funds are investments of type
// "פנסיה/השתלמות", as in the current app.
export function InvestmentSheet({ inv, row = null, trades = [], market, pension, feeCols = false, retireCol = false, onClose }) {
  const [name, setName] = useState(inv ? inv.name : '');
  const [type, setType] = useState(inv ? inv.asset_type || 'אחר' : pension ? 'פנסיה/השתלמות' : 'מניות/ETF');
  const [symbol, setSymbol] = useState(inv ? inv.symbol || '' : '');
  const [units, setUnits] = useState(inv && inv.units ? String(inv.units) : '');
  const [value, setValue] = useState(inv ? String(inv.current_value ?? '') : '');
  const [cost, setCost] = useState(inv && inv.cost ? String(inv.cost) : '');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  // Pension and study funds: when it opened, the fees and the monthly deposit.
  const pct = (v) => (v === null || v === undefined ? '' : String(v));
  const [opened, setOpened] = useState(inv && inv.buy_date ? String(inv.buy_date).slice(0, 10) : '');
  const [feeDep, setFeeDep] = useState(inv ? pct(inv.fee_deposit) : '');
  const [feeBal, setFeeBal] = useState(inv ? pct(inv.fee_balance) : '');
  const [monthly, setMonthly] = useState(inv && inv.monthly_deposit ? String(inv.monthly_deposit) : '');
  const [retire, setRetire] = useState(inv && inv.retire_year ? String(inv.retire_year) : '');
  // With buys and sells written, they keep units and cost; the form leaves them alone.
  const traded = trades.length > 0;
  const live = type === 'מניות/ETF' || type === 'קריפטו';
  const longTerm = isLongTerm({ asset_type: type, name });
  const optNum = (v) => (String(v).trim() === '' ? null : toNumber(v));
  const askRetire = retireCol && isPension({ name, asset_type: type });
  const retireNum = Number(retire);
  const retireOk = !String(retire).trim() || (Number.isInteger(retireNum) && retireNum >= 2000 && retireNum <= 2100);
  const sym = symbol.trim().toUpperCase();
  const symOk = !sym || /^[A-Z0-9.\-=^]{1,15}$/.test(sym);
  // A box with something that is not an amount ("12 אלף ש״ח" is fine, "בערך"
  // is not) stops the save and says which: never a silent 0.
  const showValue = !(live && sym);
  const bad = [
    showValue && !amountOk(value) && 'השווי',
    !traded && !amountOk(cost) && 'כמה הושקע',
    live && sym && !traded && !amountOk(units) && 'היחידות',
    longTerm && feeCols && (!amountOk(feeDep) || !amountOk(feeBal) || !amountOk(monthly)) && 'דמי הניהול או ההפקדה'
  ].filter(Boolean);
  const preview = inv ? investmentValue({ ...inv, symbol: sym, units: traded ? inv.units : toNumber(units) }, market) : null;

  const save = async (e) => {
    e.preventDefault();
    if (!name.trim() || !symOk || bad.length) return;
    setBusy(true);
    const unitsNow = traded ? Number(inv.units) || 0 : toNumber(units);
    const useSymbol = live && sym && unitsNow > 0;
    const lv = useSymbol ? investmentValue({ symbol: sym, units: unitsNow }, market) : null;
    const liveNow = lv && lv.live ? lv : null;
    const valueChanged = !inv || !inv.value_updated_at || (toNumber(value) || 0) !== (Number(inv.current_value) || 0) || !!inv.symbol;
    try {
      await saveRow('investments', {
        ...(inv ? { id: inv.id } : { buy_date: new Date().toISOString().slice(0, 10) }),
        name: name.trim(),
        asset_type: type,
        symbol: useSymbol ? sym : null,
        ...(traded ? {} : { units: useSymbol ? unitsNow : null }),
        currency: useSymbol ? (inv && inv.currency) || 'USD' : 'ILS',
        ...(traded ? {} : { cost: toNumber(cost) || 0 }),
        // The value's date moves only when the value does: renaming a fund
        // or adding its fees does not make a year-old value look fresh.
        // With a live price, its worth now is written as the value too: on a
        // day without prices (or on another phone) that is shown, with its date.
        ...(useSymbol ? (liveNow ? { current_value: Math.round(liveNow.value * 100) / 100, value_updated_at: new Date().toISOString() } : {}) : { current_value: toNumber(value) || 0, ...(valueChanged ? { value_updated_at: new Date().toISOString() } : {}) }),
        ...(longTerm && /^\d{4}-\d{2}-\d{2}$/.test(opened) ? { buy_date: opened } : {}),
        ...(longTerm && feeCols ? { fee_deposit: optNum(feeDep), fee_balance: optNum(feeBal), monthly_deposit: optNum(monthly) } : {}),
        ...(askRetire && retireOk ? { retire_year: String(retire).trim() ? retireNum : null } : {})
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
    ${inv && isLongTerm(inv) && html`<${FundFacts} inv=${inv} />`}
    ${inv && inv.symbol && !pension && html`<${TradesBlock} inv=${inv} trades=${trades} market=${market} />`}
    <form class="stack" onSubmit=${save}>
      <label class="field"><span>שם</span><input class="input" value=${name} onInput=${(e) => setName(e.target.value)} placeholder=${pension ? 'למשל: קרן השתלמות מיטב' : 'למשל: S&P 500'} required /></label>
      <div class="stack" style="gap:6px"><b style="font-size:13px;color:var(--muted)">סוג</b>
        <div class="chips" role="group" aria-label="סוג">${TYPES.map((t) => html`<button type="button" class="chip" aria-pressed=${String(type === t)} onClick=${() => setType(t)}>${t}</button>`)}</div></div>
      ${live && html`<div class="stack" style="gap:10px">
        <label class="field"><span>סימול, למחיר חי (לא חובה)</span><input class="input num" dir="ltr" value=${symbol} onInput=${(e) => setSymbol(e.target.value)} placeholder="SPY, QQQ, BTC-USD" aria-invalid=${String(!symOk)} /></label>
        ${sym && !traded && html`<label class="field"><span>כמה יחידות</span><input class="input num" inputmode="decimal" value=${units} onInput=${(e) => setUnits(e.target.value)} /></label>`}
      </div>`}
      ${!(live && sym) && html`<label class="field"><span>שווי עכשיו (₪)</span><input class="input num" inputmode="decimal" value=${value} aria-invalid=${String(!amountOk(value))} onInput=${(e) => setValue(e.target.value)} placeholder=${pension ? 'מהדוח השנתי או מהאתר של הקרן' : ''} /></label>`}
      ${longTerm && html`<label class="field"><span>${/השתלמות/.test(name) ? 'נפתחה ב- (שש שנים אחרי, אפשר למשוך בלי מס)' : 'נפתחה ב- (לא חובה)'}</span><input class="input" type="date" value=${opened} onInput=${(e) => setOpened(e.target.value)} /></label>`}
      ${longTerm && feeCols && html`<div class="stack" style="gap:10px">
        <span class="muted" style="font-size:13px">דמי הניהול כתובים בדוח השנתי או באזור האישי באתר של הקרן.</span>
        <label class="field"><span>דמי ניהול מכל הפקדה (%)</span><input class="input num" inputmode="decimal" value=${feeDep} onInput=${(e) => setFeeDep(e.target.value)} placeholder="למשל: 1" /></label>
        <label class="field"><span>דמי ניהול מהצבירה (% בשנה)</span><input class="input num" inputmode="decimal" value=${feeBal} onInput=${(e) => setFeeBal(e.target.value)} placeholder="למשל: 0.22" /></label>
        <label class="field"><span>הפקדה בחודש (₪, עובד ומעסיק יחד)</span><input class="input num" inputmode="decimal" value=${monthly} onInput=${(e) => setMonthly(e.target.value)} /></label>
      </div>`}
      ${longTerm && askRetire && html`<label class="field"><span>שנת פרישה (לא חובה, לתחזית הקצבה)</span><input class="input num" inputmode="numeric" maxlength="4" value=${retire} onInput=${(e) => setRetire(e.target.value)} placeholder="למשל: 2050" aria-invalid=${String(!retireOk)} /></label>`}
      ${traded
        ? html`<span class="muted" style="font-size:13px">היחידות וכמה הושקע מתעדכנים לפי הקניות והמכירות למעלה.</span>`
        : html`<label class="field"><span>כמה הושקע בסך הכול (₪, לא חובה)</span><input class="input num" inputmode="decimal" value=${cost} aria-invalid=${String(!amountOk(cost))} onInput=${(e) => setCost(e.target.value)} /></label>`}
      ${preview && preview.live && html`<span class="muted" style="font-size:13px">לפי המחיר עכשיו: ${money(preview.value)}</span>`}
      ${bad.length > 0 && html`<span class="error" role="alert" style="font-size:13px">${'לא הבנתי את ' + bad.join(' ואת ') + '. כתבו רק מספר, למשל 12,000.'}</span>`}
      <button type="submit" class="btn" disabled=${busy || !name.trim() || !symOk || !retireOk || bad.length > 0}>${busy ? 'שומר…' : 'שמירה'}</button>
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

// A pension or study fund: what its fees cost, and when a study fund can be
// taken out without tax.
function FundFacts({ inv }) {
  const c = feeCost(inv);
  const liq = studyLiquidity(inv);
  const ret = retirement(inv);
  if (!c && !liq && !ret) return null;
  const d = (x) => x.getDate() + '.' + (x.getMonth() + 1) + '.' + x.getFullYear();
  return html`<div class="stack fund-facts" style="gap:8px">
    ${liq && html`<div class="prop-note" role="note">${liq.liquid
      ? html`נזילה: אפשר למשוך בלי מס מאז <b class="num">${d(liq.date)}</b>. אפשר גם להשאיר אותה, והחיסכון ממשיך לצבור בלי מס.`
      : html`אפשר למשוך בלי מס מ-<b class="num">${d(liq.date)}</b>, עוד ${monthsText(liq.monthsLeft)}.`}</div>`}
    ${ret && html`<div class="prop-note" role="note">בפרישה ב-<b class="num">${ret.year}</b> יהיו בקרן בערך <b class="num">${money(ret.end)}</b>, וזה בערך <b class="num">${money(ret.pension)}</b> קצבה בחודש. הכול בכסף של היום, בהנחה של 4% תשואה בשנה${inv.monthly_deposit ? ', אותה הפקדה' : ' ובלי הפקדות חדשות'} ומקדם המרה ${PENSION_FACTOR}. המקדם האמיתי כתוב בדוח השנתי של הקרן.</div>`}
    ${c && html`<div class="prop-note" role="note">דמי הניהול עולים בערך <b class="num">${money(c.year)}</b> בשנה, ובערך <b class="num">${money(c.fees)}</b> ב-${c.years} השנים הבאות (בהנחה של 4% תשואה בשנה${inv.monthly_deposit ? ' ואותה הפקדה' : ''}).${c.vsDefault > 500 ? html` בדמי הניהול של קרנות ברירת המחדל (${DEFAULT_FUND.deposit}% מהפקדה, ${DEFAULT_FUND.balance}% מהצבירה) היו נשארים לכם בעוד ${c.years} שנה בערך <b class="num">${money(c.vsDefault)}</b> יותר. אפשר לבקש מהקרן הנחה, או לבדוק מעבר.` : ''}${c.overMax ? ' המספר שכתבתם גבוה מהתקרה בחוק ' + c.cap.label + ' (' + c.cap.deposit + '% מהפקדה, ' + c.cap.balance + '% מהצבירה). כדאי לבדוק אותו שוב.' : ''}</div>`}
  </div>`;
}

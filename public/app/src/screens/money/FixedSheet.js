import { html } from '../../lib/html.js';
import { useState } from 'preact/hooks';
import { Sheet } from '../../components/Sheet.js';
import { monthName, monthShort } from '../../domain/money.js';
import { money } from '../../domain/format.js';

// "Fixed payments": what every monthly payment costs (domain/fixedList.js),
// with its price over the last 12 months. Opens from the summary card above
// the transactions and from the "קבוע" badge on a line (that payment picked).
// The chart reads like Hebrew: the newest month on the left.
const dm = (iso) => Number(iso.slice(8, 10)) + '.' + Number(iso.slice(5, 7));
const W = 320, H = 120;

export function FixedSheet({ fixed, hist, pick = null, onPayee, onClose }) {
  const [sel, setSel] = useState(pick);
  const items = fixed.items;
  if (!items.length) {
    return html`<${Sheet} title="תשלומים קבועים" onClose=${onClose}><div class="empty fixed-empty"><b>עוד לא מצאנו תשלומים קבועים</b>
      <span>תשלום נכנס לכאן כשהוא מגיע פעם בחודש, בערך באותו סכום ובאותו יום, לפחות חודשיים מתוך שלושת החודשים האחרונים. אחרי שתעלו עוד דפי חשבון ואשראי הם יופיעו כאן לבד.</span></div><//>`;
  }
  const it = sel != null ? items[sel] : null;
  const series = it ? hist.series[sel] : hist.total;
  const months = hist.months;
  const vals = series.filter((v) => v != null);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = hi - lo || hi * 0.2 || 1;
  const n = series.length;
  const X = (i) => W - (i * W) / (n - 1);
  // A price that never changed: a flat line in the middle.
  const Y = (v) => (hi === lo ? 60 : 100 - ((v - lo) / span) * 80);
  const pts = series.map((v, i) => (v == null ? null : [X(i), Y(v)])).filter(Boolean);
  const line = pts.map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)).join(' ');
  // Where the price changed: a small tag above that month.
  const marks = [];
  let prev = null;
  series.forEach((v, i) => {
    if (v == null) return;
    if (prev != null && Math.abs(v - prev) >= 0.5) marks.push({ i, up: v > prev, d: Math.abs(v - prev), v });
    prev = v;
  });
  const first = vals[0], last = vals[vals.length - 1];
  const d = vals.length > 1 ? last - first : 0;
  const deltaText = Math.abs(d) < 0.5 ? 'בלי שינוי בשנה' : (d > 0 ? 'עלה ב-' : 'ירד ב-') + money(Math.abs(d)) + ' בשנה';
  const label = (it ? it.description : 'כל הקבועים יחד') + ': ' + series.map((v, i) => monthName(months[i]) + ' ' + (v == null ? 'לא ירד' : money(v))).join(', ');
  const changeOf = (i) => {
    const s = hist.series[i];
    for (let k = s.length - 1; k > 0; k--) {
      if (s[k] == null) continue;
      const j = s.slice(0, k).map((v, q) => (v != null ? q : -1)).filter((q) => q >= 0).pop();
      if (j == null) break;
      if (Math.abs(s[k] - s[j]) >= 0.5) return { up: s[k] > s[j], text: (s[k] > s[j] ? 'עלה ב-' : 'ירד ב-') + money(Math.abs(s[k] - s[j])) + ' ב' + monthName(months[k]) };
    }
    return null;
  };

  return html`<${Sheet} title="תשלומים קבועים" onClose=${onClose}>
    <div class="kpis">
      <div class="kpi"><small>בחודש</small><b class="num">${money(fixed.monthly)}</b></div>
      <div class="kpi"><small>בשנה</small><b class="num">${money(fixed.yearly)}</b></div>
      <div class="kpi"><small>עוד צפוי החודש</small><b class="num">${money(fixed.left)}</b></div>
    </div>
    <div class="card fx-chart">
      <div class="fx-chart-head"><b>${it ? it.description : 'כל הקבועים יחד, בכל חודש'}</b>
        <span class=${'fx-delta' + (Math.abs(d) < 0.5 ? '' : d > 0 ? ' up' : ' down')}>${deltaText}</span></div>
      <div class="fx-plot">
        <svg viewBox=${'0 0 ' + W + ' ' + H} preserveAspectRatio="none" role="img" aria-label=${label}>
          <line x1="0" y1="110" x2=${W} y2="110" class="fx-base" />
          ${pts.length > 1 && html`<polygon class="fx-area" points=${pts[0][0].toFixed(1) + ',110 ' + line + ' ' + pts[pts.length - 1][0].toFixed(1) + ',110'} />`}
          <polyline class="fx-line" points=${line} vector-effect="non-scaling-stroke" />
        </svg>
        ${pts.length === 1 && html`<span class="fx-dot" style=${'left:' + (pts[0][0] / W) * 100 + '%;top:' + pts[0][1] + 'px'}></span>`}
        ${marks.slice(-3).map((m) => html`<span aria-hidden="true" class=${'fx-mark num' + (m.up ? ' up' : ' down')} style=${'left:' + Math.min(92, Math.max(8, (X(m.i) / W) * 100)) + '%;top:' + Y(m.v) + 'px'}>${(m.up ? '+' : '−') + money(m.d)}</span>`)}
      </div>
      <div class="fx-months" aria-hidden="true">${months.map((mo) => html`<span>${monthShort(mo)}</span>`)}</div>
      ${it && html`<button type="button" class="btn-text fx-all" onClick=${() => onPayee(it.description)}>כל התנועות של ${it.description} ›</button>`}
    </div>
    <div class="chips fx-chips" role="group" aria-label="לבחור תשלום לגרף">
      <button type="button" class="chip" aria-pressed=${String(sel == null)} onClick=${() => setSel(null)}>הכול</button>
      ${items.map((x, i) => html`<button type="button" class="chip" key=${x.payee + i} aria-pressed=${String(sel === i)} onClick=${() => setSel(i)}>${x.description}</button>`)}
    </div>
    <div class="list" role="list" aria-label="התשלומים הקבועים">
      ${items.map((x, i) => {
        const ch = changeOf(i);
        return html`<button type="button" role="listitem" class=${'row' + (sel === i ? ' fx-on' : '')} aria-pressed=${String(sel === i)} onClick=${() => setSel(i)}>
          <span class="row-main"><b>${x.description}</b><span>${x.paid ? (x.left === 0 ? 'ירד החודש' : 'ירד החודש · הבא ב-' + dm(x.next)) : 'צפוי ב-' + dm(x.next)}${x.every === 2 ? ' · פעם בחודשיים' : ''}${x.ends ? ' · ' + (x.left === 0 ? 'זה היה התשלום האחרון' : 'נגמר ב-' + x.ends.slice(5) + '/' + x.ends.slice(0, 4)) : ''}</span></span>
          <span class="fx-amt"><span class="amt num">${money(x.amount)}</span>
            <small class=${'fx-change' + (ch ? (ch.up ? ' up' : ' down') : '')}>${ch ? ch.text : 'בלי שינוי בשנה'}</small></span>
        </button>`;
      })}
    </div>
    <span class="faint fixed-note">תשלום נחשב קבוע כשהוא מגיע פעם בחודש, בערך באותו סכום ובאותו יום. חשבון שמגיע פעם בחודשיים נספר בחצי. משהו כאן לא קבוע? נוגעים בתנועה עצמה ומורידים את הסימון.</span>
  <//>`;
}

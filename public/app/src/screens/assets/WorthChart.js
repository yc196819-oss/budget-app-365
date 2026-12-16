import { html } from '../../lib/html.js';
import { useState } from 'preact/hooks';
import { money } from '../../domain/format.js';
import { valueHistory, thin, RANGES } from '../../domain/portfolio.js';

const W = 320, H = 120, TOP = 8, BASE = 112;
const dmy = (iso) => { const [y, m, d] = iso.split('-').map(Number); return d + '.' + m + '.' + String(y).slice(2); };
const signedMoney = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v));
const t = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };

// What the portfolio was worth night by night, next to what was put in by
// then: the gap between the lines is what the market added (or took). Read
// right to left like the rest of the app: the oldest night on the right.
export function WorthChart({ pf, snapshots }) {
  const [range, setRange] = useState('1y');
  if (!pf || !pf.count || snapshots.status !== 'ready') return null;
  const h = valueHistory(snapshots.rows, pf, range);
  if (!h) return null;
  const head = html`<div class="sec-row"><b>שווי התיק לאורך זמן</b>
    <div class="chips pf-ranges" role="group" aria-label="תקופה">${RANGES.map((r) => html`<button type="button" class="chip" key=${r.key} aria-pressed=${String(range === r.key)} onClick=${() => setRange(r.key)}>${r.label}</button>`)}</div></div>`;
  if (!h.enough) {
    return html`<section class="card stack pf-chart" aria-label="שווי התיק לאורך זמן">${head}
      <span class="muted" style="font-size:13px;line-height:1.55">הגרף מתמלא לבד: כל לילה נשמר כמה התיק שווה. ${snapshots.rows.length ? 'בתקופה הזאת עוד אין מספיק לילות. אפשר לבחור "הכול".' : 'בעוד כמה ימים יופיע כאן קו.'}</span></section>`;
  }
  const pts = thin(h.points);
  const t0 = t(pts[0].date), t1 = t(pts[pts.length - 1].date) || t0 + 1;
  const X = (iso) => W - ((t(iso) - t0) / Math.max(1, t1 - t0)) * W;
  const all = pts.flatMap((p) => [p.value, p.put]);
  const lo = Math.min(...all), hi = Math.max(...all);
  const span = hi - lo || Math.max(1, hi * 0.1);
  const Y = (v) => BASE - ((v - lo) / span) * (BASE - TOP);
  const line = (k) => pts.map((p) => X(p.date).toFixed(1) + ',' + Y(p[k]).toFixed(1)).join(' ');
  const area = X(pts[0].date).toFixed(1) + ',' + BASE + ' ' + line('value') + ' ' + X(pts[pts.length - 1].date).toFixed(1) + ',' + BASE;
  const last = pts[pts.length - 1];
  const label = 'שווי התיק מ-' + dmy(h.from) + ' עד היום: מ-' + money(pts[0].value) + ' ל-' + money(last.value) + '. הושקע עד היום ' + money(last.put) + '.';
  return html`<section class="card stack pf-chart" aria-label="שווי התיק לאורך זמן">${head}
    <span class="pf-chart-sum">מאז ${dmy(h.from)}: <b class="num">${signedMoney(h.change)}</b>${Math.round(h.deposited) !== 0 || Math.round(h.market) !== 0
      ? html`. מזה <b class="num">${signedMoney(h.deposited)}</b> הפקדות ו-<b class="num" style=${h.market < 0 ? 'color:var(--danger)' : 'color:var(--income)'}>${signedMoney(h.market)}</b> ${h.market < 0 ? 'ירידה בשוק' : 'תשואה'}.` : ''}</span>
    <div class="pf-plot">
      <svg viewBox=${'0 0 ' + W + ' ' + H} preserveAspectRatio="none" role="img" aria-label=${label}>
        <line x1="0" y1=${BASE} x2=${W} y2=${BASE} class="pf-base" />
        <polygon class="pf-area" points=${area} />
        <polyline class="pf-put" points=${line('put')} vector-effect="non-scaling-stroke" />
        <polyline class="pf-value" points=${line('value')} vector-effect="non-scaling-stroke" />
      </svg>
    </div>
    <div class="pf-axis" aria-hidden="true"><span class="num">${dmy(pts[0].date)}</span><span>היום</span></div>
    <div class="pf-legend" aria-hidden="true"><span><i class="pf-key-value"></i>שווה</span><span><i class="pf-key-put"></i>הושקע עד אז</span></div>
  </section>`;
}

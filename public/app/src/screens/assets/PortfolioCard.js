import { html } from '../../lib/html.js';
import { money } from '../../domain/format.js';

const signedMoney = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v));
const pctText = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '%';
const share = (v) => Math.round(v * 100) + '%';
const listNames = (names) => (names.length <= 2 ? names.join(' ו') : names.slice(0, 2).join(', ') + ' ועוד ' + (names.length - 2));

// The investments as one portfolio: what it is worth, how it did (counting
// when the money went in), what is left after tax, what it is made of, and
// the notes worth a look. Pension and study funds have their own section.
export function PortfolioCard({ pf, bench = [] }) {
  if (!pf || pf.count === 0) return null;
  const p = pf.perf;
  const tone = (v) => (v < 0 ? 'color:var(--danger)' : v > 0 ? 'color:var(--income)' : '');
  const foreign = pf.byCurrency.filter((c) => c.key !== 'ILS');
  return html`<section class="card stack portfolio-card" aria-label="התיק במבט אחד">
    <div class="sec-row"><b>התיק במבט אחד</b><span class="faint" style="font-size:12px">בלי פנסיה והשתלמות</span></div>
    <div class="dep-boxes">
      <div><small>שווה היום</small><b class="num">${money(pf.value)}</b></div>
      <div><small>${p && p.gain < 0 ? 'הפסד' : 'רווח'}</small><b class="num" style=${p ? tone(p.gain) : ''}>${p ? signedMoney(p.gain) : '—'}</b></div>
      <div><small>${p && !p.yearly ? 'תשואה עד עכשיו' : 'תשואה בשנה'}</small><b class="num" style=${p ? tone(p.rate) : ''}>${p ? pctText(p.rate) : '—'}</b></div>
    </div>
    ${p && html`<span class="muted" style="font-size:13px;line-height:1.55">${p.yearly
      ? 'התשואה בשנה לפי התאריך של כל הפקדה, כמו בבית השקעות.'
      : 'הכסף בפנים פחות משנה, לכן זו התשואה עד עכשיו ולא לשנה.'}${pf.known < pf.count ? ' לפי ' + pf.known + ' מתוך ' + pf.count + ' השקעות, אלה שכתוב בהן כמה הושקע.' : ''}</span>`}
    ${p && bench.length > 0 && html`<div class="stack" style="gap:6px">
      <b style="font-size:13px;color:var(--muted)">אילו אותן הפקדות, באותם תאריכים, הלכו למדד</b>
      <ul class="pf-bench">
        <li><span>התיק שלכם</span><b class="num">${money(p.put + p.gain)}</b><span class="num" style=${tone(p.rate)}>${pctText(p.rate)}${p.yearly ? ' בשנה' : ''}</span></li>
        ${bench.map((b) => html`<li key=${b.key}><span>${b.label}</span><b class="num">${money(b.value)}</b><span class="num" style=${tone(b.perf.rate)}>${pctText(b.perf.rate)}${b.perf.yearly ? ' בשנה' : ''}</span></li>`)}
      </ul>
      <span class="faint" style="font-size:12px">לפי מחיר המדד בסוף כל חודש, בלי דיבידנדים ובלי דמי ניהול. רק ההשקעות שכתוב בהן כמה הושקע.</span>
    </div>`}
    ${pf.tax > 0 && html`<div class="pf-tax"><span>אם מוכרים הכול היום, אחרי מס רווחי הון (25%) נשאר בערך</span><b class="num">${money(pf.afterTax)}</b></div>`}

    <div class="stack" style="gap:8px">
      <b style="font-size:13px;color:var(--muted)">ממה התיק בנוי</b>
      <ul class="pf-parts">${pf.byGroup.map((g) => html`<li key=${g.key}>
        <span class="pf-label">${g.label}</span>
        <span class="bar" role="img" aria-label=${g.label + ': ' + share(g.share) + ' מהתיק'}><span style=${'width:' + Math.max(2, Math.round(g.share * 100)) + '%;background:var(--accent)'}></span></span>
        <b class="num">${share(g.share)}</b>
      </li>`)}</ul>
      ${foreign.length > 0 && html`<span class="muted" style="font-size:13px">במטבע חוץ: <b class="num">${share(pf.foreign)}</b> (${foreign.map((c) => c.label + ' ' + share(c.share)).join(', ')}). כשהשקל מתחזק, החלק הזה שווה פחות בשקלים.</span>`}
    </div>

    ${pf.notes.map((n) => n.kind === 'concentration'
      ? html`<div class="prop-note" role="note" key="c"><b>${n.name}</b> הוא ${share(n.share)} מהתיק. ירידה בה תורגש בכל התיק. אפשר לשקול לפזר את ההפקדות הבאות.</div>`
      : html`<div class="prop-note" role="note" key="s">${n.names.length === 1 ? 'השווי של ' + n.names[0] + ' לא עודכן' : n.names.length + ' השקעות לא עודכנו (' + listNames(n.names) + ')'} יותר משלושה חודשים, אז המספרים כאן ישנים. נגיעה בהשקעה למטה מעדכנת את השווי.</div>`)}
    <span class="faint" style="font-size:12px">חישוב בערך, לא ייעוץ השקעות או מס. המס בפועל תלוי באינפלציה, בקיזוז הפסדים ובסוג הנייר.</span>
  </section>`;
}

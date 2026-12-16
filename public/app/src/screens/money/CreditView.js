import { html } from '../../lib/html.js';
import { CatIcon } from '../../components/CatIcon.js';
import { Icon } from '../../components/Icon.js';
import { creditReport } from '../../domain/creditReport.js';
import { catColor } from '../../domain/colors.js';
import { money } from '../../domain/format.js';
import { monthName } from '../../domain/money.js';

// "Only credit" in the categories: what was bought on the cards, without the
// fixed charges (domain/creditReport.js). Each card, the month before, and
// the categories.
export function CreditView({ txs, cards, categories, periodMonths, period, today = new Date(), onOpenCategory }) {
  const r = creditReport({ txs, cards, categories, months: periodMonths, today });
  if (!r.any) {
    return html`<div class="card empty credit-empty"><b style="color:var(--text)">עוד אין כאן קניות באשראי</b>
      <span>אחרי שתעלו דף פירוט של כרטיס אשראי, או תוסיפו הוצאה עם כרטיס, הקניות יופיעו כאן לפי קטגוריה.</span></div>`;
  }
  const byId = new Map(categories.map((c) => [c.id, c]));
  const p = r.prev;
  const prevName = p ? monthName(p.month) : '';
  const fixedNote = r.fixed.count > 0 && html`<span class="faint credit-note">לא כולל ${r.fixed.count === 1 ? 'חיוב קבוע אחד' : r.fixed.count + ' חיובים קבועים'} בכרטיסים (<span class="num">${money(r.fixed.amount)}</span>), כמו מנויים וביטוחים. ברשימת התנועות הם מסומנים בתג "קבוע".</span>`;
  if (!r.rows.length) {
    return html`<div class="stack"><div class="card empty">אין קניות באשראי בתקופה הזו.</div>${fixedNote}</div>`;
  }
  return html`<div class="stack credit-view">
    <div class="card credit-total">
      <span class="credit-head"><span class="muted credit-label">קניות באשראי</span><b class="num credit-sum">${money(r.total)}</b></span>
      <span class="credit-bar" aria-hidden="true">
        ${r.rows.map((x) => html`<span title=${x.name} style=${'width:' + ((x.spent / r.total) * 100).toFixed(1) + '%;background:' + catColor(x.id)}></span>`)}
      </span>
      ${p && html`<span class=${'credit-vs ' + (p.diff > 0 ? 'up' : p.diff < 0 ? 'down' : '')}>
        ${p.total === 0 ? 'בחודש הקודם עוד לא היו קניות באשראי'
          : p.diff === 0 ? 'בדיוק כמו ' + (p.until ? 'באותו זמן ב' : 'ב') + prevName
          : html`<span class="num">${money(Math.abs(p.diff))}</span> ${p.diff > 0 ? 'יותר' : 'פחות'} ${p.until ? 'מאשר באותו זמן ב' + prevName : 'מאשר ב' + prevName} (<span class="num">${money(p.total)}</span>)`}
      </span>`}
      ${period === 'year' && html`<span class="faint credit-avg">בממוצע <span class="num">${money(r.monthly)}</span> לחודש</span>`}
    </div>
    ${r.perCard.length > 0 && html`<div class="card credit-cards">
      <b class="muted credit-label">לפי כרטיס</b>
      ${r.perCard.map((c) => html`<div class="credit-card-row" key=${c.id || 'none'}>
        <span class="credit-card-name">${c.label}</span>
        <span class="bar"><span style=${'width:' + Math.round((c.amount / r.total) * 100) + '%;background:var(--accent)'}></span></span>
        <b class="num">${money(c.amount)}</b>
      </div>`)}
    </div>`}
    ${fixedNote}
    <div class="list" role="list" aria-label="קניות באשראי לפי קטגוריה">
      ${r.rows.map((x) => html`<button type="button" role="listitem" class="row" key=${x.id || 'none'} onClick=${() => x.id && onOpenCategory(x.id)}>
        <${CatIcon} category=${byId.get(x.id) || { name: x.name }} />
        <span class="row-main" style="gap:5px">
          <span style="display:flex;justify-content:space-between;font-size:15px;color:var(--text)"><b>${x.name}</b><b class="num">${money(x.spent)}</b></span>
          ${p && html`<span class=${'credit-row-vs ' + (x.spent > x.prev ? 'up' : x.spent < x.prev ? 'down' : '')}>${x.prev > 0
            ? html`${x.spent > x.prev ? '▲' : x.spent < x.prev ? '▼' : ''} ב${prevName}${p.until ? ' עד אותו יום' : ''}: <span class="num">${money(x.prev)}</span>`
            : 'לא היה ב' + prevName}</span>`}
        </span>
      </button>`)}
    </div>
    <${Watch} w=${r.watch} running=${!!(p && p.running)} />
  </div>`;
}

// "For next month, watch out": where this month went above the family's own
// average, with a goal and a way to spend less; when nothing went up, a goal
// to cut a little in the biggest category.
const shopLine = (shop) => (shop ? html` הכי הרבה: ${shop.name}${shop.times > 1 ? ', ' + shop.times + ' פעמים' : ''} (<span class="num">${money(shop.amount)}</span>).` : '');

function Watch({ w, running }) {
  if (!w || (!w.items.length && !w.goal)) return null;
  const avgOf = w.months === 1 ? 'מהחודש הקודם' : 'מהממוצע של ' + w.months + ' החודשים הקודמים';
  return html`<section class="card credit-watch" aria-label="לחודש הבא, שימו לב">
    <b class="credit-watch-head"><${Icon} name="bulb" size=${18} /> לחודש הבא, שימו לב</b>
    ${w.items.map((x) => html`<div class="credit-watch-item" key=${x.id || 'none'}>
      ${x.isNew
        ? html`<span><b>${x.name}</b>: ${running ? 'עד עכשיו יצאו' : 'יצאו'} <span class="num">${money(x.spent)}</span>, ובחודשים הקודמים לא היו כאן קניות באשראי.${shopLine(x.shop)}</span>
          <span class="credit-watch-goal">אם זו קנייה חד-פעמית, הכול בסדר. אם לא, ${x.tip}</span>`
        : html`<span><b>${x.name}</b>: ${running ? 'עד עכשיו יצאו' : 'יצאו'} <span class="num">${money(x.spent)}</span>, <b class="credit-watch-over"><span class="num">${money(x.over)}</span> יותר</b> ${avgOf} (<span class="num">${money(x.avg)}</span>).${shopLine(x.shop)}</span>
          <span class="credit-watch-goal">יעד לחודש הבא: עד <span class="num">${money(x.goal)}</span>. ${x.tip}</span>`}
    </div>`)}
    ${w.goal && html`<div class="credit-watch-item">
      <span>יפה, אף קטגוריה באשראי לא עלתה על הממוצע שלכם.</span>
      <span class="credit-watch-goal">אתגר לחודש הבא: ${w.goal.name} עד <span class="num">${money(w.goal.goal)}</span> במקום <span class="num">${money(w.goal.spent)}</span>, וזה <span class="num">${money(w.goal.save)}</span> לחיסכון. ${w.goal.tip}</span>
    </div>`}
  </section>`;
}

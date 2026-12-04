import { html } from '../../lib/html.js';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon.js';
import { ago, waiting, night, span, tileOrder, swap, duration, timeIn, streak, insight } from '../../domain/admin.js';

// The owner's main screen: tiles of different sizes ("בנטו"). Each shows the
// one thing worth knowing at a glance and opens its part full screen. A long
// press (or "לסדר") lets the owner swap tiles; the order stays on the device.

const ORDER_KEY = 'adminBentoOrder';
const BUZZ_KEY = 'adminBuzz';
const read = (k) => { try { return localStorage.getItem(k); } catch (_e) { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch (_e) { /* private mode: not kept */ } };

// A short vibration for a touch that did something. iPhones have no vibration
// for web pages: a very short, quiet click instead. The owner can turn it off.
let audio = null;
export const buzzOn = () => read(BUZZ_KEY) !== 'off';
export function buzz(ms = 10) {
  if (!buzzOn()) return;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') { navigator.vibrate(ms); return; }
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audio = audio || new Ctx();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = 1800;
    g.gain.setValueAtTime(0.04, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.02);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + 0.025);
  } catch (_e) { /* no sound: fine */ }
}

// A small line of the last days under a number; draws itself.
function Spark({ values }) {
  if (!values || values.length < 2) return null;
  const max = Math.max(...values, 1);
  // Right to left, like the daily chart: today at the left end.
  const pts = values.map((v, i) => [Math.round(200 - (i / (values.length - 1)) * 200), Math.round(34 - (v / max) * 30)]);
  const d = pts.map(([x, y], i) => (i ? 'L' : 'M') + x + ' ' + y).join(' ');
  return html`<svg class="admin-spark-line" viewBox="0 0 200 36" preserveAspectRatio="none" aria-hidden="true">
    <path class="area" d=${d + ' L0 36 L200 36Z'} /><path class="line" d=${d} pathLength="100" /></svg>`;
}


// The ring of the night load: chains that loaded, out of all.
function Ring({ ok, total }) {
  const pct = total ? Math.round((ok / total) * 100) : 0;
  return html`<svg class="bt-ring" viewBox="0 0 42 42" width="58" height="58" aria-hidden="true">
    <circle cx="21" cy="21" r="16" class="bt-ring-track" />
    <circle cx="21" cy="21" r="16" class="bt-ring-fill" pathLength="100" stroke-dasharray=${pct + ' 100'} />
  </svg>`;
}

// Swipe a part sideways to go back to the main screen (like a phone's "back").
// Only with a finger, never on a field or on something that scrolls sideways.
export function useSwipeBack(ref, onBack, on) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !on) return undefined;
    let start = null;
    let drag = false;
    const sideways = (t) => {
      for (let n = t; n && n !== el; n = n.parentElement) {
        if (n.matches && n.matches('input, textarea, select, [contenteditable], [data-noswipe]')) return true;
        if (n.scrollWidth > n.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)) return true;
      }
      return false;
    };
    const down = (e) => { if (e.pointerType === 'mouse' || sideways(e.target)) return; start = { x: e.clientX, y: e.clientY }; drag = false; };
    const move = (e) => {
      if (!start) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!drag && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.5) drag = true;
      if (!drag) { if (Math.abs(dy) > 14) start = null; return; }
      el.style.transition = 'none';
      el.style.transform = 'translateX(' + dx + 'px)';
      el.style.opacity = String(Math.max(0.35, 1 - Math.abs(dx) / 400));
    };
    const up = (e) => {
      if (!start) return;
      const dx = e.clientX - start.x;
      const was = drag;
      start = null; drag = false;
      if (!was) return;
      el.style.transition = 'transform .25s var(--out), opacity .25s var(--out)';
      if (Math.abs(dx) > 90) {
        buzz(12);
        el.style.transform = 'translateX(' + (dx > 0 ? '100%' : '-100%') + ')';
        el.style.opacity = '0';
        setTimeout(onBack, 200);
      } else { el.style.transform = ''; el.style.opacity = ''; }
    };
    const cancel = () => { start = null; drag = false; el.style.transform = ''; el.style.opacity = ''; };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', cancel);
    return () => { el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', cancel); };
  }, [ref.current, on]);
}

// Pull the main screen down to load the numbers again.
function usePull(ref, onRefresh) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let y0 = null;
    let d = 0;
    const scroller = () => el.closest('.sheet-body, .sheet') || document.scrollingElement;
    const start = (e) => { y0 = scroller().scrollTop <= 0 && !busy ? e.touches[0].clientY : null; d = 0; };
    const move = (e) => {
      if (y0 == null) return;
      d = e.touches[0].clientY - y0;
      if (d <= 0) { setPull(0); return; }
      if (e.cancelable) e.preventDefault();
      setPull(Math.min(90, d * 0.5));
    };
    const end = async () => {
      if (y0 == null) return;
      y0 = null;
      if (d * 0.5 >= 60) {
        buzz(15); setBusy(true); setPull(48);
        try { await onRefresh(); } finally { setBusy(false); setPull(0); }
      } else setPull(0);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); };
  }, [ref.current, busy, onRefresh]);
  return { pull, busy };
}

// What each tile shows. Titles are the names of the parts they open.
function tiles({ s, live, inbox, load, kosher, range, summary }) {
  const sp = span(s, range);
  const tm = s ? timeIn(s.usage, range) : null;
  const w = inbox ? waiting(inbox) : null;
  const first = w && w[0];
  const nt = night(load);
  const pending = kosher ? (kosher.pending || 0) + (kosher.conflict || 0) : null;
  const errors = s ? s.errors.week : null;
  const word = range === 'week' ? 'השבוע' : 'היום';
  return {
    activity: { wide: true, hero: true, icon: 'chart', title: 'פעילות ומשתמשים', body: sp ? html`
      <span class="bt-big"><b class="num">${sp.active}</b><span>פעילים ${word}</span></span>
      ${sp.diff != null && sp.diff !== 0 && html`<span class=${'bt-chip ' + (sp.diff > 0 ? 'up' : 'down')}>${sp.diff > 0 ? '▲' : '▼'} <span class="num">${Math.abs(sp.diff)}</span> מאתמול</span>`}
      ${tm && html`<span class="bt-time"><span>זמן באתר ${word}</span> <b>${duration(tm.minutes)}</b>${tm.perPerson > 0 && html` <span>· ${duration(tm.perPerson)} לאדם</span>`}${tm.estimate && html` <span>(הערכה)</span>`}</span>`}
      <span class="bt-row"><span>נרשמו <b class="num">${sp.signups}</b></span><span>עלות AI <b class="num">${sp.cost}</b></span>${live && html`<span>מחוברים <b class="num">${live.users}</b></span>`}</span>
      <${Spark} values=${sp.series} />
      ${summary && html`<span class="bt-say">${summary}</span>`}` : html`<span class="muted">טוען…</span>` },
    inbox: { wide: true, icon: 'chat', title: 'פניות', badge: w && w.length, body: !w ? html`<span class="muted">טוען…</span>`
      : !first ? html`<span class="bt-calm"><${Icon} name="check" size=${16} /> אין פניות שמחכות לך</span>`
      : html`<span class="bt-msg"><b>${first.who}</b> <span class="faint">${ago(first.last_at)}</span></span>
        <span class="bt-quote">${(first.messages[first.messages.length - 1] || {}).text || ''}</span>
        ${first.draft ? html`<span class="bt-chip up">יש תשובה מוכנה</span>` : w.length > 1 ? html`<span class="faint">ועוד <span class="num">${w.length - 1}</span></span>` : ''}` },
    prices: { icon: 'cart', title: 'מחירי סופר', tone: nt && nt.status === 'failed' ? 'bad' : nt && nt.status === 'partial' ? 'warn' : '', body: !nt ? html`<span class="muted">טוען…</span>` : html`
      <span class="bt-ringrow"><${Ring} ok=${nt.ok} total=${nt.total} /><b class="num">${nt.ok}/${nt.total}</b></span>
      <span class="bt-small">${nt.status === 'running' ? 'נטען עכשיו…' : nt.status === 'none' ? 'עוד לא נטען' : nt.status === 'ok' ? 'כל הרשתות נטענו' : nt.status === 'failed' ? 'הטעינה נכשלה' : 'לא נטענו: ' + nt.failed.join(', ')}</span>` },
    kashrut: { icon: 'shield', title: 'כשרות', body: pending == null ? html`<span class="muted">טוען…</span>` : html`
      <span class="bt-big"><b class="num">${pending}</b></span><span class="bt-small">מוצרים מחכים לבדיקה</span>` },
    ask: { wide: true, icon: 'spark', title: 'שאלו את הנתונים', accent: true, body: html`<span class="bt-small">שאלה במילים, תשובה מה-AI. למשל: כמה נרשמו השבוע לעומת שבוע שעבר?</span>` },
    system: { icon: 'wrench', title: 'מצב המערכת', tone: errors ? 'bad' : '', body: errors == null ? html`<span class="muted">טוען…</span>` : html`
      <span class="bt-big"><b class="num">${errors}</b></span><span class="bt-small">${errors ? 'תקלות השבוע' : 'אין תקלות השבוע'}</span>` },
    insight: (() => {
      const ins = insight(s);
      return { wide: true, icon: 'spark', title: 'תובנה של אתמול', go: 'ask', q: ins ? ins.ask : '',
        body: s === undefined || s === null ? html`<span class="muted">טוען…</span>`
          : !ins ? html`<span class="bt-small">עוד אין מספיק ימים כדי להשוות.</span>`
          : html`<span class="bt-insight">${ins.text}</span><span class="bt-more">לשאול את ה-AI למה ‹</span>` };
    })(),
    streak: (() => {
      const st = inbox ? streak(inbox) : null;
      return { icon: 'check', title: 'רצף', tone: st && st.today === 'open' ? 'warn' : '', go: 'inbox', body: !st ? html`<span class="muted">טוען…</span>` : html`
        <span class="bt-big"><b class="num">${st.days}</b><span>${st.days === 1 ? 'יום' : 'ימים'}</span></span>
        <span class="bt-small">${st.today === 'open' ? 'יש פניות שמחכות היום' : 'שענית לכל הפניות'}</span>
        <span class="bt-week" aria-label=${'השבוע: ' + st.week.filter((d) => d.status === 'ok').length + ' ימים שענית לכולם'}>${st.week.map((d, i) => html`<i key=${d.day} class=${'is-' + d.status} aria-hidden="true">${'אבגדהוש'[i]}</i>`)}</span>` };
    })(),
    mail: { icon: 'mail', title: 'מיילים', body: html`<span class="bt-small">מיילי עזרה וסיכום חודשי</span>` },
    demo: { icon: 'together', title: 'חשבון הדמו', body: html`<span class="bt-small">לפתוח בלי סיסמה, ולרענן</span>` }
  };
}

// A small tile left alone on its row (before a wide one, or last) takes the
// whole row, so the grid has no holes whatever the order.
function fill(keys, t) {
  let col = 0;
  keys.forEach((k, i) => {
    const x = t[k];
    x.full = false;
    if (x.wide) { col = 0; return; }
    const next = t[keys[i + 1]];
    if (col === 0 && (!next || next.wide)) x.full = true;
    col = col === 0 ? 1 : 0;
  });
  return keys;
}

export const BENTO_KEYS = ['activity', 'insight', 'inbox', 'streak', 'prices', 'kashrut', 'ask', 'system', 'mail', 'demo'];

export function Bento({ s, live, inbox, load, kosher, summary, skip = [], onOpen, onRefresh }) {
  const [range, setRange] = useState('day');
  const [order, setOrder] = useState(() => { try { return tileOrder(JSON.parse(read(ORDER_KEY)), BENTO_KEYS); } catch (_e) { return BENTO_KEYS; } });
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState(null);
  const [sound, setSound] = useState(buzzOn);
  const root = useRef(null);
  const { pull, busy } = usePull(root, onRefresh);
  const press = useRef(null);
  const long = useRef(false);
  const t = tiles({ s, live, inbox, load, kosher, range, summary });

  const startPress = (e) => {
    long.current = false;
    if (editing || e.pointerType === 'mouse') return;
    clearTimeout(press.current);
    press.current = setTimeout(() => { long.current = true; buzz(20); setEditing(true); }, 550);
  };
  const stopPress = () => clearTimeout(press.current);
  const tap = (key, e) => {
    if (long.current) { long.current = false; return; }
    if (editing) {
      if (!picked) { setPicked(key); buzz(6); return; }
      if (picked !== key) { const next = swap(order, picked, key); setOrder(next); write(ORDER_KEY, JSON.stringify(next)); buzz(10); }
      setPicked(null);
      return;
    }
    buzz(8);
    // Some tiles open another part (the insight asks the AI why).
    onOpen(t[key].go || key, e.currentTarget.getBoundingClientRect(), t[key].q || null);
  };
  const done = () => { setEditing(false); setPicked(null); };
  const pickRange = (r) => { if (r !== range) { setRange(r); buzz(6); } };
  const toggleSound = () => { const next = !sound; write(BUZZ_KEY, next ? 'on' : 'off'); setSound(next); if (next) buzz(10); };

  return html`<div class=${'admin-bento-wrap' + (editing ? ' is-editing' : '')} ref=${root}>
    <div class="bt-pull" style=${'height:' + pull + 'px'} aria-hidden=${!busy}>${(pull > 0 || busy) && html`<span class=${'bt-spin' + (busy ? ' on' : '')} style=${'--p:' + Math.min(1, pull / 60)}></span>`}${busy && html`<span class="sr-only" role="status">מרענן…</span>`}</div>
    <div class="bt-bar">
      ${editing ? html`<span class="bt-hint" role="status">${picked ? 'עכשיו בחרו אריח להחליף איתו' : 'בחרו אריח, ואז אריח אחר כדי להחליף ביניהם'}</span>
        <button type="button" class="btn bt-done" onClick=${done}>סיום</button>`
      : html`<span class="seg" role="group" aria-label="תקופה">${[['day', 'היום'], ['week', 'השבוע']].map(([r, label]) => html`<button type="button" key=${r} class=${'seg-btn' + (range === r ? ' on' : '')} aria-pressed=${range === r} onClick=${() => pickRange(r)}>${label}</button>`)}</span>`}
    </div>
    <nav class="admin-bento" aria-label="חלקי לוח הבעלים">
      ${fill(order.filter((k) => !skip.includes(k)), t).map((k, i) => { const x = t[k]; return html`<button type="button" key=${k} data-k=${k} style=${'--i:' + i}
        class=${'card admin-tile' + (x.wide ? ' is-wide' : '') + (x.full ? ' is-full' : '') + (x.hero ? ' is-hero' : '') + (x.accent ? ' is-accent' : '') + (x.tone ? ' is-' + x.tone : '') + (picked === k ? ' is-picked' : '')}
        aria-pressed=${editing ? picked === k : undefined}
        onPointerDown=${startPress} onPointerUp=${stopPress} onPointerLeave=${stopPress} onPointerCancel=${stopPress} onContextMenu=${(e) => editing || e.preventDefault()}
        onClick=${(e) => tap(k, e)}>
        <span class="bt-head"><span class="bt-ic" aria-hidden="true"><${Icon} name=${x.icon} size=${16} /></span><span class="bt-t">${x.title}</span>
          ${x.badge > 0 && html`<span class="bt-badge num">${x.badge}<span class="sr-only"> מחכות לך</span></span>`}</span>
        <span class="bt-body">${x.body}</span>
      </button>`; })}
    </nav>
    <div class="bt-foot">
      ${!editing && html`<button type="button" class="btn-text" onClick=${() => { setEditing(true); buzz(20); }}>לסדר את האריחים</button>`}
      <button type="button" class="btn-text" aria-pressed=${sound} onClick=${toggleSound}>${sound ? 'רטט בנגיעה: פועל' : 'רטט בנגיעה: כבוי'}</button>
    </div>
  </div>`;
}

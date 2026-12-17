import { html } from '../../lib/html.js';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon.js';
import { adminAsk } from '../../data/account.js';
import { buzz } from './AdminBento.js';
import { CountUp } from '../../components/CountUp.js';

const whole = (n) => n.toLocaleString('en-US');

// The owner's dashboard, inside each part: the same look as the main screen's
// tiles. A big card on top with the one number that matters, small tiles with
// the next ones, then the part's own cards (in tabs where there are many).

// The top of a part: its icon and name, the big number and a line, then small tiles.
export function PageHero({ icon, title, big = null, unit = '', line = '', tone = '', minis = [], children = null }) {
  return html`<div class=${'admin-page-hero' + (tone ? ' is-' + tone : '')}>
    <span class="bt-head"><span class="bt-ic" aria-hidden="true"><${Icon} name=${icon} size=${16} /></span><h3 class="bt-t" id="adm-open">${title}</h3></span>
    ${big != null && html`<span class="bt-big"><b class="num">${typeof big === 'number' ? html`<${CountUp} id=${'admin:' + title} value=${big} format=${whole} />` : big}</b>${unit && html`<span>${unit}</span>`}</span>`}
    ${line && html`<span class="bt-say">${line}</span>`}
    ${children}
  </div>
  ${minis.length > 0 && html`<div class="admin-minis">${minis.filter(Boolean).map((m) => html`<div class=${'card admin-mini' + (m.tone ? ' is-' + m.tone : '')} key=${m.label}>
    <b class=${(m.text ? '' : 'num') + (String(m.value).length > 4 ? ' is-long' : '')}>${m.value}</b><span>${m.label}</span></div>`)}</div>`}`;
}

// Tabs inside a part (a segmented switch); the choice stays while the dashboard is open.
const chosen = {};
export function Tabs({ id, tabs, children, all = false }) {
  const [tab, setTab] = useState(chosen[id] || tabs[0][0]);
  // On a computer there is room for everything: no tabs.
  if (all) return html`${tabs.map(([k]) => html`<div class="stack admin-tab" key=${k}>${children(k)}</div>`)}`;
  const pick = (t) => { if (t !== tab) { chosen[id] = t; setTab(t); buzz(6); } };
  return html`<div class="seg admin-tabs" role="tablist" aria-label="חלקים">${tabs.map(([k, label]) => html`<button type="button" role="tab" key=${k} class=${'seg-btn' + (tab === k ? ' on' : '')} aria-selected=${tab === k} onClick=${() => pick(k)}>${label}</button>`)}</div>
    <div class="stack admin-tab" key=${tab} role="tabpanel">${children(tab)}</div>`;
}

// The live island: a dark pill on top that says what is going on now. A tap
// opens it into rows (people in now, last night's load, requests waiting);
// each row opens its part.
export function LiveIsland({ live, rows = [], onOpen }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const alert = rows.find((r) => r.alert && r.key === 'inbox') || rows.find((r) => r.alert);
  return html`<div class=${'admin-island' + (open ? ' is-open' : '')} ref=${ref}>
    <button type="button" class="admin-island-pill" aria-expanded=${open} aria-label="מה קורה עכשיו" onClick=${() => { setOpen(!open); buzz(8); }}>
      <span class="admin-dot" aria-hidden="true"></span><b class="num">${live ? live.users : 0}</b><span>עכשיו</span>
      ${alert && html`<span class="admin-island-alert">· ${alert.short}</span>`}
    </button>
    ${open && html`<div class="admin-island-body" role="group" aria-label="מה קורה עכשיו">
      ${rows.map((r) => html`<button type="button" class="admin-island-row" key=${r.key} onClick=${() => { setOpen(false); onOpen(r.key); }}>
        <span class="bt-ic" aria-hidden="true"><${Icon} name=${r.icon} size=${14} /></span><span class="admin-island-t"><b>${r.title}</b><small>${r.text}</small></span><span aria-hidden="true">‹</span>
      </button>`)}
    </div>`}
  </div>`;
}

// The command bar: type to jump to a part, or ask a question about the
// numbers (the AI answers from totals only). Recent questions stay on the device.
const RECENT_KEY = 'adminRecentAsk';
const readRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch (_e) { return []; } };
export function CommandBar({ parts, s, onOpen }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState(null);
  const [recent, setRecent] = useState(readRecent);
  const input = useRef(null);
  useEffect(() => { if (open && input.current) input.current.focus(); }, [open]);
  const t = q.trim();
  const hits = t ? parts.filter((p) => (p.title + ' ' + p.sub + ' ' + (p.words || '')).includes(t)) : parts;
  const ask = async (text) => {
    const question = String(text).trim();
    if (question.length < 3 || busy || !s) return;
    setQ(question); setBusy(true); setAnswer(null); buzz(8);
    const next = [question, ...recent.filter((x) => x !== question)].slice(0, 5);
    setRecent(next);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch (_e) { /* not kept */ }
    try { setAnswer({ q: question, text: (await adminAsk(question, s)).answer }); } catch (e) { setAnswer({ q: question, error: e.message || 'לא התקבלה תשובה. נסו שוב.' }); }
    setBusy(false);
  };
  const go = (key) => { setOpen(false); setQ(''); setAnswer(null); onOpen(key); };
  const enter = (e) => {
    e.preventDefault();
    if (t && hits.length && !hits[0].ask) go(hits[0].key);
    else ask(t);
  };
  if (!open) return html`<button type="button" class="admin-cmd" onClick=${() => { setOpen(true); buzz(6); }}>
    <${Icon} name="spark" size=${16} /><span>חפשו חלק או שאלו על הנתונים…</span></button>`;
  return html`<div class="card admin-cmd-open" role="dialog" aria-label="חיפוש ושאלות">
    <form class="admin-cmd-row" onSubmit=${enter}>
      <input ref=${input} class="input" value=${q} maxlength="400" placeholder="למשל: פניות, או: כמה נרשמו השבוע?" aria-label="חיפוש או שאלה" onInput=${(e) => { setQ(e.currentTarget.value); setAnswer(null); }} onKeyDown=${(e) => { if (e.key === 'Escape') setOpen(false); }} />
      <button type="button" class="btn-text" onClick=${() => { setOpen(false); setQ(''); setAnswer(null); }}>סגירה</button>
    </form>
    ${busy && html`<div class="admin-ask-wait" role="status"><i></i><i></i><i></i><span class="sr-only">חושב…</span></div>`}
    ${answer && html`<div class=${'admin-ask-answer' + (answer.error ? ' is-error' : '')} role="status" aria-live="polite"><small class="faint">${answer.q}</small><p>${answer.error || answer.text}</p></div>`}
    ${!busy && !answer && html`<ul class="admin-cmd-list">
      ${hits.slice(0, 6).map((p) => html`<li key=${p.key}><button type="button" onClick=${() => go(p.key)}><span class="bt-ic" aria-hidden="true"><${Icon} name=${p.icon} size=${14} /></span><span class="admin-island-t"><b>${p.title}</b><small>${p.sub}</small></span></button></li>`)}
      ${t.length >= 3 && html`<li><button type="button" onClick=${() => ask(t)}><span class="bt-ic is-ask" aria-hidden="true"><${Icon} name="spark" size=${14} /></span><span class="admin-island-t"><b>לשאול את ה-AI</b><small>${t}</small></span></button></li>`}
      ${!t && recent.length > 0 && html`<li class="admin-cmd-h faint">שאלת לאחרונה</li>${recent.map((r) => html`<li key=${'r' + r}><button type="button" onClick=${() => ask(r)}><span class="bt-ic" aria-hidden="true"><${Icon} name="clock" size=${14} /></span><span class="admin-island-t"><b>${r}</b></span></button></li>`)}`}
    </ul>`}
  </div>`;
}

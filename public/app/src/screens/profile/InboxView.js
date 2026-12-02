import { html } from '../../lib/html.js';
import { FbImage } from '../../components/FbImage.js';
import { useEffect, useRef, useState } from 'preact/hooks';
import { adminFeedback, setFeedback, draftReply, FEEDBACK_KIND, FEEDBACK_STATUS } from '../../data/feedback.js';
import { showToast } from '../../lib/toast.js';
import { sortInbox, filterInbox, isSnoozed, snoozeDay } from '../../domain/inbox.js';
import { Icon } from '../../components/Icon.js';
import { buzz } from './AdminBento.js';

const QUICK = ['תודה, אנחנו בודקים', 'תוקן, נסו שוב', 'רעיון מצוין, נכנס לרשימה', 'אפשר צילום מסך?'];
// Draft with AI, by where things stand. Writing by hand stays as it is.
const DRAFTS = [['fixed', 'תוקן'], ['working', 'בטיפול'], ['explain', 'להסביר איך'], ['idea', 'תודה על הרעיון'], ['more', 'לבקש פרטים']];
const FILTERS = [['all', 'הכול'], ['unread', 'לא נקראו'], ['open', 'פתוחות'], ['bug', 'תקלות'], ['idea', 'רעיונות'], ['later', 'למחר'], ['archived', 'ארכיון']];
// A send waits this long, so "ביטול" can still stop it (the toast shows 5 seconds).
const SEND_DELAY = 5200;
const hm = (iso) => { const d = new Date(iso); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : String(iso).slice(0, 10).split('-').reverse().slice(0, 2).join('.'); };

// The owner's requests, like a messaging app: a list with unread counts,
// and each request as a conversation.
export function InboxView({ onChange = null }) {
  const [items, setItems] = useState(undefined);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  // Swiped away, waiting for the toast's "ביטול" (or already gone).
  const [gone, setGone] = useState({});
  const pending = useRef({});
  const load = () => adminFeedback().then((l) => { setItems(l); if (l && onChange) onChange(l); return l; });
  useEffect(() => { load(); }, []);
  // Set aside until a day (kept on the server, so on every device), or back.
  const snooze = (x, value) => {
    const patch = (v) => setItems((l) => { const n = l.map((y) => (y.id === x.id ? { ...y, snooze: v } : y)); if (onChange) onChange(n); return n; });
    patch(value);
    setFeedback(x.id, { snooze: value ? value.until : null }).catch(() => { patch(x.snooze || null); showToast('לא נשמר. נסו שוב.'); });
  };
  // The answer is sent only after the toast ends; leaving the screen or the
  // app sends what is waiting at once.
  const commit = (id) => {
    const p = pending.current[id];
    if (!p) return;
    delete pending.current[id];
    clearTimeout(p.timer);
    setFeedback(id, { message: p.text, close: true, mail: true })
      .then(() => load(), () => { showToast('התשובה ל' + p.who + ' לא נשלחה. נסו שוב.'); })
      .finally(() => setGone((g) => { const n = { ...g }; delete n[id]; return n; }));
  };
  const flush = () => Object.keys(pending.current).forEach(commit);
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); flush(); };
  }, []);
  const send = (x) => {
    const text = (x.draft || '').trim();
    if (!text) { showToast('אין תשובה מוכנה. פתחו את הפנייה כדי לכתוב.'); return false; }
    setGone((g) => ({ ...g, [x.id]: true }));
    pending.current[x.id] = { text, who: x.who, timer: setTimeout(() => commit(x.id), SEND_DELAY) };
    buzz(12);
    showToast('התשובה תישלח ל' + x.who + ' והפנייה תיסגר', { undo: () => {
      const p = pending.current[x.id];
      if (p) { clearTimeout(p.timer); delete pending.current[x.id]; }
      setGone((g) => { const n = { ...g }; delete n[x.id]; return n; });
    } });
    return true;
  };
  const later = (x) => {
    snooze(x, { until: snoozeDay(), at: new Date().toISOString() });
    buzz(12);
    showToast('הפנייה של ' + x.who + ' תחזור מחר', { undo: () => snooze(x, x.snooze || null) });
    return true;
  };
  const wake = (x) => { snooze(x, null); showToast('הפנייה חזרה לרשימה'); };
  if (items === undefined) return html`<span class="muted">טוען את הפניות…</span>`;
  if (items === null) return null;
  const f = open && items.find((x) => x.id === open);
  if (f) return html`<${InboxThread} f=${f} snoozed=${isSnoozed(f)} onLater=${() => { later(f); setOpen(null); }} onWake=${() => wake(f)} onBack=${() => setOpen(null)} reload=${load} patchLocal=${(p) => setItems((l) => l.map((x) => (x.id === f.id ? { ...x, ...p } : x)))} />`;
  const unread = items.filter((x) => x.unread > 0 && !x.archived).length;
  const shown = sortInbox(filterInbox(items, filter, q)).filter((x) => !gone[x.id]);
  const swipes = shown.some((x) => !x.archived);
  return html`<div class="card stack admin-inbox inbox">
    <div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:18px">פניות</b><span class="muted" style="font-size:14px"><b class="inbox-unread-count" style="color:var(--income)">${unread}</b> לא נקראו</span></div>
    <input class="input" type="search" placeholder="חיפוש בפניות" aria-label="חיפוש בפניות" value=${q} onInput=${(e) => setQ(e.target.value)} />
    <div class="chips" role="group" aria-label="סינון">${FILTERS.map(([k, l]) => html`<button type="button" class="chip" aria-pressed=${String(filter === k)} onClick=${() => setFilter(k)}>${l}</button>`)}</div>
    ${swipes && html`<span class="inbox-swipe-hint faint">החליקו שמאלה לשלוח תשובה מוכנה, ימינה לדחות למחר</span>`}
    ${shown.length === 0 && html`<span class="muted" style="font-size:14px">${items.length ? (filter === 'later' ? 'אין פניות שנדחו למחר.' : 'אין פניות בסינון הזה.') : 'עוד אין פניות.'}</span>`}
    <div class="inbox-list">${shown.map((x) => {
      const last = x.messages.filter((m) => m.author !== 'note').slice(-1)[0];
      const ready = !!(x.draft && x.draft.trim()) && !x.closed;
      const row = html`<button type="button" class=${'inbox-row' + (x.unread ? ' is-unread' : '')} onClick=${() => setOpen(x.id)}>
        <span class=${'inbox-avatar k-' + x.kind} aria-hidden="true">${x.who.replace('#', '').slice(0, 1)}</span>
        <span class="inbox-main">
          <span class="inbox-top"><b>${x.pinned ? 'מוצמד · ' : ''}${x.who}<span class="muted"> · ${FEEDBACK_KIND[x.kind].label}</span></b><span class="inbox-time">${hm(x.last_at)}</span></span>
          <span class="inbox-bottom"><span class="inbox-last">${last.author === 'owner' && html`<span class=${'inbox-ticks' + (x.readByUser ? ' read' : '')} aria-label=${x.readByUser ? 'נקרא' : 'נשלח'}>${x.readByUser ? '✓✓' : '✓'} </span>`}${last.text.split('\n')[0]}</span>${x.unread > 0 && html`<span class="inbox-badge" aria-label=${x.unread + ' לא נקראו'}>${x.unread}</span>`}</span>
          <span class="inbox-tags"><span class=${'inbox-status s-' + x.status}>${FEEDBACK_STATUS[x.status]}</span>${ready && html`<span class="inbox-ready">תשובה מוכנה</span>`}${filter === 'later' && html`<span class="inbox-status">חוזרת מחר</span>`}</span>
        </span>
      </button>`;
      return x.archived ? html`<div key=${x.id}>${row}</div>`
        : html`<${SwipeRow} key=${x.id} ready=${ready} onSend=${() => send(x)} onLater=${() => later(x)}>${row}</${SwipeRow}>`;
    })}</div>
  </div>`;
}

// A row that can be pushed aside: to the left sends the ready answer, to the
// right sets it aside until tomorrow. Past the line it goes; short of it, it
// springs back. A tap still opens it.
function SwipeRow({ ready, onSend, onLater, children }) {
  const ref = useRef(null);
  const [dx, setDx] = useState(0);
  const [out, setOut] = useState(0);
  const g = useRef(null);
  const moved = useRef(false);
  const line = () => Math.min(120, (ref.current ? ref.current.offsetWidth : 300) * 0.32);
  const down = (e) => { if (e.button > 0) return; g.current = { x: e.clientX, y: e.clientY, drag: false, id: e.pointerId, passed: false }; moved.current = false; };
  const move = (e) => {
    const s = g.current;
    if (!s) return;
    const x = e.clientX - s.x;
    const y = e.clientY - s.y;
    if (!s.drag) {
      if (Math.abs(x) > 10 && Math.abs(x) > Math.abs(y) * 1.5) { s.drag = true; moved.current = true; try { ref.current.setPointerCapture(s.id); } catch (_e) { /* fine */ } }
      else if (Math.abs(y) > 12) { g.current = null; return; } else return;
    }
    const passed = Math.abs(x) >= line();
    if (passed !== s.passed) { s.passed = passed; if (passed) buzz(6); }
    s.last = x;
    setDx(x);
  };
  const up = () => {
    const s = g.current;
    g.current = null;
    if (!s || !s.drag) return;
    const x = s.last || 0;
    if (Math.abs(x) >= line()) {
      const ok = x < 0 ? onSend() : onLater();
      if (ok) { setOut(x < 0 ? -1 : 1); return; }
    }
    setDx(0);
  };
  const side = dx < 0 ? 'send' : dx > 0 ? 'later' : '';
  const passed = Math.abs(dx) >= line();
  return html`<div ref=${ref} class=${'inbox-swipe' + (side ? ' is-' + side : '') + (passed ? ' is-past' : '') + (side === 'send' && !ready ? ' is-none' : '')} data-noswipe
    onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${() => { g.current = null; setDx(0); }}
    onClickCapture=${(e) => { if (moved.current) { e.stopPropagation(); e.preventDefault(); moved.current = false; } }}>
    <span class="inbox-swipe-bg" aria-hidden="true">${side === 'send' ? html`<span class="inbox-swipe-act is-send"><${Icon} name="check" size=${18} />${ready ? 'לשלוח' : 'אין תשובה מוכנה'}</span>` : side === 'later' ? html`<span class="inbox-swipe-act is-later"><${Icon} name="clock" size=${18} />למחר</span>` : ''}</span>
    <div class=${'inbox-swipe-fg' + (dx === 0 || out ? ' is-settle' : '')} style=${out ? 'transform:translateX(' + (out * 110) + '%)' : dx ? 'transform:translateX(' + dx + 'px)' : ''}>${children}</div>
  </div>`;
}

function InboxThread({ f, snoozed, onLater, onWake, onBack, reload, patchLocal }) {
  // The reply box starts with the saved draft, and what is typed is kept a
  // moment after typing stops (and on leaving), so an answer waits here, on
  // any device, until it is sent. Nothing reaches the person before that.
  const [draft, setDraftNow] = useState(f.draft || '');
  const saved = useRef(f.draft || '');
  const pending = useRef(null);
  const timer = useRef(null);
  const saveDraft = () => {
    clearTimeout(timer.current);
    const text = pending.current;
    pending.current = null;
    if (text === null || text === saved.current) return;
    saved.current = text;
    setFeedback(f.id, { draft: text }).then(() => patchLocal({ draft: text }), () => { saved.current = null; });
  };
  const setDraft = (text) => {
    setDraftNow(text);
    pending.current = text;
    clearTimeout(timer.current);
    timer.current = setTimeout(saveDraft, 800);
  };
  useEffect(() => () => saveDraft(), []);
  const [noteText, setNoteText] = useState('');
  const [mail, setMail] = useState(true);
  const [menu, setMenu] = useState(false);
  const [noting, setNoting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState('');
  const [check, setCheck] = useState(null);
  // What the owner typed so far is the gist; the AI writes it out. Nothing is sent.
  const aiDraft = async (status) => {
    setDrafting(status);
    try { const d = await draftReply(f.id, status, draft); setDraft(d.text); setCheck(d); } catch (err) { showToast(err.message || 'לא הצלחנו לנסח. נסו שוב.'); } finally { setDrafting(''); }
  };
  const log = useRef(null);
  // Opening it marks it read for you.
  useEffect(() => { if (f.unread) { patchLocal({ unread: 0 }); setFeedback(f.id, { seen: true }).catch(() => {}); } }, [f.id]);
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [f.messages.length]);
  const act = async (body, done) => {
    setBusy(true);
    try {
      const r = await setFeedback(f.id, body);
      await reload();
      if (done) showToast(typeof done === 'function' ? done(r || {}) : done);
      return true;
    } catch (_e) { showToast('לא נשמר. נסו שוב.'); return false; } finally { setBusy(false); }
  };
  const answer = async (close) => {
    const text = (noting ? noteText : draft).trim();
    if (!text) return;
    if (noting) { if (await act({ note: text }, 'ההערה נשמרה (רק אתה רואה)')) { setNoteText(''); setNoting(false); } return; }
    if (await act({ message: text, close, mail }, (r) => (close ? 'נשלח והפנייה נסגרה' : 'נשלח, הפנייה נשארת פתוחה') + (r.mailed ? '. נשלח גם במייל' : ''))) setDraft('');
  };
  const lastOwner = [...f.messages].reverse().find((m) => m.author === 'owner');
  return html`<div class="card stack inbox-thread">
    <div class="inbox-head">
      <button type="button" class="btn-text" onClick=${onBack} aria-label="חזרה לפניות">›</button>
      <span class=${'inbox-avatar k-' + f.kind} aria-hidden="true">${f.who.replace('#', '').slice(0, 1)}</span>
      <span style="flex:1;display:flex;flex-direction:column;min-width:0"><b>${f.who} · ${FEEDBACK_KIND[f.kind].label}</b><span class="muted" style="font-size:14px">${FEEDBACK_STATUS[f.status]}${f.closed ? ' · סגורה' : ' · פתוחה'}${f.helped === true ? ' · אמר שזה עזר' : ''}</span></span>
      <button type="button" class="icon-btn" aria-label="אפשרויות" aria-expanded=${String(menu)} onClick=${() => setMenu(!menu)}>⋮</button>
    </div>
    ${menu && html`<div class="inbox-menu stack" style="gap:10px">
      <b style="font-size:14px" class="muted">סטטוס</b>
      <div class="chips">${Object.entries(FEEDBACK_STATUS).map(([k, l]) => html`<button type="button" class="chip" aria-pressed=${String(f.status === k)} disabled=${busy} onClick=${() => act({ status: k })}>${l}</button>`)}</div>
      <div class="inbox-menu-grid">
        <button type="button" class="btn btn-ghost" disabled=${busy} onClick=${() => act({ pinned: !f.pinned }, f.pinned ? 'ההצמדה בוטלה' : 'הוצמד למעלה')}>${f.pinned ? 'לבטל הצמדה' : 'להצמיד למעלה'}</button>
        <button type="button" class="btn btn-ghost" disabled=${busy} onClick=${() => act({ unread: true }, 'סומן כלא נקרא').then(onBack)}>לסמן כלא נקרא</button>
        <button type="button" class="btn btn-ghost" onClick=${() => { setNoting(true); setMenu(false); }}>הערה פנימית</button>
        ${!f.archived && html`<button type="button" class="btn btn-ghost" onClick=${snoozed ? onWake : onLater}>${snoozed ? 'להחזיר לרשימה' : 'לדחות למחר'}</button>`}
        <button type="button" class="btn btn-ghost" disabled=${busy} onClick=${() => act({ archived: !f.archived }, f.archived ? 'הוחזר מהארכיון' : 'הועבר לארכיון').then(onBack)}>${f.archived ? 'להחזיר מהארכיון' : 'לארכיון'}</button>
      </div>
      <span class="muted" style="font-size:14px">מכשיר: ${f.device || '—'} · מסך: ${f.screen || '—'} · נפתחה ב-${hm(f.created_at)}${f.label && f.label !== f.who ? ' · ' + f.label : ''}</span>
    </div>`}
    <div class="wa-log inbox-log" ref=${log} aria-live="polite">
      ${f.messages.map((m, i) => html`<div key=${i} class=${'fb-msg ' + (m.author === 'owner' ? 'me' : m.author === 'note' ? 'note' : 'them')}>
        ${m.author === 'note' && html`<small class="fb-from">הערה פנימית (רק אתה רואה)</small>`}
        ${m.image ? html`<${FbImage} path=${m.image} />` : html`<span>${m.text}</span>`}
        <small class=${'fb-meta' + (m === lastOwner && f.readByUser ? ' read' : '')}>${hm(m.created_at)}${m.author === 'owner' ? (m === lastOwner && f.readByUser ? ' ✓✓' : ' ✓') : ''}</small>
      </div>`)}
    </div>
    ${!noting && html`<div class="inbox-ai stack" style="gap:6px">
      <span class="muted" style="font-size:13px">תשובה בעזרת AI לפי המצב. אפשר לכתוב קודם כמה מילים, והיא תנוסח מהן. הטיוטה נכנסת לתיבה, ואתה עורך ושולח.</span>
      <div class="chips">${DRAFTS.map(([k, l]) => html`<button type="button" class="chip" disabled=${!!drafting || busy} onClick=${() => aiDraft(k)}>${drafting === k ? 'מנסח…' : '✦ ' + l}</button>`)}</div>
    </div>`}
    ${!noting && check && html`<div class=${'inbox-check ' + check.fixed} role="status" style=${'font-size:14px;line-height:1.55;padding:8px 12px;border-radius:12px;background:var(--surface-2);' + (check.fixed === 'no' ? 'border:1px solid var(--danger)' : '')}>
      <b>${check.fixed === 'yes' ? '✓ נראה שזה תוקן' : check.fixed === 'no' ? '⚠ לא מצאתי שזה תוקן. כדאי לבדוק לפני ששולחים' : 'לא ברור אם זה תוקן'}</b>${check.why ? html`<br /><span class="muted">${check.why}</span>` : ''}
    </div>`}
    ${!noting && html`<div class="chips inbox-quick">${QUICK.map((t) => html`<button type="button" class="chip" onClick=${() => setDraft(t)}>${t}</button>`)}</div>`}
    ${noting && html`<span class="inbox-note-mode">כותבים הערה פנימית: המשתמש לא יראה אותה. <button type="button" class="btn-text" onClick=${() => setNoting(false)}>ביטול</button></span>`}
    <textarea class="input" rows="3" maxlength="2000" aria-label=${noting ? 'הערה פנימית' : 'תשובה ל' + f.who} placeholder=${noting ? 'הערה לעצמך' : 'תשובה'} value=${noting ? noteText : draft} onInput=${(e) => (noting ? setNoteText : setDraft)(e.target.value)}></textarea>
    ${!noting && html`<label class="check" style="font-size:14px"><input type="checkbox" checked=${mail} onChange=${(e) => setMail(e.target.checked)} /><span>לשלוח גם במייל (בלי לראות את הכתובת)</span></label>`}
    ${noting
      ? html`<button type="button" class="btn" disabled=${busy || !noteText.trim()} onClick=${() => answer(true)}>לשמור הערה</button>`
      : html`<div class="inbox-send">
        <button type="button" class="btn" disabled=${busy || !draft.trim()} onClick=${() => answer(true)}>לענות ולסגור</button>
        <button type="button" class="btn btn-ghost" disabled=${busy || !draft.trim()} onClick=${() => answer(false)}>לשאול אותו</button>
      </div>`}
  </div>`;
}

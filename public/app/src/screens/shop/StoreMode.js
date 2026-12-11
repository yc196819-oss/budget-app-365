import { html } from '../../lib/html.js';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon.js';
import { grouped, parseItems } from '../../domain/shopping.js';

// In the store: the list on the whole screen, big tiles department by
// department, a tap marks a thing as bought (and again to undo), how much is
// left at the top. The screen is kept on while it is open (where the phone
// allows it), and lets go when it closes.
export function StoreMode({ items, onToggle, onFinish, onClose, onAdd = null }) {
  const [hide, setHide] = useState(false);
  const lock = useRef(null);
  const box = useRef(null);
  useEffect(() => {
    let live = true;
    // Keyboard and screen readers: into the store screen, kept inside it
    // (Tab does not wander to the list hidden behind), and back to where
    // it was opened from.
    const prev = document.activeElement;
    if (box.current) box.current.focus();
    const ask = async () => {
      try { if (live && navigator.wakeLock && document.visibilityState === 'visible') lock.current = await navigator.wakeLock.request('screen'); } catch (_e) { /* not allowed: the screen dims as usual */ }
    };
    ask();
    // A lock lets go when the app is hidden; asked again on coming back.
    const back = () => { if (document.visibilityState === 'visible') ask(); };
    document.addEventListener('visibilitychange', back);
    const esc = (e) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not([disabled]), input')];
      if (!all.length) return;
      const first = all[0];
      const last = all[all.length - 1];
      const inside = box.current.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', esc);
    document.body.classList.add('store-on');
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', back);
      document.removeEventListener('keydown', esc);
      document.body.classList.remove('store-on');
      try { if (lock.current) lock.current.release(); } catch (_e) { /* already let go */ }
      if (prev && prev.focus && document.contains(prev)) prev.focus();
    };
  }, []);
  // A tile stays where it is when tapped (bought things are not moved to the
  // end of their department), so the tile beside it does not slide under the
  // finger; with "להסתיר מה שנקנה" it leaves after a moment.
  const [settling, setSettling] = useState([]);
  const tap = (i) => {
    if (!i.done) {
      setSettling((s) => [...s, i.id]);
      setTimeout(() => setSettling((s) => s.filter((x) => x !== i.id)), 1500);
    }
    onToggle(i);
  };
  // Remembered in the aisle: added to the list without leaving the store screen.
  const [text, setText] = useState('');
  const addHere = async (e) => {
    e.preventDefault();
    const list = parseItems(text);
    if (!list.length) return;
    const was = text;
    setText('');
    // (No reception in the aisle: what was typed comes back, to try again.)
    if ((await onAdd(list)) === false) setText((now) => now || was);
  };
  const at = (i) => String(i.created_at || '');
  const groups = grouped(items).map((g) => ({ ...g, items: [...g.items].sort((x, y) => at(x).localeCompare(at(y)) || String(x.id).localeCompare(String(y.id))) }));
  const open = items.filter((i) => !i.cleared_at);
  const done = open.filter((i) => i.done).length;
  const pct = open.length ? Math.round((done / open.length) * 100) : 0;
  return html`<div class="store" role="dialog" aria-modal="true" aria-label="מצב בחנות" tabIndex="-1" ref=${box}>
    <header class="store-top">
      <div class="store-title"><b>בחנות</b><span class="num">נקנו ${done} מתוך ${open.length}</span></div>
      <button type="button" class=${'store-hide' + (hide ? ' on' : '')} aria-pressed=${String(hide)} onClick=${() => { setSettling([]); setHide((h) => !h); }}>${hide ? 'להראות הכל' : 'להסתיר מה שנקנה'}</button>
      <button type="button" class="store-x" aria-label="לצאת ממצב בחנות" onClick=${onClose}><${Icon} name="x" size=${20} /></button>
      <span class="store-bar" aria-hidden="true"><i style=${'width:' + pct + '%'}></i></span>
    </header>
    <div class="store-body">
      ${groups.map((g) => {
        const rows = hide ? g.items.filter((i) => !i.done || settling.includes(i.id)) : g.items;
        if (!rows.length) return null;
        return html`<section class="store-aisle" key=${g.aisle}>
          <h2>${g.label} <small class="num">${g.items.filter((i) => !i.done).length || '✓'}</small></h2>
          <div class="store-grid">${rows.map((i) => html`<button type="button" key=${i.id} class=${'store-tile' + (i.done ? ' done' : '')} aria-pressed=${String(!!i.done)} onClick=${() => tap(i)}>
            <span class="store-n">${i.name}</span>${i.qty && html`<span class="store-q">${i.qty}</span>`}
            <span class="store-tick" aria-hidden="true">${i.done && html`<${Icon} name="check" size=${16} stroke=${2.6} />`}</span>
          </button>`)}</div>
        </section>`;
      })}
      ${done === open.length && open.length > 0 && html`<p class="store-all" role="status">הכל נקנה.</p>`}
      ${onAdd && html`<form class="store-add" onSubmit=${addHere}>
        <input class="input" value=${text} onInput=${(e) => setText(e.currentTarget.value)} maxLength="300" aria-label="נזכרתם במשהו? להוסיף לרשימה" placeholder="נזכרתם במשהו? להוסיף" />
        <button type="submit" class="btn btn-ghost" disabled=${!text.trim()}>להוסיף</button>
      </form>`}
    </div>
    ${done > 0 && html`<footer class="store-foot"><button type="button" class="btn" onClick=${() => { onFinish(); onClose(); }}>סיימתי לקנות (${done} נקנו)</button></footer>`}
  </div>`;
}

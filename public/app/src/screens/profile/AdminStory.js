import { html } from '../../lib/html.js';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon.js';
import { adminAsk } from '../../data/account.js';
import { buzz } from './AdminBento.js';

// The morning story: what happened since yesterday, one full-screen card at a
// time, like stories in a messaging app. Each card moves on by itself after a
// few seconds (not with reduced motion); a tap on the left goes on, on the
// right goes back, holding pauses. Each card opens its part, and a question
// about it goes to the AI (totals only, as in the ask box).
export function MorningStory({ slides, s, onOpen, onClose }) {
  const total = slides.length + 1;
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [answer, setAnswer] = useState(null);
  const [busy, setBusy] = useState(false);
  const closeBtn = useRef(null);
  const hold = useRef(null);
  const last = i === total - 1;
  const go = (n) => {
    if (n < 0 || n >= total || n === i) return;
    setI(n); setAnswer(null); setPaused(false); buzz(6);
  };
  useEffect(() => { if (closeBtn.current) closeBtn.current.focus(); }, []);
  useEffect(() => {
    const key = (e) => {
      if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') go(i + 1);
      else if (e.key === 'ArrowRight') go(i - 1);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [i]);
  const down = (e) => {
    if (e.target.closest('button, input, form, a')) return;
    hold.current = { x: e.clientX, at: Date.now(), t: setTimeout(() => setPaused(true), 200) };
  };
  const up = (e) => {
    const h = hold.current;
    hold.current = null;
    if (!h) return;
    clearTimeout(h.t);
    const dx = e.clientX - h.x;
    if (Math.abs(dx) > 60) { go(i + (dx > 0 ? 1 : -1)); return; }
    if (Date.now() - h.at >= 200) { if (!answer) setPaused(false); return; }
    // A tap: the left part goes on, the right part goes back (Hebrew reads from the right).
    const box = e.currentTarget.getBoundingClientRect();
    if (e.clientX - box.left < box.width * 0.6) go(i + 1); else go(i - 1);
  };
  const ask = async (e, slide) => {
    e.preventDefault();
    const input = e.currentTarget.querySelector('input');
    const q = input.value.trim();
    if (q.length < 3 || busy) return;
    setBusy(true); setPaused(true); buzz(10);
    const about = slide.week ? slide.week.map(([v, l]) => l + ': ' + v).join(', ') : slide.big + ' ' + slide.line + '. ' + (slide.sub || '');
    try { setAnswer({ q, text: (await adminAsk('על "' + slide.title + '" (' + about + '): ' + q, s)).answer }); } catch (err) { setAnswer({ q, error: err.message || 'לא התקבלה תשובה. נסו שוב.' }); }
    input.value = '';
    setBusy(false);
  };
  const slide = slides[i];
  return html`<div class="admin-story" role="dialog" aria-modal="true" aria-label="סיפור הבוקר">
    <div class="story-bars" aria-hidden="true">${Array.from({ length: total }, (_, n) => html`<span key=${n} class=${n < i ? 'done' : n === i && !last ? 'run' : n === i ? 'done' : ''}>
      <i key=${n === i ? 'r' + i : 'i'} class=${paused ? 'paused' : ''} onAnimationEnd=${() => { if (n === i && !paused) go(i + 1); }}></i></span>`)}</div>
    <div class="story-head"><span class="story-by"><span class="bt-ic" aria-hidden="true"><${Icon} name="spark" size=${14} /></span>סיפור הבוקר <span class="num">${i + 1}/${total}</span></span>
      <button type="button" ref=${closeBtn} class="icon-btn story-x" aria-label="לסגור את הסיפור" onClick=${onClose}><${Icon} name="x" size=${18} /></button></div>
    <div class="story-stage" onPointerDown=${down} onPointerUp=${up} onPointerCancel=${() => { hold.current = null; }}>
      ${!last ? html`<div class=${'story-slide' + (slide.tone ? ' is-' + slide.tone : '')} key=${i} aria-live="polite">
        <span class="story-eb"><span class="bt-ic" aria-hidden="true"><${Icon} name=${slide.icon} size=${16} /></span>${slide.title}</span>
        ${slide.week ? html`<div class="story-week">${slide.week.map(([v, l], n) => html`<div key=${l} style=${'--d:' + n * 0.3 + 's'}><b>${v}</b><span>${l}</span></div>`)}</div>`
          : html`<b class="story-big num">${slide.big}</b><span class="story-line">${slide.line}</span>${slide.sub && html`<span class="story-sub">${slide.sub}</span>`}`}
        ${answer && html`<div class=${'story-answer' + (answer.error ? ' is-error' : '')} role="status"><small>${answer.q}</small><p>${answer.error || answer.text}</p></div>`}
        ${busy && html`<div class="admin-ask-wait" role="status"><i></i><i></i><i></i><span class="sr-only">חושב…</span></div>`}
        <div class="story-actions">
          ${slide.btn && html`<button type="button" class="btn story-act" onClick=${() => onOpen(slide.key)}>${slide.btn}</button>`}
          <form class="story-ask" onSubmit=${(e) => ask(e, slide)}>
            <input class="input" maxlength="300" placeholder="לשאול את ה-AI על זה…" aria-label=${'שאלה ל-AI על ' + slide.title} onFocus=${() => setPaused(true)} />
            <button type="submit" class="btn" style="width:auto" disabled=${busy}>לשאול</button>
          </form>
        </div>
      </div>` : html`<div class="story-slide story-end" key="end" aria-live="polite">
        <b class="story-line">זהו, עברת על הכול ✓</b>
        <span class="story-sub">הסיפור הבא מחר בבוקר. אפשר לפתוח אותו שוב מהכפתור בראש הלוח.</span>
        <div class="story-actions">
          <button type="button" class="btn story-act" onClick=${onClose}>ללוח הבעלים</button>
          <button type="button" class="btn-text" onClick=${() => go(0)}>לראות שוב מההתחלה</button>
        </div>
      </div>`}
    </div>
  </div>`;
}

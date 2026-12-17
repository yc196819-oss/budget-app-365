import { html } from '../lib/html.js';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from './Icon.js';
import { lockScroll } from '../lib/scrollLock.js';

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = () => typeof matchMedia === 'function' && matchMedia('(max-width: 1023px)').matches;
// Same values as --dur-2/--dur-3 and --exit/--move in tokens.css.
const EXIT = { duration: 200, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' };
const BACK = { duration: 300, easing: 'cubic-bezier(.34, 1.56, .64, 1)' };

// The card or row that was just tapped: a sheet that opens from it grows out
// of it (a "container transform"), so the eye sees where it came from.
let lastTap = null;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest && e.target.closest('.row, .hero-btn, button.card, a.card, .shop-item');
    lastTap = el ? { r: el.getBoundingClientRect(), t: performance.now() } : null;
  }, true);
}
function growFromTap(sh) {
  const tap = lastTap;
  lastTap = null;
  if (!tap || performance.now() - tap.t > 1000 || typeof sh.animate !== 'function') return;
  const s = sh.getBoundingClientRect(), r = tap.r;
  const inset = [r.top - s.top, s.right - r.right, s.bottom - r.bottom, r.left - s.left].map((n) => Math.max(0, Math.round(n)) + 'px');
  sh.getAnimations().forEach((a) => a.cancel());
  sh.animate([{ clipPath: `inset(${inset.join(' ')} round 22px)` }, { clipPath: 'inset(0 0 0 0 round 28px 28px 0 0)' }], { duration: 400, easing: 'cubic-bezier(.22, 1, .36, 1)' });
}

// Bottom sheet on mobile, centered dialog on desktop (see layout.css).
// Closes on Escape, on the scrim, on ✕, and on a phone by dragging it down by
// its handle or title; it leaves with a quick slide (a fade on a computer)
// and returns focus to where it was.
// full: takes the whole screen on phones (long forms, like the voice review).
export function Sheet({ title, onClose, children, full = false }) {
  const ref = useRef(null);
  const scrim = useRef(null);
  const closing = useRef(false);
  const latest = useRef(onClose);
  latest.current = onClose;

  // Leave, then tell the parent. Twice (a double tap on ✕) closes once.
  const close = (fromY = null) => {
    if (closing.current) return;
    closing.current = true;
    const sh = ref.current, sc = scrim.current;
    if (!sh || calm() || typeof sh.animate !== 'function') { latest.current(); return; }
    const down = phone() && !full;
    const start = fromY != null ? `translateY(${fromY}px)` : 'none';
    const a = down
      ? sh.animate([{ transform: start }, { transform: 'translateY(100%)' }], EXIT)
      : sh.animate([{ opacity: 1 }, { opacity: 0 }], EXIT);
    if (sc) sc.animate([{ opacity: getComputedStyle(sc).opacity }, { opacity: 0 }], EXIT);
    let told = false;
    const done = () => {
      if (told) return;
      told = true;
      latest.current();
      // A parent may keep the sheet open (to ask "discard changes?"): then it comes back.
      setTimeout(() => { if (ref.current && ref.current.isConnected) { a.cancel(); sc && sc.getAnimations().forEach((x) => x.cancel()); closing.current = false; } }, 80);
    };
    a.onfinish = done;
    setTimeout(done, 400);
  };

  useLayoutEffect(() => {
    if (ref.current && phone() && !full && !calm()) growFromTap(ref.current);
    else lastTap = null;
  }, []);

  // A layout effect, so Escape and the focus work from the moment the sheet
  // is on the screen (a plain effect waits for the next frame, and a quick
  // Escape right after opening slipped by).
  useLayoutEffect(() => {
    const prev = document.activeElement;
    // Into the sheet, unless the person is already typing inside it.
    if (ref.current && !ref.current.contains(document.activeElement)) ref.current.focus();
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    // The page behind stays still while the sheet is open.
    const unlock = lockScroll();
    return () => {
      unlock();
      document.removeEventListener('keydown', onKey);
      if (prev && prev.focus) prev.focus();
    };
  }, []);

  // The handle looks like it can be dragged, so it can: the sheet follows the
  // finger, and a quick flick or a pull past a third closes it; otherwise it
  // springs back. Only on a phone, where the sheet comes from the bottom.
  const drag = useRef(null);
  const onDown = (e) => {
    if (full || !phone() || e.target.closest('button, a, input, select, textarea') || closing.current) return;
    const sh = ref.current;
    if (!sh) return;
    sh.getAnimations().forEach((a) => a.cancel());
    drag.current = { y0: e.clientY, y: 0, t: performance.now(), v: 0, h: sh.offsetHeight };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dy = e.clientY - d.y0, now = performance.now();
    d.v = (dy - d.y) / Math.max(1, now - d.t); d.y = dy; d.t = now;
    // Up is resisted: the sheet is already as high as it goes.
    const y = dy < 0 ? dy / 4 : dy;
    ref.current.style.transform = `translateY(${y}px)`;
    if (scrim.current) scrim.current.style.opacity = String(Math.max(0, 1 - y / d.h));
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const sh = ref.current, y = d.y < 0 ? d.y / 4 : d.y;
    if (Math.abs(d.y) < 4) { sh.style.transform = ''; return; }
    if (d.y > d.h * 0.35 || d.v > 0.8) { sh.style.transform = ''; close(y); return; }
    sh.style.transform = '';
    if (scrim.current) scrim.current.style.opacity = '';
    if (!calm()) sh.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], BACK);
  };
  const grab = { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp };

  return html`
    <div class="scrim" ref=${scrim} onClick=${() => close()}></div>
    <div class=${'sheet' + (full ? ' sheet-full' : '')} role="dialog" aria-modal="true" aria-label=${title} tabIndex="-1" ref=${ref}>
      <span class="sheet-handle" aria-hidden="true" ...${grab}></span>
      <div class="sheet-head" ...${grab}>
        <h2>${title}</h2>
        <button type="button" class="icon-btn" aria-label="סגירה" onClick=${() => close()}><${Icon} name="x" size=${18} stroke=${2.2} /></button>
      </div>
      ${children}
    </div>`;
}

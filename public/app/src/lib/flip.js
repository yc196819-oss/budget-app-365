import { useLayoutEffect, useRef } from 'preact/hooks';

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// FLIP for a list: after each render, things marked data-flip="<id>" that
// moved slide from where they were to where they are now (300ms, --move), and
// new ones fade in (200ms, --out). Positions are kept relative to the list, so
// scrolling between renders does not count as moving. Same values as the
// tokens in tokens.css.
export function useFlip(ref) {
  const last = useRef(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || typeof root.animate !== 'function') return;
    const base = root.getBoundingClientRect().top;
    const now = new Map();
    root.querySelectorAll('[data-flip]').forEach((el) => now.set(el.dataset.flip, { el, y: el.getBoundingClientRect().top - base }));
    const before = last.current;
    last.current = new Map([...now].map(([k, v]) => [k, v.y]));
    if (!before || !before.size || calm()) return;
    now.forEach(({ el, y }, id) => {
      const was = before.get(id);
      if (was == null) { el.animate([{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.22, 1, .36, 1)' }); return; }
      const dy = was - y;
      if (Math.abs(dy) > 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.2, 0, 0, 1)' });
    });
  });
}

import { html } from '../lib/html.js';
import { useEffect, useRef, useState } from 'preact/hooks';

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => 1 - Math.pow(1 - t, 3);

// The last value each named number showed, for as long as the app is open.
const lastShown = new Map();

// A number that counts up to its value: from 0 the first time, then from the
// previous value. With an id it remembers across screens, so coming back to a
// screen shows the number at once, and counts only when it really changed
// (from the old value, so you see how much it moved). Screen readers get the
// final value right away; people who turned motion off see it without animation.
export function CountUp({ value, format, duration = 600, id }) {
  const target = Number(value) || 0;
  const start0 = reduced() ? target : id && lastShown.has(id) ? lastShown.get(id) : 0;
  const [shown, setShown] = useState(start0);
  const from = useRef(start0);
  useEffect(() => {
    if (id) lastShown.set(id, target);
    if (reduced() || from.current === target) { setShown(target); from.current = target; return undefined; }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      setShown(a + (target - a) * ease(t));
      if (t < 1) raf = requestAnimationFrame(step); else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); from.current = target; };
  }, [target]);
  return html`<span class="countup"><span class="sr-only">${format(target)}</span><span aria-hidden="true">${format(Math.round(shown))}</span></span>`;
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Every <button> in the app's code, also the ones on screens the browser test
// does not open (admin, rare sheets), gets press feedback and a 44px touch area
// from shared rules. This finds them all and checks nothing opts out.
const SRC = new URL('../public/app/src/', import.meta.url).pathname;
const css = (f) => readFileSync(new URL('../public/app/styles/' + f, import.meta.url), 'utf8');

function files(dir) {
  return readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : n.endsWith('.js') ? [p] : []; });
}
// The opening tag of each <button …>, skipping over ${…} so a => inside an
// onClick does not end the tag early.
export function buttonTags(text) {
  const out = [];
  let i = 0;
  while ((i = text.indexOf('<button', i)) >= 0) {
    let depth = 0, q = null, j = i + 7;
    for (; j < text.length; j++) {
      const c = text[j];
      if (q) { if (c === q && text[j - 1] !== '\\') q = null; continue; }
      if (depth > 0 && (c === '"' || c === "'" || c === '`')) { q = c; continue; }
      if (c === '$' && text[j + 1] === '{') { depth++; j++; continue; }
      if (depth > 0 && c === '{') { depth++; continue; }
      if (depth > 0 && c === '}') { depth--; continue; }
      if (c === '>' && depth === 0) break;
    }
    out.push({ tag: text.slice(i, j + 1), line: text.slice(0, i).split('\n').length });
    i = j;
  }
  return out;
}

const ALL = files(SRC).flatMap((f) => buttonTags(readFileSync(f, 'utf8')).map((b) => ({ ...b, file: f.slice(SRC.length) })));

test('finds every button in the code', () => {
  assert.equal(buttonTags('<button class="a" onClick=${() => go(x > 1)}>x</button><button>y</button>').length, 2);
  assert.ok(ALL.length >= 600, 'found only ' + ALL.length + ' buttons');
});

test('the shared press rule and touch-area rule are in place', () => {
  const motion = css('motion.css'), base = css('base.css');
  assert.match(motion, /:where\(button:not\([^)]*\)[^{]*:active \{ opacity: \.6; \}/, 'fallback press feedback for every button');
  assert.match(base, /button\.icon-btn::after \{[^}]*inset: min\(0px, calc\(\(100% - 44px\) \/ 2\)\)/, '44px touch area for small icon buttons');
  assert.doesNotMatch(motion, /rotate\(90deg\)/, 'the + must not turn into an ×');
});

test('no button turns its feedback off or is drawn small without the touch area', () => {
  const bad = [];
  for (const b of ALL) {
    const style = (/style="([^"]*)"/.exec(b.tag) || [])[1] || '';
    if (/transition:\s*(none|0s)|pointer-events:\s*none/.test(style)) bad.push(`${b.file}:${b.line} turns feedback off`);
    const small = [...style.matchAll(/(?:^|;)\s*(?:width|height):\s*(\d+)px/g)].some((m) => +m[1] < 44);
    if (small && !/class="[^"]*\bicon-btn\b/.test(b.tag)) bad.push(`${b.file}:${b.line} is under 44px and is not an icon-btn`);
  }
  assert.deepEqual(bad, []);
});

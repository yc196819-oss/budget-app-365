// Motion guard: the app moves with 5 durations and 4 easings, all defined in
// tokens.css (--dur-1 … --dur-5, --out, --exit, --move, --spring). This counts
// durations and easings written straight into transition/animation values,
// and fails if any file has more than its recorded baseline. The baseline can
// only go down, like the colour guard in design-check.mjs.
//
// Run:            npm run motion:check
// After cleanup:  npm run motion:check -- --update   (lowers the baseline)
// Rewrite values: node scripts/motion-check.mjs --rewrite (maps raw values to
//                 the nearest token; long reveals and loops stay as they are)
//
// Not counted: delays, var(--…), 0s and anything under 50ms (that means
// "instant", like the reduced-motion rule), and linear/steps() (spinners,
// progress bars and timers really are linear).
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
export const CSS_ROOT = join(repo, 'public', 'app');
export const BASELINE_FILE = join(repo, 'scripts', 'motion-baseline.json');
export const TOKENS_FILE = 'public/app/styles/tokens.css';

// The motion tokens. Keep in step with tokens.css.
export const DURATIONS = { '--dur-1': 100, '--dur-2': 200, '--dur-3': 300, '--dur-4': 400, '--dur-5': 600 };
export const EASINGS = {
  '--out': 'cubic-bezier(.22, 1, .36, 1)', // things that come in
  '--exit': 'cubic-bezier(.4, 0, 1, 1)', // things that leave
  '--move': 'cubic-bezier(.2, 0, 0, 1)', // something that changes place or state
  '--spring': 'cubic-bezier(.34, 1.56, .64, 1)', // a small happy pop
};

const MOTION_PROPS = /^(transition|transition-duration|transition-timing-function|animation|animation-duration|animation-timing-function)$/;
const TIME = /^(-?\d*\.?\d+)(ms|s)$/;
const EASING = /^(ease|ease-in|ease-out|ease-in-out|cubic-bezier\(.*\))$/;

// Split on a separator that is not inside parentheses.
function splitTop(s, sepRe) {
  const out = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth === 0 && sepRe.test(ch)) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

export const toMs = (t) => { const m = TIME.exec(t); return m ? parseFloat(m[1]) * (m[2] === 's' ? 1000 : 1) : null; };

// Walk the parts of one transition/animation value. For each raw duration and
// easing, calls back with its kind; the callback may return a replacement.
function walkValue(prop, value, onRaw) {
  const durOnly = prop.endsWith('-duration'), easeOnly = prop.endsWith('-timing-function');
  return splitTop(value, /,/).map((item) => {
    let timesSeen = 0;
    const parts = splitTop(item, /\s/).map((tok) => {
      const t = tok.trim();
      if (!t) return tok;
      if (/^var\(--dur-\d\)$/.test(t)) { timesSeen++; return tok; }
      if (TIME.test(t)) {
        timesSeen++;
        const isDuration = durOnly || timesSeen === 1;
        const ms = toMs(t);
        if (!isDuration || easeOnly || ms < 50) return tok;
        const r = onRaw('duration', t, ms);
        return r ?? tok;
      }
      if (!durOnly && EASING.test(t)) {
        const r = onRaw('easing', t);
        return r ?? tok;
      }
      return tok;
    });
    return parts.join(' ');
  }).join(',');
}

// Visit every motion declaration in a stylesheet. `fix` may return a new value.
function eachMotionDecl(css, fix) {
  return css.replace(/\{([^{}]*)\}/g, (block, body) => {
    const nb = body.split(';').map((decl) => {
      const i = decl.indexOf(':');
      if (i < 0) return decl;
      const prop = decl.slice(0, i).trim().toLowerCase();
      if (!MOTION_PROPS.test(prop)) return decl;
      const value = decl.slice(i + 1);
      const imp = /!important/.test(value);
      const nv = fix(prop, value.replace(/\s*!important\s*/, ''));
      return decl.slice(0, i + 1) + nv + (imp ? ' !important' : '');
    }).join(';');
    return '{' + nb + '}';
  });
}

// Count raw motion values in one stylesheet's text.
export function countMotion(css) {
  const { durations, easings } = listMotion(css);
  return { durations: durations.length, easings: easings.length, total: durations.length + easings.length };
}

// The raw values themselves, for reports ("how many different durations").
export function listMotion(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const durations = [], easings = [];
  eachMotionDecl(text, (prop, value) => {
    walkValue(prop, value, (kind, raw, ms) => { if (kind === 'duration') durations.push(ms); else easings.push(raw.replace(/\s+/g, '')); });
    return value;
  });
  return { durations, easings };
}

// The nearest token for a raw value. Anything longer than 800ms is a reveal
// or a loop, which stays raw on purpose (and stays counted).
export function tokenForDuration(ms) {
  if (ms > 800) return null;
  let best = null, gap = Infinity;
  for (const [k, v] of Object.entries(DURATIONS)) { const g = Math.abs(v - ms); if (g < gap) { gap = g; best = k; } }
  return 'var(' + best + ')';
}
export function tokenForEasing(e, prop) {
  const n = e.replace(/\s+/g, '');
  if (n === 'ease-in-out') return null; // breathing loops keep their curve
  if (n === 'ease-in') return 'var(--exit)';
  if (n === 'ease-out') return 'var(--out)';
  if (n === 'ease') return prop.startsWith('animation') ? 'var(--out)' : 'var(--move)';
  const m = /^cubic-bezier\(([^)]*)\)$/.exec(n);
  if (!m) return null;
  const [, y1, , y2] = m[1].split(',').map(Number);
  if (y1 > 1 || y2 > 1.02) return 'var(--spring)'; // overshoots: a pop
  if (y2 === 0 && y1 === 0) return 'var(--exit)';
  return 'var(--out)';
}

export function rewrite(css) {
  // Leave comments alone by cutting them out and putting them back.
  const keep = [];
  const masked = css.replace(/\/\*[\s\S]*?\*\//g, (c) => { keep.push(c); return '\u0000' + (keep.length - 1) + '\u0000'; });
  const out = eachMotionDecl(masked, (prop, value) => walkValue(prop, value, (kind, raw, ms) =>
    kind === 'duration' ? tokenForDuration(ms) : tokenForEasing(raw, prop)));
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[+i]);
}

function cssFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...cssFiles(p));
    else if (name.endsWith('.css')) out.push(p);
  }
  return out;
}

export function measure(root = CSS_ROOT) {
  const counts = {};
  for (const file of cssFiles(root).sort()) {
    const key = relative(repo, file).split(sep).join('/');
    if (key === TOKENS_FILE) continue;
    const { total } = countMotion(readFileSync(file, 'utf8'));
    if (total > 0) counts[key] = total;
  }
  return counts;
}

export function compare(current, baseline) {
  const worse = [];
  for (const [file, n] of Object.entries(current)) {
    const allowed = baseline[file] ?? 0;
    if (n > allowed) worse.push({ file, allowed, now: n });
  }
  return worse;
}

function main() {
  if (process.argv.includes('--rewrite')) {
    for (const file of cssFiles(CSS_ROOT)) {
      const key = relative(repo, file).split(sep).join('/');
      if (key === TOKENS_FILE) continue;
      const css = readFileSync(file, 'utf8'), next = rewrite(css);
      if (next !== css) { writeFileSync(file, next); console.log('rewrote', key); }
    }
    return;
  }
  const update = process.argv.includes('--update');
  const first = !existsSync(BASELINE_FILE);
  const baseline = first ? {} : JSON.parse(readFileSync(BASELINE_FILE, 'utf8')).files;
  const current = measure();
  const worse = first && update ? [] : compare(current, baseline);
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  for (const [file, n] of Object.entries(current)) console.log(`${String(n).padStart(5)}  ${file}`);
  console.log(`${String(sum(current)).padStart(5)}  raw durations/easings outside the motion tokens (baseline ${sum(baseline)})`);
  if (worse.length) {
    console.error('\nNew raw motion values found. Use var(--dur-1…5) and var(--out|--exit|--move|--spring) from tokens.css:');
    for (const w of worse) console.error(`  ${w.file}: ${w.allowed} -> ${w.now}`);
    process.exit(1);
  }
  if (update) {
    writeFileSync(BASELINE_FILE, JSON.stringify({
      note: 'Raw durations/easings per CSS file outside the motion tokens. May only go down. Update with: npm run motion:check -- --update',
      files: current,
    }, null, 2) + '\n');
    console.log('Baseline updated.');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

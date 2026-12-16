import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn } from './helpers.mjs';

// Every button answers the finger. This walks every main screen and the
// sheets that open from them, presses each visible button, link, switch and
// checkbox for real (mouse down, then away, so nothing is clicked), and checks:
//   - feedback: something visible changes while it is pressed (scale, colour,
//     background, shadow, opacity…), so people know the tap was felt;
//   - no spin: pressing never rotates it (a turning + reads as ×, "close");
//   - size: at least 44×44 to touch (WCAG 2.5.5 / the app's own rule).
// Known gaps live in buttons-baseline.json and may only go down.
// BUTTONS_REPORT=path writes the full per-button result as JSON.

const BASELINE = JSON.parse(readFileSync(new URL('./buttons-baseline.json', import.meta.url), 'utf8'));

let server;
let browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); server?.stop(); });

// [name, route, what to tap first to open a sheet (optional)]
export const PLACES = [
  ['home', '#/home'], ['money', '#/money'], ['money-cats', '#/money/cats'], ['money-report', '#/money/report'], ['money-fixed', '#/money/fixed'],
  ['plans-budget', '#/plans/budget'], ['plans-months', '#/plans/months'], ['plans-trips', '#/plans/trips'], ['assets', '#/assets'], ['together', '#/together'],
  ['sheet-add', '#/home', '.nav-add'], ['sheet-profile', '#/home', '.icon-btn.only-mobile'], ['sheet-advisor', '#/home', '.ask-fab'],
  ['sheet-hero', '#/home', '.hero-btn'], ['sheet-tx', '#/money', '.shell-main .row'], ['sheet-cat', '#/money/cats', '.shell-main .row, .shell-main button.card'],
];

// Runs in the page: the controls people can see in the place that is in front.
function visibleControls() {
  const root = document.querySelector('.sheet') || document;
  const els = Array.from(root.querySelectorAll('button, a[href], [role="button"], [role="switch"], input[type="checkbox"], summary'));
  return els.filter((e) => {
    if (e.disabled || e.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    return r.width > 4 && r.height > 4 && s.visibility !== 'hidden' && s.display !== 'none' && s.pointerEvents !== 'none';
  }).map((e, i) => { e.dataset.zzBtn = String(i); return i; });
}

function snapshot(i) {
  const LOOK = ['transform', 'scale', 'rotate', 'opacity', 'backgroundColor', 'color', 'boxShadow', 'filter', 'borderColor', 'outlineColor', 'textDecorationColor', 'translate'];
  const e = document.querySelector('[data-zz-btn="' + i + '"]');
  if (!e) return null;
  const pick = (el) => { const s = getComputedStyle(el); return LOOK.map((k) => s[k]).join('|'); };
  // The look of the control and of its first children (a checkbox's box, a nav pill).
  const parts = [pick(e)];
  Array.from(e.querySelectorAll('*')).slice(0, 6).forEach((c) => parts.push(pick(c)));
  if (e.tagName === 'INPUT' && e.closest('label')) parts.push(pick(e.closest('label')));
  return parts.join('#');
}
function describe(i) {
  const e = document.querySelector('[data-zz-btn="' + i + '"]');
  // A checkbox or switch inside its row's <label>: the whole row is what you tap.
  const target = e.tagName === 'INPUT' && e.closest('label') ? e.closest('label') : e;
  const r = target.getBoundingClientRect();
  const name = (e.getAttribute('aria-label') || e.innerText || e.title || e.className || e.tagName).toString().replace(/\s+/g, ' ').trim().slice(0, 40);
  // A small control may have a bigger touch area drawn by ::before/::after.
  const grow = ['::before', '::after'].map((p) => {
    const s = getComputedStyle(target, p);
    if (s.content === 'none' || s.position !== 'absolute') return [0, 0];
    const n = (v) => Math.max(0, -(parseFloat(v) || 0));
    return [n(s.left) + n(s.right), n(s.top) + n(s.bottom)];
  });
  const ew = Math.max(grow[0][0] || 0, grow[1][0] || 0), eh = Math.max(grow[0][1] || 0, grow[1][1] || 0);
  // The 12 month bars sit side by side in one row: there the WCAG 2.5.8 AA
  // floor of 24px applies, and each bar is 56px tall.
  const min = e.closest('.strip') ? 24 : 44;
  return { name, cls: String(e.className || '').slice(0, 50), w: Math.round(r.width + ew), h: Math.round(r.height + eh), min, // A link or button inside a sentence is exempt (WCAG 2.5.8 "inline").
  inText: !!e.closest('p') && (e.tagName === 'A' || e.tagName === 'BUTTON') && e.closest('p').textContent.trim().length > e.textContent.trim().length + 10 };
}

async function pressAll(page, place) {
  const ids = await page.evaluate(visibleControls);
  const out = [];
  for (const i of ids) {
    const sel = '[data-zz-btn="' + i + '"]';
    const info = await page.evaluate(describe, i);
    const box = await page.evaluate((s) => {
      const e = document.querySelector(s); e.scrollIntoView({ block: 'center', inline: 'center' });
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { x, y, reachable: !!hit && (hit === e || e.contains(hit) || (e.tagName === 'INPUT' && hit === e.closest('label'))) };
    }, sel);
    if (!box.reachable) { out.push({ place, ...info, skipped: 'covered' }); continue; }
    await page.waitForTimeout(30);
    const before = await page.evaluate(snapshot, i);
    await page.mouse.move(box.x, box.y);
    await page.mouse.down();
    await page.waitForTimeout(160);
    const during = await page.evaluate(snapshot, i);
    const spin = await page.evaluate((s) => { const st = getComputedStyle(document.querySelector(s)); const m = /matrix\(([^)]+)\)/.exec(st.transform); const rot = m ? Math.abs(Math.atan2(+m[1].split(',')[1], +m[1].split(',')[0])) > 0.05 : false; return rot || (st.rotate !== 'none' && st.rotate !== '0deg'); }, sel);
    // Away and up, so the press is never a click.
    await page.mouse.move(2, 2);
    await page.mouse.up();
    out.push({ place, ...info, feedback: before !== during, spin, small: !info.inText && (info.w < info.min || info.h < info.min) });
  }
  return out;
}

async function openPlace(page, [, route, tap]) {
  await page.goto(server.base + '/app/' + route);
  await page.reload();
  await page.waitForSelector('.shell-main h1');
  await page.waitForTimeout(900);
  if (!tap) return true;
  const el = page.locator(tap).first();
  if (!(await el.count())) return false;
  await el.click();
  await page.waitForSelector('.sheet');
  await page.waitForTimeout(700);
  return true;
}

const all = [];

test('presses every button on the main screens and their sheets', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', hasTouch: false, bypassCSP: true });
  const db = makeFakeDb();
  db.tables.memberships.push({ household_id: 'h1', user_id: 'u2', display_name: 'דני', role: 'member' });
  await mockSupabase(page, db);
  await signIn(page, server.base);
  for (const place of PLACES) {
    assert.ok(await openPlace(page, place), 'could not open ' + place[0]);
    all.push(...await pressAll(page, place[0]));
  }
  await page.close();
});

// The shopping tab (shown to the owner while it is being tried out), with a
// list that has things to buy and things already in the cart.
const OWNER = readFileSync(new URL('./shop.e2e.mjs', import.meta.url), 'utf8').match(/const OWNER = '([^']+)'/)[1];
test('presses every button on the shopping tab', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', hasTouch: false, bypassCSP: true });
  const db = makeFakeDb();
  db.tables.shopping_items = ['חלב', 'לחם', 'ביצים', 'עגבניות', 'גבינה', 'אורז'].map((name, i) => ({ id: 's' + i, household_id: db.hid, name, qty: null, aisle: null, done: i > 3, created_at: '2026-12-12T08:00:00Z' }));
  await mockSupabase(page, db);
  await signIn(page, server.base);
  await page.evaluate((e) => { const k = Object.keys(localStorage).find((x) => x.endsWith('-auth-token')); const x = JSON.parse(localStorage.getItem(k)); x.user.email = e; localStorage.setItem(k, JSON.stringify(x)); localStorage.setItem('owner:shop-as-user', '1'); }, OWNER);
  await page.goto(server.base + '/app/#/shop');
  await page.reload();
  await page.waitForSelector('.shop-add, .sl-chat');
  await page.waitForTimeout(900);
  all.push(...await pressAll(page, 'shop'));
  await page.close();
});

test('every pressed button gives feedback, never spins, and is big enough to touch', () => {
  if (process.env.BUTTONS_REPORT) writeFileSync(process.env.BUTTONS_REPORT, JSON.stringify(all, null, 1));

  const tested = all.filter((b) => !b.skipped);
  const noFeedback = tested.filter((b) => !b.feedback);
  const spins = tested.filter((b) => b.spin);
  const small = tested.filter((b) => b.small);
  const show = (list) => list.map((b) => `${b.place}: "${b.name}" (${b.w}×${b.h})`).join('\n  ');
  assert.ok(tested.length >= BASELINE.minTested, `pressed only ${tested.length} buttons, expected at least ${BASELINE.minTested}`);
  assert.ok(spins.length <= BASELINE.spin, `${spins.length} buttons turn when pressed (allowed ${BASELINE.spin}):\n  ` + show(spins));
  assert.ok(noFeedback.length <= BASELINE.noFeedback, `${noFeedback.length} buttons show nothing when pressed (allowed ${BASELINE.noFeedback}):\n  ` + show(noFeedback));
  assert.ok(small.length <= BASELINE.small, `${small.length} buttons are under 44×44 (allowed ${BASELINE.small}):\n  ` + show(small));
});

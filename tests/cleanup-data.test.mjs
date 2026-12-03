// Households with data that nobody uses: reminder at 3 months, warning at 11,
// deletion at 12 (and 30 days after the warning). Made-up households only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { dataPlan, nudgeMail, dataWarningMail } = createRequire(import.meta.url)('../server/cleanup.js');

const DAY = 86400000;
const now = Date.UTC(2026, 11, 3);
const m = (id, extra = {}) => ({ id, email: id + '@example.com', name: 'דנה', ...extra });
const home = (id, daysIdle, members = [m(id + '-a')]) => ({ id, lastSeen: now - daysIdle * DAY, members });
const ids = (list) => list.map((h) => h.id);

test('a reminder after 3 months, once per quiet stretch', () => {
  const homes = [home('fresh', 30), home('idle', 100), home('reminded', 120)];
  const marks = new Map([['reminded-a', { nudged: now - 10 * DAY }]]);
  const p = dataPlan(homes, marks, now);
  assert.deepEqual(ids(p.nudge), ['idle']);
  assert.deepEqual([p.warn.length, p.remove.length], [0, 0]);
});

test('a warning from 335 days; deletion only at 365 days and 30 days after the warning', () => {
  const homes = [home('soon', 340), home('old', 500), home('told', 370), home('toldLate', 380)];
  const marks = new Map([['told-a', { warned: now - 31 * DAY }], ['toldLate-a', { warned: now - 5 * DAY }]]);
  const p = dataPlan(homes, marks, now);
  assert.deepEqual(ids(p.warn), ['soon', 'old'], 'never deleted without a warning first');
  assert.deepEqual(ids(p.remove), ['told']);
  assert.deepEqual(p.nudge, []);
});

test('signing in starts again: an old reminder or warning no longer counts', () => {
  const h = home('back', 100);
  const p = dataPlan([h], new Map([['back-a', { nudged: now - 200 * DAY, warned: now - 150 * DAY }]]), now);
  assert.deepEqual(ids(p.nudge), ['back']);
  assert.deepEqual([p.warn.length, p.remove.length], [0, 0]);
});

test('the household counts: one member who signs in keeps it for both', () => {
  // lastSeen is the newest sign-in of any member, so a shared home with one active member is not idle.
  const shared = { id: 'shared', lastSeen: now - 10 * DAY, members: [m('s1'), m('s2')] };
  const p = dataPlan([shared], new Map(), now);
  assert.deepEqual([p.nudge.length, p.warn.length, p.remove.length], [0, 0, 0]);
});

test('never the owner\'s household, and at most 5 deletions a night', () => {
  const owner = home('own', 900, [m('o', { keep: true })]);
  const many = Array.from({ length: 8 }, (_, i) => home('h' + i, 400));
  const marks = new Map(many.map((h) => [h.id + '-a', { warned: now - 40 * DAY }]));
  const p = dataPlan([owner, ...many], new Map([...marks, ['o', { warned: now - 40 * DAY }]]), now);
  assert.ok(!ids(p.remove).includes('own') && !ids(p.warn).includes('own'));
  assert.equal(p.remove.length, 5);
});

test('the emails: a kind reminder with a way out; a warning with the date and the way to keep it', () => {
  const n = nudgeMail({ name: 'דנה', link: 'https://app.example/app', unsub: 'https://app.example/unsubscribe?u=1' });
  assert.match(n.text, /3 חודשים/);
  assert.match(n.html, /unsubscribe\?u=1/);
  const w = dataWarningMail({ name: '<b>', date: '2.1.2027', link: 'https://app.example/app' });
  assert.match(w.subject, /2\.1\.2027/);
  assert.match(w.text, /פעם אחת/);
  assert.match(w.text, /להוריד עותק/);
  assert.ok(!w.html.includes('<b><') && w.html.includes('&lt;b&gt;'));
});

test('the nightly route: reminders skip "no emails", warnings never do, and a dry run changes nothing', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../budget-ai-server.js', import.meta.url), 'utf8');
  const route = src.slice(src.indexOf("app.post('/api/cron/cleanup'"), src.indexOf("app.post('/api/cron/cleanup'") + 9000);
  assert.match(route, /checkCronSecret/);
  assert.match(route, /cleanup\.dataPlan\(/);
  assert.match(route, /if \(m\.quiet \|\| !m\.email/);
  const warnLoop = route.slice(route.indexOf('for (const h of data.warn)'), route.indexOf('for (const h of data.remove)'));
  assert.ok(warnLoop.length > 0 && !/quiet/.test(warnLoop.replace(/\/\/.*$/gm, '')));
  // the dry run returns before any email, mark or deletion
  assert.ok(route.indexOf('if (dry) return') < route.indexOf('sendMailWithFallback'));
  assert.ok(route.indexOf('if (dry) return') < route.indexOf('deleteAccount'));
});

// The owner's weekly summary: the week's bounds, the counts, and the email. Made-up data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { weekOf, weekStats, weeklyMail } = createRequire(import.meta.url)('../server/weekly.js');

// Saturday 5.12.2026, 23:45 in Israel (21:45 UTC).
const SAT = Date.UTC(2026, 11, 5, 21, 45);

test('the week runs Sunday to Saturday in Israel, and the one before it', () => {
  const w = weekOf(SAT);
  assert.deepEqual([w.from, w.to, w.prevFrom, w.prevTo], ['2026-11-29', '2026-12-05', '2026-11-22', '2026-11-28']);
  // Saturday 23:30 UTC is already Sunday in Israel: a new week.
  assert.equal(weekOf(Date.UTC(2026, 11, 5, 23, 30)).from, '2026-12-06');
});

test('counts this week and last, without the owner', () => {
  const at = (d) => d + 'T10:00:00Z';
  const rows = {
    users: [{ id: 'a', created_at: at('2026-12-01') }, { id: 'b', created_at: at('2026-12-02') }, { id: 'c', created_at: at('2026-11-25') }, { id: 'own', created_at: at('2026-12-01') }],
    events: [{ user_id: 'a', household_id: 'h1', at: at('2026-12-01') }, { user_id: 'b', household_id: 'h2', at: at('2026-12-03') }, { user_id: 'a', household_id: 'h1', at: at('2026-12-04') },
      { user_id: 'c', household_id: 'h3', at: at('2026-11-24') }, { user_id: 'own', household_id: 'h9', at: at('2026-12-02') }],
    minutes: [{ user_id: 'a', day: '2026-12-01', minutes: 50 }, { user_id: 'b', day: '2026-12-02', minutes: 40 }, { user_id: 'c', day: '2026-11-23', minutes: 30 }, { user_id: 'own', day: '2026-12-01', minutes: 500 }],
    imports: [{ created_by: 'a', created_at: at('2026-12-01') }, { created_by: 'own', created_at: at('2026-12-01') }],
    questions: [{ author_id: 'a', created_at: at('2026-12-01') }, { author_id: 'b', created_at: at('2026-11-28') }],
    feedback: [{ user_id: 'a', created_at: at('2026-12-01'), last_at: at('2026-12-02'), last_by: 'owner' }, { user_id: 'c', created_at: at('2026-11-20'), last_at: at('2026-11-26'), last_by: 'owner' }],
    errors: [{ user_id: 'a', at: at('2026-12-01') }, { user_id: 'a', at: at('2026-11-23') }, { user_id: 'a', at: at('2026-11-24') }]
  };
  const s = weekStats(rows, weekOf(SAT), ['own']);
  assert.deepEqual(s.now, { signups: 2, activeHomes: 2, minutes: 90, uploads: 1, questions: 1, newRequests: 1, answered: 1, errors: 1 });
  assert.deepEqual(s.prev, { signups: 1, activeHomes: 1, minutes: 30, uploads: 0, questions: 1, newRequests: 0, answered: 1, errors: 2 });
});

const stats = { now: { signups: 3, activeHomes: 12, minutes: 410, uploads: 7, questions: 25, newRequests: 2, answered: 2, errors: 1 },
  prev: { signups: 1, activeHomes: 10, minutes: 300, uploads: 9, questions: 25, newRequests: 1, answered: 0, errors: 4 } };

test('the email: every section, changes against last week, the database bar, the jobs', () => {
  const m = weeklyMail({ stats, week: weekOf(SAT), health: { db_bytes: 222 * 1024 * 1024, cron_failed: [] }, waiting: 1, heavyAi: 0, link: 'https://app.example/app/', origin: 'https://app.example' });
  assert.match(m.subject, /12 בתים פעילים, 3 נרשמו/);
  for (const t of ['משתמשים', 'שימוש', 'פניות', 'בריאות המערכת', 'כל משימות הלילה עברו', '▲ 2 משבוע שעבר', '▼ 2 משבוע שעבר', 'כמו בשבוע שעבר', '29.11.26 עד 5.12.26']) assert.ok(m.html.includes(t), t);
  assert.match(m.text, /שגיאות באפליקציה: 1 \(שבוע שעבר: 4\)/);
  assert.match(m.text, /המסד: 222MB מתוך 500MB \(44%\)/);
  // fewer errors is good news: green
  assert.match(m.html, /color:#1A6A42">\(▼ 3 משבוע שעבר\)/);
});

test('failed jobs and a missing database size are said plainly, and names are escaped', () => {
  const m = weeklyMail({ stats, week: weekOf(SAT), health: { db_bytes: 450 * 1024 * 1024, cron_failed: [{ job: '<prices>', n: 2 }] }, link: 'x', origin: 'y' });
  assert.match(m.html, /משימות לילה שנכשלו: &lt;prices&gt; \(2\)/);
  assert.match(m.html, /90%/);
  const none = weeklyMail({ stats, week: weekOf(SAT), health: null, link: 'x', origin: 'y' });
  assert.match(none.html, /לא הצלחנו לקרוא/);
});

test('the server sends it on Saturday night with the daily one, and owner_health is for the server only', () => {
  const src = readFileSync(new URL('../budget-ai-server.js', import.meta.url), 'utf8');
  const route = src.slice(src.indexOf("app.post('/api/admin/daily/run'"), src.indexOf("app.post('/api/admin/daily/run'") + 3000);
  assert.match(route, /getUTCDay\(\) === 6/);
  assert.match(route, /sendWeekly\(/);
  const sql = readFileSync(new URL('../supabase/migrations/20261204120000_owner_health.sql', import.meta.url), 'utf8');
  assert.match(sql, /revoke all on function public\.owner_health\(\) from public, anon, authenticated;/);
  assert.ok(!/grant /i.test(sql));
});

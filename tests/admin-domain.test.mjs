import { test } from 'node:test';
import assert from 'node:assert/strict';
import { greeting, ago, areas, record, waiting, night, span, tileOrder, swap, streak, insight } from '../public/app/src/domain/admin.js';

test('the greeting fits the hour and the date is written in Hebrew', () => {
  assert.deepEqual(greeting(new Date(2026, 10, 9, 8, 0)), { hello: 'בוקר טוב', date: 'יום שני, 9 בנובמבר' });
  assert.equal(greeting(new Date(2026, 10, 9, 19, 0)).hello, 'ערב טוב');
  assert.equal(greeting(new Date(2026, 10, 9, 23, 30)).hello, 'לילה טוב');
});

test('how long ago, in plain words', () => {
  const now = new Date('2026-03-10T12:00:00Z');
  assert.equal(ago('2026-03-10T11:59:50Z', now), 'עכשיו');
  assert.equal(ago('2026-03-10T11:45:00Z', now), 'לפני 15 דק׳');
  assert.equal(ago('2026-03-10T10:00:00Z', now), 'לפני שעתיים');
  assert.equal(ago('2026-03-09T08:00:00Z', now), 'אתמול');
});

test('actions are grouped by part of the app, biggest first, without app openings', () => {
  const a = areas([{ name: 'app_open', count: 500 }, { name: 'tx_add', count: 30 }, { name: 'import_done', count: 10 }, { name: 'advisor_ask', count: 40 }, { name: 'shop_add', count: 20 }, { name: 'weird', count: 0 }]);
  assert.deepEqual(a.map((x) => x.key).sort(), ['advisor', 'money', 'shop']);
  assert.equal(a[2].key, 'shop');
  assert.equal(a.reduce((s, x) => s + x.n, 0), 100);
  assert.equal(a.find((x) => x.key === 'shop').pct, 20);
  assert.deepEqual(areas([]), []);
});

test('a record: the busiest day of the month first, otherwise of two weeks', () => {
  const days = (arr) => arr.map((active, i) => ({ day: 'd' + i, active }));
  assert.deepEqual(record(days([...Array(29).fill(3), 9])), { today: 9, span: 'month' });
  assert.deepEqual(record(days([12, ...Array(28).fill(3), 9])), { today: 9, span: 'twoWeeks' });
  assert.equal(record(days([...Array(29).fill(3), 3])), null);
  assert.equal(record(days([1, 2, 3])), null);
});

test('main screen: requests that wait for the owner are open, not archived, and the person wrote last', () => {
  const w = waiting([
    { id: 'a', last_by: 'user', closed: false, archived: false, last_at: '2026-12-01T08:00:00Z' },
    { id: 'b', last_by: 'owner', closed: false, archived: false, last_at: '2026-12-01T09:00:00Z' },
    { id: 'c', last_by: 'user', closed: true, archived: false, last_at: '2026-12-01T09:00:00Z' },
    { id: 'd', last_by: 'user', closed: false, archived: true, last_at: '2026-12-01T09:00:00Z' },
    { id: 'e', last_by: 'user', closed: false, archived: false, last_at: '2026-12-01T10:00:00Z' }
  ]);
  assert.deepEqual(w.map((f) => f.id), ['e', 'a']);
  assert.deepEqual(waiting(null), []);
});

test('main screen: the night load in a few words', () => {
  const now = new Date('2026-12-01T10:00:00Z');
  const run = (chains, error = null) => ({ mainChains: 8, lastRun: { ended_at: '2026-12-01T02:00:00Z', added: 900, error, chains } });
  const ok = night(run([{ key: 'a', name: 'א', count: 5 }, { key: 'b', name: 'ב', count: 3 }]), now);
  assert.deepEqual(ok, { status: 'ok', ok: 2, total: 2, failed: [], added: 900, hours: 8 });
  const part = night(run([{ key: 'a', name: 'א', count: 5 }, { key: 'b', name: 'ב', count: 0, error: 'timeout' }]), now);
  assert.equal(part.status, 'partial');
  assert.deepEqual(part.failed, ['ב']);
  assert.equal(night(run([], 'boom'), now).status, 'failed');
  assert.equal(night({ running: true, parts: 8, chainsDone: [{ count: 4 }] }, now).status, 'running');
  assert.equal(night({ mainChains: 8 }, now).status, 'none');
  assert.equal(night(null), null);
});

test('main screen: today or this week, from the same numbers', () => {
  const s = { active: { day: 4, week: 9 }, funnel: { byDay: { '2026-11-30': 2, '2026-12-01': 1 } },
    daily: [{ day: '2026-11-30', active: 6, cost: 0.2 }, { day: '2026-12-01', active: 4, cost: 0.1 }] };
  assert.deepEqual(span(s, 'day'), { active: 4, signups: 1, cost: '$0.10', diff: -2, series: [6, 4] });
  const w = span(s, 'week');
  assert.equal(w.active, 9);
  assert.equal(w.signups, 3);
  assert.equal(w.cost, '$0.30');
  assert.equal(w.diff, null);
});

test('main screen: the saved tile order keeps new tiles and drops old ones; two tiles swap', () => {
  assert.deepEqual(tileOrder(['c', 'a', 'gone', 'a'], ['a', 'b', 'c']), ['c', 'a', 'b']);
  assert.deepEqual(tileOrder(null, ['a', 'b']), ['a', 'b']);
  assert.deepEqual(swap(['a', 'b', 'c'], 'a', 'c'), ['c', 'b', 'a']);
  assert.deepEqual(swap(['a', 'b'], 'a', 'x'), ['a', 'b']);
});

test('a request set aside until tomorrow does not wait', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  const items = [{ id: 'a', last_by: 'user', last_at: '2026-12-02T08:00:00Z' }, { id: 'b', last_by: 'user', last_at: '2026-12-02T09:00:00Z' }];
  assert.deepEqual(waiting(items, { a: { until: '2026-12-03', at: '2026-12-02T09:30:00Z' } }, now).map((x) => x.id), ['b']);
  assert.deepEqual(waiting(items).map((x) => x.id), ['b', 'a']);
});

test('a new tile goes next to the one it follows by default, not to the end', () => {
  assert.deepEqual(tileOrder(['inbox', 'activity', 'prices'], ['activity', 'insight', 'inbox', 'streak', 'prices']), ['inbox', 'streak', 'activity', 'insight', 'prices']);
  assert.deepEqual(tileOrder(['b'], ['new', 'b']), ['new', 'b']);
});

test('the streak: days in a row that ended with every request answered (Israel day)', () => {
  const now = new Date('2026-12-02T10:00:00Z'); // Wednesday
  const m = (author, at) => ({ author, created_at: at });
  const items = [{ id: 'a', closed: false, archived: false, messages: [
    m('user', '2026-11-28T09:00:00Z'), m('owner', '2026-11-28T15:00:00Z'),
    m('user', '2026-11-30T09:00:00Z'), m('owner', '2026-12-01T08:00:00Z'),
    m('user', '2026-12-02T08:00:00Z')] }];
  const st = streak(items, now);
  assert.equal(st.days, 1, 'yesterday only: Monday waited overnight');
  assert.equal(st.today, 'open');
  assert.deepEqual(st.week.map((d) => d.status), ['ok', 'miss', 'ok', 'open', 'next', 'next', 'next']);
  // Answered today: today counts too.
  const done = [{ ...items[0], messages: [...items[0].messages, m('owner', '2026-12-02T09:00:00Z')] }];
  assert.equal(streak(done, now).days, 2);
  assert.equal(streak(done, now).today, 'ok');
  // An answer after midnight (Israel) misses the day before.
  const late = [{ id: 'b', closed: false, archived: false, messages: [m('user', '2026-12-01T20:00:00Z'), m('owner', '2026-12-01T22:30:00Z')] }];
  assert.equal(streak(late, now).week[2].status, 'miss');
  // Archived or closed never wait: the streak runs from the first request.
  assert.equal(streak([{ ...items[0], archived: true }], now).days, 5);
  assert.equal(streak([], now).days, 1);
});

test('the insight: yesterday against the two weeks before, the biggest real change, else an ordinary day', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  const day = (b) => new Date(Date.parse('2026-12-02T12:00:00Z') - b * 86400000).toISOString().slice(0, 10);
  const daily = (y) => Array.from({ length: 30 }, (_, i) => ({ day: day(29 - i), active: i === 28 ? y : 10 }));
  assert.equal(insight(null), null);
  const down = insight({ daily: daily(4), funnel: { byDay: {} }, usage: { byDay: [] } }, now);
  assert.equal(down.text, 'אתמול היו 4 פעילים, 60% פחות מהרגיל (בדרך כלל 10).');
  assert.equal(down.tone, 'down');
  assert.match(down.ask, /^למה אתמול היו פחות פעילים/);
  const calm = insight({ daily: daily(11), funnel: { byDay: {} }, usage: { byDay: [] } }, now);
  assert.equal(calm.tone, 'calm');
  assert.equal(calm.text, 'אתמול היה יום רגיל: 11 פעילים, כמו בדרך כלל.');
  // Sign-ups when there usually are none.
  const signups = insight({ daily: daily(10), funnel: { byDay: { [day(1)]: 3 } }, usage: { byDay: [] } }, now);
  assert.equal(signups.text, 'אתמול נרשמו 3 חדשים, ובדרך כלל אין בכלל.');
  // Time in the app, only from real (not estimated) days.
  const use = (y, est) => Array.from({ length: 30 }, (_, i) => ({ day: day(29 - i), minutes: i === 28 ? y : 60, estimate: est }));
  assert.equal(insight({ daily: daily(10), funnel: { byDay: {} }, usage: { byDay: use(150, false) } }, now).text, 'אתמול היו באפליקציה 2:30 שע׳ בסך הכול, 150% יותר מהרגיל (בדרך כלל 1:00 שע׳).');
  assert.equal(insight({ daily: daily(10), funnel: { byDay: {} }, usage: { byDay: use(150, true) } }, now).tone, 'calm');
});

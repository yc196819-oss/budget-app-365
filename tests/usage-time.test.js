const test = require('node:test');
const assert = require('node:assert/strict');
const { usageMeter, estimateMinutes, usage } = require('../server/ops.js');

test('time in the app: one minute a minute per person, by Israel day, handed over once', () => {
  const m = usageMeter();
  assert.equal(m.count('u1', new Date('2026-12-01T10:00:05Z')), true);
  assert.equal(m.count('u1', new Date('2026-12-01T10:00:55Z')), false, 'a second beat in the same minute');
  assert.equal(m.count('u1', new Date('2026-12-01T10:01:02Z')), true);
  assert.equal(m.count('u2', new Date('2026-12-01T22:30:00Z')), true, '00:30 in Israel: the next day');
  assert.equal(m.count(null), false, 'visitors who are not signed in are not counted');
  assert.deepEqual(m.pending(), [{ user_id: 'u1', day: '2026-12-01', minutes: 2 }, { user_id: 'u2', day: '2026-12-02', minutes: 1 }]);
  const rows = m.drain();
  assert.equal(rows.length, 2);
  assert.deepEqual(m.drain(), []);
  m.putBack(rows);
  assert.equal(m.drain().length, 2, 'a failed save keeps them');
});

test('time in the app: before saving started, an estimate from actions (visits 15 minutes apart)', () => {
  const est = estimateMinutes([
    { user_id: 'u1', at: '2026-11-20T08:00:00Z' }, { user_id: 'u1', at: '2026-11-20T08:09:00Z' },
    { user_id: 'u1', at: '2026-11-20T12:00:00Z' }, { user_id: null, at: '2026-11-20T08:00:00Z' }
  ]);
  assert.deepEqual([...est], [['u1|2026-11-20', 11]]);
});

test('time in the app: saved days are real, earlier days estimated, the owner left out', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const r = usage({
    now, days: 3, exclude: ['owner'],
    rows: [{ user_id: 'u1', day: '2026-12-01', minutes: 7 }, { user_id: 'u2', day: '2026-12-01', minutes: 3 }, { user_id: 'owner', day: '2026-12-01', minutes: 50 }],
    events: [{ user_id: 'u1', at: '2026-11-30T08:00:00Z' }, { user_id: 'u1', at: '2026-11-30T08:04:00Z' }, { user_id: 'u1', at: '2026-12-01T08:00:00Z' }, { user_id: 'owner', at: '2026-11-30T08:00:00Z' }]
  });
  assert.equal(r.since, '2026-12-01');
  assert.deepEqual(r.byDay, [
    { day: '2026-11-29', minutes: 0, people: 0, estimate: true },
    { day: '2026-11-30', minutes: 5, people: 1, estimate: true },
    { day: '2026-12-01', minutes: 10, people: 2, estimate: false }
  ]);
  assert.equal(r.byUser.get('u1'), 12);
  assert.equal(r.byUser.has('owner'), false);
});

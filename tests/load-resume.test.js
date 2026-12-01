const { test } = require('node:test');
const assert = require('node:assert/strict');
const r = require('../server/loadResume');

const T0 = Date.parse('2026-11-28T01:30:00Z');
const min = 60000;

test('the running note is read back, with how many restarts', () => {
  assert.deepEqual(r.readMark(r.runningMark(0, T0)), { resumes: 0, at: T0 });
  assert.deepEqual(r.readMark(r.runningMark(2, T0 + min)), { resumes: 2, at: T0 + min });
  assert.equal(r.readMark(null), null);
  assert.equal(r.readMark('HTTP 500'), null);
  assert.equal(r.readMark('לא הסתיימה · not a date'), null);
});

test('a load stopped by a restart is picked up; a finished one is not', () => {
  const stopped = { id: 7, started_at: new Date(T0).toISOString(), ended_at: null, error: r.runningMark(0, T0 + 2 * min) };
  assert.deepEqual(r.resumePlan(stopped, T0 + 10 * min), { act: 'resume', resumes: 1 });
  // Finished, or an old record written only at the end: nothing to do.
  assert.deepEqual(r.resumePlan({ ...stopped, ended_at: new Date(T0 + 99 * min).toISOString(), error: null }, T0 + 100 * min), { act: 'none' });
  assert.deepEqual(r.resumePlan({ ...stopped, error: 'save: boom' }, T0 + 10 * min), { act: 'none' });
  assert.deepEqual(r.resumePlan(null), { act: 'none' });
});

test('still alive (the old server in a deploy): wait, do not run it twice', () => {
  const alive = { started_at: new Date(T0).toISOString(), ended_at: null, error: r.runningMark(0, T0 + 9 * min) };
  assert.deepEqual(r.resumePlan(alive, T0 + 10 * min), { act: 'wait' });
  assert.equal(r.resumePlan(alive, T0 + 9 * min + r.STALE_MS).act, 'resume');
});

test('too old, or restarted again and again: closed, not picked up', () => {
  const old = { started_at: new Date(T0).toISOString(), ended_at: null, error: r.runningMark(0, T0) };
  assert.equal(r.resumePlan(old, T0 + 11 * 3600000).act, 'close');
  const looping = { ...old, error: r.runningMark(r.MAX_RESUMES, T0 + min) };
  const p = r.resumePlan(looping, T0 + 30 * min);
  assert.equal(p.act, 'close');
  assert.match(p.error, /^נעצרה באמצע/);
});

test('the next chains: done ones skipped, a missing online shop read alone', () => {
  const keys = ['a', 'b', 'c', 'd'];
  const online = { b: ['9'], d: ['5'] };
  const done = [{ key: 'a', count: 10 }, { key: 'b', count: 20 }];
  assert.deepEqual(r.pendingSteps(keys, done, online), [
    { key: 'b', chain: false, online: true },
    { key: 'c', chain: true, online: false },
    { key: 'd', chain: true, online: true }
  ]);
  assert.deepEqual(r.pendingSteps(keys, [...done, { key: 'b-online' }, { key: 'c' }, { key: 'd' }, { key: 'd-online' }], online), []);
  assert.equal(r.pendingSteps(keys, [], online).length, 4);
});

test('prices saved so far: chains without an error, online shops not counted twice', () => {
  assert.equal(r.addedOf([{ key: 'a', count: 100 }, { key: 'b', count: 50, error: 'HTTP 500' }, { key: 'a-online', count: 30, online: true }, null]), 100);
  assert.equal(r.addedOf(null), 0);
});

// Before/after: a night of 26 chains, the server restarted after chain 6
// (as on 2026-11-28, 01:32). Before: nothing went on, 20 chains were never
// read. After: the 20 left are read from where it stopped.
test('measurement: a load stopped after 6 of 26 chains goes on with the 20 left', () => {
  const keys = Array.from({ length: 26 }, (_, i) => 'c' + i);
  const done = keys.slice(0, 6).map((key) => ({ key, count: 5000 }));
  const run = { id: 1, started_at: new Date(T0).toISOString(), ended_at: null, error: r.runningMark(0, T0 + 2 * min), chains: done };
  const plan = r.resumePlan(run, T0 + 8 * min);
  assert.equal(plan.act, 'resume');
  const left = r.pendingSteps(keys, run.chains, {});
  assert.equal(left.length, 20);
  assert.equal(left[0].key, 'c6');
  assert.equal(r.addedOf(run.chains), 30000);
});

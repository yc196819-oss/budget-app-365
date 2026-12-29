import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { withDays, isLastTry, reportLines, markReported, staleLists } = require('../server/loadReport.js');

const fail = (key, error = 'no files (גם בבוקר)') => ({ key, count: 0, error });

test('failures are written down only at the day\'s last try (11:30 UTC)', () => {
  assert.equal(isLastTry(new Date('2026-12-22T05:20:00Z')), false);
  assert.equal(isLastTry(new Date('2026-12-22T08:30:00Z')), false);
  assert.equal(isLastTry(new Date('2026-12-22T11:30:00Z')), true);
});

test('one line per chain, with everything it is missing and why', () => {
  const lines = reportLines([
    { key: 'a', count: 10, error: null, dealsError: 'fetch failed (ECONNRESET)' },
    { key: 'branch:a/48', branch: true, chain: 'a', store_id: '48', error: 'login refused (גם בבוקר)' },
    { key: 'b', count: 5, error: null, deals: 3 },
    { key: 'b-online', online: true, error: 'no file for branch' },
    { key: 'c-online', online: true, error: null, dealsError: 'no file for branch' }
  ], ['a', 'b']);
  assert.deepEqual(lines, ['prices: a not read all day: deals (fetch failed (ECONNRESET)), branch 48 (login refused)']);
});

test('the shared site down is one line, and other chains keep their own', () => {
  const lines = reportLines([fail('a'), fail('b'), fail('c', 'fetch failed'), fail('d'), fail('e', 'login refused'), fail('z', 'HTTP 403 z.example')], ['a', 'b', 'c', 'd', 'e']);
  assert.equal(lines.length, 3);
  assert.equal(lines[0], 'prices: the shared site failed all day for 4 chains (no files; fetch failed): a, b, c, d');
  // Its own line: a login to fix is not hidden behind the site's.
  assert.equal(lines[1], 'prices: e not read all day: prices (login refused)');
  assert.equal(lines[2], 'prices: z not read all day: prices (HTTP 403 z.example)');
});

test('a failure is written once', () => {
  const chains = markReported([fail('a'), { key: 'b', count: 5, error: null }]);
  assert.deepEqual(reportLines(chains, []), []);
  assert.equal(chains[1].reported, undefined);
  assert.deepEqual(reportLines(null), []);
});

test('a branch list is a failure only after a week without one', () => {
  const now = Date.parse('2026-12-22T11:30:00Z');
  const rows = [
    { chain: 'a', seen_at: '2026-12-19T03:00:00Z' },
    { chain: 'b', seen_at: '2026-12-14T03:00:00Z' }, { chain: 'b', seen_at: '2026-11-14T03:00:00Z' }
  ];
  assert.deepEqual(staleLists(rows, ['a', 'b', 'never'], { now }), ['b', 'never']);
  assert.deepEqual(staleLists(rows, ['a', 'b'], { now, days: 1 }), ['a', 'b']);
  // Said on the 7th day and the 14th, not on the days between.
  const on = (day) => staleLists(rows, ['b'], { now: Date.parse('2026-12-' + day + 'T11:30:00Z'), weekly: true });
  assert.deepEqual(['20', '21', '22', '27', '28'].map((d) => on(d).length), [0, 1, 0, 0, 1]);
});

test('a failure that goes on is said on its first day and once a week, and again after it was fixed', () => {
  let before = null;
  const said = [];
  for (let day = 1; day <= 16; day++) {
    const today = withDays([day === 10 ? { key: 'a', count: 5, error: null } : fail('a', 'login refused')], before);
    if (reportLines(today).length) said.push(day);
    before = markReported(today);
  }
  assert.deepEqual(said, [1, 8, 11]);
});

test('deals that fail today are new, also when the prices failed yesterday', () => {
  const today = withDays([{ key: 'a', count: 5, error: null, dealsError: 'fetch failed' }], [{ ...fail('a'), failDays: 3 }]);
  assert.equal(today[0].failDays, 1);
  assert.equal(reportLines(today).length, 1);
});

test('refused logins and files not published are not "the site is down"', () => {
  const keys = ['a', 'b', 'c', 'd'];
  const lines = reportLines([
    ...['a', 'b', 'c'].map((key) => ({ key, error: 'login refused' })),
    { key: 'd', error: null, dealsError: 'no file for branch' }
  ], keys);
  assert.equal(lines.length, 4);
  assert.match(lines[0], /a not read all day: prices \(login refused\)/);
});

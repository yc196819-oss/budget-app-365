import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { retryLater, branchEntry, branchRetry, afterBranchRetry } = require('../server/prices.js');

const chainA = { key: 'chain-a', name: 'רשת א' };
const chainB = { key: 'chain-b', name: 'רשת ב' };

// Some chains' sites do not answer at night and do by day. A branch near a
// family whose prices could not be read is kept in the night's record, so the
// morning try reads it again and the owner sees it.
test('a branch that could not be read at night is recorded with its chain and number', () => {
  const e = branchEntry(chainA, 48, 'fetch failed');
  assert.deepEqual(e, { key: 'branch:chain-a/48', branch: true, chain: 'chain-a', store_id: '48', name: 'רשת א (סניף 48)', count: 0, error: 'fetch failed' });
});

test('the morning try reads failed branches again, not as chains, and not a site that refused us', () => {
  const night = [
    { key: 'chain-a', count: 5000, error: null },
    { key: 'chain-b', count: 0, error: 'fetch failed' },
    branchEntry(chainA, 48, 'fetch failed'),
    branchEntry(chainB, 28, 'HTTP 403 example.co.il'),
    branchEntry(chainB, 7, 'save: duplicate key')
  ];
  assert.deepEqual(retryLater(night), ['chain-b']);
  assert.deepEqual(branchRetry(night), [{ chain: 'chain-a', store_id: '48' }, { chain: 'chain-b', store_id: '7' }]);
  assert.deepEqual(branchRetry([{ key: 'chain-a', error: 'x' }]), []);
  assert.deepEqual(branchRetry(null), []);
});

test('after the morning try a branch read now is fine, one that failed again says so', () => {
  const night = [{ key: 'chain-a', count: 5000, error: null }, branchEntry(chainA, 48, 'fetch failed'), branchEntry(chainB, 28, 'fetch failed')];
  const tried = branchRetry(night);
  const after = afterBranchRetry(night, tried, [branchEntry(chainB, 28, 'fetch failed (ETIMEDOUT)')]);
  assert.equal(after[0], night[0]);
  assert.equal(after[1].error, null);
  assert.equal(after[1].retriedMorning, true);
  assert.equal(after[2].error, 'fetch failed (ETIMEDOUT) (גם בבוקר)');
  // The try did not run (another branch load was running): nothing changes.
  assert.equal(afterBranchRetry(night, tried, null), night);
});

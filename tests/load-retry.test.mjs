import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { rememberingLookup, retryParts, why, sturdyFetch, dealsRetry, onlineRetry, noteChainFailed, bare } = require('../server/loadRetry.js');

const dropped = () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
const quick = { sleep: async () => {} };

test('a failure says its reason, once', () => {
  assert.equal(why(dropped()), 'fetch failed (ECONNRESET)');
  assert.equal(why(new Error('login refused')), 'login refused');
  assert.equal(why(null), 'failed');
});

test('a dropped connection is asked again; an answer, also a refusal, is not', async () => {
  let n = 0;
  const twice = sturdyFetch(async (url, opts) => { n++; if (n < 3) throw dropped(); return { url, opts }; }, quick);
  assert.deepEqual(await twice('u', { a: 1 }), { url: 'u', opts: { a: 1 } });
  assert.equal(n, 3);
  n = 0;
  const never = sturdyFetch(async () => { n++; throw dropped(); }, quick);
  await assert.rejects(never('u'), /fetch failed/);
  assert.equal(n, 3);
  n = 0;
  const refused = sturdyFetch(async () => { n++; return { status: 403 }; }, quick);
  assert.equal((await refused('u')).status, 403);
  assert.equal(n, 1);
});

test('a site that took long to fail is left to the later tries', async () => {
  let n = 0, t = 0;
  const slow = sturdyFetch(async () => { n++; t += 30000; throw dropped(); }, { ...quick, now: () => t });
  await assert.rejects(slow('u'));
  assert.equal(n, 1);
});

test('deals that failed are read again, unless they never can be', () => {
  const done = [
    { key: 'a', error: null, deals: 10, storeId: '1' },
    { key: 'b', error: null, deals: null, dealsError: 'fetch failed (ECONNRESET)', storeId: '2' },
    { key: 'c', error: null, deals: null, dealsError: 'file too big (over 80 MB unpacked)', storeId: '3' },
    { key: 'd', error: 'no files', deals: null },
    { key: 'e', error: null, deals: null, dealsError: 'fetch failed', storeId: null },
    { key: 'f-online', error: null, online: true, deals: null, dealsError: 'fetch failed', storeId: '6' },
    // An online shop with no deals file of its own is not a failure.
    { key: 'g-online', error: null, online: true, deals: null, dealsError: 'no file for branch', storeId: '7' }
  ];
  assert.deepEqual(dealsRetry(done).map((c) => c.key), ['b', 'f-online']);
  assert.deepEqual(dealsRetry(null), []);
});

test('an online shop is read again; a delivery point with no file of its own is not', () => {
  const online = (key, error) => ({ key, online: true, count: 0, error });
  const done = [
    online('a-online', 'fetch failed'),
    online('b-online', 'no file for branch'),
    online('c-online', 'HTTP 403 x'),
    // Its chain had no files either: the site was empty, not this shop.
    noteChainFailed(online('d-online', 'no file for branch'), { key: 'd', error: 'no files' }),
    noteChainFailed(online('e-online', 'no file for branch'), { key: 'e', error: null }),
    online('f-online', null)
  ];
  assert.deepEqual(onlineRetry(done).map((c) => c.key), ['a-online', 'd-online']);
});

test('the retry note comes off and the reason stays', () => {
  assert.equal(bare('fetch failed (ECONNRESET) (גם בניסיון השני והשלישי)'), 'fetch failed (ECONNRESET)');
  assert.equal(bare('no files (גם בבוקר)'), 'no files');
});

test('lost parts are read again and the record is updated; what fails again keeps its reason', async () => {
  const done = [
    { key: 'a', name: 'רשת א', count: 5, error: null, deals: null, dealsError: 'fetch failed', storeId: '1' },
    { key: 'a-online', online: true, count: 0, error: 'fetch failed' },
    { key: 'b', count: 7, error: null, deals: null, dealsError: 'fetch failed', storeId: '2' },
    { key: 'c', count: 9, error: null, deals: 3, storeId: '3' }
  ];
  const kept = [];
  const out = await retryParts(done, {
    // The shop's prices are read now, its deals are not: tried once more.
    loadOnline: async () => ({ key: 'a-online', online: true, count: 400, error: null, deals: null, dealsError: 'fetch failed', storeId: '9' }),
    loadDeals: async (c) => (c.key === 'b' ? { deals: null, dealsError: 'login refused', storeId: '2' } : { deals: 12, storeId: c.storeId }),
    onEach: async (list) => { kept.push(list.length); }
  });
  assert.deepEqual(out[0], { key: 'a', name: 'רשת א', count: 5, error: null, deals: 12, storeId: '1' });
  assert.equal(out[1].count, 400);
  assert.equal(out[1].deals, 12);
  assert.equal(out[1].dealsError, undefined);
  assert.equal(out[2].dealsError, 'login refused');
  assert.equal(out[3], done[3]);
  assert.deepEqual(kept, [4, 4, 4, 4]);
  // The night's own record is not changed in place.
  assert.equal(done[0].deals, null);
});

test('when the name lookup fails for a moment, the last address that worked is used', () => {
  let fail = null, t = 0;
  const look = rememberingLookup((host, options, cb) => (fail ? cb(Object.assign(new Error('x'), { code: fail })) : cb(null, [{ address: '192.0.2.1', family: 4 }])), { now: () => t });
  const ask = (host) => { let r; look(host, { all: true }, (err, found) => { r = err ? err.code : found[0].address; }); return r; };
  fail = 'EAI_AGAIN';
  assert.equal(ask('a.example'), 'EAI_AGAIN', 'nothing known yet');
  fail = null;
  assert.equal(ask('a.example'), '192.0.2.1');
  fail = 'EAI_AGAIN';
  assert.equal(ask('a.example'), '192.0.2.1');
  assert.equal(ask('b.example'), 'EAI_AGAIN', 'another name is not guessed');
  fail = 'ENOTFOUND';
  assert.equal(ask('a.example'), 'ENOTFOUND', 'a name that is gone is gone');
  fail = 'EAI_AGAIN'; t = 2 * 86400000;
  assert.equal(ask('a.example'), 'EAI_AGAIN', 'too old');
});

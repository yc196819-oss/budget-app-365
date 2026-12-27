// The shared price site (Cerberus) renamed its closed files "...gz.locked"
// over Shabbat (2026-12-20); at night only those were there and 12 chains
// loaded 0 products with no error, so nothing tried them again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';
const require = createRequire(import.meta.url);
const { locked, cerberus } = require('../server/pricefiles.js');

const xml = (n) => '<root><Items>' + Array.from({ length: n }, (_, i) => `<Item><ItemCode>72900000000${10 + i}</ItemCode><ItemName>מוצר ${i}</ItemName><ItemPrice>${5 + i}.90</ItemPrice><Quantity>1</Quantity><UnitQty>יחידה</UnitQty></Item>`).join('') + '</Items></root>';
// A made-up site: login, the file list, the files.
function site(files) {
  const res = (body, { status = 200, headers = {} } = {}) => ({ ok: status < 400, status, headers: { get: (k) => headers[k.toLowerCase()] || null, getSetCookie: () => ['s=1; path=/'] }, text: async () => String(body), json: async () => body, arrayBuffer: async () => body });
  const asked = [];
  const fetchFn = async (url) => {
    const path = new URL(url).pathname;
    if (path === '/login' || path === '/file') return res('<meta name="csrftoken" content="t">');
    if (path === '/login/user') return res('', { status: 302, headers: { location: '/file' } });
    if (path === '/file/json/dir') return res({ aaData: files.map((f) => ({ fname: f.name, size: f.size, time: '2026-12-20 04:00:00' })) });
    const name = decodeURIComponent(path.replace(/^\/file\/d\//, ''));
    asked.push(name);
    const f = files.find((x) => x.name === name);
    return res(f.body);
  };
  return { fetchFn, asked };
}
const chain = { key: 'test-chain', name: 'רשת', user: 'x' };

test('a closed file is never taken', async () => {
  assert.equal(locked('PriceFull7290000000001-001-014-20261219-180020.gz.locked'), true);
  assert.equal(locked('PriceFull7290000000001-001-044-20261220-060006.gz'), false);
  const s = site([
    { name: 'PriceFull7290000000001-001-014-20261219-180020.gz.locked', size: 9000, body: Buffer.from('RNSM....') },
    { name: 'PriceFull7290000000001-001-044-20261220-060006.gz', size: 100, body: zlib.gzipSync(xml(3)) }
  ]);
  const rows = await cerberus(s.fetchFn, chain);
  assert.equal(rows.length, 3);
  assert.deepEqual(s.asked, ['PriceFull7290000000001-001-044-20261220-060006.gz']);
});

test('only closed files: "no files", so the chain is tried again later', async () => {
  const s = site([{ name: 'PriceFull7290000000001-001-014-20261219-180020.gz.locked', size: 9000, body: Buffer.from('RNSM....') }]);
  await assert.rejects(cerberus(s.fetchFn, chain), /no files/);
});

test('a file with no products is a failure, not a quiet night', async () => {
  const s = site([{ name: 'PriceFull7290000000001-001-044-20261220-060006.gz', size: 100, body: zlib.gzipSync('<root><Items></Items></root>') }]);
  await assert.rejects(cerberus(s.fetchFn, chain), /empty file/);
});

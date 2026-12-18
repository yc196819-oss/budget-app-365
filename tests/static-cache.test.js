const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { makeStaticCache, pickEncoding } = require('../server/staticCache');

function fakeRes() {
  const h = {};
  return { statusCode: 0, headers: h, body: null, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, end(b) { this.body = b || null; this.done = true; } };
}
function call(mw, url, headers = {}, method = 'GET') {
  const res = fakeRes();
  let nextCalled = false;
  mw({ method, path: url, headers }, res, () => { nextCalled = true; });
  return { res, next: nextCalled };
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-'));
fs.mkdirSync(path.join(dir, 'src', 'a'), { recursive: true });
fs.mkdirSync(path.join(dir, 'styles'));
fs.mkdirSync(path.join(dir, 'pages'));
const js = 'export const x = "שלום";\n'.repeat(200);
fs.writeFileSync(path.join(dir, 'src', 'a', 'm.js'), js);
fs.writeFileSync(path.join(dir, 'styles', 's.css'), 'a{color:red}');
fs.writeFileSync(path.join(dir, 'pages', 'p.html'), '<p>');
fs.writeFileSync(path.join(dir, 'src', '.env'), 'SECRET=1');

test('the packing the browser accepts', () => {
  assert.equal(pickEncoding('gzip, deflate, br'), 'br');
  assert.equal(pickEncoding('gzip'), 'gzip');
  assert.equal(pickEncoding('br;q=0, gzip'), 'gzip');
  assert.equal(pickEncoding('identity'), null);
  assert.equal(pickEncoding(undefined), null);
});

test('a module is served packed, from memory, with its type and ETag', () => {
  const mw = makeStaticCache(dir, ['src', 'styles']);
  const { res } = call(mw, '/src/a/m.js', { 'accept-encoding': 'gzip, br' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-encoding'], 'br');
  assert.match(res.headers['content-type'], /^text\/javascript/);
  assert.equal(zlib.brotliDecompressSync(res.body).toString(), js);
  assert.ok(res.body.length < Buffer.byteLength(js) / 5);
  const g = call(mw, '/src/a/m.js', { 'accept-encoding': 'gzip' }).res;
  assert.equal(zlib.gunzipSync(g.body).toString(), js);
  const plain = call(mw, '/src/a/m.js', {}).res;
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.equal(plain.body.toString(), js);
  // Same file, same tag; asked again with it: 304, no body.
  const again = call(mw, '/src/a/m.js', { 'if-none-match': res.headers.etag }).res;
  assert.equal(again.statusCode, 304);
  assert.equal(again.body, null);
  assert.match(call(mw, '/styles/s.css').res.headers['content-type'], /^text\/css/);
});

test('anything else goes on to the next handler', () => {
  const mw = makeStaticCache(dir, ['src', 'styles']);
  for (const u of ['/pages/p.html', '/src/missing.js', '/src/../pages/p.html', '/src/%2e%2e/pages/p.html', '/src/.env', '/', '/src/a', '/%E0%A4%A']) assert.equal(call(mw, u).next, true, u);
  assert.equal(call(mw, '/src/a/m.js', {}, 'POST').next, true);
});

test('a file changed on disk is read again', () => {
  const mw = makeStaticCache(dir, ['src', 'styles']);
  const f = path.join(dir, 'styles', 's.css');
  const t1 = call(mw, '/styles/s.css').res.headers.etag;
  fs.writeFileSync(f, 'a{color:blue;margin:0}');
  const r = call(mw, '/styles/s.css').res;
  assert.notEqual(r.headers.etag, t1);
  assert.equal(r.body.toString(), 'a{color:blue;margin:0}');
});

test('warm packs every file ahead', async () => {
  const mw = makeStaticCache(dir, ['src', 'styles']);
  const n = await new Promise((ok) => mw.warm(ok));
  assert.equal(n, 3);
  assert.equal(mw.size(), 2); // .env has no served type
});

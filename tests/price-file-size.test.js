const { test } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const pf = require('../server/pricefiles');

// Stop Market's deals file (December 2026): 14.7 MB packed, about 1 GB
// unpacked. Unpacking it took the server past its 512 MB and it restarted,
// four nights. A file past the limit is now refused with a plain error.
test('a file that unpacks past the limit is refused, small ones read as before', () => {
  const big = zlib.gzipSync(Buffer.alloc(pf.MAX_UNPACKED + 1024, 'a'));
  assert.ok(big.length < 1024 * 1024);
  assert.throws(() => pf.gunzip(big), /file too big/);
  assert.equal(pf.gunzip(zlib.gzipSync(Buffer.from('<Root>שלום</Root>'))), '<Root>שלום</Root>');
  assert.equal(pf.gunzip(Buffer.from('<Root/>')), '<Root/>');
  // A smaller limit, for the test of a zip file too.
  const raw = zlib.deflateRawSync(Buffer.alloc(5000, 'b'));
  const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8); head.writeUInt32LE(raw.length, 18); head.writeUInt16LE(1, 26);
  const zip = Buffer.concat([head, Buffer.from('a'), raw]);
  assert.equal(pf.gunzip(zip).length, 5000);
  assert.throws(() => pf.gunzip(zip, 1000), /file too big/);
});

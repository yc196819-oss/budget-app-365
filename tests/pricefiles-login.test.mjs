import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { CERBERUS, CHAINS, chainStores } = require('../server/pricefiles.js');

const stop = CERBERUS.find((c) => c.key === 'stop-market');
// The shared site, refusing every login; keeps what was sent.
async function sentPassword() {
  let sent = null;
  const site = async (url, opts = {}) => {
    if (/login\/user$/.test(url)) sent = new URLSearchParams(opts.body).get('password');
    return { ok: true, headers: { getSetCookie: () => [], get: () => null }, text: async () => '<meta name="csrftoken" content="t">' };
  };
  await assert.rejects(chainStores(site, stop), /login refused/);
  return sent;
}

test('Stop Market is loaded with or without its password in the settings, and sends it once it is set', async () => {
  const before = process.env.PRICE_PASS_STOP_MARKET;
  try {
    delete process.env.PRICE_PASS_STOP_MARKET;
    assert.ok(CHAINS.some((c) => c.key === 'stop-market'));
    assert.equal(await sentPassword(), '');
    process.env.PRICE_PASS_STOP_MARKET = 'made-up';
    assert.equal(await sentPassword(), 'made-up');
  } finally {
    if (before === undefined) delete process.env.PRICE_PASS_STOP_MARKET; else process.env.PRICE_PASS_STOP_MARKET = before;
  }
});

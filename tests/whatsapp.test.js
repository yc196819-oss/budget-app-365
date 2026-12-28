const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const wa = require('../server/whatsapp');

const ENV = { WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '123', WHATSAPP_APP_SECRET: 's3cret', WHATSAPP_VERIFY_TOKEN: 'verify-me', WHATSAPP_PHONE_KEY: 'k', WHATSAPP_DISPLAY_PHONE: '+972 50-000-0000' };

test('ready only with every setting; the display phone is digits only', () => {
  const c = wa.config(ENV);
  assert.equal(c.ready, true);
  assert.equal(c.displayPhone, '972500000000');
  assert.equal(c.open, false);
  assert.equal(wa.config({ ...ENV, WHATSAPP_PHONE_KEY: '' }).ready, false);
  assert.equal(wa.config({ ...ENV, WHATSAPP_OPEN: '1' }).open, true);
});

test('only a call signed with the app secret over its exact bytes is from Meta', () => {
  const raw = Buffer.from(JSON.stringify({ entry: [] }));
  const sig = 'sha256=' + crypto.createHmac('sha256', 's3cret').update(raw).digest('hex');
  assert.equal(wa.signatureOk(raw, sig, 's3cret'), true);
  assert.equal(wa.signatureOk(raw, sig, 'other'), false);
  assert.equal(wa.signatureOk(Buffer.from(raw.toString() + ' '), sig, 's3cret'), false, 'a changed body');
  assert.equal(wa.signatureOk(raw, '', 's3cret'), false);
  assert.equal(wa.signatureOk(raw, 'sha256=zz', 's3cret'), false);
  assert.equal(wa.signatureOk(null, sig, 's3cret'), false);
});

test('the webhook check answers only with the right word', () => {
  const q = { 'hub.mode': 'subscribe', 'hub.verify_token': 'verify-me', 'hub.challenge': '1158201444' };
  assert.equal(wa.verifyChallenge(q, 'verify-me'), '1158201444');
  assert.equal(wa.verifyChallenge({ ...q, 'hub.verify_token': 'nope' }, 'verify-me'), null);
  assert.equal(wa.verifyChallenge({ ...q, 'hub.mode': 'x' }, 'verify-me'), null);
  assert.equal(wa.verifyChallenge({ ...q, 'hub.challenge': '<script>' }, 'verify-me'), null);
  assert.equal(wa.verifyChallenge(q, ''), null);
});

test('incoming: text messages read and cleaned, other kinds marked, receipts left out', () => {
  const body = { entry: [{ changes: [
    { value: { messages: [
      { from: '972500000001', id: 'wamid.A', timestamp: '1765980000', type: 'text', text: { body: '\u200fקפה\u00a0 18 ' } },
      { from: '972500000001', id: 'wamid.B', type: 'image', image: { id: 'x' } },
      { id: 'no-sender', type: 'text', text: { body: 'x' } }
    ] } },
    { value: { statuses: [{ id: 'wamid.A', status: 'read' }] } }
  ] }] };
  const got = wa.readIncoming(body);
  assert.equal(got.length, 2);
  assert.deepEqual(got[0], { id: 'wamid.A', from: '972500000001', kind: 'text', text: 'קפה 18', at: new Date(1765980000 * 1000).toISOString() });
  assert.equal(got[1].kind, 'image');
  assert.equal(got[1].text, '');
  assert.deepEqual(wa.readIncoming(null), []);
  assert.deepEqual(wa.readIncoming({ entry: 'x' }), []);
});

test('phones are kept as a keyed hash, the same however written', () => {
  const a = wa.phoneHash('972500000001', 'k');
  assert.equal(a, wa.phoneHash('+972-50-000-0001', 'k'));
  assert.notEqual(a, wa.phoneHash('972500000001', 'other key'));
  assert.doesNotMatch(a, /500000001/);
  assert.equal(wa.last4('+972-50-000-0001'), '0001');
});

test('link codes: 6 digits, read from how people send them', () => {
  for (let i = 0; i < 50; i++) assert.match(wa.newCode(), /^\d{6}$/);
  assert.equal(wa.codeFrom('חיבור 482913'), '482913');
  assert.equal(wa.codeFrom('482913'), '482913');
  assert.equal(wa.codeFrom('482 913'), '482913');
  assert.equal(wa.codeFrom('קוד: 482-913'), '482913');
  assert.equal(wa.codeFrom('קפה 18'), null);
  assert.equal(wa.codeFrom('4829130'), null);
  assert.equal(wa.codeFrom('סופר 482913'), null, 'an amount with a word is not a code');
  assert.equal(wa.codeHash('482913'), wa.codeHash('482913'));
  assert.notEqual(wa.codeHash('482913'), wa.codeHash('482914'));
  assert.equal(wa.codeFrom(wa.codeMessage('012345')), '012345');
});

test('the wa.me link carries the code text', () => {
  assert.equal(wa.waLink('+972 50-000-0000', 'חיבור 123456'), 'https://wa.me/972500000000?text=' + encodeURIComponent('חיבור 123456'));
  assert.equal(wa.waLink('972500000000'), 'https://wa.me/972500000000');
});

test('a reply is sent to Meta with the token, as plain text', async () => {
  const calls = [];
  const fake = async (url, opts) => { calls.push({ url, opts }); return { ok: true, text: async () => '' }; };
  await wa.send(wa.config(ENV), '972500000001', 'נשמר', fake);
  assert.match(calls[0].url, /^https:\/\/graph\.facebook\.com\/v\d+\.\d+\/123\/messages$/);
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer t');
  assert.deepEqual(JSON.parse(calls[0].opts.body), { messaging_product: 'whatsapp', recipient_type: 'individual', to: '972500000001', type: 'text', text: { preview_url: false, body: 'נשמר' } });
  const bad = async () => ({ ok: false, status: 401, text: async () => 'expired' });
  await assert.rejects(wa.send(wa.config(ENV), '1', 'x', bad), /401/);
});

test('a message Meta sends again is answered once; at most 20 a minute per phone', () => {
  const g = wa.guard();
  assert.equal(g.firstTime('m1'), true);
  assert.equal(g.firstTime('m1'), false);
  const t = 1000000;
  for (let i = 0; i < 20; i++) assert.equal(g.allowed('p', t + i), true);
  assert.equal(g.allowed('p', t + 30), false);
  assert.equal(g.allowed('p', t + 61000), true, 'a minute later');
  assert.equal(g.allowed('q', t), true, 'another phone');
});

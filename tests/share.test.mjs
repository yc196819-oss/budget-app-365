import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the app takes files shared from the phone: spreadsheets, PDFs and pictures, by POST to its own page', () => {
  const m = JSON.parse(readFileSync(new URL('../public/manifest.json', import.meta.url), 'utf8'));
  const t = m.share_target;
  assert.equal(t.action, '/app/share-target');
  assert.equal(t.method, 'POST');
  assert.equal(t.enctype, 'multipart/form-data');
  const accept = t.params.files[0].accept;
  for (const a of ['.xlsx', '.xls', '.csv', '.pdf', 'image/*']) assert.ok(accept.includes(a), a);
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.match(sw, /\/app\/share-target/);
  assert.match(sw, /k !== SHARED/, 'a new version of the app does not throw away a waiting file');
});

test('a guess from the file name: the card by its last 4 digits, or the only one of that company', async () => {
  const { shareGuess } = await import('../public/app/src/domain/sources.js');
  const sources = [{ id: 'm1', kind: 'card', provider: 'max', last4: '4821' }, { id: 'm2', kind: 'card', provider: 'max', last4: '2928' }, { id: 'c1', kind: 'card', provider: 'cal', last4: '7710' }];
  assert.equal(shareGuess('statement_2928_nov.xlsx', sources), 'm2');
  assert.equal(shareGuess('cal-export.xlsx', sources), 'c1');
  assert.equal(shareGuess('max-export.xlsx', sources), null, 'two Max cards: no guess');
  assert.equal(shareGuess('file.pdf', sources), null);
});

test('sharing with a friend on a computer: Gmail in the browser, the mail program, WhatsApp, all with the ready message', async () => {
  const { shareTargets, shareText, SHARE_TITLE } = await import('../public/app/src/domain/share.js');
  const link = 'https://example.test/app/?ref=abc123';
  const t = shareTargets(link);
  assert.match(t.gmail, /^https:\/\/mail\.google\.com\/mail\/\?view=cm&fs=1&su=/);
  const g = new URL(t.gmail);
  assert.equal(g.searchParams.get('su'), SHARE_TITLE);
  assert.equal(g.searchParams.get('body'), shareText(link));
  assert.match(t.email, /^mailto:\?subject=/);
  assert.equal(new URL(t.whatsapp).searchParams.get('text'), shareText(link));
});

test('the share sheet only on a touch device: a computer\'s own sheet has no email or chat, so it shows the buttons', async () => {
  const { wantsShareSheet } = await import('../public/app/src/domain/share.js');
  const withShare = { share: () => {} };
  assert.equal(wantsShareSheet(withShare, true), true, 'a phone');
  assert.equal(wantsShareSheet(withShare, false), false, 'Chrome on Windows has navigator.share, but the buttons are better');
  assert.equal(wantsShareSheet({}, true), false, 'no share sheet at all');
  assert.equal(wantsShareSheet(null, true), false);
});

// Server errors kept for the owner's daily summary: scrubbed, capped, summed up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { scrub, errorLog, serverErrorSummary } = require('../server/serverErrors.js');
const ops = require('../server/ops.js');

test('no addresses, ids or tokens are kept', () => {
  const s = scrub('mail to dana@example.com failed for 123e4567-e89b-12d3-a456-426614174000 key eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcDEF123 and ' + 'x'.repeat(40));
  assert.ok(!/example\.com|123e4567|eyJ|xxxx/.test(s), s);
  assert.match(s, /<email>.*<id>.*<token>.*<token>/);
});

test('at most 60 a minute and 300 an hour, and the rest is counted', () => {
  let t = 0;
  const log = errorLog({ now: () => t });
  for (let i = 0; i < 70; i++) log.push(['boom', new Error('x')]);
  const first = log.drain();
  assert.equal(first.length, 61);
  assert.match(first[60].message, /^10 more errors/);
  for (let m = 0; m < 6; m++) { for (let i = 0; i < 60; i++) log.push(['e']); log.drain(); }
  for (let i = 0; i < 5; i++) log.push(['late']);
  assert.match(log.drain()[0].message, /more errors/, 'over 300 in the hour: only counted');
  t = 3600000;
  log.push(['next hour']);
  assert.equal(log.drain()[0].message, 'next hour');
});

test('the daily summary names how many and the most common', () => {
  const s = serverErrorSummary([{ message: 'mail failed: timeout' }, { message: 'mail failed: timeout' }, { message: 'prices: chain X down' }]);
  assert.deepEqual(s, { n: 3, top: [{ msg: 'mail failed: timeout', n: 2 }, { msg: 'prices: chain X down', n: 1 }] });
  const m = ops.ownerDigestMail({ day: '2026-12-04', summary: 'יום רגיל', link: 'https://app.example/app/', serverErrors: s });
  assert.match(m.text, /3 שגיאות בשרת היום/);
  assert.ok(m.html.includes('mail failed: timeout'));
  const quiet = ops.ownerDigestMail({ day: '2026-12-04', summary: 'יום רגיל', link: 'https://app.example/app/', serverErrors: { n: 0, top: [] } });
  assert.ok(!/שגיאות בשרת|שגיאה אחת בשרת/.test(quiet.text));
});

test('the server keeps them only in production, and the digest reads the last day', () => {
  const src = readFileSync(new URL('../budget-ai-server.js', import.meta.url), 'utf8');
  assert.match(src, /process\.env\.NODE_ENV === 'production'\) \{\n  const logError = console\.error\.bind\(console\);/);
  assert.match(src, /from\('app_errors'\)\.select\('message'\)\.eq\('source', 'server'\)/);
});

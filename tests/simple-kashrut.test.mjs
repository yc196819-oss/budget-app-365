import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIMPLE_KASHRUT, CERTS, haredi } from '../public/app/src/domain/prices.js';

// The first visit's three words, and what each one keeps.
test('the simple kashrut question: three answers, each a set of known certifiers', () => {
  assert.deepEqual(SIMPLE_KASHRUT.map((k) => k.name), ['רבנות', 'מהדרין', 'בד"ץ']);
  const known = new Set(CERTS.map((c) => c.name));
  for (const k of SIMPLE_KASHRUT) assert.ok(k.certs.length && k.certs.every((c) => known.has(c)), k.name);
  const [rab, meh, badatz] = SIMPLE_KASHRUT;
  // The Rabbinate is not a Haredi choice: chains open on Shabbat stay in the comparison.
  assert.deepEqual(rab.certs, ['רבנות מהדרין', 'רבנות']);
  assert.equal(haredi(rab.certs), false);
  // Mehadrin: every mehadrin certifier, the Rabbinate's mehadrin too, not the plain Rabbinate.
  assert.ok(meh.certs.includes('רבנות מהדרין') && !meh.certs.includes('רבנות'));
  // בד"ץ: the private certifiers only.
  assert.ok(!badatz.certs.some((c) => c.startsWith('רבנות')));
  assert.ok(badatz.certs.includes('בד"ץ העדה החרדית') && badatz.certs.includes('הרב לנדא'));
  assert.equal(haredi(badatz.certs), true);
});

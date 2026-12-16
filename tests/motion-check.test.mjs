import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countMotion, rewrite, compare, measure, tokenForDuration, tokenForEasing, DURATIONS, EASINGS, TOKENS_FILE } from '../scripts/motion-check.mjs';

test('counts raw durations and easings, not delays, tokens, linear or instant', () => {
  const css = '.a { transition: transform .14s ease, color 200ms ease-out; } .b { animation: rise .5s var(--out) both .1s; } .c { animation: spin 1s linear infinite; } .d { transition-duration: .01ms; } .e { transition: opacity var(--dur-2) var(--move); }';
  assert.deepEqual(countMotion(css), { durations: 4, easings: 2, total: 6 });
});

test('a delay after a token duration is not read as a duration', () => {
  assert.equal(countMotion('.a { animation: sp-in var(--dur-4) var(--out) 1.3s forwards; }').total, 0);
});

test('ignores comments and counts inside @media', () => {
  assert.equal(countMotion('/* transition: all 3s ease */ @media (x) { .a { transition: opacity .3s ease; } }').total, 2);
});

test('maps raw values to the nearest token, and leaves long reveals and loops', () => {
  assert.equal(tokenForDuration(140), 'var(--dur-1)');
  assert.equal(tokenForDuration(450), 'var(--dur-4)');
  assert.equal(tokenForDuration(800), 'var(--dur-5)');
  assert.equal(tokenForDuration(1400), null);
  assert.equal(tokenForEasing('ease', 'transition'), 'var(--move)');
  assert.equal(tokenForEasing('ease', 'animation'), 'var(--out)');
  assert.equal(tokenForEasing('cubic-bezier(.3, 1.6, .5, 1)', 'animation'), 'var(--spring)');
  assert.equal(tokenForEasing('ease-in-out', 'animation'), null);
  assert.equal(rewrite('.a { transition: transform .14s ease !important; }'), '.a { transition: transform var(--dur-1) var(--move) !important; }');
});

test('tokens.css defines exactly the motion tokens the guard knows', () => {
  const css = readFileSync(new URL('../' + TOKENS_FILE, import.meta.url), 'utf8');
  for (const [k, ms] of Object.entries(DURATIONS)) assert.match(css, new RegExp(k + ':\\s*' + ms + 'ms;'));
  for (const [k, v] of Object.entries(EASINGS)) assert.ok(css.includes(k + ': ' + v + ';'), k);
});

test('the app CSS has no more raw motion values than the baseline', () => {
  const baseline = JSON.parse(readFileSync(new URL('../scripts/motion-baseline.json', import.meta.url), 'utf8')).files;
  assert.deepEqual(compare(measure(), baseline), [], 'use var(--dur-1…5) and var(--out|--exit|--move|--spring) from tokens.css');
});

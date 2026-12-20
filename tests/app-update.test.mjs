import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shouldCheckForUpdate, reloadOnTakeover, AWAY_MS, RETURN_GRACE_MS } from '../public/app/src/domain/appUpdate.js';

const T = Date.UTC(2026, 11, 20, 10, 0, 0);
const MIN = 60 * 1000;

test('a quick look at another app does not look for a new version', () => {
  assert.equal(AWAY_MS, 30 * MIN);
  assert.equal(shouldCheckForUpdate(T - 5 * 1000, T), false, '5 seconds away');
  assert.equal(shouldCheckForUpdate(T - 1 * MIN, T), false, 'a minute away');
  assert.equal(shouldCheckForUpdate(T - 29 * MIN, T), false, '29 minutes away');
  assert.equal(shouldCheckForUpdate(null, T), false, 'never left since opening');
});

test('after a long break the app looks for a new version', () => {
  assert.equal(shouldCheckForUpdate(T - 30 * MIN, T), true);
  assert.equal(shouldCheckForUpdate(T - 8 * 60 * MIN, T), true, 'overnight');
});

test('a new version loads at once only right after a long break, with nothing open', () => {
  const back = T - 3 * 1000;
  assert.equal(reloadOnTakeover({ now: T, returnedAt: back, sheetOpen: false, typing: false }), true);
  assert.equal(reloadOnTakeover({ now: T, returnedAt: back, sheetOpen: true, typing: false }), false, 'an open form stays');
  assert.equal(reloadOnTakeover({ now: T, returnedAt: back, sheetOpen: false, typing: true }), false, 'typing stays');
  assert.equal(reloadOnTakeover({ now: T, returnedAt: T - RETURN_GRACE_MS - 1, sheetOpen: false, typing: false }), false, 'already using the app: only offered');
  assert.equal(reloadOnTakeover({ now: T, returnedAt: null, sheetOpen: false, typing: false }), false, 'no long break: only offered');
});

test('the worker hookup: no reload on every return, update only after the break', () => {
  const src = readFileSync(new URL('../public/app/src/lib/push.js', import.meta.url), 'utf8');
  const vis = src.slice(src.indexOf("addEventListener('visibilitychange'"));
  assert.ok(/shouldCheckForUpdate\(hiddenAt, now\)/.test(vis), 'update() is gated by the time away');
  assert.ok(vis.indexOf('shouldCheckForUpdate') < vis.indexOf('r.update()'));
  const cc = src.slice(src.indexOf("addEventListener('controllerchange'"), src.indexOf("addEventListener('visibilitychange'"));
  assert.ok(/reloadOnTakeover\(/.test(cc) && cc.indexOf('reloadOnTakeover') < cc.indexOf('location.reload()'), 'reload is gated');
});

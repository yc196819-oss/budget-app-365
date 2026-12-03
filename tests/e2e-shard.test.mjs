// The browser tests run in 3 parts in CI: every file in exactly one part, parts about even.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { split, weigh } from '../scripts/e2e-shard.mjs';

test('every browser test file runs in exactly one part, and the parts are about even', () => {
  const files = weigh(new URL('./e2e/', import.meta.url));
  const parts = split(files, 3);
  const all = parts.flat();
  assert.equal(all.length, files.length);
  assert.equal(new Set(all).size, files.length);
  const w = Object.fromEntries(files.map((f) => [f.name, f.weight]));
  const sums = parts.map((p) => p.reduce((s, f) => s + w[f], 0));
  const heaviest = Math.max(...files.map((f) => f.weight));
  assert.ok(Math.max(...sums) - Math.min(...sums) <= heaviest, 'parts differ by more than one file: ' + sums);
});

test('split is stable and handles more parts than files', () => {
  const files = [{ name: 'a', weight: 5 }, { name: 'b', weight: 1 }];
  assert.deepEqual(split(files, 2), [['a'], ['b']]);
  assert.deepEqual(split(files, 3), [['a'], ['b'], []]);
});

test('CI runs all 3 parts and keeps one "e2e" check that needs them all', () => {
  const yml = readFileSync(new URL('../.github/workflows/test.yml', import.meta.url), 'utf8');
  assert.match(yml, /part: \[1, 2, 3\]/);
  assert.match(yml, /node scripts\/e2e-shard\.mjs \$\{\{ matrix\.part \}\} 3/);
  assert.match(yml, /\n  e2e:\n[\s\S]*needs: e2e-part[\s\S]*if: always\(\)[\s\S]*needs\.e2e-part\.result \}\}" = success/);
});

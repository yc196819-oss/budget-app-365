import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ICONS, LINKED_FROM, iconVersion, writeIconVersion } from '../scripts/icon-version.mjs';

const PUBLIC = new URL('../public/', import.meta.url);
const versions = (text) => [...text.matchAll(/\/wallet-[\w-]+\.png\?v=(\w+)/g)].map((m) => m[1]);

test('the icons\' address follows the pictures (if this fails: node scripts/icon-version.mjs)', () => {
  const v = iconVersion();
  for (const f of LINKED_FROM) {
    const found = versions(readFileSync(new URL(f, PUBLIC), 'utf8'));
    assert.ok(found.length, f);
    for (const x of found) assert.equal(x, v, f);
  }
  const icons = JSON.parse(readFileSync(new URL('manifest.json', PUBLIC), 'utf8')).icons;
  assert.ok(icons.every((i) => i.src.endsWith('?v=' + v)), 'every icon of the manifest has the version');
});

test('changing any one picture gives a new address everywhere; the same pictures keep it', () => {
  const root = mkdtempSync(join(tmpdir(), 'icons-'));
  try {
    for (const f of [...ICONS, ...LINKED_FROM]) {
      mkdirSync(dirname(join(root, f)), { recursive: true });
      cpSync(new URL(f, PUBLIC), join(root, f));
    }
    let last = writeIconVersion(root);
    assert.equal(writeIconVersion(root), last);
    for (const icon of ICONS) {
      writeFileSync(join(root, icon), 'another picture');
      const v = writeIconVersion(root);
      assert.notEqual(v, last, icon);
      for (const f of LINKED_FROM) assert.ok(versions(readFileSync(join(root, f), 'utf8')).every((x) => x === v), f);
      last = v;
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

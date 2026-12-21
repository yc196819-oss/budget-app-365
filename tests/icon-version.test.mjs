import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ICONS, LINKED_FROM, iconVersion, writeIconVersions } from '../scripts/icon-version.mjs';

const PUBLIC = new URL('../public/', import.meta.url);
const links = (text) => [...text.matchAll(/\/(wallet-[\w-]+\.png)\?v=(\w+)/g)].map((m) => [m[1], m[2]]);

test('the icons\' address follows the pictures (if this fails: node scripts/icon-version.mjs)', () => {
  for (const f of LINKED_FROM) {
    const found = links(readFileSync(new URL(f, PUBLIC), 'utf8'));
    assert.ok(found.length, f);
    for (const [icon, v] of found) assert.equal(v, iconVersion(icon), f + ' ' + icon);
  }
  const icons = JSON.parse(readFileSync(new URL('manifest.json', PUBLIC), 'utf8')).icons;
  assert.ok(icons.every((i) => links(i.src).length === 1), 'every icon of the manifest has a version');
});

test('a picture that changes gets a new address wherever it is linked; the others keep theirs', () => {
  const root = mkdtempSync(join(tmpdir(), 'icons-'));
  const all = () => LINKED_FROM.flatMap((f) => links(readFileSync(join(root, f), 'utf8')));
  try {
    for (const f of [...ICONS, ...LINKED_FROM]) {
      mkdirSync(dirname(join(root, f)), { recursive: true });
      cpSync(new URL(f, PUBLIC), join(root, f));
    }
    for (const icon of ICONS) {
      const before = all();
      writeFileSync(join(root, icon), 'another picture');
      writeIconVersions(root);
      const after = all();
      assert.ok(after.some(([f]) => f === icon), icon);
      after.forEach(([f, v], i) => assert.equal(v !== before[i][1], f === icon, icon + ' → ' + f));
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

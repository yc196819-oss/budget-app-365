// The four old household-reset functions are removed, and nothing still calls them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const OLD = ['confirm_household_reset', 'request_household_reset_code', 'reset_household_full', 'reset_household_month'];
const dir = new URL('../supabase/migrations/', import.meta.url);
const sql = readFileSync(new URL('20261203120000_drop_old_reset.sql', dir), 'utf8');

test('the migration drops only the four old functions, and changes no rows', () => {
  for (const f of OLD) assert.match(sql, new RegExp('drop function if exists public\\.' + f + '\\('));
  const body = sql.split('\n').filter((l) => !l.startsWith('--')).join('\n');
  assert.ok(!/\b(drop table|delete from|truncate|update public|alter table)\b/i.test(body));
});

test('no later migration and no app code calls the old functions', () => {
  const later = readdirSync(dir).filter((f) => f.endsWith('.sql') && f > '20261203120000_drop_old_reset.sql');
  for (const f of later) for (const name of OLD) assert.ok(!readFileSync(new URL(f, dir), 'utf8').includes(name), f + ' uses ' + name);
  for (const file of ['../server/account.js', '../public/app/src/data/account.js']) {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const name of OLD) assert.ok(!src.includes(name), file + ' calls ' + name);
  }
});

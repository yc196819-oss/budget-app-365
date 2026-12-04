// Advisor fixes: same access, fewer policy runs. Checks the migration keeps every condition.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261204130000_advisor_policy_fixes.sql', import.meta.url), 'utf8');

test('auth.uid() is called once per query in the two flagged policies', () => {
  const body = sql.split('\n').filter((l) => !l.startsWith('--')).join('\n');
  assert.ok(!/[^(]auth\.uid\(\)/.test(body.replace(/\(select auth\.uid\(\)\)/g, '')), 'a bare auth.uid() is left');
  assert.match(sql, /alter policy card_pending_household_all/);
  assert.match(sql, /alter policy properties_insert/);
});

test('the write policies keep their conditions, for insert, update and delete only', () => {
  for (const t of ['checkin_feelings', 'decision_votes', 'decision_reads']) {
    for (const cmd of ['insert', 'update', 'delete']) assert.match(sql, new RegExp('create policy ' + t + '_write_' + cmd + ' on public\\.' + t + ' as permissive for ' + cmd + ' to authenticated'));
    assert.ok(!new RegExp('for all to authenticated[^;]*' + t).test(sql));
  }
  assert.match(sql, /decision_votes_write_insert[^;]*exists \(select 1 from public\.shared_decisions d/);
});

test('only covered duplicates are dropped, and no rows change', () => {
  assert.match(sql, /drop policy if exists invites_select_own_household on public\.invites;/);
  assert.match(sql, /drop policy if exists user_settings_select_own on public\.user_settings;/);
  assert.ok(!/\b(delete from|update public|truncate|drop table|alter table)\b/i.test(sql));
});

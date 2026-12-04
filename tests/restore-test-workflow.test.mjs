// The monthly backup restore test: pinned CLI, nothing printed or uploaded, every table compared.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const yml = readFileSync(new URL('../.github/workflows/restore-test.yml', import.meta.url), 'utf8');

test('runs monthly and by hand, with the CLI pinned like the backup', () => {
  assert.match(yml, /cron: '40 2 1 \* \*'/);
  assert.match(yml, /workflow_dispatch:/);
  assert.match(yml, /version: 3\.2\.0/);
  assert.ok(!/version: latest/.test(yml));
});

test('restores the newest backup into a local database and compares every table', () => {
  assert.match(yml, /backup\.yml\/runs\?status=success/);
  assert.match(yml, /supabase db start/);
  assert.match(yml, /ON_ERROR_STOP=1 --single-transaction/);
  assert.match(yml, /127\.0\.0\.1:54322/);
  assert.match(yml, /does not match the backup/);
});

test('never uploads or prints data, and asks only for read access', () => {
  assert.ok(!/upload-artifact/.test(yml));
  assert.ok(!/cat (roles|schema|data)\.sql/.test(yml));
  assert.match(yml, /permissions:\n  contents: read\n  actions: read/);
  assert.ok(!/write/.test(yml.split('permissions:')[1].split('jobs:')[0]));
});

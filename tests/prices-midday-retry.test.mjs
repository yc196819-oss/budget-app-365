import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261221230000_prices_midday_retry.sql', import.meta.url), 'utf8');
const base = readFileSync(new URL('../supabase/migrations/20261125000000_baseline.sql', import.meta.url), 'utf8');

const jobs = [...sql.matchAll(/cron\.schedule\('([\w-]+)', '(\d+) (\d+) \* \* \*'/g)].map((m) => ({ name: m[1], min: +m[2], hour: +m[3] }));

test('midday retry: two daily jobs, never during the nightly load (01:30–04:00 UTC)', () => {
  assert.deepEqual(jobs.map((j) => j.name), ['prices-midday-1', 'prices-midday-2']);
  for (const j of jobs) {
    const at = j.hour * 60 + j.min;
    assert.ok(at < 90 || at >= 240, j.name + ' runs outside 01:30–04:00 UTC');
    assert.ok(at > 5 * 60 + 20, j.name + ' runs after the morning try (05:20 UTC)');
  }
});

test('midday retry: calls the morning endpoint with the secret read when it runs, like the morning job', () => {
  const morning = base.match(/cron\.schedule\('prices-morning'[\s\S]*?\$cron\$\);/)[0];
  const url = morning.match(/url := '([^']+)'/)[1];
  assert.equal([...sql.matchAll(/url := '([^']+)'/g)].filter((m) => m[1] === url).length, 2);
  assert.equal((sql.match(/select value from public\.app_secrets where key='cron_secret'/g) || []).length, 2);
  assert.doesNotMatch(sql, /x-cron-secret',\s*'/, 'no secret written in the file');
});

test('midday retry: skipped where pg_cron is missing (the CI database)', () => {
  assert.match(sql, /if not exists \(select 1 from pg_extension where extname = 'pg_cron'\) then return; end if;/);
});

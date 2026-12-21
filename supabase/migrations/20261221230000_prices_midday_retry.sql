-- One more try of the night's failed price loads at midday.
--
-- The nightly load (prices-nightly, 01:30 UTC) and its morning try
-- (prices-morning, 05:20 UTC) can both fail when the chains' price site has no
-- files or refuses logins early in the day. On 2026-12-21 every chain on that
-- site failed at night and again at 05:20; the site had files again only from
-- 07:51 UTC, so the family's prices and promotions stayed a day old.
--
-- These two jobs call the same endpoint as the morning try, later in the day.
-- It reads again only the chains and branches whose load failed (a chain that
-- already loaded is left alone), so a call when nothing failed does nothing.
-- 08:30 and 11:30 UTC are well away from the nightly load (01:30–04:00 UTC).
do $jobs$ begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then return; end if;
  perform cron.schedule('prices-midday-1', '30 8 * * *', $cron$
    select net.http_post(url := 'https://budget-web-u0iy.onrender.com/api/cron/prices-morning',
      headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from public.app_secrets where key='cron_secret')),
      body := '{}'::jsonb, timeout_milliseconds := 30000);
  $cron$);
  perform cron.schedule('prices-midday-2', '30 11 * * *', $cron$
    select net.http_post(url := 'https://budget-web-u0iy.onrender.com/api/cron/prices-morning',
      headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from public.app_secrets where key='cron_secret')),
      body := '{}'::jsonb, timeout_milliseconds := 30000);
  $cron$);
end $jobs$;

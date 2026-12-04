-- The owner's weekly summary: how big the database is (the free plan
-- allows 500 MB) and which nightly jobs failed in the last 7 days.
-- Only the server (service_role) can run it. Reads only; changes nothing.
-- plpgsql, so it can be created where pg_cron is missing (the CI schema
-- check); there it reports no jobs.
create or replace function public.owner_health()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare failed jsonb := '[]'::jsonb;
begin
  if to_regclass('cron.job_run_details') is not null then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object('job', x.jobname, 'n', x.n) order by x.jobname), '[]'::jsonb)
      from (select j.jobname, count(*) as n
            from cron.job_run_details d join cron.job j on j.jobid = d.jobid
            where d.status <> 'succeeded' and d.start_time > now() - interval '7 days'
            group by j.jobname) x $q$ into failed;
  end if;
  return jsonb_build_object('db_bytes', pg_database_size(current_database()), 'cron_failed', failed);
end $function$;

revoke all on function public.owner_health() from public, anon, authenticated;

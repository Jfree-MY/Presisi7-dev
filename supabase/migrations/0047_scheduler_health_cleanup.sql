-- Presisi7 | Migration 0047
-- Status scheduler juga mencakup job pembersihan mingguan, bukan hanya alpa.
-- Data run diambil dari cron.job_run_details agar berlaku untuk kedua job.

create or replace function public.rpc_scheduler_health()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, presisi7_private
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_job jsonb;
  v_last jsonb;
  v_cleanup_job jsonb;
  v_cleanup_last jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(
      false,
      'UNAUTHENTICATED',
      'Sesi tidak valid.',
      '{}'::jsonb,
      v_correlation_id
    );
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(
      false,
      'FORBIDDEN',
      'Anda tidak berwenang melihat status scheduler.',
      '{}'::jsonb,
      v_correlation_id
    );
  end if;

  select jsonb_build_object(
    'jobname', j.jobname,
    'schedule', j.schedule,
    'active', j.active
  )
  into v_job
  from cron.job j
  where j.jobname = 'presisi7-daily-alpa'
  limit 1;

  select to_jsonb(r)
  into v_last
  from (
    select status, processed, skipped, failed, started_at, finished_at, detail
    from presisi7_private.job_runs
    where job_name = 'mark_daily_alpa'
    order by started_at desc
    limit 1
  ) r;

  select jsonb_build_object(
    'jobname', j.jobname,
    'schedule', j.schedule,
    'active', j.active
  )
  into v_cleanup_job
  from cron.job j
  where j.jobname = 'presisi7-maintenance-cleanup'
  limit 1;

  select jsonb_build_object(
    'status', d.status,
    'return_message', d.return_message,
    'started_at', d.start_time,
    'finished_at', d.end_time
  )
  into v_cleanup_last
  from cron.job_run_details d
  join cron.job j on j.jobid = d.jobid
  where j.jobname = 'presisi7-maintenance-cleanup'
  order by d.start_time desc
  limit 1;

  return presisi7_private.response(
    true,
    'SCHEDULER_HEALTH',
    'Status scheduler dimuat.',
    jsonb_build_object(
      'job', v_job,
      'last_run', v_last,
      'cleanup', jsonb_build_object(
        'job', v_cleanup_job,
        'last_run', v_cleanup_last
      ),
      'server_now', clock_timestamp()
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_scheduler_health() from public;
revoke all on function public.rpc_scheduler_health() from anon;
grant execute on function public.rpc_scheduler_health() to authenticated;

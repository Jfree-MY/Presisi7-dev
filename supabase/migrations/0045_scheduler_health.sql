-- Presisi7 | Migration 0045
-- Status scheduler alpa untuk dashboard admin/TU.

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

  return presisi7_private.response(
    true,
    'SCHEDULER_HEALTH',
    'Status scheduler dimuat.',
    jsonb_build_object(
      'job', v_job,
      'last_run', v_last,
      'server_now', clock_timestamp()
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_scheduler_health() from public;
revoke all on function public.rpc_scheduler_health() from anon;
grant execute on function public.rpc_scheduler_health() to authenticated;

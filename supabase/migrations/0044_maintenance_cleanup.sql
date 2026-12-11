-- Presisi7 | Migration 0044
-- Pembersihan berkala untuk tabel operasional yang tumbuh terus.
-- Dijalankan oleh pg_cron setiap Minggu 03:00 UTC.

create or replace function presisi7_private.run_maintenance_cleanup()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, presisi7_private
as $$
declare
  v_idempotency integer := 0;
  v_rate_limits integer := 0;
  v_job_runs integer := 0;
  v_pairings integer := 0;
begin
  delete from presisi7_private.idempotency_keys
  where created_at < clock_timestamp() - interval '30 days';
  get diagnostics v_idempotency = row_count;

  delete from presisi7_private.rate_limits
  where window_start < clock_timestamp() - interval '7 days';
  get diagnostics v_rate_limits = row_count;

  delete from presisi7_private.job_runs
  where started_at < clock_timestamp() - interval '180 days';
  get diagnostics v_job_runs = row_count;

  delete from presisi7_private.device_pairings
  where created_at < clock_timestamp() - interval '30 days'
    and (consumed_at is not null or expires_at < clock_timestamp());
  get diagnostics v_pairings = row_count;

  return jsonb_build_object(
    'idempotency_keys', v_idempotency,
    'rate_limits', v_rate_limits,
    'job_runs', v_job_runs,
    'device_pairings', v_pairings
  );
end;
$$;

revoke all on function presisi7_private.run_maintenance_cleanup() from public;
revoke all on function presisi7_private.run_maintenance_cleanup() from anon;
revoke all on function presisi7_private.run_maintenance_cleanup() from authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'presisi7-maintenance-cleanup') then
    perform cron.unschedule((select jobid from cron.job where jobname = 'presisi7-maintenance-cleanup'));
  end if;
end;
$$;

select cron.schedule(
  'presisi7-maintenance-cleanup',
  '0 3 * * 0',
  'select presisi7_private.run_maintenance_cleanup();'
);

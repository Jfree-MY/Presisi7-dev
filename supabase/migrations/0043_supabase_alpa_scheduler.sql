-- Presisi7 | Migration 0043
-- Pindahkan pemicu alpa harian dari GitHub Actions ke Supabase pg_cron.
-- RPC rpc_mark_daily_alpa sudah menulis job_runs dan mengizinkan current_user
-- postgres, sehingga pg_cron dapat memanggilnya langsung tanpa secret HTTP.

create extension if not exists pg_cron;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'presisi7-daily-alpa') then
    perform cron.unschedule((select jobid from cron.job where jobname = 'presisi7-daily-alpa'));
  end if;
end;
$$;

select cron.schedule(
  'presisi7-daily-alpa',
  '*/15 * * * *',
  'select public.rpc_mark_daily_alpa();'
);

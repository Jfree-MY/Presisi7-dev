-- Presisi7 | Fase 2 | Migration 0022
-- Explicit wrapper for the school default schedule. PostgREST maps a missing
-- UUID argument to an error for required parameters, so the default schedule
-- gets its own entry point instead of sending a null client value.

create or replace function public.rpc_save_default_schedule(
  p_day_of_week integer,
  p_check_in_start time,
  p_on_time_until time,
  p_late_grace_minutes integer,
  p_check_in_end time,
  p_check_out_start time,
  p_check_out_end time,
  p_is_active boolean default true,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public
as $$
  select public.rpc_save_schedule(
    null,
    p_day_of_week,
    p_check_in_start,
    p_on_time_until,
    p_late_grace_minutes,
    p_check_in_end,
    p_check_out_start,
    p_check_out_end,
    p_is_active,
    p_idempotency_key
  );
$$;

revoke all on function public.rpc_save_default_schedule(integer, time, time, integer, time, time, time, boolean, uuid) from public, anon;
grant execute on function public.rpc_save_default_schedule(integer, time, time, integer, time, time, time, boolean, uuid) to authenticated;

-- Presisi7 | Maintenance cleanup smoke test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/maintenance_cleanup_smoke.sql

begin;

insert into presisi7_private.idempotency_keys (key, scope, fingerprint, created_at)
values (gen_random_uuid(), 'test_cleanup', repeat('b', 64), now() - interval '40 days');

insert into presisi7_private.rate_limits (bucket, window_start, hit_count)
values ('test_cleanup', now() - interval '10 days', 1);

insert into presisi7_private.job_runs (id, job_name, run_date, status, started_at)
values (gen_random_uuid(), 'test_cleanup', current_date, 'success', now() - interval '200 days');

insert into presisi7_private.device_pairings (id, code_hash, device_name, created_at, expires_at)
values (gen_random_uuid(), repeat('a', 64), 'Test Cleanup', now() - interval '40 days', now() - interval '39 days');

do $$
declare
  v_result jsonb;
begin
  v_result := presisi7_private.run_maintenance_cleanup();

  if (v_result->>'idempotency_keys')::integer <> 1 then
    raise exception 'idempotency_keys cleanup failed: %', v_result;
  end if;
  if (v_result->>'rate_limits')::integer <> 1 then
    raise exception 'rate_limits cleanup failed: %', v_result;
  end if;
  if (v_result->>'job_runs')::integer <> 1 then
    raise exception 'job_runs cleanup failed: %', v_result;
  end if;
  if (v_result->>'device_pairings')::integer <> 1 then
    raise exception 'device_pairings cleanup failed: %', v_result;
  end if;

  if exists (
    select 1 from presisi7_private.idempotency_keys where scope = 'test_cleanup'
  ) then
    raise exception 'Old idempotency key must be deleted';
  end if;
end;
$$;

rollback;

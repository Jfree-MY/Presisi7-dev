-- Presisi7 | Scheduler health smoke test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/scheduler_health_smoke.sql

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('9f9f9f9f-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.health@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('9e9e9e9e-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'siswa.health@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('9f9f9f9f-1111-4111-8111-111111111111', 'Admin Health', 'admin'),
  ('9e9e9e9e-2222-4222-8222-222222222222', 'Siswa Health', 'siswa');

set local role authenticated;

do $$
declare
  v_admin uuid := '9f9f9f9f-1111-4111-8111-111111111111';
  v_siswa uuid := '9e9e9e9e-2222-4222-8222-222222222222';
  v_res jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_scheduler_health();
  if v_res->>'code' <> 'SCHEDULER_HEALTH' then
    raise exception 'Admin scheduler health failed: %', v_res;
  end if;
  if v_res->'data'->'job' is null then
    raise exception 'Scheduler job must be returned: %', v_res;
  end if;
  if v_res->'data'->'cleanup'->'job' is null then
    raise exception 'Cleanup job must be returned: %', v_res;
  end if;
  if v_res->'data'->'cleanup'->'job'->>'jobname' <> 'presisi7-maintenance-cleanup' then
    raise exception 'Unexpected cleanup job: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_siswa, 'role', 'authenticated')::text, true);
  v_res := public.rpc_scheduler_health();
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Siswa must not read scheduler health: %', v_res;
  end if;
end;
$$;

reset role;

do $$
begin
  if has_function_privilege('anon', 'public.rpc_scheduler_health()', 'EXECUTE') then
    raise exception 'anon must not execute rpc_scheduler_health';
  end if;
end;
$$;

rollback;

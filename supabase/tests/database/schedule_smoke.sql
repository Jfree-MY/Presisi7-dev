-- Presisi7 | Fase 2 schedule smoke test
-- Run against a development database only. Everything is rolled back.

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('92000001-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.schedule@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('92000002-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tu.schedule@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('92000003-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'piket.schedule@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('92000001-1111-4111-8111-111111111111', 'Admin Schedule', 'admin'),
  ('92000002-1111-4111-8111-111111111111', 'TU Schedule', 'petugas_tu'),
  ('92000003-1111-4111-8111-111111111111', 'Piket Schedule', 'petugas_piket');

insert into public.academic_years (id, name, start_date, end_date, is_active)
values ('93000001-1111-4111-8111-111111111111', '2045/2046 Schedule', '2045-07-01', '2046-06-30', false);

insert into public.classes (id, academic_year_id, name, grade_level)
values ('93000002-1111-4111-8111-111111111111', '93000001-1111-4111-8111-111111111111', 'X Schedule', 10);

set local role authenticated;

do $test$
declare
  v_admin uuid := '92000001-1111-4111-8111-111111111111';
  v_tu uuid := '92000002-1111-4111-8111-111111111111';
  v_piket uuid := '92000003-1111-4111-8111-111111111111';
  v_class uuid := '93000002-1111-4111-8111-111111111111';
  v_res jsonb;
  v_count integer;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_save_schedule(v_class, 1, '06:30', '07:15', 10, '08:00', '13:00', '17:00', true, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Schedule create failed: %', v_res;
  end if;

  v_res := public.rpc_save_schedule(v_class, 1, '06:45', '07:30', 15, '08:15', '13:00', '17:00', true, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Schedule update failed: %', v_res;
  end if;

  select count(*) into v_count
  from public.schedules
  where class_id = v_class and day_of_week = 1 and is_active = true;
  if v_count <> 1 then
    raise exception 'Expected one active schedule, got %', v_count;
  end if;

  v_res := public.rpc_save_schedule(v_class, 1, '07:15', '06:30', 10, '08:00', '13:00', '17:00', true, gen_random_uuid());
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Invalid time order must fail: %', v_res;
  end if;

  v_res := public.rpc_save_default_schedule(1, '07:00', '07:30', 0, '08:00', '13:00', '16:00', true, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) or (v_res->'data'->>'class_id') is not null then
    raise exception 'Default schedule failed: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_tu, 'role', 'authenticated')::text, true);
  v_res := public.rpc_save_schedule(v_class, 2, '06:30', '07:15', 10, '08:00', '13:00', '17:00', true, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'TU schedule create failed: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_piket, 'role', 'authenticated')::text, true);
  v_res := public.rpc_save_schedule(v_class, 3, '06:30', '07:15', 10, '08:00', '13:00', '17:00', true, gen_random_uuid());
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Piket must not save schedule: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_res := public.rpc_save_schedule(v_class, 1, '06:45', '07:30', 15, '08:15', '13:00', '17:00', false, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Schedule disable failed: %', v_res;
  end if;

  select count(*) into v_count
  from public.schedules
  where class_id = v_class and day_of_week = 1 and is_active = true;
  if v_count <> 0 then
    raise exception 'Schedule disable left an active row';
  end if;
end;
$test$;

reset role;
rollback;

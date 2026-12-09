-- Presisi7 | Fase 2 calendar smoke test
-- Run against a development database only. Everything is rolled back.

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('94000001-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.calendar@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('94000002-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tu.calendar@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('94000003-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'piket.calendar@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('94000001-1111-4111-8111-111111111111', 'Admin Calendar', 'admin'),
  ('94000002-1111-4111-8111-111111111111', 'TU Calendar', 'petugas_tu'),
  ('94000003-1111-4111-8111-111111111111', 'Piket Calendar', 'petugas_piket');

insert into public.academic_years (id, name, start_date, end_date, is_active)
values ('95000001-1111-4111-8111-111111111111', '2047/2048 Calendar', '2047-07-01', '2048-06-30', false);

set local role authenticated;

do $test$
declare
  v_admin uuid := '94000001-1111-4111-8111-111111111111';
  v_tu uuid := '94000002-1111-4111-8111-111111111111';
  v_piket uuid := '94000003-1111-4111-8111-111111111111';
  v_year uuid := '95000001-1111-4111-8111-111111111111';
  v_res jsonb;
  v_count integer;
  v_id uuid;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_generate_weekend_holidays(v_year, true, true, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'inserted_count')::integer < 100 then
    raise exception 'Weekend generation failed: %', v_res;
  end if;

  v_res := public.rpc_generate_weekend_holidays(v_year, true, true, gen_random_uuid());
  if (v_res->'data'->>'inserted_count')::integer <> 0 then
    raise exception 'Weekend generation must be idempotent: %', v_res;
  end if;

  select count(*) into v_count
  from public.school_calendar
  where calendar_date between '2047-07-01' and '2048-06-30'
    and day_type = 'holiday'
    and description = 'Libur akhir pekan';
  if v_count < 100 then
    raise exception 'Weekend rows missing: %', v_count;
  end if;

  v_res := public.rpc_save_holiday('2047-08-01', '2047-08-02', 'holiday', 'Uji libur custom', gen_random_uuid());
  if (v_res->'data'->>'inserted_count')::integer <> 2 then
    raise exception 'Custom holiday failed: %', v_res;
  end if;

  v_res := public.rpc_save_holiday('2047-08-01', '2047-08-02', 'holiday', 'Uji libur custom', gen_random_uuid());
  if (v_res->'data'->>'inserted_count')::integer <> 0
     or (v_res->'data'->>'skipped_count')::integer <> 2 then
    raise exception 'Custom holiday duplicate must skip: %', v_res;
  end if;

  select id into v_id
  from public.school_calendar
  where calendar_date = '2047-08-01';

  v_res := public.rpc_delete_calendar_entry(v_id, 'Uji hapus entri kalender', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Calendar delete failed: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_tu, 'role', 'authenticated')::text, true);
  v_res := public.rpc_save_holiday('2047-09-01', '2047-09-01', 'no_school', 'Uji TU kalender', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'TU calendar save failed: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_piket, 'role', 'authenticated')::text, true);
  v_res := public.rpc_save_holiday('2047-10-01', '2047-10-01', 'holiday', 'Uji piket dilarang', gen_random_uuid());
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Piket must not edit calendar: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_res := public.rpc_remove_weekend_holidays(v_year, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Weekend removal failed: %', v_res;
  end if;
end;
$test$;

reset role;
rollback;

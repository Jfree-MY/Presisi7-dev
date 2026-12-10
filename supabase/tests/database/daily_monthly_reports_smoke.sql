-- Presisi7 | Fase 3 daily/monthly report smoke test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/daily_monthly_reports_smoke.sql

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('92000020-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.daily@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('92000021-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wali.daily@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('92000022-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wali2.daily@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('92000023-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'siswa.daily@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('92000020-1111-4111-8111-111111111111', 'Admin Harian', 'admin'),
  ('92000021-1111-4111-8111-111111111111', 'Wali Harian', 'wali_kelas'),
  ('92000022-1111-4111-8111-111111111111', 'Wali Lain Harian', 'wali_kelas'),
  ('92000023-1111-4111-8111-111111111111', 'Siswa Harian', 'siswa');

insert into public.academic_years (id, name, start_date, end_date, is_active) values
  ('92000000-1111-4111-8111-111111111111', '2035/2036 Harian', '2035-07-01', '2036-06-30', false);

insert into public.classes (id, academic_year_id, name, grade_level, homeroom_teacher_id) values
  ('92000001-1111-4111-8111-111111111111', '92000000-1111-4111-8111-111111111111', 'X Harian', 10, '92000021-1111-4111-8111-111111111111'),
  ('92000002-1111-4111-8111-111111111111', '92000000-1111-4111-8111-111111111111', 'XI Harian', 11, '92000022-1111-4111-8111-111111111111');

insert into public.students (id, user_id, nis, full_name) values
  ('92000010-1111-4111-8111-111111111111', '92000023-1111-4111-8111-111111111111', 'DLY-001', 'Siswa Satu Harian'),
  ('92000011-1111-4111-8111-111111111111', null, 'DLY-002', 'Siswa Dua Harian');

insert into public.student_enrollments (student_id, class_id, academic_year_id, is_active, effective_from, effective_to) values
  ('92000010-1111-4111-8111-111111111111', '92000001-1111-4111-8111-111111111111', '92000000-1111-4111-8111-111111111111', true, '2035-07-01', null),
  ('92000011-1111-4111-8111-111111111111', '92000001-1111-4111-8111-111111111111', '92000000-1111-4111-8111-111111111111', true, '2035-07-01', null);

insert into public.attendance (student_id, class_id, academic_year_id, attendance_date, status, check_in_at) values
  ('92000010-1111-4111-8111-111111111111', '92000001-1111-4111-8111-111111111111', '92000000-1111-4111-8111-111111111111', '2035-08-01', 'hadir', '2035-08-01 07:10:00+07'),
  ('92000011-1111-4111-8111-111111111111', '92000001-1111-4111-8111-111111111111', '92000000-1111-4111-8111-111111111111', '2035-08-01', 'terlambat', '2035-08-01 07:45:00+07'),
  ('92000010-1111-4111-8111-111111111111', '92000001-1111-4111-8111-111111111111', '92000000-1111-4111-8111-111111111111', '2036-02-29', 'izin', null);

set local role authenticated;

do $test$
declare
  v_admin uuid := '92000020-1111-4111-8111-111111111111';
  v_wali uuid := '92000021-1111-4111-8111-111111111111';
  v_siswa uuid := '92000023-1111-4111-8111-111111111111';
  v_res jsonb;
  v_rows jsonb;
  v_row jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- Daily report: one recorded, one unrecorded student.
  v_res := public.rpc_attendance_daily_report('2035-08-01', '92000001-1111-4111-8111-111111111111', null, 500, 0);
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Daily report failed: %', v_res;
  end if;
  if (v_res->'data'->>'total')::integer <> 2 then
    raise exception 'Daily report must include two students: %', v_res;
  end if;
  v_rows := v_res->'data'->'rows';
  select value into v_row from jsonb_array_elements(v_rows) where value->>'student_name' = 'Siswa Satu Harian';
  if v_row->>'status' <> 'hadir' or v_row->>'check_in' <> '07:10' then
    raise exception 'Daily recorded row wrong: %', v_row;
  end if;
  if v_row->>'nis' <> 'DLY-001' then
    raise exception 'Admin must see full NIS: %', v_row;
  end if;

  -- A date without any record must return null status, not drop the student.
  v_res := public.rpc_attendance_daily_report('2035-08-02', '92000001-1111-4111-8111-111111111111', null, 500, 0);
  if (v_res->'data'->>'total')::integer <> 2 then
    raise exception 'Daily unrecorded date must still list students: %', v_res;
  end if;
  if exists (select 1 from jsonb_array_elements(v_res->'data'->'rows') where value->>'status' is not null) then
    raise exception 'Unrecorded status must be null: %', v_res->'data'->'rows';
  end if;

  -- Class and search filters.
  v_res := public.rpc_attendance_daily_report('2035-08-01', '92000002-1111-4111-8111-111111111111', null, 500, 0);
  if (v_res->'data'->>'total')::integer <> 0 then
    raise exception 'Daily class filter must exclude other classes: %', v_res;
  end if;

  v_res := public.rpc_attendance_daily_report('2035-08-01', '92000001-1111-4111-8111-111111111111', 'Satu', 500, 0);
  if (v_res->'data'->>'total')::integer <> 1 then
    raise exception 'Daily search filter failed: %', v_res;
  end if;

  -- Monthly report: 28 days in Feb 2035, 29 in Feb 2036 (leap year).
  v_res := public.rpc_attendance_monthly_report('2035-02-01', '92000001-1111-4111-8111-111111111111', null, 500, 0);
  if (v_res->'data'->>'days')::integer <> 28 then
    raise exception 'Feb 2035 must have 28 days: %', v_res->'data'->>'days';
  end if;

  v_res := public.rpc_attendance_monthly_report('2036-02-01', '92000001-1111-4111-8111-111111111111', null, 500, 0);
  if (v_res->'data'->>'days')::integer <> 29 then
    raise exception 'Feb 2036 must have 29 days: %', v_res->'data'->>'days';
  end if;
  v_rows := v_res->'data'->'rows';
  select value into v_row from jsonb_array_elements(v_rows) where value->>'student_name' = 'Siswa Satu Harian';
  if (v_row->>'izin')::integer <> 1 or (v_row->>'recorded')::integer <> 1 then
    raise exception 'Monthly counts wrong: %', v_row;
  end if;
  if v_row->'statuses'->>'29' <> 'izin' then
    raise exception 'Monthly statuses must be keyed by day number: %', v_row->'statuses';
  end if;
  if (v_row->>'attendance_rate')::numeric <> 0 then
    raise exception 'Izin-only month must have 0%% attendance rate: %', v_row;
  end if;

  -- Monthly with both statuses (Aug 2035): hadir + terlambat = 100%% under default formula.
  v_res := public.rpc_attendance_monthly_report('2035-08-01', '92000001-1111-4111-8111-111111111111', null, 500, 0);
  if (v_res->'data'->>'total')::integer <> 2 then
    raise exception 'Monthly August must include two students: %', v_res;
  end if;
  select value into v_row from jsonb_array_elements(v_res->'data'->'rows') where value->>'student_name' = 'Siswa Dua Harian';
  if v_row->'statuses'->>'1' <> 'terlambat' or (v_row->>'attendance_rate')::numeric <> 100 then
    raise exception 'Terlambat must count as present: %', v_row;
  end if;

  -- Role scoping: wali only their class; siswa only themselves with masked NIS.
  perform set_config('request.jwt.claims', json_build_object('sub', v_wali, 'role', 'authenticated')::text, true);
  v_res := public.rpc_attendance_daily_report('2035-08-01', '92000001-1111-4111-8111-111111111111', null, 500, 0);
  if (v_res->'data'->>'total')::integer <> 2 then
    raise exception 'Wali daily scope failed: %', v_res;
  end if;
  v_res := public.rpc_attendance_monthly_report('2035-08-01', '92000002-1111-4111-8111-111111111111', null, 500, 0);
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Wali must not read another class monthly report: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_siswa, 'role', 'authenticated')::text, true);
  v_res := public.rpc_attendance_monthly_report('2035-08-01', '92000001-1111-4111-8111-111111111111', null, 500, 0);
  if (v_res->'data'->>'total')::integer <> 1 then
    raise exception 'Siswa monthly scope failed: %', v_res;
  end if;
  if (v_res->'data'->'rows'->0->>'nis') <> 'DL***01' then
    raise exception 'Siswa NIS must be masked: %', v_res->'data'->'rows'->0->>'nis';
  end if;

  -- Validation.
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_res := public.rpc_attendance_monthly_report('1999-01-01', null, null, 500, 0);
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Out-of-range year must be rejected: %', v_res;
  end if;
  v_res := public.rpc_attendance_daily_report(null, null, null, 500, 0);
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Null date must be rejected: %', v_res;
  end if;
end;
$test$;

reset role;
rollback;





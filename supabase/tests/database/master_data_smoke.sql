-- Presisi7 | Fase 2 master data smoke test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/master_data_smoke.sql

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('90000001-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.master@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('90000002-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tu.master@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('90000003-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wali.master@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('90000001-1111-4111-8111-111111111111', 'Admin Master', 'admin'),
  ('90000002-1111-4111-8111-111111111111', 'TU Master', 'petugas_tu'),
  ('90000003-1111-4111-8111-111111111111', 'Wali Master', 'wali_kelas');

set local role authenticated;

do $test$
declare
  v_admin uuid := '90000001-1111-4111-8111-111111111111';
  v_tu uuid := '90000002-1111-4111-8111-111111111111';
  v_wali uuid := '90000003-1111-4111-8111-111111111111';
  v_res jsonb;
  v_year_id uuid;
  v_class_id uuid;
  v_class2_id uuid;
  v_student_id uuid;
  v_key uuid := gen_random_uuid();
  v_status public.attendance_status;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_save_academic_year('2035/2036 Uji', '2035-07-01', '2036-06-30', true, v_key);
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Academic year create failed: %', v_res;
  end if;
  v_year_id := (v_res->'data'->>'id')::uuid;

  v_res := public.rpc_save_academic_year('2035/2036 Uji', '2035-07-01', '2036-06-30', true, v_key);
  if coalesce((v_res->'data'->>'replayed')::boolean, false) is not true then
    raise exception 'Academic year replay missing: %', v_res;
  end if;

  v_res := public.rpc_create_class(v_year_id, 'X Uji', 10, v_wali, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Class create failed: %', v_res;
  end if;
  v_class_id := (v_res->'data'->>'id')::uuid;

  v_res := public.rpc_create_student('MD-001', 'Siswa Master', 'L', null, v_class_id, v_year_id, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Student create failed: %', v_res;
  end if;
  v_student_id := (v_res->'data'->>'id')::uuid;

  v_res := public.rpc_create_student('MD-001', 'Siswa Duplikat', 'L', null, null, null, gen_random_uuid());
  if v_res->>'code' <> 'CONFLICT' then
    raise exception 'Duplicate NIS must conflict: %', v_res;
  end if;

  v_res := public.rpc_create_class(v_year_id, 'XI Uji', 11, v_wali, gen_random_uuid());
  if v_res->>'code' <> 'CONFLICT' then
    raise exception 'Homeroom teacher must not lead two classes: %', v_res;
  end if;

  v_res := public.rpc_create_class(v_year_id, 'XI Uji', 11, null, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Second class create failed: %', v_res;
  end if;
  v_class2_id := (v_res->'data'->>'id')::uuid;

  v_res := public.rpc_update_student(
    v_student_id,
    'MD-001',
    'Siswa Master Diperbarui',
    'P',
    '99887766',
    v_class2_id,
    v_year_id,
    gen_random_uuid()
  );
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Student update failed: %', v_res;
  end if;

  if not exists (
    select 1 from public.students
    where id = v_student_id
      and full_name = 'Siswa Master Diperbarui'
      and gender = 'P'
      and nisn = '99887766'
  ) then
    raise exception 'Student identity fields were not updated';
  end if;

  if not exists (
    select 1 from public.student_enrollments
    where student_id = v_student_id
      and class_id = v_class2_id
      and academic_year_id = v_year_id
      and is_active = true
  ) then
    raise exception 'Student class change was not enrolled';
  end if;

  v_res := public.rpc_set_student_active(v_student_id, false, 'Uji nonaktif siswa', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Student deactivate failed: %', v_res;
  end if;

  if exists (
    select 1 from public.student_enrollments
    where student_id = v_student_id and is_active = true
  ) then
    raise exception 'Deactivation must close active enrollment';
  end if;

  v_res := public.rpc_set_student_active(v_student_id, true, 'Uji aktif kembali', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Student activate failed: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_tu, 'role', 'authenticated')::text, true);
  v_res := public.rpc_save_academic_year('2036/2037 Uji', '2036-07-01', '2037-06-30', false, gen_random_uuid());
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'TU must not create academic year: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_wali, 'role', 'authenticated')::text, true);
  v_res := public.rpc_create_student('MD-002', 'Siswa Wali', 'P', null, null, null, gen_random_uuid());
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Wali must not create students: %', v_res;
  end if;
end;
$test$;

reset role;
rollback;

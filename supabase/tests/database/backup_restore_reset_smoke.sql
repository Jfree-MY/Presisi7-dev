-- Presisi7 | Backup, restore, and reset smoke test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/backup_restore_reset_smoke.sql

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('92000001-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.backup@presisi7.invalid', crypt('BackupAdmin2026!', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('92000002-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tu.backup@presisi7.invalid', crypt('BackupTu2026!', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('92000003-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'siswa.backup@presisi7.invalid', crypt('BackupSiswa2026!', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('92000001-1111-4111-8111-111111111111', 'Admin Backup', 'admin'),
  ('92000002-1111-4111-8111-111111111111', 'TU Backup', 'petugas_tu'),
  ('92000003-1111-4111-8111-111111111111', 'Siswa Backup', 'siswa');

insert into public.academic_years (id, name, start_date, end_date, is_active)
values ('93000001-1111-4111-8111-111111111111', '2041/2042 Backup', '2041-07-01', '2042-06-30', false);

insert into public.classes (id, academic_year_id, name, grade_level, homeroom_teacher_id)
values ('93000002-1111-4111-8111-111111111111', '93000001-1111-4111-8111-111111111111', 'X Backup', 10, '92000002-1111-4111-8111-111111111111');

insert into public.students (id, nis, full_name, gender, user_id)
values ('93000003-1111-4111-8111-111111111111', 'BK-001', 'Siswa Backup', 'L', '92000003-1111-4111-8111-111111111111');

insert into public.student_enrollments (student_id, class_id, academic_year_id, is_active, effective_from)
values (
  '93000003-1111-4111-8111-111111111111',
  '93000002-1111-4111-8111-111111111111',
  '93000001-1111-4111-8111-111111111111',
  true,
  '2041-07-01'
);


do $test$
declare
  v_admin uuid := '92000001-1111-4111-8111-111111111111';
  v_tu uuid := '92000002-1111-4111-8111-111111111111';
  v_siswa uuid := '92000003-1111-4111-8111-111111111111';
  v_tu_hash text;
  v_backup jsonb;
  v_res jsonb;
begin
  select encrypted_password into v_tu_hash from auth.users where id = v_tu;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_create_backup();
  if not coalesce((v_res->>'success')::boolean, false)
     or coalesce((v_res->'data'->'counts'->>'students')::integer, 0) < 1 then
    raise exception 'Backup failed: %', v_res;
  end if;
  v_backup := v_res->'data';

  perform set_config('request.jwt.claims', json_build_object('sub', v_tu, 'role', 'authenticated')::text, true);
  v_res := public.rpc_backup_summary();
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'TU must not read backup summary: %', v_res;
  end if;
  v_res := public.rpc_create_backup();
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'TU must not create backup: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_restore_backup(v_backup, 'Uji pulihkan tanpa reset', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Restore failed: %', v_res;
  end if;

  v_res := public.rpc_reset_app_data('Uji reset data', 'SALAH', gen_random_uuid());
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Reset must require confirmation phrase: %', v_res;
  end if;

  v_res := public.rpc_reset_app_data('Uji reset data', 'HAPUS SEMUA DATA', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Reset failed: %', v_res;
  end if;
  if exists (select 1 from public.students where id = '93000003-1111-4111-8111-111111111111') then
    raise exception 'Reset must remove students';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = v_admin and role = 'admin'
  ) then
    raise exception 'Reset must keep admin accounts';
  end if;
  if exists (select 1 from public.profiles where id = v_tu) then
    raise exception 'Reset must remove non-admin accounts';
  end if;
  if exists (select 1 from auth.users where id = v_tu or id = v_siswa) then
    raise exception 'Reset must remove non-admin auth users';
  end if;

  v_res := public.rpc_restore_backup(v_backup, 'Uji pulihkan setelah reset', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Restore after reset failed: %', v_res;
  end if;
  if coalesce((v_res->'data'->>'accounts_restored')::integer, 0) < 2 then
    raise exception 'Restore must recreate the student and TU accounts: %', v_res;
  end if;
  if not exists (
    select 1 from auth.users
    where id = v_tu and encrypted_password = v_tu_hash
  ) then
    raise exception 'Restore must keep the TU password hash';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = v_siswa and role = 'siswa'
  ) then
    raise exception 'Restore must bring the student profile back';
  end if;
  if not exists (
    select 1 from auth.identities
    where user_id = v_siswa and provider = 'email'
  ) then
    raise exception 'Restore must create the email identity for login';
  end if;
  if not exists (
    select 1 from public.students
    where id = '93000003-1111-4111-8111-111111111111' and user_id = v_siswa
  ) then
    raise exception 'Restore must relink the student account';
  end if;
  if not exists (
    select 1 from public.classes
    where id = '93000002-1111-4111-8111-111111111111' and homeroom_teacher_id = v_tu
  ) then
    raise exception 'Restore must relink the homeroom teacher';
  end if;
  if not exists (select 1 from public.students where id = '93000003-1111-4111-8111-111111111111') then
    raise exception 'Restore must bring the student back';
  end if;
  if not exists (
    select 1 from public.student_enrollments
    where student_id = '93000003-1111-4111-8111-111111111111'
  ) then
    raise exception 'Restore must bring the enrollment back';
  end if;
  if not exists (
    select 1 from public.classes
    where id = '93000002-1111-4111-8111-111111111111'
  ) then
    raise exception 'Restore must bring the class back';
  end if;
end;
$test$;

rollback;

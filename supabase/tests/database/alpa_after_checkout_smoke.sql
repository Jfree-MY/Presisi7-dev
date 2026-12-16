-- Presisi7 | Alpa after checkout smoke test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/alpa_after_checkout_smoke.sql

begin;

-- Homeroom teacher for class A; alpa/bolos must notify this profile.
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values (
  'c9a9a9a9-1111-4111-8111-111111111111',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'wali.alpa@presisi7.invalid', '',
  now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()
);

insert into public.profiles (id, full_name, role)
values ('c9a9a9a9-1111-4111-8111-111111111111', 'Wali Kelas Alpa Uji', 'wali_kelas');

-- Fixed Thursday, independent of the real calendar.
delete from public.school_calendar where calendar_date = date '2026-12-17';

-- Simulate a day without the default-school schedule so a class with no
-- class-specific schedule resolves to NULL. Class-level fixtures below keep
-- their own schedules, so cutoff assertions still apply.
update public.schedules
set is_active = false
where class_id is null and day_of_week = 4;

create temporary table p7_test_year(id uuid) on commit drop;

do $$
declare
  v_id uuid;
begin
  select id into v_id
  from public.academic_years
  where date '2026-12-17' between start_date and end_date
  order by start_date desc
  limit 1;

  if v_id is null then
    raise exception 'Tidak ada tahun ajaran yang mencakup 2026-12-17';
  end if;

  insert into p7_test_year (id) values (v_id);
end;
$$;

insert into public.classes (id, academic_year_id, name, grade_level, homeroom_teacher_id)
values
  ('b8b8b8b8-1111-4111-8111-111111111111', (select id from p7_test_year), 'X Alpa A', 10, 'c9a9a9a9-1111-4111-8111-111111111111'),
  ('b8b8b8b8-2222-4222-8222-222222222222', (select id from p7_test_year), 'X Alpa B', 10, null),
  ('b8b8b8b8-3333-4333-8333-333333333333', (select id from p7_test_year), 'X Alpa C', 10, null),
  ('b8b8b8b8-4444-4444-8444-444444444444', (select id from p7_test_year), 'X Alpa D', 10, null);

insert into public.students (id, nis, full_name, gender, is_active) values
  ('c8c8c8c8-1111-4111-8111-111111111111', 'ALPA-001', 'Siswa Alpa Satu', 'L', true),
  ('c8c8c8c8-2222-4222-8222-222222222222', 'ALPA-002', 'Siswa Hadir Dua', 'P', true),
  ('c8c8c8c8-3333-4333-8333-333333333333', 'ALPA-003', 'Siswa Alpa Tiga', 'L', true),
  ('c8c8c8c8-4444-4444-8444-444444444444', 'ALPA-004', 'Siswa Fallback Empat', 'P', true),
  ('c8c8c8c8-5555-4555-8555-555555555555', 'ALPA-005', 'Siswa Tanpa Jadwal Lima', 'L', true);

insert into public.student_enrollments (id, student_id, class_id, academic_year_id, is_active, effective_from)
values
  ('d8d8d8d8-1111-4111-8111-111111111111', 'c8c8c8c8-1111-4111-8111-111111111111', 'b8b8b8b8-1111-4111-8111-111111111111', (select id from p7_test_year), true, date '2026-12-01'),
  ('d8d8d8d8-2222-4222-8222-222222222222', 'c8c8c8c8-2222-4222-8222-222222222222', 'b8b8b8b8-1111-4111-8111-111111111111', (select id from p7_test_year), true, date '2026-12-01'),
  ('d8d8d8d8-3333-4333-8333-333333333333', 'c8c8c8c8-3333-4333-8333-333333333333', 'b8b8b8b8-2222-4222-8222-222222222222', (select id from p7_test_year), true, date '2026-12-01'),
  ('d8d8d8d8-4444-4444-8444-444444444444', 'c8c8c8c8-4444-4444-8444-444444444444', 'b8b8b8b8-3333-4333-8333-333333333333', (select id from p7_test_year), true, date '2026-12-01'),
  ('d8d8d8d8-5555-4555-8555-555555555555', 'c8c8c8c8-5555-4555-8555-555555555555', 'b8b8b8b8-4444-4444-8444-444444444444', (select id from p7_test_year), true, date '2026-12-01');

insert into public.schedules (
  id, class_id, day_of_week, check_in_start, on_time_until,
  late_grace_minutes, check_in_end, check_out_start, check_out_end, is_active
)
values
  ('e8e8e8e8-1111-4111-8111-111111111111', 'b8b8b8b8-1111-4111-8111-111111111111', 4, '07:00', '07:15', 0, '07:30', '15:00', '18:00', true),
  ('e8e8e8e8-2222-4222-8222-222222222222', 'b8b8b8b8-2222-4222-8222-222222222222', 4, '15:00', '15:15', 0, '15:30', '17:00', '20:00', true),
  ('e8e8e8e8-3333-4333-8333-333333333333', 'b8b8b8b8-3333-4333-8333-333333333333', 4, '07:00', '07:15', 0, '10:00', '15:00', '23:00', true);

insert into public.attendance (id, student_id, class_id, academic_year_id, attendance_date, status, check_in_at)
values (
  'f8f8f8f8-2222-4222-8222-222222222222',
  'c8c8c8c8-2222-4222-8222-222222222222',
  'b8b8b8b8-1111-4111-8111-111111111111',
  (select id from p7_test_year),
  date '2026-12-17',
  'hadir',
  timestamptz '2026-12-17 07:05:00+07'
);

do $$
declare
  v_res jsonb;
  v_status text;
  v_count integer;
  v_notif integer;
  v_basis text;
  v_checkin timestamptz;
  v_checkout timestamptz;
begin
  -- 17:00 is before the 18:00 checkout end: no fixture student may be created.
  v_res := public.rpc_mark_daily_alpa(gen_random_uuid(), timestamptz '2026-12-17 17:00:00+07');
  if v_res->>'code' <> 'ALPA_JOB_COMPLETED' then
    raise exception 'Run sebelum cutoff gagal: %', v_res;
  end if;
  -- The job touches the whole school, so assertions focus on fixture students.
  if exists (
    select 1 from public.attendance
    where student_id in (
      'c8c8c8c8-1111-4111-8111-111111111111',
      'c8c8c8c8-3333-4333-8333-333333333333',
      'c8c8c8c8-4444-4444-8444-444444444444'
    )
      and attendance_date = date '2026-12-17'
  ) then
    raise exception 'Alpa dibuat sebelum batas pulang';
  end if;

  -- A class without an effective schedule is skipped, never counted as failed.
  if (v_res->'data'->>'failed')::int <> 0 then
    raise exception 'Kelas tanpa jadwal tidak boleh dihitung gagal: %', v_res->'data';
  end if;
  if (v_res->'data'->>'no_schedule')::int < 1 then
    raise exception 'Hitungan no_schedule tidak tercatat: %', v_res->'data';
  end if;
  if exists (
    select 1 from public.attendance
    where student_id = 'c8c8c8c8-5555-4555-8555-555555555555'
      and attendance_date = date '2026-12-17'
  ) then
    raise exception 'Siswa tanpa jadwal tidak boleh dibuat alpa';
  end if;

  -- 18:05 is after class A's 18:00 checkout end.
  v_res := public.rpc_mark_daily_alpa(gen_random_uuid(), timestamptz '2026-12-17 18:05:00+07');
  if v_res->>'code' <> 'ALPA_JOB_COMPLETED' then
    raise exception 'Run setelah cutoff gagal: %', v_res;
  end if;

  select status into v_status from public.attendance
  where student_id = 'c8c8c8c8-1111-4111-8111-111111111111'
    and attendance_date = date '2026-12-17';
  if v_status <> 'alpa' then
    raise exception 'Status kelas A harus alpa, dapat %', v_status;
  end if;

  select metadata->>'cutoff_basis' into v_basis from public.attendance_events
  where student_id = 'c8c8c8c8-1111-4111-8111-111111111111'
    and event_type = 'auto_alpa';
  if v_basis <> 'check_out_end' then
    raise exception 'Basis cutoff harus check_out_end, dapat %', v_basis;
  end if;

  -- A checked-in student without a checkout scan becomes bolos. The check-in
  -- timestamp is preserved and class B's 20:00 cutoff is not processed yet.
  select status, check_in_at, check_out_at into v_status, v_checkin, v_checkout
  from public.attendance
  where student_id = 'c8c8c8c8-2222-4222-8222-222222222222'
    and attendance_date = date '2026-12-17';
  if v_status <> 'bolos' then
    raise exception 'Siswa tanpa scan pulang harus bolos, dapat %', v_status;
  end if;
  if v_checkin is null or v_checkout is not null then
    raise exception 'Waktu check-in harus dipertahankan tanpa check-out, dapat % / %', v_checkin, v_checkout;
  end if;

  select count(*) into v_count from public.attendance_events
  where student_id = 'c8c8c8c8-2222-4222-8222-222222222222'
    and event_type = 'auto_bolos'
    and metadata->>'previous_status' = 'hadir';
  if v_count <> 1 then
    raise exception 'Event auto_bolos tidak tercatat: %', v_count;
  end if;

  -- Alpa and bolos must notify the homeroom teacher of class A.
  select count(*) into v_notif from public.notifications
  where recipient_id = 'c9a9a9a9-1111-4111-8111-111111111111'
    and type in ('attendance.alpa', 'attendance.bolos');
  if v_notif <> 2 then
    raise exception 'Notifikasi wali kelas harus 2, dapat %', v_notif;
  end if;
  if not exists (
    select 1 from public.notifications
    where recipient_id = 'c9a9a9a9-1111-4111-8111-111111111111'
      and type = 'attendance.alpa'
      and metadata->>'student_id' = 'c8c8c8c8-1111-4111-8111-111111111111'
  ) then
    raise exception 'Notifikasi alpa tidak berisi siswa yang benar';
  end if;
  if not exists (
    select 1 from public.notifications
    where recipient_id = 'c9a9a9a9-1111-4111-8111-111111111111'
      and type = 'attendance.bolos'
      and metadata->>'student_id' = 'c8c8c8c8-2222-4222-8222-222222222222'
  ) then
    raise exception 'Notifikasi bolos tidak berisi siswa yang benar';
  end if;

  if exists (
    select 1 from public.attendance
    where student_id = 'c8c8c8c8-3333-4333-8333-333333333333'
      and attendance_date = date '2026-12-17'
  ) then
    raise exception 'Kelas B belum boleh diproses sebelum 20:00';
  end if;

  -- Running again must not duplicate attendance or events.
  v_res := public.rpc_mark_daily_alpa(gen_random_uuid(), timestamptz '2026-12-17 19:05:00+07');
  if v_res->>'code' <> 'ALPA_JOB_COMPLETED' then
    raise exception 'Run ulang gagal: %', v_res;
  end if;

  select count(*) into v_count from public.attendance
  where student_id = 'c8c8c8c8-1111-4111-8111-111111111111'
    and attendance_date = date '2026-12-17';
  if v_count <> 1 then
    raise exception 'Attendance ganda untuk siswa alpa: %', v_count;
  end if;

  select count(*) into v_count from public.attendance_events
  where student_id = 'c8c8c8c8-1111-4111-8111-111111111111'
    and event_type = 'auto_alpa';
  if v_count <> 1 then
    raise exception 'Event auto_alpa ganda: %', v_count;
  end if;

  select count(*) into v_count from public.notifications
  where recipient_id = 'c9a9a9a9-1111-4111-8111-111111111111'
    and type in ('attendance.alpa', 'attendance.bolos');
  if v_count <> 2 then
    raise exception 'Run ulang tidak boleh menggandakan notifikasi: %', v_count;
  end if;

  -- 20:05 passes class B's 20:00 cutoff.
  v_res := public.rpc_mark_daily_alpa(gen_random_uuid(), timestamptz '2026-12-17 20:05:00+07');
  if v_res->>'code' <> 'ALPA_JOB_COMPLETED' then
    raise exception 'Run kelas B gagal: %', v_res;
  end if;
  select status into v_status from public.attendance
  where student_id = 'c8c8c8c8-3333-4333-8333-333333333333'
    and attendance_date = date '2026-12-17';
  if v_status <> 'alpa' then
    raise exception 'Status kelas B harus alpa, dapat %', v_status;
  end if;

  -- Class C still has a 23:00 checkout end when checkout is required.
  if exists (
    select 1 from public.attendance
    where student_id = 'c8c8c8c8-4444-4444-8444-444444444444'
      and attendance_date = date '2026-12-17'
  ) then
    raise exception 'Kelas C belum boleh diproses sebelum 23:00';
  end if;

  -- With checkout disabled, the fallback cutoff applies (max(08:30, 10:00)).
  update public.school_settings set require_checkout_scan = false where id = 1;

  v_res := public.rpc_mark_daily_alpa(gen_random_uuid(), timestamptz '2026-12-17 11:00:00+07');
  if v_res->>'code' <> 'ALPA_JOB_COMPLETED' then
    raise exception 'Run fallback gagal: %', v_res;
  end if;
  select status into v_status from public.attendance
  where student_id = 'c8c8c8c8-4444-4444-8444-444444444444'
    and attendance_date = date '2026-12-17';
  if v_status <> 'alpa' then
    raise exception 'Status kelas C harus alpa lewat fallback, dapat %', v_status;
  end if;
  select metadata->>'cutoff_basis' into v_basis from public.attendance_events
  where student_id = 'c8c8c8c8-4444-4444-8444-444444444444'
    and event_type = 'auto_alpa';
  if v_basis <> 'fallback' then
    raise exception 'Basis cutoff fallback tidak tercatat, dapat %', v_basis;
  end if;
end;
$$;

rollback;

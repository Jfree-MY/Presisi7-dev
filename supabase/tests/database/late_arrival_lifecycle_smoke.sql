-- Presisi7 | Siklus izin datang terlambat
-- Status laporan sebelum/sesudah persetujuan TU, alpa karena tidak check-in
-- sampai batas izin, terlambat saat check-in dalam batas, dan bolos karena
-- tidak check-out. Semua di-rollback.
--   supabase db query --linked --file supabase/tests/database/late_arrival_lifecycle_smoke.sql

begin;

delete from public.school_calendar where calendar_date = date '2026-12-18';

create temporary table p7_late_year(id uuid) on commit drop;

do $$
declare
  v_id uuid;
  v_start date;
begin
  select id, start_date into v_id, v_start
  from public.academic_years
  where date '2026-12-18' between start_date and end_date
  order by start_date desc
  limit 1;

  if v_id is null then
    raise exception 'Tidak ada tahun ajaran yang mencakup 2026-12-18';
  end if;

  insert into p7_late_year (id) values (v_id);
end;
$$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('a9000001-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.late@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('a9000002-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wali.late@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('a9000001-1111-4111-8111-111111111111', 'Admin Izin Terlambat', 'admin'),
  ('a9000002-1111-4111-8111-111111111111', 'Wali Izin Terlambat', 'wali_kelas');

insert into public.classes (id, academic_year_id, name, grade_level, homeroom_teacher_id)
values (
  'b9000001-1111-4111-8111-111111111111',
  (select id from p7_late_year),
  'X Terlambat A',
  10,
  'a9000002-1111-4111-8111-111111111111'
);

insert into public.schedules (
  class_id, day_of_week, check_in_start, on_time_until,
  late_grace_minutes, check_in_end, check_out_start, check_out_end, is_active
)
values (
  'b9000001-1111-4111-8111-111111111111', 5,
  '07:00', '07:15', 0, '07:30', '15:00', '17:00', true
);

insert into public.students (id, nis, full_name, gender, is_active) values
  ('c9000001-1111-4111-8111-111111111111', 'LT-001', 'Siswa Menunggu TU', 'L', true),
  ('c9000002-1111-4111-8111-111111111111', 'LT-002', 'Siswa Terlambat Tanpa Scan', 'P', true),
  ('c9000003-1111-4111-8111-111111111111', 'LT-003', 'Siswa Terlambat Sudah Scan', 'L', true),
  ('c9000004-1111-4111-8111-111111111111', 'LT-004', 'Siswa Terlambat Alpa', 'P', true);

insert into public.student_enrollments (student_id, class_id, academic_year_id, is_active, effective_from)
select v.student_id, 'b9000001-1111-4111-8111-111111111111', (select id from p7_late_year), true,
  (select start_date from public.academic_years where id = (select id from p7_late_year))
from (values
  ('c9000001-1111-4111-8111-111111111111'::uuid),
  ('c9000002-1111-4111-8111-111111111111'::uuid),
  ('c9000003-1111-4111-8111-111111111111'::uuid),
  ('c9000004-1111-4111-8111-111111111111'::uuid)
) as v(student_id);

insert into public.attendance_requests (
  id, student_id, request_type, start_date, end_date, reason, status,
  submitted_by, day_part, partial_at, verified_by, verified_at
)
values
  ('e9000001-1111-4111-8111-111111111111', 'c9000001-1111-4111-8111-111111111111', 'izin', date '2026-12-18', date '2026-12-18', 'Menunggu keputusan TU', 'pending', 'a9000001-1111-4111-8111-111111111111', 'late_arrival', '09:00', 'a9000002-1111-4111-8111-111111111111', now()),
  ('e9000002-1111-4111-8111-111111111111', 'c9000002-1111-4111-8111-111111111111', 'izin', date '2026-12-18', date '2026-12-18', 'Disetujui batas 10', 'pending', 'a9000001-1111-4111-8111-111111111111', 'late_arrival', '10:00', 'a9000002-1111-4111-8111-111111111111', now()),
  ('e9000003-1111-4111-8111-111111111111', 'c9000003-1111-4111-8111-111111111111', 'izin', date '2026-12-18', date '2026-12-18', 'Disetujui batas 09 sudah scan', 'pending', 'a9000001-1111-4111-8111-111111111111', 'late_arrival', '09:00', 'a9000002-1111-4111-8111-111111111111', now()),
  ('e9000004-1111-4111-8111-111111111111', 'c9000004-1111-4111-8111-111111111111', 'izin', date '2026-12-18', date '2026-12-18', 'Disetujui batas 09 belum scan', 'pending', 'a9000001-1111-4111-8111-111111111111', 'late_arrival', '09:00', 'a9000002-1111-4111-8111-111111111111', now());

update public.attendance_requests
set status = 'approved',
    reviewed_by = 'a9000001-1111-4111-8111-111111111111',
    reviewed_at = now()
where id in (
  'e9000002-1111-4111-8111-111111111111',
  'e9000003-1111-4111-8111-111111111111',
  'e9000004-1111-4111-8111-111111111111'
);

insert into public.attendance (
  student_id, class_id, academic_year_id, attendance_date, status,
  check_in_at, notes, attendance_request_id
)
values
  (
    'c9000002-1111-4111-8111-111111111111', 'b9000001-1111-4111-8111-111111111111',
    (select id from p7_late_year), date '2026-12-18', 'terlambat', null,
    'izin datang terlambat sampai pukul 10.00', 'e9000002-1111-4111-8111-111111111111'
  ),
  (
    'c9000003-1111-4111-8111-111111111111', 'b9000001-1111-4111-8111-111111111111',
    (select id from p7_late_year), date '2026-12-18', 'terlambat',
    timestamptz '2026-12-18 08:45:00+07',
    'izin datang terlambat sampai pukul 09.00', 'e9000003-1111-4111-8111-111111111111'
  ),
  (
    'c9000004-1111-4111-8111-111111111111', 'b9000001-1111-4111-8111-111111111111',
    (select id from p7_late_year), date '2026-12-18', 'terlambat', null,
    'izin datang terlambat sampai pukul 09.00', 'e9000004-1111-4111-8111-111111111111'
  );

update public.school_settings
set require_checkout_scan = true
where id = 1;

do $$
declare
  v_res jsonb;
  v_status public.attendance_status;
  v_check_in timestamptz;
  v_basis text;
  v_count integer;
begin
  -- 08:55: semua masih dalam batas izin masing-masing.
  v_res := public.rpc_mark_daily_alpa(gen_random_uuid(), timestamptz '2026-12-18 08:55:00+07');
  if v_res->>'code' <> 'ALPA_JOB_COMPLETED' then
    raise exception 'Run 08:55 gagal: %', v_res;
  end if;

  select status into v_status from public.attendance
  where student_id = 'c9000004-1111-4111-8111-111111111111' and attendance_date = date '2026-12-18';
  if v_status <> 'terlambat' then
    raise exception 'Sebelum batas izin harus tetap terlambat, dapat %', v_status;
  end if;
  if exists (
    select 1 from public.attendance
    where student_id = 'c9000001-1111-4111-8111-111111111111' and attendance_date = date '2026-12-18'
  ) then
    raise exception 'Pengajuan pending tidak boleh dibuat alpa';
  end if;

  -- 09:05: yang belum scan sampai batas 09:00 menjadi alpa; yang sudah scan
  -- dalam batas tetap terlambat.
  v_res := public.rpc_mark_daily_alpa(gen_random_uuid(), timestamptz '2026-12-18 09:05:00+07');
  if v_res->>'code' <> 'ALPA_JOB_COMPLETED' then
    raise exception 'Run 09:05 gagal: %', v_res;
  end if;

  select status into v_status from public.attendance
  where student_id = 'c9000004-1111-4111-8111-111111111111' and attendance_date = date '2026-12-18';
  if v_status <> 'alpa' then
    raise exception 'Tanpa scan sampai batas izin harus alpa, dapat %', v_status;
  end if;

  select metadata->>'cutoff_basis' into v_basis from public.attendance_events
  where student_id = 'c9000004-1111-4111-8111-111111111111' and event_type = 'auto_alpa';
  if v_basis <> 'late_arrival_partial_at' then
    raise exception 'Basis cutoff alpa harus late_arrival_partial_at, dapat %', v_basis;
  end if;

  select status, check_in_at into v_status, v_check_in from public.attendance
  where student_id = 'c9000003-1111-4111-8111-111111111111' and attendance_date = date '2026-12-18';
  if v_status <> 'terlambat' or v_check_in is null then
    raise exception 'Sudah scan dalam batas harus tetap terlambat, dapat %, %', v_status, v_check_in;
  end if;

  select status into v_status from public.attendance
  where student_id = 'c9000002-1111-4111-8111-111111111111' and attendance_date = date '2026-12-18';
  if v_status <> 'terlambat' then
    raise exception 'Batas izin 10:00 belum lewat, harus tetap terlambat, dapat %', v_status;
  end if;

  if exists (
    select 1 from public.attendance
    where student_id = 'c9000001-1111-4111-8111-111111111111' and attendance_date = date '2026-12-18'
  ) then
    raise exception 'Pengajuan pending tetap belum dicatat setelah 09:05';
  end if;

  -- 10:05: batas izin 10:00 lewat tanpa scan menjadi alpa.
  v_res := public.rpc_mark_daily_alpa(gen_random_uuid(), timestamptz '2026-12-18 10:05:00+07');
  if v_res->>'code' <> 'ALPA_JOB_COMPLETED' then
    raise exception 'Run 10:05 gagal: %', v_res;
  end if;
  select status into v_status from public.attendance
  where student_id = 'c9000002-1111-4111-8111-111111111111' and attendance_date = date '2026-12-18';
  if v_status <> 'alpa' then
    raise exception 'Batas izin 10:00 lewat harus alpa, dapat %', v_status;
  end if;

  -- 17:05: sudah check-in tetapi tidak check-out sampai batas pulang menjadi bolos.
  v_res := public.rpc_mark_daily_alpa(gen_random_uuid(), timestamptz '2026-12-18 17:05:00+07');
  if v_res->>'code' <> 'ALPA_JOB_COMPLETED' then
    raise exception 'Run 17:05 gagal: %', v_res;
  end if;
  select status, check_in_at into v_status, v_check_in from public.attendance
  where student_id = 'c9000003-1111-4111-8111-111111111111' and attendance_date = date '2026-12-18';
  if v_status <> 'bolos' or v_check_in is null then
    raise exception 'Check-in tanpa check-out harus bolos dengan check-in tetap, dapat %, %', v_status, v_check_in;
  end if;
  if not exists (
    select 1 from public.attendance_events
    where student_id = 'c9000003-1111-4111-8111-111111111111'
      and event_type = 'auto_bolos'
      and metadata->>'previous_status' = 'terlambat'
  ) then
    raise exception 'Event auto_bolos untuk izin terlambat tidak tercatat';
  end if;

  select count(*) into v_count from public.notifications
  where recipient_id = 'a9000002-1111-4111-8111-111111111111'
    and type in ('attendance.alpa', 'attendance.bolos');
  if v_count < 3 then
    raise exception 'Notifikasi alpa/bolos ke wali kelas kurang: %', v_count;
  end if;
end;
$$;

set local role authenticated;

do $$
declare
  v_admin uuid := 'a9000001-1111-4111-8111-111111111111';
  v_res jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_attendance_daily_report(date '2026-12-18', null, null, 500, 0);
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Laporan harian gagal dimuat: %', v_res;
  end if;

  if not exists (
    select 1 from jsonb_array_elements(v_res->'data'->'rows') elem
    where elem->>'student_id' = 'c9000001-1111-4111-8111-111111111111'
      and elem->>'status' is null
      and elem->>'notes' = 'Pengajuan izin datang terlambat belum disetujui oleh TU'
  ) then
    raise exception 'Baris belum dicatat untuk pengajuan terverifikasi salah: %', v_res->'data'->'rows';
  end if;

  if not exists (
    select 1 from jsonb_array_elements(v_res->'data'->'rows') elem
    where elem->>'student_id' = 'c9000004-1111-4111-8111-111111111111'
      and elem->>'status' = 'alpa'
  ) then
    raise exception 'Laporan harus memuat status alpa setelah batas izin: %', v_res->'data'->'rows';
  end if;

  if not exists (
    select 1 from jsonb_array_elements(v_res->'data'->'rows') elem
    where elem->>'student_id' = 'c9000003-1111-4111-8111-111111111111'
      and elem->>'status' = 'bolos'
  ) then
    raise exception 'Laporan harus memuat status bolos setelah batas pulang: %', v_res->'data'->'rows';
  end if;
end;
$$;

rollback;

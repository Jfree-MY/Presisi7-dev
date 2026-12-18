-- Presisi7 | Hapus data kehadiran berdasarkan rentang tanggal
-- Menguji dampak, validasi, hak akses admin, penghapusan catatan + event,
-- data di luar rentang tetap utuh, audit, dan idempotensi. Semua di-rollback.
--   supabase db query --linked --file supabase/tests/database/delete_attendance_range_smoke.sql

begin;

create temporary table p7_del_year(id uuid) on commit drop;

do $$
declare
  v_id uuid;
begin
  select id into v_id
  from public.academic_years
  where date '2026-12-10' between start_date and end_date
  order by is_active desc, start_date desc
  limit 1;

  if v_id is null then
    raise exception 'Tidak ada tahun ajaran yang mencakup 2026-12-10';
  end if;

  insert into p7_del_year (id) values (v_id);
end;
$$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('aa000001-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.delrange@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('aa000002-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tu.delrange@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('aa000001-2222-4222-8222-222222222222', 'Admin Hapus Rentang', 'admin'),
  ('aa000002-2222-4222-8222-222222222222', 'TU Hapus Rentang', 'petugas_tu');

insert into public.classes (id, academic_year_id, name, grade_level)
values (
  'bb000001-2222-4222-8222-222222222222',
  (select id from p7_del_year),
  'X Hapus Rentang',
  10
);

insert into public.students (id, nis, full_name, gender, is_active) values
  ('cc000001-2222-4222-8222-222222222222', 'DR-001', 'Siswa Hapus Satu', 'L', true),
  ('cc000002-2222-4222-8222-222222222222', 'DR-002', 'Siswa Hapus Dua', 'P', true);

insert into public.attendance (
  id, student_id, class_id, academic_year_id, attendance_date, status, check_in_at, check_out_at, notes
)
values
  ('dd000001-2222-4222-8222-222222222222', 'cc000001-2222-4222-8222-222222222222', 'bb000001-2222-4222-8222-222222222222', (select id from p7_del_year), date '2026-12-09', 'hadir', timestamptz '2026-12-09 07:00+07', timestamptz '2026-12-09 15:00+07', 'Di luar rentang sebelum'),
  ('dd000002-2222-4222-8222-222222222222', 'cc000001-2222-4222-8222-222222222222', 'bb000001-2222-4222-8222-222222222222', (select id from p7_del_year), date '2026-12-10', 'hadir', timestamptz '2026-12-10 07:00+07', null, 'Di dalam rentang'),
  ('dd000003-2222-4222-8222-222222222222', 'cc000001-2222-4222-8222-222222222222', 'bb000001-2222-4222-8222-222222222222', (select id from p7_del_year), date '2026-12-11', 'alpa', null, null, 'Di dalam rentang'),
  ('dd000004-2222-4222-8222-222222222222', 'cc000002-2222-4222-8222-222222222222', 'bb000001-2222-4222-8222-222222222222', (select id from p7_del_year), date '2026-12-10', 'izin', null, null, 'Di dalam rentang'),
  ('dd000005-2222-4222-8222-222222222222', 'cc000002-2222-4222-8222-222222222222', 'bb000001-2222-4222-8222-222222222222', (select id from p7_del_year), date '2026-12-12', 'sakit', null, null, 'Di luar rentang sesudah');

insert into public.attendance_events (
  attendance_id, student_id, event_type, source, actor_id, idempotency_key
)
values
  ('dd000001-2222-4222-8222-222222222222', 'cc000001-2222-4222-8222-222222222222', 'check_in', 'qr_scan', 'aa000001-2222-4222-8222-222222222222', gen_random_uuid()),
  ('dd000002-2222-4222-8222-222222222222', 'cc000001-2222-4222-8222-222222222222', 'check_in', 'qr_scan', 'aa000001-2222-4222-8222-222222222222', gen_random_uuid()),
  ('dd000003-2222-4222-8222-222222222222', 'cc000001-2222-4222-8222-222222222222', 'auto_alpa', 'system', null, gen_random_uuid()),
  ('dd000004-2222-4222-8222-222222222222', 'cc000002-2222-4222-8222-222222222222', 'request_approved', 'request', 'aa000001-2222-4222-8222-222222222222', gen_random_uuid()),
  ('dd000005-2222-4222-8222-222222222222', 'cc000002-2222-4222-8222-222222222222', 'request_approved', 'request', 'aa000001-2222-4222-8222-222222222222', gen_random_uuid());

set local role authenticated;

do $$
declare
  v_admin uuid := 'aa000001-2222-4222-8222-222222222222';
  v_tu uuid := 'aa000002-2222-4222-8222-222222222222';
  v_key uuid := 'ee000001-2222-4222-8222-222222222222';
  v_res jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_tu, 'role', 'authenticated')::text, true);

  v_res := public.rpc_attendance_delete_impact(date '2026-12-10', date '2026-12-11');
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Dampak harus ditolak untuk TU: %', v_res;
  end if;

  v_res := public.rpc_delete_attendance_range(
    date '2026-12-10', date '2026-12-11',
    'Uji hapus oleh TU', 'HAPUS DATA KEHADIRAN', v_key
  );
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Penghapusan harus ditolak untuk TU: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_attendance_delete_impact(date '2026-12-11', date '2026-12-10');
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Rentang terbalik harus ditolak: %', v_res;
  end if;

  v_res := public.rpc_attendance_delete_impact(date '2026-12-10', date '2026-12-11');
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Dampak gagal dimuat: %', v_res;
  end if;
  if (v_res->'data'->>'attendance')::int <> 3
     or (v_res->'data'->>'attendance_events')::int <> 3
     or (v_res->'data'->>'students')::int <> 2
     or (v_res->'data'->>'classes')::int <> 1
     or (v_res->'data'->'by_status'->>'hadir')::int <> 1
     or (v_res->'data'->'by_status'->>'alpa')::int <> 1
     or (v_res->'data'->'by_status'->>'izin')::int <> 1 then
    raise exception 'Angka dampak tidak sesuai: %', v_res;
  end if;

  v_res := public.rpc_delete_attendance_range(
    date '2026-12-10', date '2026-12-11',
    'Uji hapus rentang', 'SALAH', v_key
  );
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Konfirmasi salah harus ditolak: %', v_res;
  end if;

  v_res := public.rpc_delete_attendance_range(
    date '2026-12-10', date '2026-12-11',
    'abc', 'HAPUS DATA KEHADIRAN', v_key
  );
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Alasan pendek harus ditolak: %', v_res;
  end if;

  v_res := public.rpc_delete_attendance_range(
    date '2026-12-10', date '2026-12-11',
    'Uji hapus data kehadiran', 'HAPUS DATA KEHADIRAN', v_key
  );
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Penghapusan gagal: %', v_res;
  end if;
  if (v_res->'data'->>'attendance')::int <> 3
     or (v_res->'data'->>'attendance_events')::int <> 3
     or coalesce((v_res->'data'->>'replayed')::boolean, false) then
    raise exception 'Hasil penghapusan tidak sesuai: %', v_res;
  end if;

  v_res := public.rpc_delete_attendance_range(
    date '2026-12-10', date '2026-12-11',
    'Uji hapus data kehadiran', 'HAPUS DATA KEHADIRAN', v_key
  );
  if not coalesce((v_res->>'success')::boolean, false)
     or not coalesce((v_res->'data'->>'replayed')::boolean, false) then
    raise exception 'Replay idempotensi tidak sesuai: %', v_res;
  end if;
end;
$$;

reset role;

do $$
declare
  v_attendance int;
  v_events int;
  v_students int;
  v_classes int;
  v_audit int;
begin
  select count(*) into v_attendance from public.attendance
  where attendance_date between date '2026-12-10' and date '2026-12-11';
  if v_attendance <> 0 then
    raise exception 'Catatan kehadiran dalam rentang masih tersisa: %', v_attendance;
  end if;

  select count(*) into v_attendance from public.attendance
  where id in ('dd000001-2222-4222-8222-222222222222', 'dd000005-2222-4222-8222-222222222222');
  if v_attendance <> 2 then
    raise exception 'Catatan di luar rentang ikut terhapus: %', v_attendance;
  end if;

  select count(*) into v_events from public.attendance_events
  where attendance_id in ('dd000001-2222-4222-8222-222222222222', 'dd000005-2222-4222-8222-222222222222');
  if v_events <> 2 then
    raise exception 'Event di luar rentang ikut terhapus: %', v_events;
  end if;

  select count(*) into v_events from public.attendance_events
  where attendance_id in (
    'dd000002-2222-4222-8222-222222222222',
    'dd000003-2222-4222-8222-222222222222',
    'dd000004-2222-4222-8222-222222222222'
  );
  if v_events <> 0 then
    raise exception 'Event dalam rentang masih tersisa: %', v_events;
  end if;

  select count(*) into v_students from public.students
  where id in ('cc000001-2222-4222-8222-222222222222', 'cc000002-2222-4222-8222-222222222222');
  select count(*) into v_classes from public.classes
  where id = 'bb000001-2222-4222-8222-222222222222';
  if v_students <> 2 or v_classes <> 1 then
    raise exception 'Data siswa/kelas ikut terhapus: %, %', v_students, v_classes;
  end if;

  select count(*) into v_audit from public.audit_logs
  where action = 'attendance.delete_range'
    and actor_id = 'aa000001-2222-4222-8222-222222222222'
    and new_data->>'attendance' = '3';
  if v_audit <> 1 then
    raise exception 'Audit penghapusan tidak tercatat: %', v_audit;
  end if;
end;
$$;

rollback;

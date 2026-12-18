-- Presisi7 | Hapus riwayat pengajuan izin/sakit berdasarkan rentang tanggal
-- Menguji hak akses admin, validasi, dampak, penghapusan pengajuan + lampiran,
-- pelepasan tautan kehadiran, data di luar rentang tetap utuh, audit, dan
-- idempotensi. Semua di-rollback.
--   supabase db query --linked --file supabase/tests/database/delete_requests_range_smoke.sql

begin;

insert into public.academic_years (id, name, start_date, end_date, is_active)
values (
  'ab000001-3333-4333-8333-333333333333',
  '2031 Uji Hapus Pengajuan',
  date '2031-01-01',
  date '2031-12-31',
  false
);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('aa000011-3333-4333-8333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.delreq@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('aa000012-3333-4333-8333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tu.delreq@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('aa000011-3333-4333-8333-333333333333', 'Admin Hapus Pengajuan', 'admin'),
  ('aa000012-3333-4333-8333-333333333333', 'TU Hapus Pengajuan', 'petugas_tu');

insert into public.classes (id, academic_year_id, name, grade_level)
values (
  'bb000011-3333-4333-8333-333333333333',
  'ab000001-3333-4333-8333-333333333333',
  'XI Hapus Pengajuan',
  11
);

insert into public.students (id, nis, full_name, gender, is_active) values
  ('cc000011-3333-4333-8333-333333333333', 'DRQ-001', 'Siswa Pengajuan Satu', 'L', true),
  ('cc000012-3333-4333-8333-333333333333', 'DRQ-002', 'Siswa Pengajuan Dua', 'P', true);

insert into public.attendance_requests (
  id, student_id, request_type, start_date, end_date, reason, attachment_path,
  status, submitted_by, reviewed_by, reviewed_at, created_at
)
values
  (
    'ee000011-3333-4333-8333-333333333333',
    'cc000011-3333-4333-8333-333333333333',
    'izin', date '2031-02-05', date '2031-02-05', 'Sebelum rentang', null,
    'pending', 'aa000011-3333-4333-8333-333333333333', null, null,
    timestamptz '2031-02-04 08:00+07'
  ),
  (
    'ee000012-3333-4333-8333-333333333333',
    'cc000011-3333-4333-8333-333333333333',
    'sakit', date '2031-02-10', date '2031-02-12', 'Di dalam rentang', 'admin/lampiran-uji.pdf',
    'pending', 'aa000011-3333-4333-8333-333333333333', null, null,
    timestamptz '2031-02-09 08:00+07'
  ),
  (
    'ee000013-3333-4333-8333-333333333333',
    'cc000012-3333-4333-8333-333333333333',
    'izin', date '2031-02-09', date '2031-02-10', 'Bersinggungan rentang', null,
    'approved', 'aa000011-3333-4333-8333-333333333333',
    'aa000011-3333-4333-8333-333333333333', timestamptz '2031-02-08 09:00+07',
    timestamptz '2031-02-08 08:00+07'
  ),
  (
    'ee000014-3333-4333-8333-333333333333',
    'cc000012-3333-4333-8333-333333333333',
    'izin', date '2031-02-20', date '2031-02-20', 'Sesudah rentang', null,
    'rejected', 'aa000011-3333-4333-8333-333333333333',
    'aa000011-3333-4333-8333-333333333333', timestamptz '2031-02-19 09:00+07',
    timestamptz '2031-02-19 08:00+07'
  );

insert into public.attendance (
  id, student_id, class_id, academic_year_id, attendance_date, status, attendance_request_id, notes
)
values
  (
    'dd000011-3333-4333-8333-333333333333',
    'cc000011-3333-4333-8333-333333333333',
    'bb000011-3333-4333-8333-333333333333',
    'ab000001-3333-4333-8333-333333333333',
    date '2031-02-10', 'sakit',
    'ee000012-3333-4333-8333-333333333333',
    'Tautan ke pengajuan dalam rentang'
  ),
  (
    'dd000012-3333-4333-8333-333333333333',
    'cc000011-3333-4333-8333-333333333333',
    'bb000011-3333-4333-8333-333333333333',
    'ab000001-3333-4333-8333-333333333333',
    date '2031-02-05', 'izin',
    'ee000011-3333-4333-8333-333333333333',
    'Tautan ke pengajuan sebelum rentang'
  ),
  (
    'dd000013-3333-4333-8333-333333333333',
    'cc000012-3333-4333-8333-333333333333',
    'bb000011-3333-4333-8333-333333333333',
    'ab000001-3333-4333-8333-333333333333',
    date '2031-02-20', 'izin',
    'ee000014-3333-4333-8333-333333333333',
    'Tautan ke pengajuan sesudah rentang'
  );

set local role authenticated;

do $$
declare
  v_admin uuid := 'aa000011-3333-4333-8333-333333333333';
  v_tu uuid := 'aa000012-3333-4333-8333-333333333333';
  v_key uuid := 'ff000011-3333-4333-8333-333333333333';
  v_res jsonb;
  v_paths jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_tu, 'role', 'authenticated')::text, true);

  v_res := public.rpc_request_delete_impact(date '2031-02-10', date '2031-02-12');
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Dampak harus ditolak untuk TU: %', v_res;
  end if;

  v_res := public.rpc_delete_attendance_requests_range(
    date '2031-02-10', date '2031-02-12',
    'Uji hapus oleh TU', 'HAPUS DATA PENGAJUAN', v_key
  );
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Penghapusan harus ditolak untuk TU: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_request_delete_impact(date '2031-02-12', date '2031-02-10');
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Rentang terbalik harus ditolak: %', v_res;
  end if;

  v_res := public.rpc_request_delete_impact(date '2031-02-10', date '2031-02-12');
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Dampak gagal dimuat: %', v_res;
  end if;
  if (v_res->'data'->>'requests')::int <> 2
     or (v_res->'data'->>'attachments')::int <> 1
     or (v_res->'data'->>'students')::int <> 2
     or (v_res->'data'->>'pending')::int <> 1
     or (v_res->'data'->'by_type'->>'izin')::int <> 1
     or (v_res->'data'->'by_type'->>'sakit')::int <> 1
     or (v_res->'data'->'by_status'->>'pending')::int <> 1
     or (v_res->'data'->'by_status'->>'approved')::int <> 1 then
    raise exception 'Angka dampak tidak sesuai: %', v_res;
  end if;

  v_res := public.rpc_delete_attendance_requests_range(
    date '2031-02-10', date '2031-02-12',
    'Uji hapus pengajuan', 'SALAH', v_key
  );
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Konfirmasi salah harus ditolak: %', v_res;
  end if;

  v_res := public.rpc_delete_attendance_requests_range(
    date '2031-02-10', date '2031-02-12',
    'abc', 'HAPUS DATA PENGAJUAN', v_key
  );
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Alasan pendek harus ditolak: %', v_res;
  end if;

  v_res := public.rpc_delete_attendance_requests_range(
    date '2031-02-10', date '2031-02-12',
    'Uji hapus riwayat pengajuan', 'HAPUS DATA PENGAJUAN', v_key
  );
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Penghapusan gagal: %', v_res;
  end if;
  if (v_res->'data'->>'requests')::int <> 2
     or (v_res->'data'->>'attachments')::int <> 1
     or (v_res->'data'->>'attendance_detached')::int <> 1
     or coalesce((v_res->'data'->>'replayed')::boolean, false) then
    raise exception 'Hasil penghapusan tidak sesuai: %', v_res;
  end if;

  v_paths := v_res->'data'->'attachment_paths';
  if jsonb_array_length(v_paths) <> 1 or v_paths->>0 <> 'admin/lampiran-uji.pdf' then
    raise exception 'Daftar lampiran tidak sesuai: %', v_paths;
  end if;

  v_res := public.rpc_delete_attendance_requests_range(
    date '2031-02-10', date '2031-02-12',
    'Uji hapus riwayat pengajuan', 'HAPUS DATA PENGAJUAN', v_key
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
  v_count int;
  v_link uuid;
  v_audit int;
begin
  select count(*) into v_count from public.attendance_requests
  where id in ('ee000012-3333-4333-8333-333333333333', 'ee000013-3333-4333-8333-333333333333');
  if v_count <> 0 then
    raise exception 'Pengajuan dalam rentang masih tersisa: %', v_count;
  end if;

  select count(*) into v_count from public.attendance_requests
  where id in ('ee000011-3333-4333-8333-333333333333', 'ee000014-3333-4333-8333-333333333333');
  if v_count <> 2 then
    raise exception 'Pengajuan di luar rentang ikut terhapus: %', v_count;
  end if;

  select attendance_request_id into v_link from public.attendance
  where id = 'dd000011-3333-4333-8333-333333333333';
  if v_link is not null then
    raise exception 'Tautan kehadiran dalam rentang belum dilepas: %', v_link;
  end if;

  select count(*) into v_count from public.attendance
  where id = 'dd000011-3333-4333-8333-333333333333'
    and status = 'sakit'::public.attendance_status;
  if v_count <> 1 then
    raise exception 'Catatan kehadiran dalam rentang ikut terhapus atau berubah: %', v_count;
  end if;

  select count(*) into v_count from public.attendance
  where id in ('dd000012-3333-4333-8333-333333333333', 'dd000013-3333-4333-8333-333333333333')
    and attendance_request_id is not null;
  if v_count <> 2 then
    raise exception 'Tautan kehadiran di luar rentang ikut berubah: %', v_count;
  end if;

  select count(*) into v_count from public.students
  where id in ('cc000011-3333-4333-8333-333333333333', 'cc000012-3333-4333-8333-333333333333');
  if v_count <> 2 then
    raise exception 'Data siswa ikut terhapus: %', v_count;
  end if;

  select count(*) into v_audit from public.audit_logs
  where action = 'attendance_request.delete_range'
    and actor_id = 'aa000011-3333-4333-8333-333333333333'
    and new_data->>'requests' = '2'
    and not (new_data ? 'attachment_paths');
  if v_audit <> 1 then
    raise exception 'Audit penghapusan tidak tercatat: %', v_audit;
  end if;
end;
$$;

rollback;

-- Presisi7 | Izin setengah hari
-- Datang terlambat dan pulang lebih awal: validasi jam, persetujuan, scan QR,
-- dan tampilan daftar pengajuan. Semua di-rollback.
--   supabase db query --linked --file supabase/tests/database/request_half_day_smoke.sql

begin;

create temporary table p7_half_day_year(id uuid) on commit drop;

do $fixture$
declare
  v_today date := (clock_timestamp() at time zone 'Asia/Jakarta')::date;
  v_dow smallint := extract(isodow from (clock_timestamp() at time zone 'Asia/Jakarta')::date)::smallint;
  v_id uuid;
begin
  select id into v_id
  from public.academic_years
  where v_today between start_date and end_date
  order by is_active desc, start_date desc
  limit 1;

  if v_id is null then
    raise exception 'Tidak ada tahun ajaran yang mencakup hari ini';
  end if;

  insert into p7_half_day_year (id) values (v_id);

  -- Hari ini harus hari belajar agar scan dan validasi jadwal dapat diuji.
  delete from public.school_calendar where calendar_date = v_today;
end;
$fixture$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('a7000001-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.halfday@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('a7000002-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wali.halfday@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('a7000003-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wali2.halfday@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('a7000001-1111-4111-8111-111111111111', 'Admin Setengah Hari', 'admin'),
  ('a7000002-1111-4111-8111-111111111111', 'Wali Setengah Hari', 'wali_kelas'),
  ('a7000003-1111-4111-8111-111111111111', 'Wali Setengah Hari B', 'wali_kelas');

insert into public.classes (id, academic_year_id, name, grade_level, homeroom_teacher_id)
values
  ('b7b7b7b7-1111-4111-8111-111111111111', (select id from p7_half_day_year), 'X Setengah A', 10, 'a7000002-1111-4111-8111-111111111111'),
  ('b7b7b7b7-2222-4222-8222-222222222222', (select id from p7_half_day_year), 'X Setengah B', 10, 'a7000003-1111-4111-8111-111111111111');

insert into public.schedules (
  class_id, day_of_week, check_in_start, on_time_until,
  late_grace_minutes, check_in_end, check_out_start, check_out_end, is_active
)
select v.class_id,
  extract(isodow from (clock_timestamp() at time zone 'Asia/Jakarta')::date)::smallint,
  v.check_in_start, v.on_time_until, 0, v.check_in_end, v.check_out_start, v.check_out_end, true
from (values
  -- Kelas datang terlambat: jendela masuk normal hanya sampai 00:01.
  ('b7b7b7b7-1111-4111-8111-111111111111'::uuid, '00:00'::time, '00:00'::time, '00:01'::time, '23:59'::time, '23:59'::time),
  -- Kelas pulang lebih awal: jendela pulang normal baru mulai 23:58.
  ('b7b7b7b7-2222-4222-8222-222222222222'::uuid, '00:00'::time, '00:00'::time, '23:57'::time, '23:58'::time, '23:59'::time)
) as v(class_id, check_in_start, on_time_until, check_in_end, check_out_start, check_out_end);

insert into public.students (id, nis, full_name, gender, is_active) values
  ('c7c7c7c7-1111-4111-8111-111111111111', 'HD-001', 'Siswa Datang Terlambat', 'L', true),
  ('c7c7c7c7-2222-4222-8222-222222222222', 'HD-002', 'Siswa Alpa Jadi Izin', 'P', true),
  ('c7c7c7c7-3333-4333-8333-333333333333', 'HD-003', 'Siswa Pulang Awal', 'L', true),
  ('c7c7c7c7-4444-4444-8444-444444444444', 'HD-004', 'Siswa Tanpa Catatan', 'P', true);

insert into public.student_enrollments (student_id, class_id, academic_year_id, is_active, effective_from)
select v.student_id, v.class_id, (select id from p7_half_day_year), true,
  (select start_date from public.academic_years where id = (select id from p7_half_day_year))
from (values
  ('c7c7c7c7-1111-4111-8111-111111111111'::uuid, 'b7b7b7b7-1111-4111-8111-111111111111'::uuid),
  ('c7c7c7c7-2222-4222-8222-222222222222'::uuid, 'b7b7b7b7-1111-4111-8111-111111111111'::uuid),
  ('c7c7c7c7-3333-4333-8333-333333333333'::uuid, 'b7b7b7b7-2222-4222-8222-222222222222'::uuid),
  ('c7c7c7c7-4444-4444-8444-444444444444'::uuid, 'b7b7b7b7-1111-4111-8111-111111111111'::uuid)
) as v(student_id, class_id);

-- Alpa yang sudah tercatat sebelum pengajuan disetujui.
insert into public.attendance (student_id, class_id, academic_year_id, attendance_date, status)
values (
  'c7c7c7c7-2222-4222-8222-222222222222',
  'b7b7b7b7-1111-4111-8111-111111111111',
  (select id from p7_half_day_year),
  (clock_timestamp() at time zone 'Asia/Jakarta')::date,
  'alpa'
);

-- Kehadiran pagi untuk siswa yang pulang lebih awal.
insert into public.attendance (
  student_id, class_id, academic_year_id, attendance_date, status, check_in_at, notes
)
values (
  'c7c7c7c7-3333-4333-8333-333333333333',
  'b7b7b7b7-2222-4222-8222-222222222222',
  (select id from p7_half_day_year),
  (clock_timestamp() at time zone 'Asia/Jakarta')::date,
  'hadir',
  clock_timestamp() - interval '2 hour',
  'Catatan pagi'
);

insert into public.devices (id, name, location, device_secret_hash)
values (
  'd7d7d7d7-1111-4111-8111-111111111111',
  'Scanner Setengah Hari',
  'Gerbang Uji',
  encode(extensions.digest('secret-half-day', 'sha256'), 'hex')
);

update public.school_settings
set require_checkout_scan = true,
    default_alpa_cutoff_time = '08:30',
    late_arrival_request_cutoff = '23:59'
where id = 1;

-- ---------------------------------------------------------------------------
-- Batas jam pengajuan datang terlambat.
-- ---------------------------------------------------------------------------
update public.school_settings
set late_arrival_request_cutoff = '00:00'
where id = 1;

set local role authenticated;

do $cutoff$
declare
  v_admin uuid := 'a7000001-1111-4111-8111-111111111111';
  v_alpa uuid := 'c7c7c7c7-2222-4222-8222-222222222222';
  v_today date := (clock_timestamp() at time zone 'Asia/Jakarta')::date;
  v_res jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_submit_attendance_request(
    v_alpa, 'izin', v_today, v_today, 'Lewat batas pengajuan', null,
    gen_random_uuid(), 'late_arrival', '23:58'
  );
  if v_res->>'code' <> 'VALIDATION_ERROR' or v_res->>'message' not ilike '%batas waktu pengajuan izin datang terlambat maksimal pukul 00.00%' then
    raise exception 'Pengajuan setelah batas harus ditolak: %', v_res;
  end if;
end;
$cutoff$;

reset role;

update public.school_settings
set late_arrival_request_cutoff = '23:59'
where id = 1;

-- ---------------------------------------------------------------------------
-- Pengajuan, persetujuan, dan scan.
-- ---------------------------------------------------------------------------
set local role authenticated;

do $test$
declare
  v_admin uuid := 'a7000001-1111-4111-8111-111111111111';
  v_wali uuid := 'a7000002-1111-4111-8111-111111111111';
  v_wali_b uuid := 'a7000003-1111-4111-8111-111111111111';
  v_device uuid := 'd7d7d7d7-1111-4111-8111-111111111111';
  v_late uuid := 'c7c7c7c7-1111-4111-8111-111111111111';
  v_alpa uuid := 'c7c7c7c7-2222-4222-8222-222222222222';
  v_early uuid := 'c7c7c7c7-3333-4333-8333-333333333333';
  v_none uuid := 'c7c7c7c7-4444-4444-8444-444444444444';
  v_today date := (clock_timestamp() at time zone 'Asia/Jakarta')::date;
  v_res jsonb;
  v_request uuid;
  v_second uuid;
  v_early_request uuid;
  v_raw text;
  v_status public.attendance_status;
  v_notes text;
  v_check_in timestamptz;
  v_check_out timestamptz;
  v_rows jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- Setengah hari tidak boleh lintas hari.
  v_res := public.rpc_submit_attendance_request(
    v_late, 'sakit', v_today, v_today + 1, 'Uji izin dua hari setengah hari', null,
    gen_random_uuid(), 'late_arrival', '09:00'
  );
  if v_res->>'code' <> 'VALIDATION_ERROR' or v_res->>'message' not ilike '%satu tanggal%' then
    raise exception 'Setengah hari lintas hari harus ditolak: %', v_res;
  end if;

  -- Jam datang harus setelah jam masuk berakhir.
  v_res := public.rpc_submit_attendance_request(
    v_late, 'izin', v_today, v_today, 'Uji jam datang terlalu awal', null,
    gen_random_uuid(), 'late_arrival', '00:01'
  );
  if v_res->>'code' <> 'VALIDATION_ERROR' or v_res->>'message' not ilike '%Jam datang%' then
    raise exception 'Jam datang sebelum jam masuk berakhir harus ditolak: %', v_res;
  end if;

  -- Setengah hari tanpa jam ditolak.
  v_res := public.rpc_submit_attendance_request(
    v_late, 'izin', v_today, v_today, 'Uji tanpa jam setengah hari', null,
    gen_random_uuid(), 'late_arrival', null
  );
  if v_res->>'code' <> 'VALIDATION_ERROR' or v_res->>'message' not ilike '%Jam datang%' then
    raise exception 'Setengah hari tanpa jam harus ditolak: %', v_res;
  end if;

  -- Sehari penuh tidak boleh membawa jam.
  v_res := public.rpc_submit_attendance_request(
    v_late, 'sakit', v_today, v_today, 'Uji sehari penuh dengan jam', null,
    gen_random_uuid(), 'full_day', '09:00'
  );
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Sehari penuh harus mengabaikan jam: %', v_res;
  end if;
  if v_res->'data'->>'partial_at' is not null then
    raise exception 'Sehari penuh tidak boleh menyimpan jam: %', v_res;
  end if;
  perform public.rpc_review_attendance_request(
    (v_res->'data'->>'request_id')::uuid, 'rejected', 'Uji dibatalkan', gen_random_uuid()
  );

  -- Pengajuan datang terlambat yang valid untuk siswa yang sudah alpa.
  v_res := public.rpc_submit_attendance_request(
    v_alpa, 'izin', v_today, v_today, 'Kontrol dokter pagi', null,
    gen_random_uuid(), 'late_arrival', '23:58'
  );
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Pengajuan datang terlambat gagal: %', v_res;
  end if;
  if v_res->'data'->>'day_part' <> 'late_arrival' or v_res->'data'->>'partial_at' <> '23:58' then
    raise exception 'Data setengah hari tidak lengkap: %', v_res;
  end if;
  v_request := (v_res->'data'->>'request_id')::uuid;

  -- Pengajuan datang terlambat untuk siswa tanpa catatan kehadiran.
  v_res := public.rpc_submit_attendance_request(
    v_none, 'izin', v_today, v_today, 'Datang siang karena urusan keluarga', null,
    gen_random_uuid(), 'late_arrival', '23:58'
  );
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Pengajuan datang terlambat kedua gagal: %', v_res;
  end if;
  v_second := (v_res->'data'->>'request_id')::uuid;

  -- Pulang lebih awal yang valid.
  v_res := public.rpc_submit_attendance_request(
    v_early, 'izin', v_today, v_today, 'Pulang untuk kontrol dokter', null,
    gen_random_uuid(), 'early_leave', '00:00'
  );
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Pengajuan pulang lebih awal gagal: %', v_res;
  end if;
  if v_res->'data'->>'day_part' <> 'early_leave' then
    raise exception 'Jenis setengah hari salah: %', v_res;
  end if;
  v_early_request := (v_res->'data'->>'request_id')::uuid;

  -- Jam pulang di luar jadwal ditolak.
  v_res := public.rpc_submit_attendance_request(
    v_early, 'izin', v_today, v_today, 'Uji jam pulang terlalu malam', null,
    gen_random_uuid(), 'early_leave', '23:59'
  );
  if v_res->>'code' <> 'VALIDATION_ERROR' or v_res->>'message' not ilike '%Jam pulang%' then
    raise exception 'Jam pulang di luar jadwal harus ditolak: %', v_res;
  end if;

  -- Wali memverifikasi, lalu admin menyetujui.
  perform set_config('request.jwt.claims', json_build_object('sub', v_wali, 'role', 'authenticated')::text, true);
  v_res := public.rpc_verify_attendance_request(v_request, 'Surat dicek wali', gen_random_uuid());
  if v_res->>'code' <> 'REQUEST_VERIFIED' then
    raise exception 'Verifikasi wali gagal: %', v_res;
  end if;
  v_res := public.rpc_verify_attendance_request(v_second, null, gen_random_uuid());
  if v_res->>'code' <> 'REQUEST_VERIFIED' then
    raise exception 'Verifikasi pengajuan kedua gagal: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_wali_b, 'role', 'authenticated')::text, true);
  v_res := public.rpc_verify_attendance_request(v_early_request, null, gen_random_uuid());
  if v_res->>'code' <> 'REQUEST_VERIFIED' then
    raise exception 'Verifikasi pulang lebih awal gagal: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- Selama sudah diverifikasi wali tetapi belum disetujui TU/Admin, laporan
  -- menampilkan belum dicatat dengan keterangan khusus.
  v_res := public.rpc_attendance_daily_report(v_today, null, 'HD-004', 500, 0);
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Laporan harian gagal dimuat: %', v_res;
  end if;
  if not exists (
    select 1
    from jsonb_array_elements(v_res->'data'->'rows') elem
    where elem->>'student_id' = v_none::text
      and elem->>'status' is null
      and elem->>'notes' = 'Pengajuan izin datang terlambat belum disetujui oleh TU'
  ) then
    raise exception 'Laporan belum dicatat untuk izin datang terlambat salah: %', v_res->'data'->'rows';
  end if;

  -- Alpa yang sudah tercatat berubah menjadi terlambat.
  v_res := public.rpc_review_attendance_request(v_request, 'approved', 'Setuju', gen_random_uuid());
  if v_res->>'code' <> 'REQUEST_APPROVED' then
    raise exception 'Persetujuan datang terlambat gagal: %', v_res;
  end if;
  if (v_res->'data'->>'applied_count')::integer <> 1 then
    raise exception 'Alpa harus dikonversi menjadi terlambat: %', v_res;
  end if;

  select a.status, a.notes into v_status, v_notes
  from public.attendance a
  where a.student_id = v_alpa and a.attendance_date = v_today;

  if v_status <> 'terlambat' then
    raise exception 'Status alpa harus menjadi terlambat, dapat %', v_status;
  end if;
  if v_notes not ilike '%izin datang terlambat sampai pukul 23.58%' then
    raise exception 'Catatan izin datang terlambat tidak ada: %', v_notes;
  end if;

  -- Persetujuan setengah hari tetap membuat baris terlambat tanpa scan.
  v_res := public.rpc_review_attendance_request(v_second, 'approved', null, gen_random_uuid());
  if v_res->>'code' <> 'REQUEST_APPROVED' then
    raise exception 'Persetujuan pengajuan kedua gagal: %', v_res;
  end if;

  select a.status, a.notes into v_status, v_notes
  from public.attendance a
  where a.student_id = v_none and a.attendance_date = v_today;

  if v_status <> 'terlambat' then
    raise exception 'Setengah hari tanpa scan harus tercatat terlambat, dapat %', v_status;
  end if;
  if v_notes not ilike '%izin datang terlambat sampai pukul 23.58%' then
    raise exception 'Catatan setengah hari tanpa scan tidak ada: %', v_notes;
  end if;
  if (v_res->'data'->>'applied_count')::integer <> 1 then
    raise exception 'Setengah hari harus langsung tercatat: %', v_res;
  end if;

  -- Persetujuan pulang lebih awal menambah keterangan tanpa mengubah status.
  v_res := public.rpc_review_attendance_request(v_early_request, 'approved', null, gen_random_uuid());
  if v_res->>'code' <> 'REQUEST_APPROVED' then
    raise exception 'Persetujuan pulang lebih awal gagal: %', v_res;
  end if;

  select a.status, a.notes into v_status, v_notes
  from public.attendance a
  where a.student_id = v_early and a.attendance_date = v_today;

  if v_status <> 'hadir' then
    raise exception 'Pulang lebih awal tidak boleh mengubah status hadir, dapat %', v_status;
  end if;
  if v_notes not ilike '%Catatan pagi%' or v_notes not ilike '%pulang lebih awal%00:00%' then
    raise exception 'Catatan pulang lebih awal tidak lengkap: %', v_notes;
  end if;

  -- Daftar pengajuan memuat lingkup waktu.
  v_res := public.rpc_list_attendance_requests('approved', 'izin', null, 50, 0, null, null, null);
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Daftar pengajuan gagal: %', v_res;
  end if;
  v_rows := v_res->'data'->'requests';
  if not exists (
    select 1 from jsonb_array_elements(v_rows) elem
    where elem->>'student_id' = v_alpa::text
      and elem->>'day_part' = 'late_arrival'
      and elem->>'partial_at' = '23:58'
  ) then
    raise exception 'Daftar pengajuan tidak memuat day_part: %', v_rows;
  end if;

  -- Scan masuk setelah izin datang terlambat tetap tercatat terlambat.
  v_res := public.rpc_issue_qr_token(v_alpa, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Penerbitan token gagal: %', v_res;
  end if;
  v_raw := v_res->'data'->>'raw_token';

  v_res := public.rpc_scan_qr_attendance(v_raw, v_device, 'secret-half-day', 'auto', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Scan setelah izin datang terlambat gagal: %', v_res;
  end if;
  if v_res->'data'->>'status' <> 'terlambat' or v_res->'data'->>'event_type' <> 'check_in' then
    raise exception 'Scan setelah izin harus tercatat terlambat: %', v_res;
  end if;

  select a.status, a.check_in_at, a.notes into v_status, v_check_in, v_notes
  from public.attendance a
  where a.student_id = v_alpa and a.attendance_date = v_today;

  if v_status <> 'terlambat' or v_check_in is null then
    raise exception 'Izin datang terlambat harus tetap terlambat setelah scan: %, %', v_status, v_check_in;
  end if;
  if v_notes not ilike '%Check-in dengan izin datang terlambat%23.58%' then
    raise exception 'Catatan scan setelah izin tidak ada: %', v_notes;
  end if;

  -- Scan masuk siswa tanpa catatan memakai jendela yang diperpanjang.
  v_res := public.rpc_issue_qr_token(v_none, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Penerbitan token kedua gagal: %', v_res;
  end if;
  v_raw := v_res->'data'->>'raw_token';

  v_res := public.rpc_scan_qr_attendance(v_raw, v_device, 'secret-half-day', 'auto', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Scan dengan jendela diperpanjang gagal: %', v_res;
  end if;
  if v_res->'data'->>'status' <> 'terlambat' then
    raise exception 'Datang terlambat dengan izin harus tercatat terlambat: %', v_res;
  end if;

  -- Scan pulang siswa dengan izin pulang lebih awal diterima sebelum jam pulang.
  v_res := public.rpc_issue_qr_token(v_early, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Penerbitan token ketiga gagal: %', v_res;
  end if;
  v_raw := v_res->'data'->>'raw_token';

  v_res := public.rpc_scan_qr_attendance(v_raw, v_device, 'secret-half-day', 'check_out', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Scan pulang lebih awal gagal: %', v_res;
  end if;
  if v_res->'data'->>'event_type' <> 'check_out' then
    raise exception 'Scan pulang lebih awal bukan check_out: %', v_res;
  end if;

  select a.check_out_at into v_check_out
  from public.attendance a
  where a.student_id = v_early and a.attendance_date = v_today;
  if v_check_out is null then
    raise exception 'Check-out pulang lebih awal tidak tercatat';
  end if;
end;
$test$;

-- ---------------------------------------------------------------------------
-- Setengah hari pada hari libur ditolak.
-- ---------------------------------------------------------------------------
reset role;

insert into public.school_calendar (calendar_date, day_type, description)
values ((clock_timestamp() at time zone 'Asia/Jakarta')::date, 'holiday', 'Libur uji setengah hari')
on conflict (calendar_date) do update set day_type = 'holiday', description = excluded.description;

set local role authenticated;

do $holiday$
declare
  v_admin uuid := 'a7000001-1111-4111-8111-111111111111';
  v_late uuid := 'c7c7c7c7-1111-4111-8111-111111111111';
  v_today date := (clock_timestamp() at time zone 'Asia/Jakarta')::date;
  v_res jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_submit_attendance_request(
    v_late, 'izin', v_today, v_today, 'Uji setengah hari saat libur', null,
    gen_random_uuid(), 'late_arrival', '23:58'
  );
  if v_res->>'code' <> 'VALIDATION_ERROR' or v_res->>'message' not ilike '%bukan hari belajar%' then
    raise exception 'Setengah hari pada hari libur harus ditolak: %', v_res;
  end if;
end;
$holiday$;

rollback;

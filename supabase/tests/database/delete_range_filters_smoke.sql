-- Presisi7 | Filter kelas pada hapus data kehadiran dan filter status/jenis/kelas
-- pada hapus riwayat pengajuan. Semua di-rollback.
--   supabase db query --linked --file supabase/tests/database/delete_range_filters_smoke.sql

begin;

insert into public.academic_years (id, name, start_date, end_date, is_active)
values (
  'ab000021-4444-4444-8444-444444444444',
  '2032 Uji Filter Hapus',
  date '2032-01-01',
  date '2032-12-31',
  false
);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('aa000021-4444-4444-8444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.delfilter@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role)
values ('aa000021-4444-4444-8444-444444444444', 'Admin Filter Hapus', 'admin');

insert into public.classes (id, academic_year_id, name, grade_level) values
  ('bb000021-4444-4444-8444-444444444444', 'ab000021-4444-4444-8444-444444444444', 'XII Filter A', 12),
  ('bb000022-4444-4444-8444-444444444444', 'ab000021-4444-4444-8444-444444444444', 'XII Filter B', 12);

insert into public.students (id, nis, full_name, gender, is_active) values
  ('cc000021-4444-4444-8444-444444444444', 'DF-001', 'Siswa Filter A', 'L', true),
  ('cc000022-4444-4444-8444-444444444444', 'DF-002', 'Siswa Filter B', 'P', true);

insert into public.student_enrollments (student_id, class_id, academic_year_id, effective_from, is_active) values
  ('cc000021-4444-4444-8444-444444444444', 'bb000021-4444-4444-8444-444444444444', 'ab000021-4444-4444-8444-444444444444', date '2032-01-01', true),
  ('cc000022-4444-4444-8444-444444444444', 'bb000022-4444-4444-8444-444444444444', 'ab000021-4444-4444-8444-444444444444', date '2032-01-01', true);

insert into public.attendance (
  id, student_id, class_id, academic_year_id, attendance_date, status, check_in_at, notes
) values
  ('dd000021-4444-4444-8444-444444444444', 'cc000021-4444-4444-8444-444444444444', 'bb000021-4444-4444-8444-444444444444', 'ab000021-4444-4444-8444-444444444444', date '2032-02-10', 'hadir', timestamptz '2032-02-10 07:00+07', 'Kelas A dalam rentang'),
  ('dd000022-4444-4444-8444-444444444444', 'cc000022-4444-4444-8444-444444444444', 'bb000022-4444-4444-8444-444444444444', 'ab000021-4444-4444-8444-444444444444', date '2032-02-10', 'alpa', null, 'Kelas B dalam rentang');

insert into public.attendance_requests (
  id, student_id, request_type, start_date, end_date, reason,
  status, submitted_by, reviewed_by, reviewed_at, created_at
) values
  (
    'ee000021-4444-4444-8444-444444444444',
    'cc000021-4444-4444-8444-444444444444',
    'izin', date '2032-02-11', date '2032-02-11', 'Izin siswa kelas A',
    'approved', 'aa000021-4444-4444-8444-444444444444',
    'aa000021-4444-4444-8444-444444444444', timestamptz '2032-02-10 09:00+07',
    timestamptz '2032-02-10 08:00+07'
  ),
  (
    'ee000022-4444-4444-8444-444444444444',
    'cc000021-4444-4444-8444-444444444444',
    'sakit', date '2032-02-12', date '2032-02-12', 'Sakit siswa kelas A',
    'pending', 'aa000021-4444-4444-8444-444444444444', null, null,
    timestamptz '2032-02-11 08:00+07'
  ),
  (
    'ee000023-4444-4444-8444-444444444444',
    'cc000022-4444-4444-8444-444444444444',
    'izin', date '2032-02-11', date '2032-02-11', 'Izin siswa kelas B',
    'approved', 'aa000021-4444-4444-8444-444444444444',
    'aa000021-4444-4444-8444-444444444444', timestamptz '2032-02-10 09:00+07',
    timestamptz '2032-02-10 08:00+07'
  );

set local role authenticated;

do $$
declare
  v_admin uuid := 'aa000021-4444-4444-8444-444444444444';
  v_class_a uuid := 'bb000021-4444-4444-8444-444444444444';
  v_key uuid := 'ff000021-4444-4444-8444-444444444444';
  v_key2 uuid := 'ff000022-4444-4444-8444-444444444444';
  v_res jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- Filter kelas pada dampak dan penghapusan kehadiran.
  v_res := public.rpc_attendance_delete_impact(date '2032-02-10', date '2032-02-10', v_class_a);
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'attendance')::int <> 1
     or (v_res->'data'->>'classes')::int <> 1
     or (v_res->'data'->>'students')::int <> 1 then
    raise exception 'Dampak kehadiran per kelas tidak sesuai: %', v_res;
  end if;

  v_res := public.rpc_attendance_delete_impact(date '2032-02-10', date '2032-02-10', '99999999-4444-4444-8444-444444444444');
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Kelas tidak dikenal harus ditolak: %', v_res;
  end if;

  v_res := public.rpc_delete_attendance_range(
    date '2032-02-10', date '2032-02-10',
    'Uji hapus kehadiran kelas A', 'HAPUS DATA KEHADIRAN', v_key, v_class_a
  );
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'attendance')::int <> 1
     or (v_res->'data'->>'class_id') is distinct from v_class_a::text then
    raise exception 'Hapus kehadiran per kelas gagal: %', v_res;
  end if;

  -- Filter status/jenis/kelas pada dampak pengajuan.
  v_res := public.rpc_request_delete_impact(date '2032-02-10', date '2032-02-14', 'approved', 'izin', v_class_a);
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'requests')::int <> 1
     or (v_res->'data'->'by_status'->>'approved')::int <> 1
     or (v_res->'data'->'by_type'->>'izin')::int <> 1 then
    raise exception 'Dampak pengajuan terfilter tidak sesuai: %', v_res;
  end if;

  v_res := public.rpc_request_delete_impact(date '2032-02-10', date '2032-02-14', 'pending', 'sakit', v_class_a);
  if (v_res->'data'->>'requests')::int <> 1 then
    raise exception 'Dampak pengajuan pending sakit kelas A tidak sesuai: %', v_res;
  end if;

  v_res := public.rpc_request_delete_impact(date '2032-02-10', date '2032-02-14', 'approved', 'all', 'bb000022-4444-4444-8444-444444444444');
  if (v_res->'data'->>'requests')::int <> 1 then
    raise exception 'Dampak pengajuan kelas B tidak sesuai: %', v_res;
  end if;

  v_res := public.rpc_request_delete_impact(date '2032-02-10', date '2032-02-14', 'bukan-status', 'all', null);
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Status pengajuan tidak valid harus ditolak: %', v_res;
  end if;

  v_res := public.rpc_request_delete_impact(date '2032-02-10', date '2032-02-14', 'all', 'bukan-jenis', null);
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Jenis pengajuan tidak valid harus ditolak: %', v_res;
  end if;

  v_res := public.rpc_delete_attendance_requests_range(
    date '2032-02-10', date '2032-02-14',
    'Uji hapus pengajuan approved izin kelas A', 'HAPUS DATA PENGAJUAN', v_key2,
    'approved', 'izin', v_class_a
  );
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'requests')::int <> 1
     or (v_res->'data'->>'status') is distinct from 'approved'
     or (v_res->'data'->>'request_type') is distinct from 'izin'
     or (v_res->'data'->>'class_id') is distinct from v_class_a::text then
    raise exception 'Hapus pengajuan terfilter gagal: %', v_res;
  end if;
end;
$$;

reset role;

do $$
declare
  v_count int;
begin
  select count(*) into v_count from public.attendance where id = 'dd000021-4444-4444-8444-444444444444';
  if v_count <> 0 then
    raise exception 'Kehadiran kelas A dalam rentang masih ada: %', v_count;
  end if;

  select count(*) into v_count from public.attendance where id = 'dd000022-4444-4444-8444-444444444444';
  if v_count <> 1 then
    raise exception 'Kehadiran kelas B ikut terhapus: %', v_count;
  end if;

  select count(*) into v_count from public.attendance_requests
  where id = 'ee000021-4444-4444-8444-444444444444';
  if v_count <> 0 then
    raise exception 'Pengajuan approved izin kelas A masih ada: %', v_count;
  end if;

  select count(*) into v_count from public.attendance_requests
  where id in ('ee000022-4444-4444-8444-444444444444', 'ee000023-4444-4444-8444-444444444444');
  if v_count <> 2 then
    raise exception 'Pengajuan di luar filter ikut terhapus: %', v_count;
  end if;

  select count(*) into v_count from public.audit_logs
  where action = 'attendance.delete_range'
    and actor_id = 'aa000021-4444-4444-8444-444444444444'
    and new_data->>'class_id' = 'bb000021-4444-4444-8444-444444444444';
  if v_count <> 1 then
    raise exception 'Audit hapus kehadiran terfilter tidak tercatat: %', v_count;
  end if;

  select count(*) into v_count from public.audit_logs
  where action = 'attendance_request.delete_range'
    and actor_id = 'aa000021-4444-4444-8444-444444444444'
    and new_data->>'status' = 'approved'
    and new_data->>'request_type' = 'izin'
    and new_data->>'class_id' = 'bb000021-4444-4444-8444-444444444444';
  if v_count <> 1 then
    raise exception 'Audit hapus pengajuan terfilter tidak tercatat: %', v_count;
  end if;
end;
$$;

rollback;

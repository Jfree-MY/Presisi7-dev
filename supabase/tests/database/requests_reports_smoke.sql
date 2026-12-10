-- Presisi7 | Fase 3 izin/sakit inbox and report recap smoke test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/requests_reports_smoke.sql

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('91000020-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.report@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('91000021-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wali.report@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('91000022-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wali2.report@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('91000023-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'siswa.report@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('91000020-1111-4111-8111-111111111111', 'Admin Laporan', 'admin'),
  ('91000021-1111-4111-8111-111111111111', 'Wali Laporan', 'wali_kelas'),
  ('91000022-1111-4111-8111-111111111111', 'Wali Lain Laporan', 'wali_kelas'),
  ('91000023-1111-4111-8111-111111111111', 'Siswa Laporan', 'siswa');

insert into public.academic_years (id, name, start_date, end_date, is_active) values
  ('91000000-1111-4111-8111-111111111111', '2035/2036 Laporan', '2035-07-01', '2036-06-30', false);

insert into public.classes (id, academic_year_id, name, grade_level, homeroom_teacher_id) values
  ('91000001-1111-4111-8111-111111111111', '91000000-1111-4111-8111-111111111111', 'X Laporan', 10, '91000021-1111-4111-8111-111111111111'),
  ('91000002-1111-4111-8111-111111111111', '91000000-1111-4111-8111-111111111111', 'XI Laporan', 11, '91000022-1111-4111-8111-111111111111');

insert into public.students (id, user_id, nis, full_name) values
  ('91000010-1111-4111-8111-111111111111', '91000023-1111-4111-8111-111111111111', 'RPT-001', 'Siswa Satu Laporan'),
  ('91000011-1111-4111-8111-111111111111', null, 'RPT-002', 'Siswa Dua Laporan');

insert into public.student_enrollments (student_id, class_id, academic_year_id, is_active, effective_from, effective_to) values
  ('91000010-1111-4111-8111-111111111111', '91000001-1111-4111-8111-111111111111', '91000000-1111-4111-8111-111111111111', true, '2035-07-01', null),
  ('91000011-1111-4111-8111-111111111111', '91000002-1111-4111-8111-111111111111', '91000000-1111-4111-8111-111111111111', true, '2035-07-01', null);

insert into public.attendance (student_id, class_id, academic_year_id, attendance_date, status, check_in_at) values
  ('91000010-1111-4111-8111-111111111111', '91000001-1111-4111-8111-111111111111', '91000000-1111-4111-8111-111111111111', '2035-08-01', 'hadir', '2035-08-01 07:10:00+07'),
  ('91000010-1111-4111-8111-111111111111', '91000001-1111-4111-8111-111111111111', '91000000-1111-4111-8111-111111111111', '2035-08-02', 'izin', null),
  ('91000010-1111-4111-8111-111111111111', '91000001-1111-4111-8111-111111111111', '91000000-1111-4111-8111-111111111111', '2035-08-03', 'alpa', null),
  ('91000011-1111-4111-8111-111111111111', '91000002-1111-4111-8111-111111111111', '91000000-1111-4111-8111-111111111111', '2035-08-01', 'hadir', '2035-08-01 07:05:00+07'),
  ('91000011-1111-4111-8111-111111111111', '91000002-1111-4111-8111-111111111111', '91000000-1111-4111-8111-111111111111', '2035-08-02', 'hadir', '2035-08-02 07:12:00+07'),
  ('91000011-1111-4111-8111-111111111111', '91000002-1111-4111-8111-111111111111', '91000000-1111-4111-8111-111111111111', '2035-08-03', 'terlambat', '2035-08-03 07:45:00+07');

insert into public.attendance_requests (id, student_id, request_type, start_date, end_date, reason, status, submitted_by) values
  ('91000030-1111-4111-8111-111111111111', '91000010-1111-4111-8111-111111111111', 'izin', '2035-08-04', '2035-08-04', 'Kontrol dokter gigi', 'pending', '91000021-1111-4111-8111-111111111111'),
  ('91000031-1111-4111-8111-111111111111', '91000011-1111-4111-8111-111111111111', 'sakit', '2035-08-02', '2035-08-02', 'Demam tinggi di rumah', 'pending', '91000020-1111-4111-8111-111111111111');

set local role authenticated;

do $test$
declare
  v_admin uuid := '91000020-1111-4111-8111-111111111111';
  v_wali uuid := '91000021-1111-4111-8111-111111111111';
  v_siswa uuid := '91000023-1111-4111-8111-111111111111';
  v_req1 uuid := '91000030-1111-4111-8111-111111111111';
  v_req2 uuid := '91000031-1111-4111-8111-111111111111';
  v_res jsonb;
  v_rows jsonb;
  v_row jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_list_attendance_requests('pending', 'all', null, 50, 0);
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Admin request list failed: %', v_res;
  end if;
  if (v_res->'data'->>'total')::integer <> 2 then
    raise exception 'Admin pending total expected 2, got %', v_res->'data'->>'total';
  end if;
  v_rows := v_res->'data'->'requests';
  if v_rows->0->>'student_name' <> 'Siswa Satu Laporan' then
    raise exception 'Pending rows must be ordered by newest first: %', v_rows;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_wali, 'role', 'authenticated')::text, true);
  v_res := public.rpc_list_attendance_requests('all', 'all', null, 50, 0);
  if (v_res->'data'->>'total')::integer <> 1 then
    raise exception 'Wali must only see homeroom requests: %', v_res;
  end if;
  if (v_res->'data'->'requests'->0->>'student_id')::uuid <> '91000010-1111-4111-8111-111111111111' then
    raise exception 'Wali saw the wrong student: %', v_res;
  end if;

  v_res := public.rpc_review_attendance_request(v_req1, 'approved', 'Bukan wewenang wali', gen_random_uuid());
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Wali must not review requests: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_siswa, 'role', 'authenticated')::text, true);
  v_res := public.rpc_list_attendance_requests('all', 'izin', null, 50, 0);
  if (v_res->'data'->>'total')::integer <> 1 then
    raise exception 'Student must only see own requests: %', v_res;
  end if;
  if (v_res->'data'->'requests'->0->>'nis') <> 'RP***01' then
    raise exception 'Student NIS must be masked: %', v_res;
  end if;

  v_res := public.rpc_attendance_student_recap('2035-08-01', '2035-08-04', null, null, 50, 0);
  if (v_res->'data'->>'total')::integer <> 1 then
    raise exception 'Student recap must only include own rows: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_review_attendance_request(v_req1, 'approved', 'Disetujui untuk kontrol', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Admin approve failed: %', v_res;
  end if;
  if (v_res->'data'->>'applied_count')::integer <> 1 then
    raise exception 'Approve must apply one date: %', v_res;
  end if;

  v_res := public.rpc_review_attendance_request(v_req2, 'rejected', 'Surat keterangan tidak lengkap', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Admin reject failed: %', v_res;
  end if;

  v_res := public.rpc_list_attendance_requests('pending', 'all', null, 50, 0);
  if (v_res->'data'->>'total')::integer <> 0 then
    raise exception 'Pending inbox must be empty after review: %', v_res;
  end if;

  v_res := public.rpc_list_attendance_requests('approved', 'all', 'Siswa Satu', 50, 0);
  if (v_res->'data'->>'total')::integer <> 1 then
    raise exception 'Approved search failed: %', v_res;
  end if;

  v_res := public.rpc_attendance_student_recap('2035-08-01', '2035-08-04', null, null, 50, 0);
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Admin recap failed: %', v_res;
  end if;
  if (v_res->'data'->>'total')::integer <> 2 then
    raise exception 'Admin recap must include two students: %', v_res;
  end if;

  v_rows := v_res->'data'->'rows';
  select value into v_row
  from jsonb_array_elements(v_rows)
  where value->>'student_name' = 'Siswa Satu Laporan';
  if v_row is null then
    raise exception 'Student one missing from recap: %', v_rows;
  end if;
  if (v_row->>'izin')::integer <> 2
     or (v_row->>'hadir')::integer <> 1
     or (v_row->>'alpa')::integer <> 1
     or (v_row->>'total')::integer <> 4 then
    raise exception 'Student one recap counts wrong: %', v_row;
  end if;

  select value into v_row
  from jsonb_array_elements(v_rows)
  where value->>'student_name' = 'Siswa Dua Laporan';
  if (v_row->>'hadir')::integer <> 2
     or (v_row->>'terlambat')::integer <> 1
     or (v_row->>'total')::integer <> 3 then
    raise exception 'Student two recap counts wrong: %', v_row;
  end if;

  v_res := public.rpc_attendance_student_recap('2035-08-01', '2035-08-04', '91000002-1111-4111-8111-111111111111', null, 50, 0);
  if (v_res->'data'->>'total')::integer <> 1
     or (v_res->'data'->'rows'->0->>'student_name') <> 'Siswa Dua Laporan' then
    raise exception 'Class filter recap failed: %', v_res;
  end if;

  v_res := public.rpc_attendance_student_recap('2035-08-05', '2035-08-01', null, null, 50, 0);
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Invalid range must be rejected: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_wali, 'role', 'authenticated')::text, true);
  v_res := public.rpc_attendance_student_recap('2035-08-01', '2035-08-04', null, null, 50, 0);
  if (v_res->'data'->>'total')::integer <> 1 then
    raise exception 'Wali recap must only include homeroom students: %', v_res;
  end if;
  v_res := public.rpc_attendance_student_recap('2035-08-01', '2035-08-04', '91000002-1111-4111-8111-111111111111', null, 50, 0);
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Wali must not read another class recap: %', v_res;
  end if;
end;
$test$;

reset role;
rollback;

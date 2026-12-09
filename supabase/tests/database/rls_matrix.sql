-- Presisi7 | Fase 2 | RLS matrix test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/rls_matrix.sql
--
-- Six roles are exercised against the same fixtures. Counts are limited to the
-- fixture ids so the suite stays stable as real data is added later.

begin;

-- ---------------------------------------------------------------------------
-- Fixtures (as database owner)
-- ---------------------------------------------------------------------------
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('a0000001-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.rls@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('a0000002-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'kepala.rls@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('a0000003-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tu.rls@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('a0000004-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'piket.rls@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('a0000005-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wali.rls@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('a0000006-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'siswa1.rls@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('a0000007-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'siswa2.rls@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('a0000001-1111-4111-8111-111111111111', 'Admin RLS', 'admin'),
  ('a0000002-1111-4111-8111-111111111111', 'Kepala RLS', 'kepala_sekolah'),
  ('a0000003-1111-4111-8111-111111111111', 'TU RLS', 'petugas_tu'),
  ('a0000004-1111-4111-8111-111111111111', 'Piket RLS', 'petugas_piket'),
  ('a0000005-1111-4111-8111-111111111111', 'Wali RLS', 'wali_kelas'),
  ('a0000006-1111-4111-8111-111111111111', 'Siswa Satu RLS', 'siswa'),
  ('a0000007-1111-4111-8111-111111111111', 'Siswa Dua RLS', 'siswa');

create temporary table p7_test_year(id uuid) on commit drop;

do $fixture$
declare
  v_today date := (clock_timestamp() at time zone 'Asia/Jakarta')::date;
  v_id uuid;
begin
  select id into v_id
  from public.academic_years
  where v_today between start_date and end_date
  order by is_active desc, start_date desc
  limit 1;

  if v_id is null then
    insert into public.academic_years (name, start_date, end_date, is_active)
    values (
      'Uji RLS ' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISS'),
      date_trunc('year', v_today)::date,
      (date_trunc('year', v_today) + interval '1 year - 1 day')::date,
      true
    )
    returning id into v_id;
  end if;

  insert into p7_test_year (id) values (v_id);
end;
$fixture$;

insert into public.classes (id, academic_year_id, name, grade_level, homeroom_teacher_id) values
  ('b0000002-1111-4111-8111-111111111111', (select id from p7_test_year), 'X RLS', 10, 'a0000005-1111-4111-8111-111111111111'),
  ('b0000003-1111-4111-8111-111111111111', (select id from p7_test_year), 'XI RLS', 11, null);

insert into public.students (id, user_id, nis, full_name, gender) values
  ('c0000001-1111-4111-8111-111111111111', 'a0000006-1111-4111-8111-111111111111', 'RLS-001', 'Siswa Satu RLS', 'L'),
  ('c0000002-1111-4111-8111-111111111111', 'a0000007-1111-4111-8111-111111111111', 'RLS-002', 'Siswa Dua RLS', 'P'),
  ('c0000003-1111-4111-8111-111111111111', null, 'RLS-003', 'Siswa Tiga RLS', 'L');

insert into public.student_enrollments (id, student_id, class_id, academic_year_id, is_active, effective_from)
select v.id, v.student_id, v.class_id, (select id from p7_test_year), true,
  (select start_date from public.academic_years where id = (select id from p7_test_year))
from (values
  ('d0000001-1111-4111-8111-111111111111'::uuid, 'c0000001-1111-4111-8111-111111111111'::uuid, 'b0000002-1111-4111-8111-111111111111'::uuid),
  ('d0000002-1111-4111-8111-111111111111'::uuid, 'c0000002-1111-4111-8111-111111111111'::uuid, 'b0000003-1111-4111-8111-111111111111'::uuid),
  ('d0000003-1111-4111-8111-111111111111'::uuid, 'c0000003-1111-4111-8111-111111111111'::uuid, 'b0000003-1111-4111-8111-111111111111'::uuid)
) as v(id, student_id, class_id);

insert into public.schedules (
  id, class_id, day_of_week, check_in_start, on_time_until,
  late_grace_minutes, check_in_end, check_out_start, check_out_end, is_active
)
values (
  'e0000001-1111-4111-8111-111111111111',
  'b0000002-1111-4111-8111-111111111111',
  extract(isodow from (clock_timestamp() at time zone 'Asia/Jakarta')::date)::smallint,
  '06:00', '07:00', 0, '08:00', '13:00', '17:00', true
);

insert into public.devices (id, name, device_secret_hash)
values ('f0000001-1111-4111-8111-111111111111', 'Device RLS', repeat('a', 64));

insert into public.qr_tokens (id, student_id, token_hash, issued_by)
values ('f0000002-1111-4111-8111-111111111111', 'c0000001-1111-4111-8111-111111111111', repeat('b', 64), 'a0000001-1111-4111-8111-111111111111');

insert into public.attendance (id, student_id, class_id, academic_year_id, attendance_date, status, check_in_at) values
  ('e1000001-1111-4111-8111-111111111111', 'c0000001-1111-4111-8111-111111111111', 'b0000002-1111-4111-8111-111111111111', (select id from p7_test_year), (clock_timestamp() at time zone 'Asia/Jakarta')::date, 'hadir', now() - interval '1 hour'),
  ('e1000002-1111-4111-8111-111111111111', 'c0000002-1111-4111-8111-111111111111', 'b0000003-1111-4111-8111-111111111111', (select id from p7_test_year), (clock_timestamp() at time zone 'Asia/Jakarta')::date, 'hadir', now() - interval '2 hours'),
  ('e1000003-1111-4111-8111-111111111111', 'c0000002-1111-4111-8111-111111111111', 'b0000003-1111-4111-8111-111111111111', (select id from p7_test_year), (clock_timestamp() at time zone 'Asia/Jakarta')::date - 1, 'alpa', null);

insert into public.attendance_events (
  id, attendance_id, student_id, event_type, source, actor_id, idempotency_key
) values
  ('e2000001-1111-4111-8111-111111111111', 'e1000001-1111-4111-8111-111111111111', 'c0000001-1111-4111-8111-111111111111', 'check_in', 'qr_scan', 'a0000004-1111-4111-8111-111111111111', gen_random_uuid()),
  ('e2000002-1111-4111-8111-111111111111', 'e1000002-1111-4111-8111-111111111111', 'c0000002-1111-4111-8111-111111111111', 'check_in', 'qr_scan', 'a0000004-1111-4111-8111-111111111111', gen_random_uuid());

insert into public.attendance_requests (
  id, student_id, request_type, start_date, end_date, reason, submitted_by
) values
  ('e3000001-1111-4111-8111-111111111111', 'c0000001-1111-4111-8111-111111111111', 'izin', (clock_timestamp() at time zone 'Asia/Jakarta')::date + 3, (clock_timestamp() at time zone 'Asia/Jakarta')::date + 3, 'Keperluan keluarga', 'a0000006-1111-4111-8111-111111111111'),
  ('e3000002-1111-4111-8111-111111111111', 'c0000002-1111-4111-8111-111111111111', 'sakit', (clock_timestamp() at time zone 'Asia/Jakarta')::date + 3, (clock_timestamp() at time zone 'Asia/Jakarta')::date + 3, 'Surat keterangan sakit', 'a0000007-1111-4111-8111-111111111111');

insert into public.audit_logs (
  id, actor_id, actor_role_snapshot, action, table_name, record_id, new_data, correlation_id
) values
  ('e4000001-1111-4111-8111-111111111111', 'a0000001-1111-4111-8111-111111111111', 'admin', 'attendance.check_in', 'attendance', 'e1000001-1111-4111-8111-111111111111', '{"status":"hadir"}'::jsonb, gen_random_uuid()),
  ('e4000002-1111-4111-8111-111111111111', 'a0000001-1111-4111-8111-111111111111', 'admin', 'device.revoke', 'devices', 'f0000001-1111-4111-8111-111111111111', '{"name":"Device RLS"}'::jsonb, gen_random_uuid()),
  ('e4000003-1111-4111-8111-111111111111', 'a0000003-1111-4111-8111-111111111111', 'petugas_tu', 'attendance_request.review', 'attendance_requests', 'e3000001-1111-4111-8111-111111111111', '{"status":"approved"}'::jsonb, gen_random_uuid());

-- ---------------------------------------------------------------------------
-- Assertions as the authenticated role
-- ---------------------------------------------------------------------------
set local role authenticated;

do $test$
declare
  v_admin uuid := 'a0000001-1111-4111-8111-111111111111';
  v_kepala uuid := 'a0000002-1111-4111-8111-111111111111';
  v_tu uuid := 'a0000003-1111-4111-8111-111111111111';
  v_piket uuid := 'a0000004-1111-4111-8111-111111111111';
  v_wali uuid := 'a0000005-1111-4111-8111-111111111111';
  v_siswa1 uuid := 'a0000006-1111-4111-8111-111111111111';
  v_siswa2 uuid := 'a0000007-1111-4111-8111-111111111111';
  v_profiles uuid[] := array[v_admin, v_kepala, v_tu, v_piket, v_wali, v_siswa1, v_siswa2];
  v_classes uuid[] := array['b0000002-1111-4111-8111-111111111111'::uuid, 'b0000003-1111-4111-8111-111111111111'::uuid];
  v_students uuid[] := array['c0000001-1111-4111-8111-111111111111'::uuid, 'c0000002-1111-4111-8111-111111111111'::uuid, 'c0000003-1111-4111-8111-111111111111'::uuid];
  v_enrollments uuid[] := array['d0000001-1111-4111-8111-111111111111'::uuid, 'd0000002-1111-4111-8111-111111111111'::uuid, 'd0000003-1111-4111-8111-111111111111'::uuid];
  v_attendance uuid[] := array['e1000001-1111-4111-8111-111111111111'::uuid, 'e1000002-1111-4111-8111-111111111111'::uuid, 'e1000003-1111-4111-8111-111111111111'::uuid];
  v_events uuid[] := array['e2000001-1111-4111-8111-111111111111'::uuid, 'e2000002-1111-4111-8111-111111111111'::uuid];
  v_requests uuid[] := array['e3000001-1111-4111-8111-111111111111'::uuid, 'e3000002-1111-4111-8111-111111111111'::uuid];
  v_count integer;
  v_res jsonb;
begin
  -- Admin sees every fixture row.
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.profiles where id = any(v_profiles);
  if v_count <> 7 then raise exception 'Admin profiles: expected 7, got %', v_count; end if;
  select count(*) into v_count from public.students where id = any(v_students);
  if v_count <> 3 then raise exception 'Admin students: expected 3, got %', v_count; end if;
  select count(*) into v_count from public.classes where id = any(v_classes);
  if v_count <> 2 then raise exception 'Admin classes: expected 2, got %', v_count; end if;
  select count(*) into v_count from public.student_enrollments where id = any(v_enrollments);
  if v_count <> 3 then raise exception 'Admin enrollments: expected 3, got %', v_count; end if;
  select count(*) into v_count from public.attendance where id = any(v_attendance);
  if v_count <> 3 then raise exception 'Admin attendance: expected 3, got %', v_count; end if;
  select count(*) into v_count from public.attendance_events where id = any(v_events);
  if v_count <> 2 then raise exception 'Admin events: expected 2, got %', v_count; end if;
  select count(*) into v_count from public.attendance_requests where id = any(v_requests);
  if v_count <> 2 then raise exception 'Admin requests: expected 2, got %', v_count; end if;

  v_res := public.rpc_list_audit_logs(null, null, null, v_admin, 100, 0);
  if coalesce((v_res->'data'->>'total')::integer, -1) <> 2 then
    raise exception 'Admin audit RPC: expected 2, got %', v_res->'data'->>'total';
  end if;
  v_res := public.rpc_list_audit_logs(null, null, 'device.revoke', v_admin, 100, 0);
  if coalesce((v_res->'data'->>'total')::integer, -1) <> 1 then
    raise exception 'Admin audit device.revoke: expected 1, got %', v_res->'data'->>'total';
  end if;

  -- Admin still has no direct DML and no secret columns.
  begin
    insert into public.attendance (student_id, class_id, academic_year_id, attendance_date, status)
    values ('c0000003-1111-4111-8111-111111111111', 'b0000003-1111-4111-8111-111111111111', 'b0000001-1111-4111-8111-111111111111', (clock_timestamp() at time zone 'Asia/Jakarta')::date, 'alpa');
    raise exception 'Admin direct attendance insert must be denied';
  exception
    when insufficient_privilege then null;
  end;
  begin
    update public.school_settings set require_checkout_scan = require_checkout_scan;
    raise exception 'Admin direct school_settings update must be denied';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform device_secret_hash from public.devices limit 1;
    raise exception 'Admin must not select device_secret_hash';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform attachment_path from public.attendance_requests limit 1;
    raise exception 'Admin must not select attendance_requests.attachment_path';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.audit_logs limit 1;
    raise exception 'Direct audit_logs select must be denied';
  exception
    when insufficient_privilege then null;
  end;

  -- TU: same broad read on business tables, narrower audit subset.
  perform set_config('request.jwt.claims', json_build_object('sub', v_tu, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.students where id = any(v_students);
  if v_count <> 3 then raise exception 'TU students: expected 3, got %', v_count; end if;
  select count(*) into v_count from public.attendance where id = any(v_attendance);
  if v_count <> 3 then raise exception 'TU attendance: expected 3, got %', v_count; end if;
  v_res := public.rpc_list_audit_logs(null, null, null, v_admin, 100, 0);
  if coalesce((v_res->'data'->>'total')::integer, -1) <> 1 then
    raise exception 'TU audit subset: expected 1, got %', v_res->'data'->>'total';
  end if;
  v_res := public.rpc_list_audit_logs(null, null, null, v_tu, 100, 0);
  if coalesce((v_res->'data'->>'total')::integer, -1) <> 1 then
    raise exception 'TU own audit: expected 1, got %', v_res->'data'->>'total';
  end if;

  -- Head of school: aggregate only, no student/attendance rows.
  perform set_config('request.jwt.claims', json_build_object('sub', v_kepala, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.profiles where id = any(v_profiles);
  if v_count <> 1 then raise exception 'Kepala profiles: expected own only, got %', v_count; end if;
  select count(*) into v_count from public.students where id = any(v_students);
  if v_count <> 0 then raise exception 'Kepala students: expected 0, got %', v_count; end if;
  select count(*) into v_count from public.student_enrollments where id = any(v_enrollments);
  if v_count <> 0 then raise exception 'Kepala enrollments: expected 0, got %', v_count; end if;
  select count(*) into v_count from public.attendance where id = any(v_attendance);
  if v_count <> 0 then raise exception 'Kepala attendance: expected 0, got %', v_count; end if;
  select count(*) into v_count from public.attendance_requests where id = any(v_requests);
  if v_count <> 0 then raise exception 'Kepala requests: expected 0, got %', v_count; end if;
  select count(*) into v_count from public.classes where id = any(v_classes);
  if v_count <> 2 then raise exception 'Kepala classes: expected 2, got %', v_count; end if;
  v_res := public.rpc_list_audit_logs(null, null, null, null, 100, 0);
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Kepala audit RPC must be forbidden: %', v_res;
  end if;

  -- Piket: today's attendance only.
  perform set_config('request.jwt.claims', json_build_object('sub', v_piket, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.attendance where id = any(v_attendance);
  if v_count <> 2 then raise exception 'Piket attendance: expected today only, got %', v_count; end if;
  select count(*) into v_count from public.attendance_events where id = any(v_events);
  if v_count <> 2 then raise exception 'Piket events: expected 2, got %', v_count; end if;
  select count(*) into v_count from public.students where id = any(v_students);
  if v_count <> 0 then raise exception 'Piket students: expected 0, got %', v_count; end if;
  select count(*) into v_count from public.attendance_requests where id = any(v_requests);
  if v_count <> 0 then raise exception 'Piket requests: expected 0, got %', v_count; end if;
  v_res := public.rpc_list_audit_logs(null, null, null, null, 100, 0);
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Piket audit RPC must be forbidden: %', v_res;
  end if;

  -- Wali kelas: homeroom class only.
  perform set_config('request.jwt.claims', json_build_object('sub', v_wali, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.classes where id = any(v_classes);
  if v_count <> 1 then raise exception 'Wali classes: expected 1, got %', v_count; end if;
  select count(*) into v_count from public.students where id = any(v_students);
  if v_count <> 1 then raise exception 'Wali students: expected 1, got %', v_count; end if;
  select count(*) into v_count from public.student_enrollments where id = any(v_enrollments);
  if v_count <> 1 then raise exception 'Wali enrollments: expected 1, got %', v_count; end if;
  select count(*) into v_count from public.attendance where id = any(v_attendance);
  if v_count <> 1 then raise exception 'Wali attendance: expected 1, got %', v_count; end if;
  select count(*) into v_count from public.attendance_events where id = any(v_events);
  if v_count <> 1 then raise exception 'Wali events: expected 1, got %', v_count; end if;
  select count(*) into v_count from public.attendance_requests where id = any(v_requests);
  if v_count <> 1 then raise exception 'Wali requests: expected 1, got %', v_count; end if;
  v_res := public.rpc_list_audit_logs(null, null, null, null, 100, 0);
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Wali audit RPC must be forbidden: %', v_res;
  end if;

  -- Student one: own records and own class only.
  perform set_config('request.jwt.claims', json_build_object('sub', v_siswa1, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.profiles where id = any(v_profiles);
  if v_count <> 1 then raise exception 'Siswa1 profiles: expected own only, got %', v_count; end if;
  select count(*) into v_count from public.classes where id = any(v_classes);
  if v_count <> 1 then raise exception 'Siswa1 classes: expected 1, got %', v_count; end if;
  select count(*) into v_count from public.students where id = any(v_students);
  if v_count <> 1 then raise exception 'Siswa1 students: expected 1, got %', v_count; end if;
  select count(*) into v_count from public.student_enrollments where id = any(v_enrollments);
  if v_count <> 1 then raise exception 'Siswa1 enrollments: expected 1, got %', v_count; end if;
  select count(*) into v_count from public.attendance where id = any(v_attendance);
  if v_count <> 1 then raise exception 'Siswa1 attendance: expected 1, got %', v_count; end if;
  select count(*) into v_count from public.attendance_events where id = any(v_events);
  if v_count <> 1 then raise exception 'Siswa1 events: expected 1, got %', v_count; end if;
  select count(*) into v_count from public.attendance_requests where id = any(v_requests);
  if v_count <> 1 then raise exception 'Siswa1 requests: expected 1, got %', v_count; end if;
  begin
    perform 1 from public.devices limit 1;
    raise exception 'Siswa1 direct devices select must be denied';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.qr_tokens limit 1;
    raise exception 'Siswa1 direct qr_tokens select must be denied';
  exception
    when insufficient_privilege then null;
  end;
  v_res := public.rpc_list_audit_logs(null, null, null, null, 100, 0);
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Siswa1 audit RPC must be forbidden: %', v_res;
  end if;

  -- Student two: no data from student one leaks.
  perform set_config('request.jwt.claims', json_build_object('sub', v_siswa2, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.attendance where id = any(v_attendance);
  if v_count <> 2 then raise exception 'Siswa2 attendance: expected 2, got %', v_count; end if;
  select count(*) into v_count from public.students where id = any(v_students);
  if v_count <> 1 then raise exception 'Siswa2 students: expected 1, got %', v_count; end if;
  select count(*) into v_count from public.classes where id = any(v_classes);
  if v_count <> 1 then raise exception 'Siswa2 classes: expected 1, got %', v_count; end if;
  select count(*) into v_count from public.attendance_events where id = any(v_events);
  if v_count <> 1 then raise exception 'Siswa2 events: expected 1, got %', v_count; end if;
end;
$test$;

reset role;
rollback;



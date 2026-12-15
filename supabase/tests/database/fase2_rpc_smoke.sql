-- Presisi7 | Fase 2 smoke test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/fase2_rpc_smoke.sql
--
-- The test intentionally runs as the `authenticated` role with synthetic JWT
-- claims so RLS and SECURITY DEFINER boundaries are exercised, not bypassed.

begin;

-- ---------------------------------------------------------------------------
-- Fixtures (as database owner)
-- ---------------------------------------------------------------------------
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.fase2@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('22222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'piket.fase2@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('33333333-3333-4333-8333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wali.fase2@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('44444444-4444-4444-8444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'siswa.a.fase2@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('55555555-5555-4555-8555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'siswa.b.fase2@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('11111111-1111-4111-8111-111111111111', 'Admin Fase 2', 'admin'),
  ('22222222-2222-4222-8222-222222222222', 'Piket Fase 2', 'petugas_piket'),
  ('33333333-3333-4333-8333-333333333333', 'Wali Fase 2', 'wali_kelas'),
  ('44444444-4444-4444-8444-444444444444', 'Siswa A Fase 2', 'siswa'),
  ('55555555-5555-4555-8555-555555555555', 'Siswa B Fase 2', 'siswa');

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
      'Uji Fase 2 ' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISS'),
      date_trunc('year', v_today)::date,
      (date_trunc('year', v_today) + interval '1 year - 1 day')::date,
      true
    )
    returning id into v_id;
  end if;

  insert into p7_test_year (id) values (v_id);
end;
$fixture$;

insert into public.classes (id, academic_year_id, name, grade_level, homeroom_teacher_id)
values
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', (select id from p7_test_year), 'X Fase 2', 10, '33333333-3333-4333-8333-333333333333'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc', (select id from p7_test_year), 'XI Fase 2', 11, null);

insert into public.students (id, user_id, nis, full_name, gender, is_active) values
  ('c1111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'F2-1001', 'Siswa A Fase 2', 'L', true),
  ('c2222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'F2-1002', 'Siswa B Fase 2', 'P', true),
  ('c3333333-3333-4333-8333-333333333333', null, 'F2-1003', 'Siswa C Fase 2', 'L', true),
  ('c4444444-4444-4444-8444-444444444444', null, 'F2-1004', 'Siswa D Fase 2', 'P', true);

insert into public.student_enrollments (id, student_id, class_id, academic_year_id, is_active, effective_from)
select v.id, v.student_id, v.class_id, (select id from p7_test_year), true,
  (select start_date from public.academic_years where id = (select id from p7_test_year))
from (values
  ('d1111111-1111-4111-8111-111111111111'::uuid, 'c1111111-1111-4111-8111-111111111111'::uuid, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid),
  ('d2222222-2222-4222-8222-222222222222'::uuid, 'c2222222-2222-4222-8222-222222222222'::uuid, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid),
  ('d3333333-3333-4333-8333-333333333333'::uuid, 'c3333333-3333-4333-8333-333333333333'::uuid, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid),
  ('d4444444-4444-4444-8444-444444444444'::uuid, 'c4444444-4444-4444-8444-444444444444'::uuid, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc'::uuid)
) as v(id, student_id, class_id);

insert into public.schedules (
  id, class_id, day_of_week, check_in_start, on_time_until,
  late_grace_minutes, check_in_end, check_out_start, check_out_end, is_active
)
values (
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  extract(isodow from (clock_timestamp() at time zone 'Asia/Jakarta')::date)::smallint,
  '00:00', '23:57', 0, '23:57', '23:58', '23:59', true
),
(
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeef',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc',
  extract(isodow from (clock_timestamp() at time zone 'Asia/Jakarta')::date)::smallint,
  '00:00', '00:00', 0, '00:00', '00:01', '23:59', true
);

-- Keep the fixture independent of the real calendar (e.g. Sundays/holidays).
delete from public.school_calendar
where calendar_date = (clock_timestamp() at time zone 'Asia/Jakarta')::date;

-- A ready check-in for the checkout test in the second class.
insert into public.attendance (id, student_id, class_id, academic_year_id, attendance_date, status, check_in_at)
values (
  'ffffffff-ffff-4fff-8fff-ffffffffffff',
  'c4444444-4444-4444-8444-444444444444',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc',
  (select id from p7_test_year),
  (clock_timestamp() at time zone 'Asia/Jakarta')::date,
  'hadir',
  clock_timestamp() - interval '1 hour'
);

insert into public.devices (id, name, location, device_secret_hash)
values (
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'Scanner Uji A',
  'Gerbang Uji',
  encode(extensions.digest('secret-device-a', 'sha256'), 'hex')
);

update public.school_settings
set require_checkout_scan = true,
    allow_student_leave_request = true,
    default_alpa_cutoff_time = '08:30'
where id = 1;

-- ---------------------------------------------------------------------------
-- Authenticated role checks
-- ---------------------------------------------------------------------------
set local role authenticated;

do $test$
declare
  v_admin uuid := '11111111-1111-4111-8111-111111111111';
  v_piket uuid := '22222222-2222-4222-8222-222222222222';
  v_siswa_a_user uuid := '44444444-4444-4444-8444-444444444444';
  v_siswa_b_user uuid := '55555555-5555-4555-8555-555555555555';
  v_siswa_a uuid := 'c1111111-1111-4111-8111-111111111111';
  v_siswa_b uuid := 'c2222222-2222-4222-8222-222222222222';
  v_siswa_d uuid := 'c4444444-4444-4444-8444-444444444444';
  v_device_a uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  v_today date := (clock_timestamp() at time zone 'Asia/Jakarta')::date;
  v_res jsonb;
  v_raw text;
  v_raw_d text;
  v_token_id uuid;
  v_pairing_code text;
  v_device_b uuid;
  v_request_id uuid;
  v_key uuid := gen_random_uuid();
  v_attendance_id uuid;
  v_profiles integer;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- QR issuance returns the raw token exactly once.
  v_res := public.rpc_issue_qr_token(v_siswa_a, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'QR issue failed: %', v_res;
  end if;
  v_raw := v_res->'data'->>'raw_token';
  v_token_id := (v_res->'data'->>'token_id')::uuid;
  if v_raw is null or char_length(v_raw) <> 64 then
    raise exception 'QR issue did not return a 64-char raw token';
  end if;

  -- Token metadata is readable without exposing the stored hash.
  v_res := public.rpc_list_qr_tokens(v_siswa_a, 'active', 10, 0);
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'total')::integer < 1
     or (v_res->'data'->'tokens'->0) ? 'token_hash' then
    raise exception 'QR metadata listing failed or leaked a hash: %', v_res;
  end if;

  -- First scan creates a hadir record.
  v_res := public.rpc_scan_qr_attendance(v_raw, v_device_a, 'secret-device-a', 'auto', v_key);
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Scan check-in failed: %', v_res;
  end if;
  if v_res->'data'->>'status' <> 'hadir' then
    raise exception 'Expected hadir, got %', v_res->'data'->>'status';
  end if;
  if coalesce((v_res->'data'->>'replayed')::boolean, true) then
    raise exception 'First scan must not be marked replayed';
  end if;
  v_attendance_id := (v_res->'data'->>'attendance_id')::uuid;

  -- Same key and payload returns the previous result.
  v_res := public.rpc_scan_qr_attendance(v_raw, v_device_a, 'secret-device-a', 'auto', v_key);
  if coalesce((v_res->>'success')::boolean, false) is not true
     or coalesce((v_res->'data'->>'replayed')::boolean, false) is not true
     or (v_res->'data'->>'attendance_id')::uuid <> v_attendance_id then
    raise exception 'Idempotent replay failed: %', v_res;
  end if;

  -- Same key with a different payload is rejected.
  v_res := public.rpc_scan_qr_attendance(v_raw, v_device_a, 'secret-device-a', 'check_in', v_key);
  if v_res->>'code' <> 'IDEMPOTENCY_CONFLICT' then
    raise exception 'Expected IDEMPOTENCY_CONFLICT, got %', v_res;
  end if;

  -- A new key cannot create a second check-in.
  v_res := public.rpc_scan_qr_attendance(v_raw, v_device_a, 'secret-device-a', 'check_in', gen_random_uuid());
  if v_res->>'code' <> 'ALREADY_RECORDED' then
    raise exception 'Expected ALREADY_RECORDED, got %', v_res;
  end if;

  -- Auto mode performs check-out for a student whose check-in exists.
  v_res := public.rpc_issue_qr_token(v_siswa_d, gen_random_uuid());
  v_raw_d := v_res->'data'->>'raw_token';
  v_res := public.rpc_scan_qr_attendance(v_raw_d, v_device_a, 'secret-device-a', 'auto', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false)
     or v_res->'data'->>'event_type' <> 'check_out'
     or v_res->'data'->>'check_out_at' is null then
    raise exception 'Check-out scan failed: %', v_res;
  end if;

  -- Pairing challenge and redemption.
  v_res := public.rpc_create_device_pairing('Scanner Uji B', 'Gerbang Uji', 15, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Pairing creation failed: %', v_res;
  end if;
  v_pairing_code := v_res->'data'->>'pairing_code';

  perform set_config('request.jwt.claims', json_build_object('sub', v_piket, 'role', 'authenticated')::text, true);
  v_res := public.rpc_redeem_device_pairing(v_pairing_code, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Pairing redemption failed: %', v_res;
  end if;
  v_device_b := (v_res->'data'->>'device_id')::uuid;
  if coalesce(v_res->'data'->>'device_secret', '') = '' then
    raise exception 'Pairing did not return a device secret';
  end if;

  -- Device metadata is readable without exposing the stored secret hash.
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_res := public.rpc_list_devices(false);
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'total')::integer < 2
     or (v_res->'data'->'devices'->0) ? 'device_secret_hash' then
    raise exception 'Device listing failed or leaked a secret hash: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_piket, 'role', 'authenticated')::text, true);

  -- Piket may only change today's hadir/terlambat to bolos.
  v_res := public.rpc_manual_or_correct_attendance(
    v_siswa_a, v_today, 'bolos', 'Salah masuk kelas', null, null, gen_random_uuid()
  );
  if not coalesce((v_res->>'success')::boolean, false) or v_res->'data'->>'status' <> 'bolos' then
    raise exception 'Piket bolos correction failed: %', v_res;
  end if;
  if v_res->'data'->>'check_in_at' is null then
    raise exception 'Piket bolos correction must preserve check-in time';
  end if;

  v_res := public.rpc_manual_or_correct_attendance(
    v_siswa_b, v_today - 1, 'bolos', 'Uji batas tanggal', null, null, gen_random_uuid()
  );
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Piket must not edit past dates: %', v_res;
  end if;

  v_res := public.rpc_manual_or_correct_attendance(
    v_siswa_b, v_today, 'izin', 'Uji status piket', null, null, gen_random_uuid()
  );
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Piket must not create izin: %', v_res;
  end if;

  -- Student B submits today's request; overlap is rejected.
  perform set_config('request.jwt.claims', json_build_object('sub', v_siswa_b_user, 'role', 'authenticated')::text, true);
  v_res := public.rpc_submit_attendance_request(
    v_siswa_b, 'izin', v_today, v_today, 'Keperluan keluarga', null, gen_random_uuid()
  );
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Submit request failed: %', v_res;
  end if;
  v_request_id := (v_res->'data'->>'request_id')::uuid;

  v_res := public.rpc_submit_attendance_request(
    v_siswa_b, 'izin', v_today, v_today, 'Keperluan keluarga', null, gen_random_uuid()
  );
  if v_res->>'code' <> 'CONFLICT' then
    raise exception 'Overlapping request must be rejected: %', v_res;
  end if;

  -- Admin approves it; each school day receives izin.
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_res := public.rpc_verify_attendance_request(v_request_id, 'Diverifikasi admin', gen_random_uuid());
  if v_res->>'code' <> 'REQUEST_VERIFIED' then
    raise exception 'Verification failed: %', v_res;
  end if;
  v_res := public.rpc_review_attendance_request(v_request_id, 'approved', 'Disetujui admin', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'applied_count')::integer <> 1 then
    raise exception 'Approval failed: %', v_res;
  end if;

  v_res := public.rpc_review_attendance_request(v_request_id, 'approved', 'Disetujui admin', gen_random_uuid());
  if v_res->>'code' <> 'CONFLICT' then
    raise exception 'Double review must be rejected: %', v_res;
  end if;

  -- Existing bolos is skipped during approval.
  perform set_config('request.jwt.claims', json_build_object('sub', v_siswa_a_user, 'role', 'authenticated')::text, true);
  v_res := public.rpc_submit_attendance_request(
    v_siswa_a, 'sakit', v_today, v_today, 'Surat keterangan sakit', null, gen_random_uuid()
  );
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Submit request A failed: %', v_res;
  end if;
  v_request_id := (v_res->'data'->>'request_id')::uuid;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_res := public.rpc_verify_attendance_request(v_request_id, 'Diverifikasi admin', gen_random_uuid());
  if v_res->>'code' <> 'REQUEST_VERIFIED' then
    raise exception 'Verification failed: %', v_res;
  end if;
  v_res := public.rpc_review_attendance_request(v_request_id, 'approved', 'Disetujui admin', gen_random_uuid());
  if (v_res->'data'->>'applied_count')::integer <> 0
     or (v_res->'data'->>'skipped_count')::integer <> 1 then
    raise exception 'Approval must skip existing attendance: %', v_res;
  end if;

  -- Role-safe aggregate.
  v_res := public.rpc_school_attendance_summary(v_today, v_today + 2, null);
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Summary failed: %', v_res;
  end if;

  -- Revoked QR token is unusable.
  perform public.rpc_revoke_qr_token(v_token_id, 'Uji pencabutan token', gen_random_uuid());
  v_res := public.rpc_scan_qr_attendance(v_raw, v_device_a, 'secret-device-a', 'auto', gen_random_uuid());
  if v_res->>'code' <> 'INVALID_QR_TOKEN' then
    raise exception 'Revoked token must be rejected: %', v_res;
  end if;

  -- Admin can revoke the paired device.
  v_res := public.rpc_revoke_device(v_device_b, 'Perangkat uji selesai', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Device revoke failed: %', v_res;
  end if;

  -- Student can read only their own profile through RLS.
  perform set_config('request.jwt.claims', json_build_object('sub', v_siswa_a_user, 'role', 'authenticated')::text, true);
  select count(*) into v_profiles from public.profiles;
  if v_profiles <> 1 then
    raise exception 'Student profile RLS leaked % rows', v_profiles;
  end if;

  begin
    insert into public.attendance (student_id, class_id, academic_year_id, attendance_date, status)
    values (v_siswa_a, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', v_today, 'hadir');
    raise exception 'Direct attendance insert must be denied to authenticated';
  exception
    when insufficient_privilege then
      null;
  end;
end;
$test$;

reset role;

-- ---------------------------------------------------------------------------
-- Scheduler job checks (owner role, no JWT)
-- ---------------------------------------------------------------------------
do $test$
declare
  v_today date := (clock_timestamp() at time zone 'Asia/Jakarta')::date;
  v_time time := (clock_timestamp() at time zone 'Asia/Jakarta')::time;
  v_res jsonb;
  v_status public.attendance_status;
begin
  update public.school_settings
  set default_alpa_cutoff_time = '00:00'
  where id = 1;

  update public.schedules
  set on_time_until = (v_time - interval '4 hours')::time,
      check_in_end = (v_time - interval '3 hours')::time,
      check_out_start = (v_time - interval '2 hours')::time,
      check_out_end = (v_time - interval '1 hour')::time
  where id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

  v_res := public.rpc_mark_daily_alpa('99999999-9999-4999-8999-999999999999');
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Daily alpa failed: %', v_res;
  end if;

  select status into v_status
  from public.attendance
  where student_id = 'c3333333-3333-4333-8333-333333333333'
    and attendance_date = v_today;

  if v_status is distinct from 'alpa' then
    raise exception 'Student C should be alpa, got %', v_status;
  end if;

  v_res := public.rpc_mark_daily_alpa(gen_random_uuid());
  if (v_res->'data'->>'processed')::integer <> 0 then
    raise exception 'Second alpa run must be idempotent: %', v_res;
  end if;
end;
$test$;

rollback;

-- Presisi7 | Alur verifikasi pengajuan izin/sakit
-- Wali kelas memverifikasi, TU/Admin memutuskan. Izin maksimal 1 hari.
-- Jalankan pada database pengembangan; semua di-rollback.

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('98000001-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.req@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('98000002-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wali.req@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('98000001-1111-4111-8111-111111111111', 'Admin Request', 'admin'),
  ('98000002-1111-4111-8111-111111111111', 'Wali Request', 'wali_kelas');

insert into public.classes (id, academic_year_id, name, grade_level, homeroom_teacher_id)
select '98000003-1111-4111-8111-111111111111', y.id, 'X Request', 10, '98000002-1111-4111-8111-111111111111'
from public.academic_years y where y.is_active limit 1;

insert into public.students (id, nis, full_name, gender)
values ('98000004-1111-4111-8111-111111111111', 'REQ-001', 'Siswa Request', 'L');

insert into public.student_enrollments (student_id, class_id, academic_year_id, is_active, effective_from)
select '98000004-1111-4111-8111-111111111111', '98000003-1111-4111-8111-111111111111', y.id, true, y.start_date
from public.academic_years y where y.is_active limit 1;

do $test$
declare
  v_admin uuid := '98000001-1111-4111-8111-111111111111';
  v_wali uuid := '98000002-1111-4111-8111-111111111111';
  v_student uuid := '98000004-1111-4111-8111-111111111111';
  v_res jsonb;
  v_request uuid;
  v_request2 uuid;
  v_tomorrow date := current_date + 1;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_submit_attendance_request(v_student, 'izin', v_tomorrow, v_tomorrow + 1, 'Uji izin dua hari', null, gen_random_uuid());
  if v_res->>'code' <> 'VALIDATION_ERROR' or v_res->>'message' not ilike '%Izin hanya%' then
    raise exception 'Izin lebih dari sehari harus ditolak: %', v_res;
  end if;

  v_res := public.rpc_submit_attendance_request(v_student, 'izin', v_tomorrow, v_tomorrow, 'Uji izin satu hari', null, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Izin satu hari gagal: %', v_res;
  end if;
  v_request := (v_res->'data'->>'request_id')::uuid;

  v_res := public.rpc_submit_attendance_request(v_student, 'sakit', current_date, current_date, 'Uji sakit', null, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Sakit gagal: %', v_res;
  end if;
  v_request2 := (v_res->'data'->>'request_id')::uuid;

  perform set_config('request.jwt.claims', json_build_object('sub', v_wali, 'role', 'authenticated')::text, true);
  v_res := public.rpc_verify_attendance_request(v_request, 'Sudah dicek wali', gen_random_uuid());
  if v_res->>'code' <> 'REQUEST_VERIFIED' then
    raise exception 'Wali gagal verifikasi: %', v_res;
  end if;
  v_res := public.rpc_review_attendance_request(v_request, 'approved', null, gen_random_uuid());
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Wali tidak boleh menyetujui: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_res := public.rpc_review_attendance_request(v_request2, 'approved', null, gen_random_uuid());
  if v_res->>'code' <> 'NOT_VERIFIED' then
    raise exception 'Persetujuan sebelum verifikasi harus ditolak: %', v_res;
  end if;
  v_res := public.rpc_verify_attendance_request(v_request2, null, gen_random_uuid());
  if v_res->>'code' <> 'REQUEST_VERIFIED' then
    raise exception 'Verifikasi admin gagal: %', v_res;
  end if;
  v_res := public.rpc_review_attendance_request(v_request2, 'approved', 'Disetujui setelah verifikasi', gen_random_uuid());
  if v_res->>'code' <> 'REQUEST_APPROVED' then
    raise exception 'Persetujuan setelah verifikasi gagal: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_wali, 'role', 'authenticated')::text, true);
  v_res := public.rpc_list_attendance_requests('pending', 'all', 'Siswa Request', 20, 0);
  if not exists (
    select 1 from jsonb_array_elements(v_res->'data'->'requests') r
    where r->>'request_id' = v_request::text
      and r->>'verification_stage' = 'awaiting_final'
      and r->>'verified_by_name' = 'Wali Request'
  ) then
    raise exception 'Daftar pengajuan tidak memuat status verifikasi: %', v_res;
  end if;
end;
$test$;

rollback;

-- Presisi7 | Wizard tahun ajaran baru
-- Jalankan pada database pengembangan; semua di-rollback.

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values (
  '99000001-1111-4111-8111-111111111111',
  '00000000-0000-0000-0000-000000000000',
  'authenticated',
  'authenticated',
  'admin.year@presisi7.invalid',
  '',
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{}'::jsonb,
  now(),
  now()
);

insert into public.profiles (id, full_name, role)
values ('99000001-1111-4111-8111-111111111111', 'Admin Tahun', 'admin');

insert into public.academic_years (id, name, start_date, end_date, is_active)
values
  ('99000002-1111-4111-8111-111111111111', '2042/2043 Uji', '2042-07-01', '2042-12-31', false),
  ('99000003-1111-4111-8111-111111111111', '2042/2043 Genap Uji', '2043-01-01', '2043-06-30', false);

insert into public.classes (id, academic_year_id, name, grade_level, homeroom_teacher_id)
values (
  '99000004-1111-4111-8111-111111111111',
  '99000002-1111-4111-8111-111111111111',
  'X Uji',
  10,
  '99000001-1111-4111-8111-111111111111'
);

insert into public.students (id, nis, full_name, gender)
values ('99000005-1111-4111-8111-111111111111', 'YEAR-001', 'Siswa Tahun', 'L');

insert into public.student_enrollments (student_id, class_id, academic_year_id, is_active, effective_from)
values (
  '99000005-1111-4111-8111-111111111111',
  '99000004-1111-4111-8111-111111111111',
  '99000002-1111-4111-8111-111111111111',
  true,
  '2042-07-01'
);

do $test$
declare
  v_res jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '99000001-1111-4111-8111-111111111111', 'role', 'authenticated')::text, true);

  v_res := public.rpc_academic_year_transition_preview('99000002-1111-4111-8111-111111111111', 'promote');
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->'classes'->0->>'suggested_name') <> 'XI Uji'
     or (v_res->'data'->'classes'->0->>'student_count')::integer <> 1 then
    raise exception 'Preview promote gagal: %', v_res;
  end if;

  v_res := public.rpc_prepare_academic_year(
    '2043/2044 Uji',
    '2043-07-01',
    '2043-12-31',
    '99000002-1111-4111-8111-111111111111',
    'promote',
    false,
    null,
    '99000003-1111-4111-8111-111111111111',
    gen_random_uuid()
  );
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'classes_copied')::integer <> 1
     or (v_res->'data'->>'students_enrolled')::integer <> 1 then
    raise exception 'Wizard promote gagal: %', v_res;
  end if;

  if not exists (
    select 1
    from public.classes c
    join public.student_enrollments e on e.class_id = c.id
    where c.academic_year_id = '99000003-1111-4111-8111-111111111111'
      and c.name = 'XI Uji'
      and c.grade_level = 11
      and e.student_id = '99000005-1111-4111-8111-111111111111'
      and e.is_active = true
      and e.effective_from = '2043-01-01'
  ) then
    raise exception 'Kelas/student tujuan tidak sesuai';
  end if;

  if not exists (
    select 1 from public.student_enrollments
    where student_id = '99000005-1111-4111-8111-111111111111'
      and class_id = '99000004-1111-4111-8111-111111111111'
      and is_active = false
      and effective_to = '2042-12-31'
  ) then
    raise exception 'Enrollment sumber harus ditutup pada akhir tahun sumber';
  end if;

  -- Replay idempotent dengan key yang sama tidak boleh menggandakan kelas.
  v_res := public.rpc_prepare_academic_year(
    '2043/2044 Uji',
    '2043-07-01',
    '2043-12-31',
    '99000002-1111-4111-8111-111111111111',
    'promote',
    false,
    null,
    '99000003-1111-4111-8111-111111111111',
    gen_random_uuid()
  );
  if v_res->>'code' not in ('CONFLICT', 'ACADEMIC_YEAR_PREPARED') then
    raise exception 'Percobaan ulang harus ditolak atau replay: %', v_res;
  end if;
end;
$test$;

rollback;

-- Presisi7 | Fase 2 | Migration 0016
-- Master data RPCs for academic years, classes, and student records. Student
-- records are created without an Auth account so QR attendance can be tested
-- before the portal provisioning flow exists.

create or replace function public.rpc_save_academic_year(
  p_name text,
  p_start_date date,
  p_end_date date,
  p_activate boolean default false,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_name text := trim(coalesce(p_name, ''));
  v_year public.academic_years%rowtype;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role <> 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin yang dapat mengelola tahun ajaran.', '{}'::jsonb, v_correlation_id);
  end if;

  if char_length(v_name) < 4 or char_length(v_name) > 32 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Nama tahun ajaran harus 4-32 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_start_date is null or p_end_date is null or p_end_date <= p_start_date then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal akhir harus setelah tanggal mulai.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_end_date - p_start_date > 400 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang tahun ajaran maksimal 400 hari.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array['save_academic_year', v_name, p_start_date::text, p_end_date::text, coalesce(p_activate, false)::text]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'save_academic_year', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'save_academic_year', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->>'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  begin
    if coalesce(p_activate, false) then
      update public.academic_years set is_active = false where is_active = true;
    end if;

    insert into public.academic_years (name, start_date, end_date, is_active)
    values (v_name, p_start_date, p_end_date, coalesce(p_activate, false))
    returning * into v_year;
  exception
    when exclusion_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'CONFLICT', 'Rentang tahun ajaran bertumpang tindih dengan tahun lain.', '{}'::jsonb, v_correlation_id);
    when unique_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'CONFLICT', 'Nama tahun ajaran sudah dipakai.', '{}'::jsonb, v_correlation_id);
  end;

  perform presisi7_private.write_audit(
    v_uid,
    'academic_year.create',
    'academic_years',
    v_year.id,
    null,
    jsonb_build_object('id', v_year.id, 'name', v_year.name, 'start_date', v_year.start_date, 'end_date', v_year.end_date, 'is_active', v_year.is_active),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'ACADEMIC_YEAR_CREATED',
    'Tahun ajaran berhasil dibuat.',
    jsonb_build_object(
      'id', v_year.id,
      'name', v_year.name,
      'start_date', v_year.start_date,
      'end_date', v_year.end_date,
      'is_active', v_year.is_active,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_save_academic_year(text, date, date, boolean, uuid) from public, anon;
grant execute on function public.rpc_save_academic_year(text, date, date, boolean, uuid) to authenticated;

create or replace function public.rpc_activate_academic_year(
  p_academic_year_id uuid,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_year public.academic_years%rowtype;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role <> 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin yang dapat mengaktifkan tahun ajaran.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_academic_year_id is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tahun ajaran wajib dipilih.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array['activate_academic_year', p_academic_year_id::text]);
  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'activate_academic_year', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  select * into v_year from public.academic_years where id = p_academic_year_id for update;
  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Tahun ajaran tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'activate_academic_year', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->>'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  if not v_year.is_active then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('academic_year_active', 0));
    update public.academic_years set is_active = false where is_active = true;
    update public.academic_years set is_active = true where id = v_year.id returning * into v_year;
  end if;

  perform presisi7_private.write_audit(
    v_uid,
    'academic_year.activate',
    'academic_years',
    v_year.id,
    null,
    jsonb_build_object('id', v_year.id, 'name', v_year.name, 'is_active', true),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'ACADEMIC_YEAR_ACTIVATED',
    'Tahun ajaran aktif diperbarui.',
    jsonb_build_object('id', v_year.id, 'name', v_year.name, 'is_active', true, 'replayed', false),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_activate_academic_year(uuid, uuid) from public, anon;
grant execute on function public.rpc_activate_academic_year(uuid, uuid) to authenticated;

create or replace function public.rpc_create_class(
  p_academic_year_id uuid,
  p_name text,
  p_grade_level smallint,
  p_homeroom_teacher_id uuid default null,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_name text := trim(coalesce(p_name, ''));
  v_teacher public.profiles%rowtype;
  v_class public.classes%rowtype;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat menambah kelas.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_academic_year_id is null or not exists (select 1 from public.academic_years where id = p_academic_year_id) then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tahun ajaran tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 80 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Nama kelas harus 1-80 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_grade_level is null or p_grade_level < 1 or p_grade_level > 12 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tingkat kelas harus 1-12.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_homeroom_teacher_id is not null then
    select * into v_teacher from public.profiles where id = p_homeroom_teacher_id;
    if not found or not v_teacher.is_active or v_teacher.role <> 'wali_kelas' then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Wali kelas harus profil aktif dengan role wali_kelas.', '{}'::jsonb, v_correlation_id);
    end if;
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array['create_class', p_academic_year_id::text, v_name, p_grade_level::text, coalesce(p_homeroom_teacher_id::text, '')]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'create_class', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'create_class', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->>'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  begin
    insert into public.classes (academic_year_id, name, grade_level, homeroom_teacher_id)
    values (p_academic_year_id, v_name, p_grade_level, p_homeroom_teacher_id)
    returning * into v_class;
  exception
    when unique_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'CONFLICT', 'Nama kelas sudah dipakai pada tahun ajaran ini.', '{}'::jsonb, v_correlation_id);
  end;

  perform presisi7_private.write_audit(
    v_uid,
    'class.create',
    'classes',
    v_class.id,
    null,
    jsonb_build_object('id', v_class.id, 'academic_year_id', v_class.academic_year_id, 'name', v_class.name, 'grade_level', v_class.grade_level, 'homeroom_teacher_id', v_class.homeroom_teacher_id),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'CLASS_CREATED',
    'Kelas berhasil dibuat.',
    jsonb_build_object(
      'id', v_class.id,
      'academic_year_id', v_class.academic_year_id,
      'name', v_class.name,
      'grade_level', v_class.grade_level,
      'homeroom_teacher_id', v_class.homeroom_teacher_id,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_create_class(uuid, text, smallint, uuid, uuid) from public, anon;
grant execute on function public.rpc_create_class(uuid, text, smallint, uuid, uuid) to authenticated;

create or replace function public.rpc_create_student(
  p_nis text,
  p_full_name text,
  p_gender text default null,
  p_nisn text default null,
  p_class_id uuid default null,
  p_academic_year_id uuid default null,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_nis text := trim(coalesce(p_nis, ''));
  v_name text := trim(coalesce(p_full_name, ''));
  v_gender char(1) := nullif(upper(trim(coalesce(p_gender, ''))), '')::char(1);
  v_nisn text := nullif(trim(coalesce(p_nisn, '')), '');
  v_year public.academic_years%rowtype;
  v_student public.students%rowtype;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat menambah siswa.', '{}'::jsonb, v_correlation_id);
  end if;

  if char_length(v_nis) < 1 or char_length(v_nis) > 40 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'NIS harus 1-40 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 160 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Nama siswa harus 2-160 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_gender is not null and v_gender not in ('L', 'P') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Jenis kelamin harus L atau P.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_nisn is not null and char_length(v_nisn) > 30 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'NISN maksimal 30 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_class_id is not null then
    if p_academic_year_id is null then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tahun ajaran wajib diisi saat memilih kelas.', '{}'::jsonb, v_correlation_id);
    end if;

    if not exists (
      select 1 from public.classes c
      where c.id = p_class_id and c.academic_year_id = p_academic_year_id
    ) then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Kelas tidak sesuai dengan tahun ajaran.', '{}'::jsonb, v_correlation_id);
    end if;

    select * into v_year from public.academic_years where id = p_academic_year_id;
    if not found then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tahun ajaran tidak ditemukan.', '{}'::jsonb, v_correlation_id);
    end if;
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array['create_student', v_nis, v_name, coalesce(v_gender::text, ''), coalesce(v_nisn, ''), coalesce(p_class_id::text, ''), coalesce(p_academic_year_id::text, '')]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'create_student', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'create_student', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->>'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  begin
    insert into public.students (nis, nisn, full_name, gender)
    values (v_nis, v_nisn, v_name, v_gender)
    returning * into v_student;

    if p_class_id is not null then
      insert into public.student_enrollments (student_id, class_id, academic_year_id, is_active, effective_from)
      values (v_student.id, p_class_id, p_academic_year_id, true, v_year.start_date);
    end if;
  exception
    when unique_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'CONFLICT', 'NIS/NISN sudah terdaftar.', '{}'::jsonb, v_correlation_id);
    when exclusion_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'CONFLICT', 'Siswa sudah memiliki enrollment yang bertumpang tindih.', '{}'::jsonb, v_correlation_id);
  end;

  perform presisi7_private.write_audit(
    v_uid,
    'student.create',
    'students',
    v_student.id,
    null,
    jsonb_build_object('id', v_student.id, 'nis', v_student.nis, 'full_name', v_student.full_name, 'class_id', p_class_id, 'academic_year_id', p_academic_year_id),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'STUDENT_CREATED',
    'Siswa berhasil ditambahkan.',
    jsonb_build_object(
      'id', v_student.id,
      'nis', v_student.nis,
      'nisn', v_student.nisn,
      'full_name', v_student.full_name,
      'gender', v_student.gender,
      'class_id', p_class_id,
      'academic_year_id', p_academic_year_id,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_create_student(text, text, text, text, uuid, uuid, uuid) from public, anon;
grant execute on function public.rpc_create_student(text, text, text, text, uuid, uuid, uuid) to authenticated;

create or replace function public.rpc_set_student_active(
  p_student_id uuid,
  p_is_active boolean,
  p_reason text,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_student public.students%rowtype;
  v_today date := (clock_timestamp() at time zone 'Asia/Jakarta')::date;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat mengubah status siswa.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_student_id is null or p_is_active is null or char_length(trim(coalesce(p_reason, ''))) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Siswa, status, dan alasan minimal 5 karakter wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array['set_student_active', p_student_id::text, p_is_active::text, trim(p_reason)]);
  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'set_student_active', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  select * into v_student from public.students where id = p_student_id for update;
  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Siswa tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'set_student_active', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->>'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  update public.students set is_active = p_is_active where id = v_student.id returning * into v_student;

  if not p_is_active then
    update public.student_enrollments e
    set is_active = false,
        effective_to = least(ay.end_date, greatest(v_today, e.effective_from))
    from public.academic_years ay
    where e.student_id = v_student.id
      and e.academic_year_id = ay.id
      and e.is_active = true;
  end if;

  perform presisi7_private.write_audit(
    v_uid,
    case when p_is_active then 'student.activate' else 'student.deactivate' end,
    'students',
    v_student.id,
    null,
    jsonb_build_object('id', v_student.id, 'nis', v_student.nis, 'is_active', v_student.is_active),
    trim(p_reason),
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    case when p_is_active then 'STUDENT_ACTIVATED' else 'STUDENT_DEACTIVATED' end,
    case when p_is_active then 'Siswa diaktifkan kembali.' else 'Siswa dinonaktifkan.' end,
    jsonb_build_object('id', v_student.id, 'is_active', v_student.is_active, 'replayed', false),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_set_student_active(uuid, boolean, text, uuid) from public, anon;
grant execute on function public.rpc_set_student_active(uuid, boolean, text, uuid) to authenticated;

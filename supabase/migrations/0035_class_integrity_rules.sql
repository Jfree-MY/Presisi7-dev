-- Presisi7 | Migration 0035
-- Data integrity rules:
-- 1. A student with an open enrollment cannot be moved to another class.
-- 2. A homeroom teacher can only be assigned to one class per academic year.

-- Keep one homeroom assignment per teacher and academic year. Existing duplicate
-- rows are cleared so the unique index can be created; admins can reassign them.
with ranked as (
  select
    id,
    row_number() over (
      partition by academic_year_id, homeroom_teacher_id
      order by created_at, id
    ) as position
  from public.classes
  where homeroom_teacher_id is not null
)
update public.classes c
set homeroom_teacher_id = null
from ranked r
where c.id = r.id
  and r.position > 1;

create unique index if not exists classes_homeroom_unique_idx
  on public.classes (academic_year_id, homeroom_teacher_id)
  where homeroom_teacher_id is not null;

-- ---------------------------------------------------------------------------
-- Create class with unique homeroom validation.
-- ---------------------------------------------------------------------------

create or replace function public.rpc_create_class(
  p_academic_year_id uuid,
  p_name text,
  p_grade_level integer,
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
  v_assigned_class_name text;
  v_class public.classes%rowtype;
  v_constraint text;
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

    select c.name into v_assigned_class_name
    from public.classes c
    where c.academic_year_id = p_academic_year_id
      and c.homeroom_teacher_id = p_homeroom_teacher_id
    limit 1;

    if found then
      return presisi7_private.response(
        false,
        'CONFLICT',
        'Wali kelas sudah terdata pada kelas ' || v_assigned_class_name || ' di tahun ajaran ini. Lepaskan dulu dari kelas tersebut.',
        '{}'::jsonb,
        v_correlation_id
      );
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
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  begin
    insert into public.classes (academic_year_id, name, grade_level, homeroom_teacher_id)
    values (p_academic_year_id, v_name, p_grade_level::smallint, p_homeroom_teacher_id)
    returning * into v_class;
  exception
    when unique_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'classes_homeroom_unique_idx' then
        return presisi7_private.response(false, 'CONFLICT', 'Wali kelas sudah terdata pada kelas lain di tahun ajaran ini.', '{}'::jsonb, v_correlation_id);
      end if;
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

revoke all on function public.rpc_create_class(uuid, text, integer, uuid, uuid) from public, anon;
grant execute on function public.rpc_create_class(uuid, text, integer, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Update class with unique homeroom validation.
-- ---------------------------------------------------------------------------

create or replace function public.rpc_update_class(
  p_class_id uuid,
  p_name text,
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
  v_assigned_class_name text;
  v_class public.classes%rowtype;
  v_constraint text;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat mengubah kelas.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_class_id is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Kelas wajib dipilih.', '{}'::jsonb, v_correlation_id);
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 80 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Nama kelas harus 1-80 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  select * into v_class from public.classes where id = p_class_id for update;
  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Kelas tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_homeroom_teacher_id is not null then
    select * into v_teacher from public.profiles where id = p_homeroom_teacher_id;
    if not found or not v_teacher.is_active or v_teacher.role <> 'wali_kelas' then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Wali kelas harus profil aktif dengan role wali_kelas.', '{}'::jsonb, v_correlation_id);
    end if;

    select c.name into v_assigned_class_name
    from public.classes c
    where c.academic_year_id = v_class.academic_year_id
      and c.homeroom_teacher_id = p_homeroom_teacher_id
      and c.id <> p_class_id
    limit 1;

    if found then
      return presisi7_private.response(
        false,
        'CONFLICT',
        'Wali kelas sudah terdata pada kelas ' || v_assigned_class_name || ' di tahun ajaran ini. Lepaskan dulu dari kelas tersebut.',
        '{}'::jsonb,
        v_correlation_id
      );
    end if;
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array['update_class', p_class_id::text, v_name, coalesce(p_homeroom_teacher_id::text, '')]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'update_class', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'update_class', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  begin
    update public.classes
    set name = v_name,
        homeroom_teacher_id = p_homeroom_teacher_id
    where id = p_class_id
    returning * into v_class;
  exception
    when unique_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'classes_homeroom_unique_idx' then
        return presisi7_private.response(false, 'CONFLICT', 'Wali kelas sudah terdata pada kelas lain di tahun ajaran ini.', '{}'::jsonb, v_correlation_id);
      end if;
      return presisi7_private.response(false, 'CONFLICT', 'Nama kelas sudah dipakai pada tahun ajaran ini.', '{}'::jsonb, v_correlation_id);
  end;

  perform presisi7_private.write_audit(
    v_uid,
    'class.update',
    'classes',
    p_class_id,
    jsonb_build_object('name', v_class.name, 'homeroom_teacher_id', v_class.homeroom_teacher_id),
    jsonb_build_object('name', v_name, 'homeroom_teacher_id', p_homeroom_teacher_id),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'CLASS_UPDATED',
    'Kelas berhasil diperbarui.',
    jsonb_build_object(
      'id', v_class.id,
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

revoke all on function public.rpc_update_class(uuid, text, uuid, uuid) from public, anon;
grant execute on function public.rpc_update_class(uuid, text, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Enrollment: an existing open enrollment blocks another class assignment.
-- ---------------------------------------------------------------------------

create or replace function public.rpc_enroll_students(
  p_student_ids uuid[],
  p_class_id uuid,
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
  v_ids uuid[];
  v_id uuid;
  v_student public.students%rowtype;
  v_open public.student_enrollments%rowtype;
  v_current_class_name text;
  v_year public.academic_years%rowtype;
  v_enrolled integer := 0;
  v_updated integer := 0;
  v_skipped jsonb := '[]'::jsonb;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat memasukkan siswa ke kelas.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_student_ids is null or array_length(p_student_ids, 1) is null
     or p_class_id is null or p_academic_year_id is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Siswa, kelas, dan tahun ajaran wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  select array_agg(distinct x order by x) into v_ids from unnest(p_student_ids) as x;
  if array_length(v_ids, 1) > 200 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Maksimal 200 siswa per permintaan.', '{}'::jsonb, v_correlation_id);
  end if;

  select * into v_year from public.academic_years where id = p_academic_year_id;
  if not found then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tahun ajaran tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  if not exists (
    select 1 from public.classes c
    where c.id = p_class_id and c.academic_year_id = p_academic_year_id
  ) then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Kelas tidak sesuai dengan tahun ajaran.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array['enroll_students', array_to_string(v_ids, ','), p_class_id::text, p_academic_year_id::text]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'enroll_students', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'enroll_students', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  foreach v_id in array v_ids loop
    select * into v_student from public.students where id = v_id for update;
    if not found then
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', v_id, 'reason', 'Siswa tidak ditemukan.'));
      continue;
    end if;

    select * into v_open
    from public.student_enrollments
    where student_id = v_id
      and is_active
      and effective_to is null
    order by effective_from desc
    limit 1
    for update;

    begin
      if found then
        select c.name into v_current_class_name
        from public.classes c
        where c.id = v_open.class_id;

        v_skipped := v_skipped || jsonb_build_array(jsonb_build_object(
          'id', v_id,
          'nis', v_student.nis,
          'reason', case
            when v_open.academic_year_id <> p_academic_year_id
              then 'Siswa masih memiliki kelas aktif pada tahun ajaran lain. Keluarkan dulu dari kelas tersebut.'
            else 'Siswa sudah terdaftar di kelas ' || coalesce(v_current_class_name, 'lain') || ' pada tahun ajaran ini. Keluarkan dulu dari kelas tersebut.'
          end
        ));
        continue;
      end if;

      insert into public.student_enrollments
        (student_id, class_id, academic_year_id, is_active, effective_from)
      values
        (v_id, p_class_id, p_academic_year_id, true, v_year.start_date);
      v_enrolled := v_enrolled + 1;
    exception
      when exclusion_violation then
        v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', v_id, 'nis', v_student.nis, 'reason', 'Enrollment bertumpang tindih dengan riwayat lain.'));
      when check_violation then
        v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', v_id, 'nis', v_student.nis, 'reason', 'Enrollment tidak memenuhi aturan tanggal.'));
    end;
  end loop;

  perform presisi7_private.write_audit(
    v_uid,
    'student.enroll_bulk',
    'student_enrollments',
    null,
    null,
    jsonb_build_object(
      'class_id', p_class_id,
      'academic_year_id', p_academic_year_id,
      'enrolled_count', v_enrolled,
      'updated_count', v_updated,
      'skipped_count', jsonb_array_length(v_skipped)
    ),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    v_enrolled + v_updated > 0 or jsonb_array_length(v_skipped) = 0,
    case when v_enrolled + v_updated > 0 or jsonb_array_length(v_skipped) = 0 then 'STUDENTS_ENROLLED' else 'ENROLL_FAILED' end,
    case when v_enrolled + v_updated > 0 or jsonb_array_length(v_skipped) = 0 then 'Siswa berhasil dimasukkan ke kelas.' else 'Tidak ada siswa yang berhasil dimasukkan ke kelas.' end,
    jsonb_build_object(
      'enrolled_count', v_enrolled,
      'updated_count', v_updated,
      'skipped', v_skipped,
      'skipped_count', jsonb_array_length(v_skipped),
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_enroll_students(uuid[], uuid, uuid, uuid) from public, anon;
grant execute on function public.rpc_enroll_students(uuid[], uuid, uuid, uuid) to authenticated;

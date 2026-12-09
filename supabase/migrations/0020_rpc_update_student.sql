-- Presisi7 | Fase 2 | Migration 0020
-- Edit student identity and current class. A class change closes the old
-- effective enrollment and opens a new one from today so historical attendance
-- snapshots keep their original class.

create or replace function public.rpc_update_student(
  p_student_id uuid,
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
  v_today date := (clock_timestamp() at time zone 'Asia/Jakarta')::date;
  v_student public.students%rowtype;
  v_old_student public.students%rowtype;
  v_current public.student_enrollments%rowtype;
  v_year public.academic_years%rowtype;
  v_new_from date;
  v_old_data jsonb;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat mengubah data siswa.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_student_id is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Siswa wajib dipilih.', '{}'::jsonb, v_correlation_id);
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
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array['update_student', p_student_id::text, v_nis, v_name, coalesce(v_gender::text, ''), coalesce(v_nisn, ''), coalesce(p_class_id::text, ''), coalesce(p_academic_year_id::text, '')]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'update_student', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  select * into v_old_student from public.students where id = p_student_id for update;
  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Siswa tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'update_student', v_fingerprint);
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
    update public.students
    set nis = v_nis,
        nisn = v_nisn,
        full_name = v_name,
        gender = v_gender
    where id = v_old_student.id
    returning * into v_student;

    if p_academic_year_id is not null then
      select * into v_current
      from public.student_enrollments
      where student_id = v_student.id
        and academic_year_id = p_academic_year_id
        and is_active = true
      for update;

      if p_class_id is null then
        if found then
          if v_current.effective_from < v_today then
            update public.student_enrollments
            set is_active = false,
                effective_to = v_today - 1
            where id = v_current.id;
          else
            delete from public.student_enrollments where id = v_current.id;
          end if;
        end if;
      elsif not found then
        insert into public.student_enrollments (student_id, class_id, academic_year_id, is_active, effective_from)
        values (
          v_student.id,
          p_class_id,
          p_academic_year_id,
          true,
          greatest(v_year.start_date, least(v_today, v_year.end_date))
        );
      elsif v_current.class_id <> p_class_id then
        if v_current.effective_from < v_today then
          update public.student_enrollments
          set is_active = false,
              effective_to = v_today - 1
          where id = v_current.id;

          v_new_from := v_today;
        else
          v_new_from := v_current.effective_from;
          delete from public.student_enrollments where id = v_current.id;
        end if;

        insert into public.student_enrollments (student_id, class_id, academic_year_id, is_active, effective_from)
        values (v_student.id, p_class_id, p_academic_year_id, true, v_new_from);
      end if;
    end if;
  exception
    when unique_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'CONFLICT', 'NIS/NISN sudah terdaftar.', '{}'::jsonb, v_correlation_id);
    when exclusion_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'CONFLICT', 'Perubahan kelas bertumpang tindih dengan enrollment lain.', '{}'::jsonb, v_correlation_id);
    when check_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Perubahan enrollment tidak valid.', '{}'::jsonb, v_correlation_id);
  end;

  v_old_data := jsonb_build_object(
    'nis', v_old_student.nis,
    'nisn', v_old_student.nisn,
    'full_name', v_old_student.full_name,
    'gender', v_old_student.gender
  );

  perform presisi7_private.write_audit(
    v_uid,
    'student.update',
    'students',
    v_student.id,
    v_old_data,
    jsonb_build_object(
      'id', v_student.id,
      'nis', v_student.nis,
      'nisn', v_student.nisn,
      'full_name', v_student.full_name,
      'gender', v_student.gender,
      'class_id', p_class_id,
      'academic_year_id', p_academic_year_id
    ),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'STUDENT_UPDATED',
    'Data siswa berhasil diperbarui.',
    jsonb_build_object(
      'id', v_student.id,
      'nis', v_student.nis,
      'nisn', v_student.nisn,
      'full_name', v_student.full_name,
      'gender', v_student.gender,
      'class_id', p_class_id,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_update_student(uuid, text, text, text, text, uuid, uuid, uuid) from public, anon;
grant execute on function public.rpc_update_student(uuid, text, text, text, text, uuid, uuid, uuid) to authenticated;

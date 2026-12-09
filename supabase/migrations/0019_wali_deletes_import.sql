-- Presisi7 | Fase 2 | Migration 0019
-- Wali kelas management, safe deletes, and bulk student import. Staff removal
-- is a soft delete so audit references stay intact; classes and students are
-- hard-deleted only when no history would be destroyed.

create or replace function public.rpc_list_staff(
  p_roles public.app_role[] default null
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
  v_rows jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang melihat daftar staf.', '{}'::jsonb, v_correlation_id);
  end if;

  select coalesce(jsonb_agg(to_jsonb(p) order by p.full_name), '[]'::jsonb)
    into v_rows
  from (
    select
      pr.id,
      pr.full_name,
      pr.role,
      pr.is_active,
      au.email,
      (
        select count(*)::integer
        from public.classes c
        where c.homeroom_teacher_id = pr.id
      ) as homeroom_class_count
    from public.profiles pr
    left join auth.users au on au.id = pr.id
    where pr.is_active = true
      and (p_roles is null or pr.role = any(p_roles))
    order by pr.full_name
  ) p;

  return presisi7_private.response(
    true,
    'STAFF_LISTED',
    'Daftar staf berhasil diambil.',
    jsonb_build_object('staff', v_rows, 'total', jsonb_array_length(v_rows)),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_list_staff(public.app_role[]) from public, anon;
grant execute on function public.rpc_list_staff(public.app_role[]) to authenticated;

create or replace function public.rpc_deactivate_wali_kelas(
  p_profile_id uuid,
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
  v_profile public.profiles%rowtype;
  v_unassigned integer := 0;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role <> 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin yang dapat menghapus wali kelas.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_profile_id is null or char_length(trim(coalesce(p_reason, ''))) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Wali kelas dan alasan minimal 5 karakter wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array['deactivate_wali_kelas', p_profile_id::text, trim(p_reason)]);
  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'deactivate_wali_kelas', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  select * into v_profile from public.profiles where id = p_profile_id for update;
  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Wali kelas tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_profile.role <> 'wali_kelas' then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Profil ini bukan wali kelas.', '{}'::jsonb, v_correlation_id);
  end if;
  if not v_profile.is_active then
    return presisi7_private.response(false, 'CONFLICT', 'Wali kelas sudah tidak aktif.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'deactivate_wali_kelas', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->>'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  update public.classes set homeroom_teacher_id = null where homeroom_teacher_id = v_profile.id;
  get diagnostics v_unassigned = row_count;

  update public.profiles set is_active = false where id = v_profile.id;

  perform presisi7_private.write_audit(
    v_uid,
    'staff.deactivate',
    'profiles',
    v_profile.id,
    jsonb_build_object('is_active', true),
    jsonb_build_object('id', v_profile.id, 'full_name', v_profile.full_name, 'role', v_profile.role, 'is_active', false, 'classes_unassigned', v_unassigned),
    trim(p_reason),
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'WALI_KELAS_DEACTIVATED',
    'Wali kelas dihapus dari daftar aktif. Riwayat audit tetap disimpan.',
    jsonb_build_object('id', v_profile.id, 'classes_unassigned', v_unassigned, 'replayed', false),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_deactivate_wali_kelas(uuid, text, uuid) from public, anon;
grant execute on function public.rpc_deactivate_wali_kelas(uuid, text, uuid) to authenticated;

create or replace function public.rpc_delete_class(
  p_class_id uuid,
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
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat menghapus kelas.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_class_id is null or char_length(trim(coalesce(p_reason, ''))) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Kelas dan alasan minimal 5 karakter wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array['delete_class', p_class_id::text, trim(p_reason)]);
  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'delete_class', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  select * into v_class from public.classes where id = p_class_id for update;
  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Kelas tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'delete_class', v_fingerprint);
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
    delete from public.classes where id = v_class.id;

    perform presisi7_private.write_audit(
      v_uid,
      'class.delete',
      'classes',
      v_class.id,
      jsonb_build_object('id', v_class.id, 'name', v_class.name, 'academic_year_id', v_class.academic_year_id),
      null,
      trim(p_reason),
      v_correlation_id
    );
  exception
    when foreign_key_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'CONFLICT', 'Kelas masih dipakai siswa, jadwal, atau riwayat kehadiran.', '{}'::jsonb, v_correlation_id);
  end;

  v_stored := presisi7_private.response(
    true,
    'CLASS_DELETED',
    'Kelas berhasil dihapus.',
    jsonb_build_object('id', v_class.id, 'name', v_class.name, 'replayed', false),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_delete_class(uuid, text, uuid) from public, anon;
grant execute on function public.rpc_delete_class(uuid, text, uuid) to authenticated;

create or replace function public.rpc_delete_students(
  p_student_ids uuid[],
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
  v_ids uuid[];
  v_id uuid;
  v_student public.students%rowtype;
  v_deleted uuid[] := array[]::uuid[];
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
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat menghapus siswa.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_student_ids is null or array_length(p_student_ids, 1) is null or char_length(trim(coalesce(p_reason, ''))) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Siswa dan alasan minimal 5 karakter wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  select array_agg(distinct x order by x) into v_ids from unnest(p_student_ids) as x;
  if array_length(v_ids, 1) > 200 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Maksimal 200 siswa per permintaan.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array['delete_students', array_to_string(v_ids, ','), trim(p_reason)]);

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'delete_students', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'delete_students', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->>'response' is null then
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

    if exists (select 1 from public.attendance where student_id = v_id)
       or exists (select 1 from public.attendance_requests where student_id = v_id) then
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', v_id, 'nis', v_student.nis, 'reason', 'Memiliki riwayat kehadiran atau pengajuan.'));
      continue;
    end if;

    if exists (select 1 from public.qr_tokens where student_id = v_id) then
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', v_id, 'nis', v_student.nis, 'reason', 'Masih memiliki token QR.'));
      continue;
    end if;

    begin
      delete from public.student_enrollments where student_id = v_id;
      delete from public.students where id = v_id;
      v_deleted := array_append(v_deleted, v_id);
    exception
      when foreign_key_violation then
        v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', v_id, 'nis', v_student.nis, 'reason', 'Masih terhubung dengan data lain.'));
    end;
  end loop;

  perform presisi7_private.write_audit(
    v_uid,
    'student.delete_bulk',
    'students',
    null,
    null,
    jsonb_build_object(
      'requested_count', array_length(v_ids, 1),
      'deleted_count', array_length(v_deleted, 1),
      'skipped_count', jsonb_array_length(v_skipped),
      'deleted_ids', to_jsonb(v_deleted),
      'skipped', v_skipped
    ),
    trim(p_reason),
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'STUDENTS_DELETED',
    'Permintaan hapus siswa selesai.',
    jsonb_build_object(
      'deleted', to_jsonb(v_deleted),
      'skipped', v_skipped,
      'deleted_count', coalesce(array_length(v_deleted, 1), 0),
      'skipped_count', jsonb_array_length(v_skipped),
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_delete_students(uuid[], text, uuid) from public, anon;
grant execute on function public.rpc_delete_students(uuid[], text, uuid) to authenticated;

create or replace function public.rpc_import_students(
  p_rows jsonb,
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
  v_year public.academic_years%rowtype;
  v_row record;
  v_nis text;
  v_name text;
  v_nisn text;
  v_gender char(1);
  v_class_name text;
  v_class_id uuid;
  v_student public.students%rowtype;
  v_created jsonb := '[]'::jsonb;
  v_failed jsonb := '[]'::jsonb;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat mengimpor siswa.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) < 1 or jsonb_array_length(p_rows) > 500 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Impor harus berisi 1-500 baris.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_academic_year_id is not null then
    select * into v_year from public.academic_years where id = p_academic_year_id;
    if not found then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tahun ajaran tidak ditemukan.', '{}'::jsonb, v_correlation_id);
    end if;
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
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array['import_students', p_rows::text, coalesce(p_class_id::text, ''), coalesce(p_academic_year_id::text, '')]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'import_students', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'import_students', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  for v_row in
    select value as row_data, ordinality::integer as row_index
    from jsonb_array_elements(p_rows) with ordinality
  loop
    v_nis := nullif(trim(coalesce(v_row.row_data->>'nis', '')), '');
    v_name := nullif(trim(coalesce(v_row.row_data->>'full_name', '')), '');
    v_nisn := nullif(trim(coalesce(v_row.row_data->>'nisn', '')), '');
    v_gender := nullif(upper(trim(coalesce(v_row.row_data->>'gender', ''))), '')::char(1);
    v_class_name := nullif(trim(coalesce(v_row.row_data->>'class_name', '')), '');
    v_class_id := p_class_id;

    if v_nis is null or char_length(v_nis) > 40 then
      v_failed := v_failed || jsonb_build_array(jsonb_build_object('row', v_row.row_index, 'nis', coalesce(v_nis, ''), 'reason', 'NIS tidak valid.'));
      continue;
    end if;
    if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 160 then
      v_failed := v_failed || jsonb_build_array(jsonb_build_object('row', v_row.row_index, 'nis', v_nis, 'reason', 'Nama siswa tidak valid.'));
      continue;
    end if;
    if v_gender is not null and v_gender not in ('L', 'P') then
      v_failed := v_failed || jsonb_build_array(jsonb_build_object('row', v_row.row_index, 'nis', v_nis, 'reason', 'Jenis kelamin harus L atau P.'));
      continue;
    end if;
    if v_nisn is not null and char_length(v_nisn) > 30 then
      v_failed := v_failed || jsonb_build_array(jsonb_build_object('row', v_row.row_index, 'nis', v_nis, 'reason', 'NISN maksimal 30 karakter.'));
      continue;
    end if;

    if v_class_name is not null then
      if p_academic_year_id is null then
        v_failed := v_failed || jsonb_build_array(jsonb_build_object('row', v_row.row_index, 'nis', v_nis, 'reason', 'Tahun ajaran wajib diisi untuk kolom kelas.'));
        continue;
      end if;

      select c.id into v_class_id
      from public.classes c
      where c.academic_year_id = p_academic_year_id
        and lower(c.name) = lower(v_class_name)
      limit 1;

      if not found then
        v_failed := v_failed || jsonb_build_array(jsonb_build_object('row', v_row.row_index, 'nis', v_nis, 'reason', format('Kelas %s tidak ditemukan.', v_class_name)));
        continue;
      end if;
    end if;

    begin
      insert into public.students (nis, nisn, full_name, gender)
      values (v_nis, v_nisn, v_name, v_gender)
      returning * into v_student;

      if v_class_id is not null then
        insert into public.student_enrollments (student_id, class_id, academic_year_id, is_active, effective_from)
        values (v_student.id, v_class_id, p_academic_year_id, true, v_year.start_date);
      end if;

      v_created := v_created || jsonb_build_array(jsonb_build_object(
        'id', v_student.id,
        'nis', v_student.nis,
        'full_name', v_student.full_name,
        'class_id', v_class_id
      ));
    exception
      when unique_violation then
        v_failed := v_failed || jsonb_build_array(jsonb_build_object('row', v_row.row_index, 'nis', v_nis, 'reason', 'NIS/NISN sudah terdaftar.'));
      when exclusion_violation then
        v_failed := v_failed || jsonb_build_array(jsonb_build_object('row', v_row.row_index, 'nis', v_nis, 'reason', 'Enrollment bertumpang tindih.'));
      when check_violation then
        v_failed := v_failed || jsonb_build_array(jsonb_build_object('row', v_row.row_index, 'nis', v_nis, 'reason', 'Data tidak memenuhi aturan validasi.'));
    end;
  end loop;

  perform presisi7_private.write_audit(
    v_uid,
    'student.import',
    'students',
    null,
    null,
    jsonb_build_object(
      'academic_year_id', p_academic_year_id,
      'class_id', p_class_id,
      'created_count', jsonb_array_length(v_created),
      'failed_count', jsonb_array_length(v_failed)
    ),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    jsonb_array_length(v_created) > 0 or jsonb_array_length(v_failed) = 0,
    case when jsonb_array_length(v_created) > 0 or jsonb_array_length(v_failed) = 0 then 'STUDENTS_IMPORTED' else 'IMPORT_FAILED' end,
    case when jsonb_array_length(v_created) > 0 or jsonb_array_length(v_failed) = 0 then 'Impor siswa selesai.' else 'Tidak ada siswa yang berhasil diimpor.' end,
    jsonb_build_object(
      'created', v_created,
      'failed', v_failed,
      'created_count', jsonb_array_length(v_created),
      'failed_count', jsonb_array_length(v_failed),
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_import_students(jsonb, uuid, uuid, uuid) from public, anon;
grant execute on function public.rpc_import_students(jsonb, uuid, uuid, uuid) to authenticated;

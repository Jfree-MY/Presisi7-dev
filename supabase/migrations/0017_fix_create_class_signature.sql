-- Presisi7 | Fase 2 | Migration 0017
-- JSON numbers arrive as integer from PostgREST. Accept integer here and cast
-- to the smallint column so client calls do not need a driver-specific cast.

drop function if exists public.rpc_create_class(uuid, text, smallint, uuid, uuid);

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
    values (p_academic_year_id, v_name, p_grade_level::smallint, p_homeroom_teacher_id)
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

revoke all on function public.rpc_create_class(uuid, text, integer, uuid, uuid) from public, anon;
grant execute on function public.rpc_create_class(uuid, text, integer, uuid, uuid) to authenticated;

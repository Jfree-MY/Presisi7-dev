-- Presisi7 | Account model alignment.
-- Old staff roles collapse into the three master account types used by the UI:
-- kepala_sekolah -> admin, petugas_piket -> petugas_tu. The enum values stay
-- for historical rows, but no new profile should use them.

update public.profiles
set role = 'admin'
where role = 'kepala_sekolah';

update public.profiles
set role = 'petugas_tu'
where role = 'petugas_piket';

create or replace function public.rpc_list_student_accounts(
  p_search text default null,
  p_page integer default 1,
  p_page_size integer default 50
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
  v_term text := nullif(trim(coalesce(p_search, '')), '');
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_page_size integer := least(greatest(coalesce(p_page_size, 50), 1), 100);
  v_rows jsonb := '[]'::jsonb;
  v_total integer := 0;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role <> 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin yang dapat melihat akun siswa.', '{}'::jsonb, v_correlation_id);
  end if;

  select count(*)::integer
    into v_total
  from public.students s
  where v_term is null
     or s.full_name ilike '%' || v_term || '%'
     or s.nis ilike '%' || v_term || '%';

  select coalesce(jsonb_agg(to_jsonb(t) order by t.full_name), '[]'::jsonb)
    into v_rows
  from (
    select
      s.id,
      s.nis,
      s.full_name,
      s.gender,
      s.is_active,
      (s.user_id is not null) as has_account,
      c.name as class_name
    from public.students s
    left join lateral (
      select cl.name
      from public.student_enrollments e
      join public.classes cl on cl.id = e.class_id
      where e.student_id = s.id
        and e.is_active
        and e.effective_to is null
      order by e.effective_from desc
      limit 1
    ) c on true
    where v_term is null
       or s.full_name ilike '%' || v_term || '%'
       or s.nis ilike '%' || v_term || '%'
    order by s.full_name
    limit v_page_size
    offset (v_page - 1) * v_page_size
  ) t;

  return presisi7_private.response(
    true,
    'STUDENT_ACCOUNTS_LISTED',
    'Daftar akun siswa berhasil diambil.',
    jsonb_build_object(
      'rows', v_rows,
      'total', v_total,
      'page', v_page,
      'page_size', v_page_size
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_list_student_accounts(text, integer, integer) from public, anon;
grant execute on function public.rpc_list_student_accounts(text, integer, integer) to authenticated;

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
        if v_open.academic_year_id <> p_academic_year_id then
          v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', v_id, 'nis', v_student.nis, 'reason', 'Masih memiliki kelas aktif pada tahun ajaran lain.'));
          continue;
        end if;

        update public.student_enrollments
        set class_id = p_class_id
        where id = v_open.id;
        v_updated := v_updated + 1;
      else
        insert into public.student_enrollments
          (student_id, class_id, academic_year_id, is_active, effective_from)
        values
          (v_id, p_class_id, p_academic_year_id, true, v_year.start_date);
        v_enrolled := v_enrolled + 1;
      end if;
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

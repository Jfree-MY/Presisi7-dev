-- Presisi7 | Migration 0059
-- Wizard tahun ajaran baru:
-- 1. Pratinjau pemetaan kelas sumber -> kelas tujuan.
-- 2. Membuat tahun ajaran, menyalin/menaikkan kelas, menutup enrollment lama,
--    dan mendaftarkan siswa aktif ke kelas baru dalam satu transaksi.
--
-- Mode:
--   empty    : hanya membuat tahun ajaran.
--   continue : kelas dan tingkat sama (mis. Ganjil -> Genap).
--   promote  : tingkat +1; kelas tingkat 12 ditandai lulus dan tidak didaftarkan.

create or replace function presisi7_private.next_class_name(p_name text, p_grade integer)
returns text
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  v_roman text;
begin
  v_roman := case p_grade
    when 10 then 'X'
    when 11 then 'XI'
    when 12 then 'XII'
    else p_grade::text
  end;

  if p_name ~* '^XII(\s|$)' then
    return regexp_replace(p_name, '^XII', v_roman, 'i');
  elsif p_name ~* '^XI(\s|$)' then
    return regexp_replace(p_name, '^XI', v_roman, 'i');
  elsif p_name ~* '^X(\s|$)' then
    return regexp_replace(p_name, '^X', v_roman, 'i');
  end if;

  return v_roman || ' ' || p_name;
end;
$$;

revoke all on function presisi7_private.next_class_name(text, integer) from public, anon, authenticated;

create or replace function public.rpc_academic_year_transition_preview(
  p_source_year_id uuid,
  p_mode text default 'continue'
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
  v_mode text := lower(coalesce(nullif(trim(p_mode), ''), 'continue'));
  v_source public.academic_years%rowtype;
  v_rows jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is distinct from 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya Admin yang dapat menyiapkan tahun ajaran baru.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_mode not in ('continue', 'promote') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Mode pratinjau tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  select * into v_source from public.academic_years where id = p_source_year_id;
  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Tahun ajaran sumber tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'source_class_id', c.id,
    'name', c.name,
    'grade_level', c.grade_level,
    'homeroom_teacher_id', c.homeroom_teacher_id,
    'homeroom_teacher_name', coalesce(p.full_name, '-'),
    'student_count', coalesce(st.student_count, 0),
    'suggested_name',
      case
        when v_mode = 'promote' and c.grade_level < 12
          then presisi7_private.next_class_name(c.name, c.grade_level + 1)
        else c.name
      end,
    'suggested_grade',
      case
        when v_mode = 'promote' and c.grade_level < 12 then c.grade_level + 1
        else c.grade_level
      end,
    'suggested_action',
      case
        when v_mode = 'promote' and c.grade_level >= 12 then 'graduate'
        else 'copy'
      end
  ) order by c.grade_level, c.name), '[]'::jsonb)
  into v_rows
  from public.classes c
  left join public.profiles p on p.id = c.homeroom_teacher_id
  left join lateral (
    select count(*)::integer as student_count
    from public.student_enrollments e
    join public.students s on s.id = e.student_id
    where e.class_id = c.id
      and e.is_active = true
      and s.is_active = true
  ) st on true
  where c.academic_year_id = v_source.id;

  return presisi7_private.response(
    true,
    'ACADEMIC_YEAR_PREVIEW',
    'Pratinjau pemetaan kelas dimuat.',
    jsonb_build_object(
      'source_year', jsonb_build_object(
        'id', v_source.id,
        'name', v_source.name,
        'start_date', v_source.start_date,
        'end_date', v_source.end_date,
        'is_active', v_source.is_active
      ),
      'mode', v_mode,
      'classes', v_rows
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_academic_year_transition_preview(uuid, text) from public, anon;
grant execute on function public.rpc_academic_year_transition_preview(uuid, text) to authenticated;

create or replace function public.rpc_prepare_academic_year(
  p_name text,
  p_start_date date,
  p_end_date date,
  p_source_year_id uuid default null,
  p_mode text default 'empty',
  p_activate boolean default false,
  p_class_map jsonb default null,
  p_target_year_id uuid default null,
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
  v_mode text := lower(coalesce(nullif(trim(p_mode), ''), 'empty'));
  v_year public.academic_years%rowtype;
  v_target public.academic_years%rowtype;
  v_source public.academic_years%rowtype;
  v_start_date date := p_start_date;
  v_end_date date := p_end_date;
  v_map jsonb;
  v_row jsonb;
  v_source_class public.classes%rowtype;
  v_target_class_id uuid;
  v_target_name text;
  v_target_grade integer;
  v_homeroom uuid;
  v_action text;
  v_class_count integer := 0;
  v_student_count integer := 0;
  v_graduated_students integer := 0;
  v_closed_count integer := 0;
  v_inserted_count integer := 0;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is distinct from 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya Admin yang dapat menyiapkan tahun ajaran baru.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_mode not in ('empty', 'continue', 'promote') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Mode penyiapan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_target_year_id is not null then
    select * into v_target from public.academic_years where id = p_target_year_id for update;
    if not found then
      return presisi7_private.response(false, 'NOT_FOUND', 'Tahun ajaran tujuan tidak ditemukan.', '{}'::jsonb, v_correlation_id);
    end if;

    if p_source_year_id is not null and v_target.id = p_source_year_id then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tahun tujuan tidak boleh sama dengan tahun sumber.', '{}'::jsonb, v_correlation_id);
    end if;

    if exists (select 1 from public.classes c where c.academic_year_id = v_target.id) then
      return presisi7_private.response(false, 'CONFLICT', 'Tahun ajaran tujuan sudah memiliki kelas. Gunakan menu Kelas untuk menambah siswa.', '{}'::jsonb, v_correlation_id);
    end if;

    v_year := v_target;
    v_name := v_target.name;
    v_start_date := v_target.start_date;
    v_end_date := v_target.end_date;
  else
    if char_length(v_name) < 4 or char_length(v_name) > 32 then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Nama tahun ajaran harus 4-32 karakter.', '{}'::jsonb, v_correlation_id);
    end if;

    if p_start_date is null or p_end_date is null or p_end_date <= p_start_date then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal akhir harus setelah tanggal mulai.', '{}'::jsonb, v_correlation_id);
    end if;

    if p_end_date - p_start_date > 400 then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang tahun ajaran maksimal 400 hari.', '{}'::jsonb, v_correlation_id);
    end if;
  end if;

  if v_mode <> 'empty' then
    if p_source_year_id is null then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tahun ajaran sumber wajib dipilih.', '{}'::jsonb, v_correlation_id);
    end if;

    select * into v_source from public.academic_years where id = p_source_year_id for update;
    if not found then
      return presisi7_private.response(false, 'NOT_FOUND', 'Tahun ajaran sumber tidak ditemukan.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_start_date <= v_source.end_date then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal mulai tahun ajaran tujuan harus setelah tanggal selesai tahun sumber.', '{}'::jsonb, v_correlation_id);
    end if;
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array[
      'prepare_academic_year',
      coalesce(p_target_year_id::text, ''),
      v_name,
      v_start_date::text,
      v_end_date::text,
      coalesce(p_source_year_id::text, ''),
      v_mode,
      coalesce(p_activate, false)::text,
      md5(coalesce(p_class_map::text, '{}'))
    ]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'prepare_academic_year', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'prepare_academic_year', v_fingerprint);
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
    if p_target_year_id is null then
      insert into public.academic_years (name, start_date, end_date, is_active)
      values (v_name, v_start_date, v_end_date, false)
      returning * into v_year;
    else
      v_year := v_target;
    end if;

    if v_mode <> 'empty' then
      -- Tutup seluruh enrollment sumber agar tidak bertumpang tindih dengan
      -- tahun baru. Riwayat tetap tersimpan dengan effective_to.
      update public.student_enrollments e
      set is_active = false,
          effective_to = v_source.end_date
      where e.academic_year_id = v_source.id
        and e.is_active = true;
      get diagnostics v_closed_count = row_count;

      if p_class_map is null or jsonb_typeof(p_class_map) <> 'array' then
        select coalesce(jsonb_agg(jsonb_build_object(
          'source_class_id', c.id,
          'target_name',
            case
              when v_mode = 'promote' and c.grade_level < 12
                then presisi7_private.next_class_name(c.name, c.grade_level + 1)
              else c.name
            end,
          'target_grade',
            case
              when v_mode = 'promote' and c.grade_level < 12 then c.grade_level + 1
              else c.grade_level
            end,
          'homeroom_teacher_id', c.homeroom_teacher_id,
          'action',
            case
              when v_mode = 'promote' and c.grade_level >= 12 then 'graduate'
              else 'copy'
            end
        ) order by c.grade_level, c.name), '[]'::jsonb)
        into v_map
        from public.classes c
        where c.academic_year_id = v_source.id;
      else
        v_map := p_class_map;
      end if;

      if jsonb_array_length(v_map) = 0
         and exists (select 1 from public.classes c where c.academic_year_id = v_source.id) then
        raise exception using errcode = '22023', message = 'Pemetaan kelas kosong. Pilih minimal satu kelas tujuan.';
      end if;

      for v_row in select value from jsonb_array_elements(v_map)
      loop
        select * into v_source_class
        from public.classes c
        where c.id = (v_row->>'source_class_id')::uuid
          and c.academic_year_id = v_source.id;

        if not found then
          raise exception using errcode = '22023', message = 'Kelas sumber tidak valid.';
        end if;

        v_action := coalesce(nullif(trim(v_row->>'action'), ''), 'copy');

        if v_action = 'graduate' then
          select count(*) into v_student_count
          from public.student_enrollments e
          join public.students s on s.id = e.student_id
          where e.class_id = v_source_class.id
            and e.academic_year_id = v_source.id
            and e.is_active = false
            and s.is_active = true;
          v_graduated_students := v_graduated_students + v_student_count;
          continue;
        end if;

        if v_action <> 'copy' then
          raise exception using errcode = '22023', message = 'Aksi kelas tidak valid.';
        end if;

        v_target_name := coalesce(nullif(trim(v_row->>'target_name'), ''), v_source_class.name);
        v_target_grade := coalesce((v_row->>'target_grade')::integer, v_source_class.grade_level);
        v_homeroom := coalesce((v_row->>'homeroom_teacher_id')::uuid, v_source_class.homeroom_teacher_id);

        if char_length(v_target_name) < 1 or char_length(v_target_name) > 80 then
          raise exception using errcode = '22023', message = 'Nama kelas tujuan harus 1-80 karakter.';
        end if;

        if v_target_grade < 1 or v_target_grade > 12 then
          raise exception using errcode = '22023', message = 'Tingkat kelas tujuan harus 1-12.';
        end if;

        insert into public.classes (academic_year_id, name, grade_level, homeroom_teacher_id)
        values (v_year.id, v_target_name, v_target_grade, v_homeroom)
        returning id into v_target_class_id;

        v_class_count := v_class_count + 1;

        insert into public.student_enrollments
          (student_id, class_id, academic_year_id, is_active, effective_from)
        select e.student_id, v_target_class_id, v_year.id, true, v_start_date
        from public.student_enrollments e
        join public.students s on s.id = e.student_id
        where e.class_id = v_source_class.id
          and e.academic_year_id = v_source.id
          and e.is_active = false
          and e.effective_to = v_source.end_date
          and s.is_active = true
        on conflict do nothing;

        get diagnostics v_inserted_count = row_count;
        v_student_count := v_student_count + v_inserted_count;
      end loop;
    end if;

    if coalesce(p_activate, false) then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('academic_year_active', 0));
      update public.academic_years set is_active = false where is_active = true;
      update public.academic_years set is_active = true where id = v_year.id returning * into v_year;
    end if;
  exception
    when exclusion_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'CONFLICT', 'Rentang tahun ajaran atau enrollment bertumpang tindih.', '{}'::jsonb, v_correlation_id);
    when unique_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'CONFLICT', 'Nama tahun ajaran atau kelas tujuan sudah dipakai.', '{}'::jsonb, v_correlation_id);
    when check_violation or invalid_text_representation or numeric_value_out_of_range then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Data pemetaan kelas tidak valid.', '{}'::jsonb, v_correlation_id);
    when raise_exception then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'VALIDATION_ERROR', sqlerrm, '{}'::jsonb, v_correlation_id);
  end;

  perform presisi7_private.write_audit(
    v_uid,
    'academic_year.prepare',
    'academic_years',
    v_year.id,
    null,
    jsonb_build_object(
      'id', v_year.id,
      'name', v_year.name,
      'source_year_id', p_source_year_id,
      'mode', v_mode,
      'classes_copied', v_class_count,
      'students_enrolled', v_student_count,
      'students_graduated', v_graduated_students,
      'enrollments_closed', v_closed_count,
      'is_active', v_year.is_active
    ),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'ACADEMIC_YEAR_PREPARED',
    'Tahun ajaran baru berhasil disiapkan.',
    jsonb_build_object(
      'id', v_year.id,
      'name', v_year.name,
      'start_date', v_year.start_date,
      'end_date', v_year.end_date,
      'is_active', v_year.is_active,
      'classes_copied', v_class_count,
      'students_enrolled', v_student_count,
      'students_graduated', v_graduated_students,
      'enrollments_closed', v_closed_count,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_prepare_academic_year(text, date, date, uuid, text, boolean, jsonb, uuid, uuid) from public, anon;
grant execute on function public.rpc_prepare_academic_year(text, date, date, uuid, text, boolean, jsonb, uuid, uuid) to authenticated;

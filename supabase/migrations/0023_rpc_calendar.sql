-- Presisi7 | Fase 2 | Migration 0023
-- School calendar entries. Weekend holidays are generated explicitly so the
-- existing scan, request review, and daily alpa logic all honor the same dates.

create or replace function public.rpc_generate_weekend_holidays(
  p_academic_year_id uuid,
  p_include_saturday boolean default true,
  p_include_sunday boolean default true,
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
  v_date date;
  v_dow integer;
  v_count integer := 0;
  v_inserted integer := 0;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat mengelola kalender.', '{}'::jsonb, v_correlation_id);
  end if;

  select * into v_year from public.academic_years where id = p_academic_year_id;
  if not found then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tahun ajaran tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  if coalesce(p_include_saturday, true) = false and coalesce(p_include_sunday, true) = false then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Pilih minimal Sabtu atau Minggu.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array['generate_weekend_holidays', p_academic_year_id::text, coalesce(p_include_saturday, true)::text, coalesce(p_include_sunday, true)::text]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'generate_weekend_holidays', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'generate_weekend_holidays', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  for v_date in
    select generate_series(v_year.start_date, v_year.end_date, interval '1 day')::date
  loop
    v_dow := extract(isodow from v_date)::integer;
    if (v_dow = 6 and coalesce(p_include_saturday, true))
       or (v_dow = 7 and coalesce(p_include_sunday, true)) then
      insert into public.school_calendar (calendar_date, day_type, description, created_by)
      values (v_date, 'holiday', 'Libur akhir pekan', v_uid)
      on conflict (calendar_date) do nothing;

      get diagnostics v_inserted = row_count;
      v_count := v_count + v_inserted;
    end if;
  end loop;

  perform presisi7_private.write_audit(
    v_uid,
    'calendar.weekend_generate',
    'school_calendar',
    null,
    null,
    jsonb_build_object(
      'academic_year_id', v_year.id,
      'include_saturday', coalesce(p_include_saturday, true),
      'include_sunday', coalesce(p_include_sunday, true),
      'inserted_count', v_count
    ),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'WEEKEND_HOLIDAYS_GENERATED',
    format('%s hari libur akhir pekan ditambahkan.', v_count),
    jsonb_build_object(
      'academic_year_id', v_year.id,
      'inserted_count', v_count,
      'include_saturday', coalesce(p_include_saturday, true),
      'include_sunday', coalesce(p_include_sunday, true),
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_generate_weekend_holidays(uuid, boolean, boolean, uuid) from public, anon;
grant execute on function public.rpc_generate_weekend_holidays(uuid, boolean, boolean, uuid) to authenticated;

create or replace function public.rpc_remove_weekend_holidays(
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
  v_count integer := 0;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat mengelola kalender.', '{}'::jsonb, v_correlation_id);
  end if;

  select * into v_year from public.academic_years where id = p_academic_year_id;
  if not found then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tahun ajaran tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array['remove_weekend_holidays', p_academic_year_id::text]);

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'remove_weekend_holidays', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'remove_weekend_holidays', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  delete from public.school_calendar
  where calendar_date between v_year.start_date and v_year.end_date
    and description = 'Libur akhir pekan';
  get diagnostics v_count = row_count;

  perform presisi7_private.write_audit(
    v_uid,
    'calendar.weekend_remove',
    'school_calendar',
    null,
    null,
    jsonb_build_object('academic_year_id', v_year.id, 'deleted_count', v_count),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'WEEKEND_HOLIDAYS_REMOVED',
    format('%s hari libur akhir pekan dihapus.', v_count),
    jsonb_build_object('academic_year_id', v_year.id, 'deleted_count', v_count, 'replayed', false),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_remove_weekend_holidays(uuid, uuid) from public, anon;
grant execute on function public.rpc_remove_weekend_holidays(uuid, uuid) to authenticated;

create or replace function public.rpc_save_holiday(
  p_start_date date,
  p_end_date date,
  p_day_type text,
  p_description text,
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
  v_type text := lower(trim(coalesce(p_day_type, 'holiday')));
  v_description text := trim(coalesce(p_description, ''));
  v_date date;
  v_inserted integer := 0;
  v_skipped integer := 0;
  v_total integer := 0;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat mengelola kalender.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang tanggal tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_end_date - p_start_date > 366 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang maksimal 366 hari.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_type not in ('holiday', 'no_school') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Jenis hari harus holiday atau no_school.', '{}'::jsonb, v_correlation_id);
  end if;

  if char_length(v_description) < 2 or char_length(v_description) > 300 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Keterangan harus 2-300 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array['save_holiday', p_start_date::text, p_end_date::text, v_type, v_description]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'save_holiday', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'save_holiday', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  for v_date in
    select generate_series(p_start_date, p_end_date, interval '1 day')::date
  loop
    v_total := v_total + 1;
    insert into public.school_calendar (calendar_date, day_type, description, created_by)
    values (v_date, v_type::public.calendar_day_type, v_description, v_uid)
    on conflict (calendar_date) do nothing;

    get diagnostics v_skipped = row_count;
    if v_skipped = 0 then
      v_inserted := v_inserted + 1;
    end if;
  end loop;

  perform presisi7_private.write_audit(
    v_uid,
    'calendar.holiday_create',
    'school_calendar',
    null,
    null,
    jsonb_build_object(
      'start_date', p_start_date,
      'end_date', p_end_date,
      'day_type', v_type,
      'description', v_description,
      'inserted_count', v_inserted,
      'skipped_count', v_total - v_inserted
    ),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'HOLIDAY_SAVED',
    format('%s hari ditambahkan, %s tanggal dilewati karena sudah ada.', v_inserted, v_total - v_inserted),
    jsonb_build_object(
      'start_date', p_start_date,
      'end_date', p_end_date,
      'day_type', v_type,
      'inserted_count', v_inserted,
      'skipped_count', v_total - v_inserted,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_save_holiday(date, date, text, text, uuid) from public, anon;
grant execute on function public.rpc_save_holiday(date, date, text, text, uuid) to authenticated;

create or replace function public.rpc_delete_calendar_entry(
  p_calendar_id uuid,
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
  v_entry public.school_calendar%rowtype;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat mengelola kalender.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_calendar_id is null or char_length(trim(coalesce(p_reason, ''))) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Entri dan alasan minimal 5 karakter wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array['delete_calendar_entry', p_calendar_id::text, trim(p_reason)]);
  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'delete_calendar_entry', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  select * into v_entry from public.school_calendar where id = p_calendar_id for update;
  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Entri kalender tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_entry.day_type not in ('holiday', 'no_school') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Jadwal khusus tidak dapat dihapus dari kalender ini.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'delete_calendar_entry', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  delete from public.school_calendar where id = v_entry.id;

  perform presisi7_private.write_audit(
    v_uid,
    'calendar.entry_delete',
    'school_calendar',
    v_entry.id,
    jsonb_build_object('calendar_date', v_entry.calendar_date, 'day_type', v_entry.day_type, 'description', v_entry.description),
    null,
    trim(p_reason),
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'CALENDAR_ENTRY_DELETED',
    'Entri kalender dihapus.',
    jsonb_build_object('id', v_entry.id, 'calendar_date', v_entry.calendar_date, 'replayed', false),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_delete_calendar_entry(uuid, text, uuid) from public, anon;
grant execute on function public.rpc_delete_calendar_entry(uuid, text, uuid) to authenticated;

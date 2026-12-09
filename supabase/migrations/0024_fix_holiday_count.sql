-- Presisi7 | Fase 2 | Migration 0024
-- Fix holiday insert counting: ON CONFLICT reports 1 row affected on insert and
-- 0 on skip, so the previous branch counted the opposite way.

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
  v_affected integer := 0;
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

    get diagnostics v_affected = row_count;
    if v_affected = 1 then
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


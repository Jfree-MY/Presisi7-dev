-- Presisi7 | Fase 2 | Migration 0021
-- Schedule management for classes and the school default. Disabling keeps the
-- row for auditability while releasing the partial unique index for that day.

create or replace function public.rpc_save_schedule(
  p_class_id uuid,
  p_day_of_week integer,
  p_check_in_start time,
  p_on_time_until time,
  p_late_grace_minutes integer,
  p_check_in_end time,
  p_check_out_start time,
  p_check_out_end time,
  p_is_active boolean default true,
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
  v_existing public.schedules%rowtype;
  v_has_existing boolean := false;
  v_schedule public.schedules%rowtype;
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
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat mengelola jadwal.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_class_id is not null and not exists (select 1 from public.classes where id = p_class_id) then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Kelas tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_day_of_week is null or p_day_of_week < 1 or p_day_of_week > 7 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Hari harus 1-7 (Senin-Minggu).', '{}'::jsonb, v_correlation_id);
  end if;

  if p_check_in_start is null or p_on_time_until is null or p_check_in_end is null
     or p_check_out_start is null or p_check_out_end is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Semua jam jadwal wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if not (p_check_in_start <= p_on_time_until
          and p_on_time_until <= p_check_in_end
          and p_check_in_end < p_check_out_start
          and p_check_out_start <= p_check_out_end) then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Urutan jam jadwal tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_late_grace_minutes is null or p_late_grace_minutes < 0 or p_late_grace_minutes > 180 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Toleransi keterlambatan harus 0-180 menit.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array[
      'save_schedule',
      coalesce(p_class_id::text, 'default'),
      p_day_of_week::text,
      p_check_in_start::text,
      p_on_time_until::text,
      p_late_grace_minutes::text,
      p_check_in_end::text,
      p_check_out_start::text,
      p_check_out_end::text,
      coalesce(p_is_active, true)::text
    ]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'save_schedule', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  select * into v_existing
  from public.schedules
  where class_id is not distinct from p_class_id
    and day_of_week = p_day_of_week::smallint
    and is_active = true
  for update;

  v_has_existing := found;

  if v_has_existing then
    v_old_data := jsonb_build_object(
      'id', v_existing.id,
      'check_in_start', v_existing.check_in_start,
      'on_time_until', v_existing.on_time_until,
      'late_grace_minutes', v_existing.late_grace_minutes,
      'check_in_end', v_existing.check_in_end,
      'check_out_start', v_existing.check_out_start,
      'check_out_end', v_existing.check_out_end,
      'is_active', v_existing.is_active
    );
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'save_schedule', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->>'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  if coalesce(p_is_active, true) = false then
    if not v_has_existing then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'NOT_FOUND', 'Jadwal aktif untuk hari ini tidak ditemukan.', '{}'::jsonb, v_correlation_id);
    end if;

    update public.schedules set is_active = false where id = v_existing.id;
    v_schedule := v_existing;
    v_schedule.is_active := false;
  elsif v_has_existing then
    update public.schedules
    set check_in_start = p_check_in_start,
        on_time_until = p_on_time_until,
        late_grace_minutes = p_late_grace_minutes::smallint,
        check_in_end = p_check_in_end,
        check_out_start = p_check_out_start,
        check_out_end = p_check_out_end
    where id = v_existing.id
    returning * into v_schedule;
  else
    begin
      insert into public.schedules (
        class_id, day_of_week, check_in_start, on_time_until,
        late_grace_minutes, check_in_end, check_out_start, check_out_end, is_active
      )
      values (
        p_class_id, p_day_of_week::smallint, p_check_in_start, p_on_time_until,
        p_late_grace_minutes::smallint, p_check_in_end, p_check_out_start, p_check_out_end, true
      )
      returning * into v_schedule;
    exception
      when unique_violation then
        delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
        return presisi7_private.response(false, 'CONFLICT', 'Jadwal untuk hari ini sudah ada.', '{}'::jsonb, v_correlation_id);
    end;
  end if;

  perform presisi7_private.write_audit(
    v_uid,
    case when v_schedule.is_active then 'schedule.save' else 'schedule.disable' end,
    'schedules',
    v_schedule.id,
    v_old_data,
    jsonb_build_object(
      'id', v_schedule.id,
      'class_id', v_schedule.class_id,
      'day_of_week', v_schedule.day_of_week,
      'check_in_start', v_schedule.check_in_start,
      'on_time_until', v_schedule.on_time_until,
      'late_grace_minutes', v_schedule.late_grace_minutes,
      'check_in_end', v_schedule.check_in_end,
      'check_out_start', v_schedule.check_out_start,
      'check_out_end', v_schedule.check_out_end,
      'is_active', v_schedule.is_active
    ),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    case when v_schedule.is_active then 'SCHEDULE_SAVED' else 'SCHEDULE_DISABLED' end,
    case when v_schedule.is_active then 'Jadwal berhasil disimpan.' else 'Jadwal dinonaktifkan.' end,
    jsonb_build_object(
      'id', v_schedule.id,
      'class_id', v_schedule.class_id,
      'day_of_week', v_schedule.day_of_week,
      'check_in_start', v_schedule.check_in_start,
      'on_time_until', v_schedule.on_time_until,
      'late_grace_minutes', v_schedule.late_grace_minutes,
      'check_in_end', v_schedule.check_in_end,
      'check_out_start', v_schedule.check_out_start,
      'check_out_end', v_schedule.check_out_end,
      'is_active', v_schedule.is_active,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_save_schedule(uuid, integer, time, time, integer, time, time, time, boolean, uuid) from public, anon;
grant execute on function public.rpc_save_schedule(uuid, integer, time, time, integer, time, time, time, boolean, uuid) to authenticated;


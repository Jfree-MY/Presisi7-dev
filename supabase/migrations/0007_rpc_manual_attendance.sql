-- Presisi7 | Fase 2 | Migration 0007
-- rpc_manual_or_correct_attendance: audited manual entry and correction.
-- Admin/TU can correct any date; piket is limited to today's business date.

create or replace function public.rpc_manual_or_correct_attendance(
  p_student_id uuid,
  p_attendance_date date,
  p_status text,
  p_reason text,
  p_check_in_at timestamptz default null,
  p_check_out_at timestamptz default null,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_now timestamptz := clock_timestamp();
  v_today date := (clock_timestamp() at time zone 'Asia/Jakarta')::date;
  v_status public.attendance_status;
  v_student public.students%rowtype;
  v_enrollment record;
  v_existing public.attendance%rowtype;
  v_attendance public.attendance%rowtype;
  v_check_in timestamptz;
  v_check_out timestamptz;
  v_event public.attendance_event_type;
  v_class_name text;
  v_fingerprint text;
  v_idem jsonb;
  v_response jsonb;
  v_old_data jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu', 'petugas_piket') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang mengubah kehadiran.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_student_id is null or p_attendance_date is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Siswa dan tanggal wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_status is null or p_status not in ('hadir','terlambat','izin','sakit','alpa','bolos') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Status kehadiran tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;
  v_status := p_status::public.attendance_status;

  if p_reason is null or char_length(trim(p_reason)) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Alasan minimal 5 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_role = 'petugas_piket' and p_attendance_date <> v_today then
    return presisi7_private.response(false, 'FORBIDDEN', 'Petugas piket hanya dapat mengubah kehadiran hari ini.', '{}'::jsonb, v_correlation_id);
  end if;

  select s.* into v_student
  from public.students s
  where s.id = p_student_id;

  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Siswa tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  select e.class_id, e.academic_year_id
    into v_enrollment
  from presisi7_private.resolve_effective_enrollment(v_student.id, p_attendance_date) e;

  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Tidak ada enrollment efektif pada tanggal tersebut.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array[
      'manual_or_correct_attendance',
      p_student_id::text,
      p_attendance_date::text,
      v_status::text,
      p_check_in_at::text,
      p_check_out_at::text,
      trim(p_reason)
    ]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'manual_or_correct_attendance', v_fingerprint);

  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    return jsonb_set(v_response, '{data}',
      coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_student_id::text || ':' || p_attendance_date::text, 0)
  );

  select a.* into v_existing
  from public.attendance a
  where a.student_id = p_student_id
    and a.attendance_date = p_attendance_date;

  if v_role = 'petugas_piket' then
    if v_existing.id is null then
      if v_status not in ('hadir', 'terlambat', 'bolos') then
        return presisi7_private.response(false, 'FORBIDDEN', 'Petugas piket hanya dapat membuat catatan hadir, terlambat, atau bolos.', '{}'::jsonb, v_correlation_id);
      end if;

      if v_status in ('hadir', 'terlambat') then
        v_check_in := coalesce(p_check_in_at, v_now);
        if (v_check_in at time zone 'Asia/Jakarta')::date <> v_today or v_check_in > v_now then
          return presisi7_private.response(false, 'VALIDATION_ERROR', 'Waktu masuk piket harus hari ini dan tidak di masa depan.', '{}'::jsonb, v_correlation_id);
        end if;
      else
        v_check_in := null;
      end if;
      v_check_out := null;
    else
      if v_existing.status in ('hadir', 'terlambat') and v_status = 'bolos' then
        -- Timestamps are preserved by rule for piket corrections.
        v_check_in := v_existing.check_in_at;
        v_check_out := v_existing.check_out_at;
      else
        return presisi7_private.response(false, 'FORBIDDEN', 'Petugas piket hanya dapat mengubah hadir/terlambat menjadi bolos.', '{}'::jsonb, v_correlation_id);
      end if;
    end if;
  else
    if v_status in ('izin', 'sakit', 'alpa') then
      if p_check_in_at is not null or p_check_out_at is not null then
        return presisi7_private.response(false, 'VALIDATION_ERROR', 'Status ini tidak boleh memiliki waktu check-in/check-out.', '{}'::jsonb, v_correlation_id);
      end if;
      v_check_in := null;
      v_check_out := null;
    elsif v_status in ('hadir', 'terlambat') then
      v_check_in := coalesce(
        p_check_in_at,
        v_existing.check_in_at,
        case when p_attendance_date = v_today then v_now else null end
      );
      v_check_out := coalesce(p_check_out_at, v_existing.check_out_at);
      if v_check_in is null then
        return presisi7_private.response(false, 'VALIDATION_ERROR', 'Waktu masuk wajib diisi untuk status hadir/terlambat di tanggal lampau.', '{}'::jsonb, v_correlation_id);
      end if;
    else
      v_check_in := coalesce(p_check_in_at, v_existing.check_in_at);
      v_check_out := coalesce(p_check_out_at, v_existing.check_out_at);
    end if;
  end if;

  if v_check_out is not null and (v_check_in is null or v_check_out < v_check_in) then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Waktu pulang harus setelah waktu masuk.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'manual_or_correct_attendance', v_fingerprint);

  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    return jsonb_set(v_response, '{data}',
      coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  if v_existing.id is null then
    v_event := 'manual_entry';
    insert into public.attendance (
      student_id,
      class_id,
      academic_year_id,
      attendance_date,
      status,
      check_in_at,
      check_out_at
    )
    values (
      v_student.id,
      v_enrollment.class_id,
      v_enrollment.academic_year_id,
      p_attendance_date,
      v_status,
      v_check_in,
      v_check_out
    )
    returning * into v_attendance;
  else
    v_event := 'correction';
    v_old_data := jsonb_build_object(
      'status', v_existing.status,
      'check_in_at', v_existing.check_in_at,
      'check_out_at', v_existing.check_out_at,
      'class_id', v_existing.class_id,
      'attendance_date', v_existing.attendance_date
    );

    update public.attendance
    set status = v_status,
        check_in_at = v_check_in,
        check_out_at = v_check_out
    where id = v_existing.id
    returning * into v_attendance;
  end if;

  insert into public.attendance_events (
    attendance_id,
    student_id,
    event_type,
    source,
    actor_id,
    idempotency_key,
    correlation_id,
    metadata
  )
  values (
    v_attendance.id,
    v_student.id,
    v_event,
    'manual',
    v_uid,
    p_idempotency_key,
    v_correlation_id,
    jsonb_build_object(
      'reason', trim(p_reason),
      'previous_status', v_existing.status,
      'previous_check_in_at', v_existing.check_in_at,
      'previous_check_out_at', v_existing.check_out_at
    )
  );

  perform presisi7_private.write_audit(
    v_uid,
    'attendance.' || v_event::text,
    'attendance',
    v_attendance.id,
    v_old_data,
    jsonb_build_object(
      'student_id', v_student.id,
      'class_id', v_attendance.class_id,
      'attendance_date', v_attendance.attendance_date,
      'status', v_attendance.status,
      'check_in_at', v_attendance.check_in_at,
      'check_out_at', v_attendance.check_out_at
    ),
    trim(p_reason),
    v_correlation_id
  );

  select c.name into v_class_name
  from public.classes c
  where c.id = v_attendance.class_id;

  v_response := presisi7_private.response(
    true,
    case when v_event = 'manual_entry' then 'ATTENDANCE_CREATED' else 'ATTENDANCE_CORRECTED' end,
    case when v_event = 'manual_entry' then 'Catatan kehadiran berhasil dibuat.' else 'Catatan kehadiran berhasil dikoreksi.' end,
    jsonb_build_object(
      'attendance_id', v_attendance.id,
      'student_name', v_student.full_name,
      'nis', presisi7_private.mask_nis(v_student.nis, v_role),
      'class_name', v_class_name,
      'status', v_attendance.status,
      'event_type', v_event,
      'attendance_date', v_attendance.attendance_date,
      'check_in_at', case when v_attendance.check_in_at is null then null
        else to_char(v_attendance.check_in_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,
      'check_out_at', case when v_attendance.check_out_at is null then null
        else to_char(v_attendance.check_out_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_response);

  return v_response;
end;
$$;

revoke all on function public.rpc_manual_or_correct_attendance(uuid, date, text, text, timestamptz, timestamptz, uuid) from public, anon;
grant execute on function public.rpc_manual_or_correct_attendance(uuid, date, text, text, timestamptz, timestamptz, uuid) to authenticated;
